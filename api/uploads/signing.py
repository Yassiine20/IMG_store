import base64
import hashlib
import json
from datetime import datetime, timezone
from urllib.parse import quote

from .validation import RequestError, TYPES


def sign_upload(client, upload, bucket, prefix, deadline, ttl, name, message):
    remaining = int((deadline - datetime.now(timezone.utc)).total_seconds())
    if remaining <= 0:
        raise RequestError(410, "COLLECTION_CLOSED", "The wedding collection is closed.")

    digest = hashlib.sha256(f"{upload.uid}:{upload.checksum}".encode()).hexdigest()
    key = f"originals/{prefix}/{digest}.{TYPES[upload.mime]}"
    fields = {
        "Content-Type": upload.mime,
        "x-amz-checksum-algorithm": "SHA256",
        "x-amz-checksum-sha256": upload.checksum,
        "x-amz-meta-original-filename": quote(upload.filename, safe=""),
    }
    fields["x-amz-meta-sender-name"] = base64.b64encode(name.encode()).decode()
    if message:
        fields["x-amz-meta-message"] = base64.b64encode(message.encode()).decode()
    # All field names and encoded values are ASCII.
    if sum(len(k) + len(v) for k, v in fields.items() if k.startswith("x-amz-meta-")) > 2048:
        raise RequestError(400, "METADATA_TOO_LARGE", "Shorten the message or filename and retry.")
    form = client.generate_presigned_post(
        Bucket=bucket, Key=key, Fields=fields,
        Conditions=[{k: v} for k, v in fields.items()] + [
            ["content-length-range", upload.size, upload.size]
        ],
        ExpiresIn=min(ttl, remaining),
    )
    policy = json.loads(base64.b64decode(form["fields"]["policy"]))
    form["expiresAt"] = policy["expiration"]
    if datetime.fromisoformat(form["expiresAt"].replace("Z", "+00:00")) > deadline:
        raise RequestError(410, "COLLECTION_CLOSED", "The wedding collection is closed.")
    return form
