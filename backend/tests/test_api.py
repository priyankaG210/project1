import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import Settings, get_settings
from app.db import Base, get_db
from app.main import app, get_storage
from app.models import ErasureAuditLog


class FakeR2Storage:
    provider = "cloudflare-r2"

    def __init__(self) -> None:
        self.deleted_keys: list[str] = []

    def generate_put_url(self, object_key: str, content_type: str, expires_seconds: int) -> str:
        return f"https://fake.r2.cloudflarestorage.com/{object_key}?put=1&exp={expires_seconds}"

    def generate_get_url(self, object_key: str, expires_seconds: int) -> str:
        return f"https://fake.r2.cloudflarestorage.com/{object_key}?get=1&exp={expires_seconds}"

    def delete_object(self, object_key: str) -> None:
        self.deleted_keys.append(object_key)


@pytest.fixture()
def env():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    fake_storage = FakeR2Storage()
    test_settings = Settings(
        env="staging",
        database_url="sqlite:///:memory:",
        jwt_secret="test-jwt-secret-key-at-least-32-bytes",
        revenuecat_webhook_secret="test-rc-secret",
        storage_provider="cloudflare-r2",
        quota_plus_bytes=1000,  # Small quota for deterministic 413 test
        quota_pro_bytes=5000,
    )

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_storage] = lambda: fake_storage
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as client:
        yield client, fake_storage, TestingSession

    app.dependency_overrides.clear()


def _register(client: TestClient, email: str, password: str = "StrongPass123!"):
    res = client.post("/v1/auth/register", json={"email": email, "password": password})
    assert res.status_code == 201, res.text
    return res.json()


def test_health_and_dpdp_privacy_info(env):
    client, _, _ = env
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["storage_provider"] == "cloudflare-r2"

    p = client.get("/v1/privacy/info")
    assert p.status_code == 200
    assert p.json()["zero_knowledge"] is True
    assert p.json()["server_stores_plaintext"] is False
    assert "DPDP" in p.json()["framework"]


def test_auth_flow_and_free_tier_upload_block(env):
    client, _, _ = env
    reg = _register(client, "rohan@keepora.example")
    token = reg["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Duplicate register -> 409
    dup = client.post("/v1/auth/register", json={"email": "rohan@keepora.example", "password": "StrongPass123!"})
    assert dup.status_code == 409

    # Wrong password login -> 401
    bad = client.post("/v1/auth/login", json={"email": "rohan@keepora.example", "password": "WrongPassword!"})
    assert bad.status_code == 401

    # Free tier cannot request cloud backup upload URL
    up = client.post(
        "/v1/vault/upload-url",
        headers=headers,
        json={"object_name": "blobs/doc1.enc", "sha256_cipher": "a" * 64, "byte_size": 100},
    )
    assert up.status_code == 403


def test_presigned_r2_upload_quota_snapshot_pruning_and_lapse_grace(env):
    client, fake_storage, _ = env
    reg = _register(client, "priya@keepora.example")
    acc_id = reg["account"]["id"]
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    # Invalid webhook secret rejected
    bad_wh = client.post(
        "/v1/billing/revenuecat",
        headers={"Authorization": "Bearer wrong"},
        json={"app_user_id": acc_id, "event_type": "INITIAL_PURCHASE", "product_id": "keepora_plus_annual"},
    )
    assert bad_wh.status_code == 401

    # Upgrade to Plus (quota = 1000 bytes in test fixture)
    ok_wh = client.post(
        "/v1/billing/revenuecat",
        headers={"Authorization": "Bearer test-rc-secret"},
        json={"app_user_id": acc_id, "event_type": "INITIAL_PURCHASE", "product_id": "keepora_plus_annual"},
    )
    assert ok_wh.status_code == 200
    assert ok_wh.json()["plan"] == "plus"

    # Path traversal rejected
    trav = client.post(
        "/v1/vault/upload-url",
        headers=headers,
        json={"object_name": "../other/secret.enc", "sha256_cipher": "a" * 64, "byte_size": 50},
    )
    assert trav.status_code == 400

    # Oversized upload rejected with 413
    too_big = client.post(
        "/v1/vault/upload-url",
        headers=headers,
        json={"object_name": "blobs/huge.enc", "sha256_cipher": "a" * 64, "byte_size": 1500},
    )
    assert too_big.status_code == 413

    # Upload & confirm 4 encrypted snapshots -> oldest pruned (retains max 3)
    snap_keys: list[str] = []
    for i in range(4):
        up = client.post(
            "/v1/vault/upload-url",
            headers=headers,
            json={"object_name": f"snapshots/snap_{i}.vault", "sha256_cipher": f"{i}" * 64, "byte_size": 100},
        )
        assert up.status_code == 200
        key = up.json()["object_key"]
        snap_keys.append(key)
        assert up.json()["provider"] == "cloudflare-r2"

        cf = client.post(
            "/v1/vault/confirm",
            headers=headers,
            json={"object_key": key, "kind": "snapshot", "sha256_cipher": f"{i}" * 64, "byte_size": 100},
        )
        assert cf.status_code == 200

    assert len(fake_storage.deleted_keys) == 1
    assert fake_storage.deleted_keys[0] == snap_keys[0]

    # Expire subscription -> enters 90-day read-only grace period
    exp_wh = client.post(
        "/v1/billing/revenuecat",
        headers={"Authorization": "Bearer test-rc-secret"},
        json={"app_user_id": acc_id, "event_type": "EXPIRATION", "product_id": "keepora_plus_annual"},
    )
    assert exp_wh.status_code == 200
    me = client.get("/v1/auth/me", headers=headers).json()
    assert me["grace_until"] is not None

    # User can STILL download existing snapshot during grace period!
    dl = client.post("/v1/vault/download-url", headers=headers, json={"object_key": snap_keys[-1]})
    assert dl.status_code == 200
    assert dl.json()["provider"] == "cloudflare-r2"

    # Cross-tenant download denied (404)
    other = _register(client, "other@keepora.example")
    other_dl = client.post(
        "/v1/vault/download-url",
        headers={"Authorization": f"Bearer {other['access_token']}"},
        json={"object_key": snap_keys[-1]},
    )
    assert other_dl.status_code == 404


def test_dpdp_backup_and_account_erasure(env):
    client, fake_storage, TestingSession = env
    reg = _register(client, "alex@keepora.example")
    acc_id = reg["account"]["id"]
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    client.post(
        "/v1/billing/revenuecat",
        headers={"Authorization": "Bearer test-rc-secret"},
        json={"app_user_id": acc_id, "event_type": "INITIAL_PURCHASE", "product_id": "keepora_pro_annual"},
    )
    up = client.post(
        "/v1/vault/upload-url",
        headers=headers,
        json={"object_name": "blobs/doc_a.enc", "sha256_cipher": "b" * 64, "byte_size": 200},
    ).json()
    client.post(
        "/v1/vault/confirm",
        headers=headers,
        json={"object_key": up["object_key"], "kind": "blob", "sha256_cipher": "b" * 64, "byte_size": 200},
    )

    erased = client.delete("/v1/account", headers=headers)
    assert erased.status_code == 200
    assert erased.json()["objects_deleted"] == 1
    assert up["object_key"] in fake_storage.deleted_keys

    # Token no longer works
    assert client.get("/v1/auth/me", headers=headers).status_code == 401

    # Non-PII erasure audit log recorded
    with TestingSession() as db:
        logs = db.query(ErasureAuditLog).all()
        assert len(logs) == 1
        assert logs[0].scope == "full_account"
        assert logs[0].objects_deleted == 1
