import datetime as dt
import uuid

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


class Account(Base):
    """Minimal account metadata. Never stores document names, OCR text, passphrases, or keys."""

    __tablename__ = "accounts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    # Opaque bucket prefix so R2 object keys never reveal email or account ID
    anon_vault_id: Mapped[str] = mapped_column(
        String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4()), index=True
    )

    plan: Mapped[str] = mapped_column(String(16), nullable=False, default="free")  # free | plus | pro
    quota_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    used_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    # Set when a paid plan lapses: user keeps read-only download/export access for 90 days
    grace_until: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    objects: Mapped[list["VaultObject"]] = relationship(
        back_populates="account", cascade="all, delete-orphan"
    )


class VaultObject(Base):
    """Blind manifest entry for a client-encrypted ciphertext blob or snapshot in Cloudflare R2."""

    __tablename__ = "vault_objects"
    __table_args__ = (
        UniqueConstraint("account_id", "object_key", name="uq_account_object_key"),
        Index("ix_vault_objects_account_kind", "account_id", "kind", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    account_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    object_key: Mapped[str] = mapped_column(String(256), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="blob")  # blob | snapshot
    sha256_cipher: Mapped[str] = mapped_column(String(64), nullable=False)
    byte_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    account: Mapped[Account] = relationship(back_populates="objects")


class ErasureAuditLog(Base):
    """Non-PII compliance audit log recording DPDP erasure events (hashed anon_vault_id only)."""

    __tablename__ = "erasure_audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    vault_id_sha256: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    scope: Mapped[str] = mapped_column(String(32), nullable=False)  # backup_only | full_account
    objects_deleted: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    erased_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
