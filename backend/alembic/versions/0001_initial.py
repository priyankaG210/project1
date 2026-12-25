"""Initial zero-knowledge Keepora Phase 2 schema.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-25
"""
from alembic import op
import sqlalchemy as sa

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "accounts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("password_hash", sa.String(256), nullable=False),
        sa.Column("anon_vault_id", sa.String(36), nullable=False),
        sa.Column("plan", sa.String(16), nullable=False, server_default="free"),
        sa.Column("quota_bytes", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("used_bytes", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("grace_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_accounts_email", "accounts", ["email"], unique=True)
    op.create_index("ix_accounts_anon_vault_id", "accounts", ["anon_vault_id"], unique=True)

    op.create_table(
        "vault_objects",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "account_id",
            sa.String(36),
            sa.ForeignKey("accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("object_key", sa.String(256), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="blob"),
        sa.Column("sha256_cipher", sa.String(64), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("account_id", "object_key", name="uq_account_object_key"),
    )
    op.create_index("ix_vault_objects_account_id", "vault_objects", ["account_id"])
    op.create_index("ix_vault_objects_account_kind", "vault_objects", ["account_id", "kind", "created_at"])

    op.create_table(
        "erasure_audit_logs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("vault_id_sha256", sa.String(64), nullable=False),
        sa.Column("scope", sa.String(32), nullable=False),
        sa.Column("objects_deleted", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("erased_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_erasure_audit_logs_vault_id_sha256", "erasure_audit_logs", ["vault_id_sha256"])


def downgrade() -> None:
    op.drop_table("erasure_audit_logs")
    op.drop_table("vault_objects")
    op.drop_table("accounts")
