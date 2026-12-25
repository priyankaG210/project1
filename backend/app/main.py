import datetime as dt
import hmac
import re
from contextlib import asynccontextmanager
from typing import Literal

import jwt
from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import Settings, get_settings
from .db import Base, engine, get_db
from .models import Account, ErasureAuditLog, VaultObject
from .security import (
    create_access_token,
    decode_access_token,
    hash_password,
    sha256_text,
    verify_password,
)
from .storage import ObjectStorageService, S3CompatibleStorageService

SAFE_OBJECT_SEGMENT_RE = re.compile(r"^(blobs|snapshots)/[A-Za-z0-9._-]{4,128}\.(enc|vault)$")


def get_storage(settings: Settings = Depends(get_storage_settings := get_settings)) -> ObjectStorageService:
    return S3CompatibleStorageService(settings)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Safe convenience in dev/SQLite; production uses Alembic migrations.
    if get_settings().env == "development":
        Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title="Keepora Cloud Backup API",
    version="0.1.0",
    description=(
        "Optional Phase 2 zero-knowledge encrypted backup service for Keepora. "
        "Only client-encrypted ciphertext blobs flow directly to Cloudflare R2 via presigned URLs."
    ),
    lifespan=lifespan,
)


# --- Pydantic Schemas ---
class AuthRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class AccountOut(BaseModel):
    id: str
    email: str
    anon_vault_id: str
    plan: str
    quota_bytes: int
    used_bytes: int
    grace_until: dt.datetime | None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    account: AccountOut


class UploadUrlRequest(BaseModel):
    object_name: str = Field(
        description="Relative vault object path, e.g. 'blobs/<uuid>.enc' or 'snapshots/<ts>.vault'"
    )
    sha256_cipher: str = Field(min_length=64, max_length=64)
    byte_size: int = Field(gt=0, le=50 * 1024 * 1024)


class UploadUrlResponse(BaseModel):
    provider: str
    object_key: str
    upload_url: str
    expires_at_ms: int
    required_headers: dict[str, str]


class ConfirmUploadRequest(BaseModel):
    object_key: str
    kind: Literal["blob", "snapshot"] = "blob"
    sha256_cipher: str = Field(min_length=64, max_length=64)
    byte_size: int = Field(gt=0, le=50 * 1024 * 1024)


class DownloadUrlRequest(BaseModel):
    object_key: str


class DownloadUrlResponse(BaseModel):
    provider: str
    object_key: str
    download_url: str
    expires_at_ms: int


class BlobEntryOut(BaseModel):
    object_key: str
    kind: str
    sha256_cipher: str
    byte_size: int
    updated_at_ms: int


class RevenueCatWebhookPayload(BaseModel):
    app_user_id: str  # Account UUID
    event_type: Literal[
        "INITIAL_PURCHASE",
        "RENEWAL",
        "PRODUCT_CHANGE",
        "EXPIRATION",
        "CANCELLATION",
    ]
    product_id: str = ""


# --- Auth Dependency ---
def get_current_account(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Account:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        account_id = decode_access_token(token, settings)
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.") from exc

    account = db.get(Account, account_id)
    if not account:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account not found.")
    return account


def _account_out(acc: Account) -> AccountOut:
    return AccountOut(
        id=acc.id,
        email=acc.email,
        anon_vault_id=acc.anon_vault_id,
        plan=acc.plan,
        quota_bytes=acc.quota_bytes,
        used_bytes=acc.used_bytes,
        grace_until=acc.grace_until,
    )


def _recompute_used_bytes(db: Session, account: Account) -> int:
    total = db.scalar(
        select(func.coalesce(func.sum(VaultObject.byte_size), 0)).where(
            VaultObject.account_id == account.id
        )
    )
    account.used_bytes = int(total or 0)
    return account.used_bytes


# --- Health & DPDP Privacy Info ---
@app.get("/health")
def health(settings: Settings = Depends(get_settings)):
    return {"status": "ok", "storage_provider": settings.storage_provider}


@app.get("/v1/privacy/info")
def privacy_info(settings: Settings = Depends(get_settings)):
    return {
        "framework": "India DPDP Act 2023 & DPDP Rules 2025",
        "zero_knowledge": True,
        "storage_provider": settings.storage_provider,
        "grievance_email": settings.grievance_email,
        "lapse_grace_period_days": settings.grace_period_days,
        "server_stores_plaintext": False,
    }


# --- Auth Endpoints ---
@app.post("/v1/auth/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    body: AuthRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    existing = db.scalar(select(Account).where(Account.email == body.email.lower()))
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered.")
    acc = Account(
        email=body.email.lower(),
        password_hash=hash_password(body.password),
        plan="free",
        quota_bytes=settings.quota_free_bytes,
        used_bytes=0,
    )
    db.add(acc)
    db.commit()
    db.refresh(acc)
    token = create_access_token(acc.id, settings)
    return AuthResponse(access_token=token, account=_account_out(acc))


@app.post("/v1/auth/login", response_model=AuthResponse)
def login(
    body: AuthRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    acc = db.scalar(select(Account).where(Account.email == body.email.lower()))
    if not acc or not verify_password(body.password, acc.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    return AuthResponse(access_token=create_access_token(acc.id, settings), account=_account_out(acc))


@app.get("/v1/auth/me", response_model=AccountOut)
def me(account: Account = Depends(get_current_account)):
    return _account_out(account)


# --- Zero-Knowledge Presigned URL Endpoints ---
@app.post("/v1/vault/upload-url", response_model=UploadUrlResponse)
def request_upload_url(
    body: UploadUrlRequest,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    storage: ObjectStorageService = Depends(get_storage),
):
    if account.quota_bytes <= 0:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cloud backup requires an active Keepora Plus or Pro subscription.",
        )
    if not SAFE_OBJECT_SEGMENT_RE.match(body.object_name):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid object path. Use 'blobs/<id>.enc' or 'snapshots/<id>.vault'.",
        )

    object_key = f"vaults/{account.anon_vault_id}/{body.object_name}"
    existing = db.scalar(
        select(VaultObject).where(
            VaultObject.account_id == account.id, VaultObject.object_key == object_key
        )
    )
    projected_bytes = account.used_bytes - (existing.byte_size if existing else 0) + body.byte_size
    if projected_bytes > account.quota_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Storage quota exceeded.",
        )

    upload_url = storage.generate_put_url(
        object_key=object_key,
        content_type="application/octet-stream",
        expires_seconds=settings.presign_expires_seconds,
    )
    expires_at_ms = int(
        (dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=settings.presign_expires_seconds)).timestamp()
        * 1000
    )
    return UploadUrlResponse(
        provider=storage.provider,
        object_key=object_key,
        upload_url=upload_url,
        expires_at_ms=expires_at_ms,
        required_headers={"Content-Type": "application/octet-stream"},
    )


@app.post("/v1/vault/confirm")
def confirm_upload(
    body: ConfirmUploadRequest,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    storage: ObjectStorageService = Depends(get_storage),
):
    expected_prefix = f"vaults/{account.anon_vault_id}/"
    if not body.object_key.startswith(expected_prefix):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Object key not owned by account.")

    existing = db.scalar(
        select(VaultObject).where(
            VaultObject.account_id == account.id, VaultObject.object_key == body.object_key
        )
    )
    if existing:
        existing.sha256_cipher = body.sha256_cipher
        existing.byte_size = body.byte_size
        existing.kind = body.kind
    else:
        db.add(
            VaultObject(
                account_id=account.id,
                object_key=body.object_key,
                kind=body.kind,
                sha256_cipher=body.sha256_cipher,
                byte_size=body.byte_size,
            )
        )
    db.flush()

    # Enforce snapshot retention limit (keep latest 3 encrypted snapshots)
    pruned = 0
    if body.kind == "snapshot":
        snaps = db.scalars(
            select(VaultObject)
            .where(VaultObject.account_id == account.id, VaultObject.kind == "snapshot")
            .order_by(VaultObject.created_at.desc())
        ).all()
        for old_snap in snaps[settings.max_snapshots_retained :]:
            storage.delete_object(old_snap.object_key)
            db.delete(old_snap)
            pruned += 1
        db.flush()

    used = _recompute_used_bytes(db, account)
    db.commit()
    return {"ok": True, "used_bytes": used, "pruned_snapshots": pruned}


@app.post("/v1/vault/download-url", response_model=DownloadUrlResponse)
def request_download_url(
    body: DownloadUrlRequest,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    storage: ObjectStorageService = Depends(get_storage),
):
    # Read-only downloads stay allowed during the 90-day post-lapse grace period!
    obj = db.scalar(
        select(VaultObject).where(
            VaultObject.account_id == account.id, VaultObject.object_key == body.object_key
        )
    )
    if not obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encrypted object not found.")

    download_url = storage.generate_get_url(
        object_key=obj.object_key, expires_seconds=settings.presign_expires_seconds
    )
    expires_at_ms = int(
        (dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=settings.presign_expires_seconds)).timestamp()
        * 1000
    )
    return DownloadUrlResponse(
        provider=storage.provider,
        object_key=obj.object_key,
        download_url=download_url,
        expires_at_ms=expires_at_ms,
    )


@app.get("/v1/vault/blobs", response_model=list[BlobEntryOut])
def list_blobs(
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(VaultObject)
        .where(VaultObject.account_id == account.id)
        .order_by(VaultObject.created_at.desc())
    ).all()
    return [
        BlobEntryOut(
            object_key=r.object_key,
            kind=r.kind,
            sha256_cipher=r.sha256_cipher,
            byte_size=r.byte_size,
            updated_at_ms=int(r.created_at.timestamp() * 1000),
        )
        for r in rows
    ]


# --- DPDP Erasure Endpoints ---
@app.delete("/v1/vault/backup")
def delete_cloud_backup(
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
    storage: ObjectStorageService = Depends(get_storage),
):
    rows = db.scalars(select(VaultObject).where(VaultObject.account_id == account.id)).all()
    for obj in rows:
        storage.delete_object(obj.object_key)
        db.delete(obj)
    account.used_bytes = 0
    db.add(
        ErasureAuditLog(
            vault_id_sha256=sha256_text(account.anon_vault_id),
            scope="backup_only",
            objects_deleted=len(rows),
        )
    )
    db.commit()
    return {"ok": True, "objects_deleted": len(rows)}


@app.delete("/v1/account")
def delete_account(
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
    storage: ObjectStorageService = Depends(get_storage),
):
    rows = db.scalars(select(VaultObject).where(VaultObject.account_id == account.id)).all()
    for obj in rows:
        storage.delete_object(obj.object_key)
    vault_hash = sha256_text(account.anon_vault_id)
    db.delete(account)
    db.add(
        ErasureAuditLog(
            vault_id_sha256=vault_hash,
            scope="full_account",
            objects_deleted=len(rows),
        )
    )
    db.commit()
    return {"ok": True, "account_erased": True, "objects_deleted": len(rows)}


# --- Subscription Billing Webhook (RevenueCat) ---
@app.post("/v1/billing/revenuecat")
def revenuecat_webhook(
    payload: RevenueCatWebhookPayload,
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    expected = f"Bearer {settings.revenuecat_webhook_secret}"
    if not authorization or not hmac.compare_digest(authorization, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook secret.")

    acc = db.get(Account, payload.app_user_id)
    if not acc:
        return {"ok": True, "ignored": "unknown_account"}

    if payload.event_type in ("INITIAL_PURCHASE", "RENEWAL", "PRODUCT_CHANGE"):
        new_plan = "pro" if "pro" in payload.product_id.lower() else "plus"
        acc.plan = new_plan
        acc.quota_bytes = settings.quota_for_plan(new_plan)
        acc.grace_until = None
    elif payload.event_type == "EXPIRATION":
        acc.plan = "free"
        acc.quota_bytes = settings.quota_free_bytes
        acc.grace_until = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=settings.grace_period_days)

    db.commit()
    return {"ok": True, "plan": acc.plan, "quota_bytes": acc.quota_bytes}
