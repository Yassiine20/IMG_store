import os
import re
from dataclasses import dataclass, field
from datetime import datetime

from .settings import DEFAULTS, instant, now, read_settings, status, utc
from .validation import TYPES


@dataclass(frozen=True)
class Config:
    region: str
    bucket: str
    prefix: str
    invite_hash: str = field(repr=False)
    deadline: datetime
    image_limit: int
    video_limit: int
    batch_size: int
    concurrency: int
    ttl: int
    uploads_enabled: bool
    controls: dict

    @property
    def photos_only(self):
        return self.controls.get("photosOnly", False)

    @property
    def uploads_open(self):
        return self.uploads_enabled and status(self.controls, now()) == "open"

    def public(self):
        clock = now()
        state = status(self.controls, clock) if self.uploads_enabled else "paused"
        return {
            **self.controls,
            "status": state,
            "serverTime": utc(clock),
            "maxImageBytes": self.image_limit,
            "maxVideoBytes": self.video_limit,
            "maxBatchSize": self.batch_size,
            "maxConcurrentUploads": self.concurrency,
            "presignTtlSeconds": self.ttl,
            "uploadDeadline": self.deadline.isoformat().replace("+00:00", "Z"),
            "uploadsOpen": state == "open",
            "acceptedContentTypes": [
                mime for mime in TYPES if not self.photos_only or mime.startswith("image/")
            ],
        }


def load_config():
    env = os.environ

    def number(key, maximum, *, minimum=1, default=None):
        raw = env.get(key, default)
        if not raw or not re.fullmatch(r"[0-9]+", raw):
            raise ValueError(key)
        value = int(raw)
        if not minimum <= value <= maximum:
            raise ValueError(key)
        return value

    enabled = env.get("UPLOADS_ENABLED", "true")
    if enabled not in ("true", "false"):
        raise ValueError("UPLOADS_ENABLED")
    deadline = env["UPLOAD_DEADLINE"]
    if not deadline.endswith("Z") or "T" not in deadline:
        raise ValueError("UPLOAD_DEADLINE")
    if not re.fullmatch("[0-9a-f]{64}", env["INVITE_TOKEN_HASH"]):
        raise ValueError("INVITE_TOKEN_HASH")
    if env["EVENT_PREFIX"] not in ("rehearsal", "wedding"):
        raise ValueError("EVENT_PREFIX")
    if "SETTINGS_TABLE" in env or "AWS_LAMBDA_FUNCTION_NAME" in env:
        controls = read_settings()["values"]
    else:
        # Offline fixtures use the same inputs as the initial Terraform seed.
        controls = dict(
            DEFAULTS,
            uploadDeadline=deadline,
            maxImageBytes=number("MAX_IMAGE_BYTES", 100000000),
            maxVideoBytes=number("MAX_VIDEO_BYTES", 1000000000),
        )
    return Config(
        region=env["AWS_REGION"],
        bucket=env["UPLOAD_BUCKET"],
        prefix=env["EVENT_PREFIX"],
        invite_hash=env["INVITE_TOKEN_HASH"],
        deadline=instant(controls["uploadDeadline"]),
        controls=controls,
        image_limit=controls["maxImageBytes"],
        video_limit=controls["maxVideoBytes"],
        batch_size=number("MAX_BATCH_SIZE", 20),
        concurrency=number("MAX_CONCURRENT_UPLOADS", 4),
        ttl=number("PRESIGN_TTL_SECONDS", 3600, minimum=60, default="900"),
        uploads_enabled=enabled == "true",
    )
