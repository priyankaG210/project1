from typing import Protocol

import boto3
from botocore.config import Config

from .config import Settings


class ObjectStorageService(Protocol):
    provider: str

    def generate_put_url(self, object_key: str, content_type: str, expires_seconds: int) -> str: ...

    def generate_get_url(self, object_key: str, expires_seconds: int) -> str: ...

    def delete_object(self, object_key: str) -> None: ...


class S3CompatibleStorageService:
    """Presigned-URL storage adapter defaulting to Cloudflare R2 ($0 egress)."""

    def __init__(self, settings: Settings):
        self.provider = settings.storage_provider
        self.bucket = settings.r2_bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            region_name=settings.s3_region,
            aws_access_key_id=settings.r2_access_key_id,
            aws_secret_access_key=settings.r2_secret_access_key,
            config=Config(signature_version="s3v4"),
        )

    def generate_put_url(self, object_key: str, content_type: str, expires_seconds: int) -> str:
        return self._client.generate_presigned_url(
            ClientMethod="put_object",
            Params={
                "Bucket": self.bucket,
                "Key": object_key,
                "ContentType": content_type,
            },
            ExpiresIn=expires_seconds,
        )

    def generate_get_url(self, object_key: str, expires_seconds: int) -> str:
        return self._client.generate_presigned_url(
            ClientMethod="get_object",
            Params={"Bucket": self.bucket, "Key": object_key},
            ExpiresIn=expires_seconds,
        )

    def delete_object(self, object_key: str) -> None:
        self._client.delete_object(Bucket=self.bucket, Key=object_key)
