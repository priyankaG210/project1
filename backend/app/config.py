from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="KEEPORA_", env_file=".env", extra="ignore")

    env: Literal["development", "staging", "production"] = "development"
    database_url: str = "sqlite:///./keepora_dev.db"

    jwt_secret: str = "dev-only-insecure-secret-change-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_hours: int = 24 * 30  # 30 days

    # Zero-knowledge blob storage (Cloudflare R2 default = $0 egress)
    storage_provider: Literal["cloudflare-r2", "aws-s3"] = "cloudflare-r2"
    r2_account_id: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_bucket: str = "keepora-vault-backups"
    s3_region: str = "auto"
    presign_expires_seconds: int = 900  # 15 minutes

    max_snapshots_retained: int = 3
    grace_period_days: int = 90  # Read-only export grace period on subscription lapse

    # Billing webhook auth
    revenuecat_webhook_secret: str = "dev-webhook-secret"

    # Privacy / DPDP Act 2023 & Rules 2025 contact
    grievance_email: str = "privacy@keepora.example"

    # Storage tier quotas (bytes)
    quota_free_bytes: int = 0
    quota_plus_bytes: int = 5 * 1024 * 1024 * 1024  # 5 GB
    quota_pro_bytes: int = 25 * 1024 * 1024 * 1024  # 25 GB

    def quota_for_plan(self, plan: str) -> int:
        if plan == "pro":
            return self.quota_pro_bytes
        if plan == "plus":
            return self.quota_plus_bytes
        return self.quota_free_bytes

    @property
    def s3_endpoint_url(self) -> str | None:
        if self.storage_provider == "cloudflare-r2" and self.r2_account_id:
            return f"https://{self.r2_account_id}.r2.cloudflarestorage.com"
        return None


@lru_cache
def get_settings() -> Settings:
    return Settings()
