import base64
import hashlib
import hmac
import json
import re
from dataclasses import dataclass
from uuid import RFC_4122, UUID

NAME_LIMIT = 80
NOTE_LIMIT = 200
TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
}
EXTENSIONS = {ext: mime for mime, ext in TYPES.items()}
EXTENSIONS["jpeg"] = "image/jpeg"


class RequestError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code


@dataclass(frozen=True)
class Upload:
    uid: str
    filename: str
    mime: str
    size: int
    checksum: str


def authorize(header, expected_hash, testing_hash=""):
    """Return the testing scope only for a distinct, server-configured invitation."""
    match = re.fullmatch(r"Bearer ([a-zA-Z0-9_-]{43})", header, re.IGNORECASE)
    if match:
        digest = hashlib.sha256(match[1].encode()).hexdigest()
        if hmac.compare_digest(digest, expected_hash):
            return False
        if testing_hash and hmac.compare_digest(digest, testing_hash):
            return True
    raise RequestError(401, "INVALID_INVITE", "Open the wedding invitation again.")


def parse_upload(data, image_limit, video_limit):
    invalid = RequestError(400, "INVALID_FILE", "Check the file details.")
    if not isinstance(data, dict):
        raise invalid
    name, mime, size = (data.get(k) for k in ("filename", "contentType", "sizeBytes"))
    try:
        uid = UUID(data.get("uploadId", ""))
    except (ValueError, TypeError, AttributeError):
        raise invalid from None
    if uid.variant != RFC_4122 or uid.version != 4 or str(uid) != data["uploadId"]:
        raise invalid
    if not isinstance(name, str) or not name.strip() or re.search(r"[\\/\x00-\x1f\x7f\ud800-\udfff]", name):
        raise invalid
    if len(name.encode()) > 255 or not isinstance(mime, str) or type(size) is not int or size <= 0:
        raise invalid
    mime = mime.lower() or EXTENSIONS.get(name.rpartition(".")[2].lower() if "." in name else "")
    if mime not in TYPES:
        raise RequestError(415, "UNSUPPORTED_TYPE", "Choose a supported photo or video.")
    limit = image_limit if mime.startswith("image/") else video_limit
    if size > limit:
        raise RequestError(413, "FILE_TOO_LARGE", f"Maximum file size is {limit // 1000000} MB.")
    checksum = data.get("checksumSha256")
    if not isinstance(checksum, str) or not re.fullmatch(r"[A-Za-z0-9+/]{43}=", checksum):
        raise invalid
    if base64.b64encode(base64.b64decode(checksum)).decode() != checksum:
        raise invalid
    return Upload(str(uid), name, mime, size, checksum)


def parse_batch(event, maximum):
    body = event.get("body")
    invalid = RequestError(400, "INVALID_BODY", "Expected a JSON object containing files.")
    if not isinstance(body, str) or event.get("isBase64Encoded"):
        raise invalid
    if len(body.encode()) > 64 * 1024:
        raise RequestError(413, "BODY_TOO_LARGE", "Too much file metadata.")
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        raise invalid from None
    files = data.get("files") if isinstance(data, dict) else None
    if not isinstance(files, list) or not 1 <= len(files) <= maximum:
        raise RequestError(400, "INVALID_BATCH", f"Send between 1 and {maximum} files.")
    name = data.get("senderName")
    message = data.get("message", "")
    if (
        not isinstance(name, str)
        or not name.strip()
        or len(name.strip()) > NAME_LIMIT
        or re.search(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff]", name)
    ):
        raise RequestError(400, "INVALID_SENDER", f"Enter a name of up to {NAME_LIMIT} characters.")
    if not isinstance(message, str):
        raise RequestError(400, "INVALID_MESSAGE", "Enter a text message.")
    message = message.replace("\r\n", "\n").replace("\r", "\n")
    if len(message.strip()) > NOTE_LIMIT or re.search(r"[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]", message):
        raise RequestError(400, "INVALID_MESSAGE", f"Use up to {NOTE_LIMIT} characters for your message.")
    return files, name.strip(), message.strip()
