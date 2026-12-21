import base64
import json
import re
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from urllib.parse import quote, unquote

from botocore.exceptions import ClientError
from uploads.validation import EXTENSIONS

PAGE = 24
TTL = 300


def kind(name):
    if not isinstance(name, str) or not re.fullmatch(r"[0-9a-f]{64}\.[a-z0-9]+", name):
        return None
    mime = EXTENSIONS.get(name.split(".")[1])
    return mime.split("/")[0] if mime else None


def stats(client, bucket, prefix):
    counts = {"image": 0, "video": 0, "bytes": 0, "latest": None}
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
        for obj in page.get("Contents", []):
            category = kind(obj["Key"][len(prefix) :])
            if category:
                counts[category] += 1
                modified = obj["LastModified"].isoformat()
                if not counts["latest"] or modified > counts["latest"]:
                    counts["latest"] = modified
            counts["bytes"] += obj["Size"]
    return counts


@lru_cache(maxsize=20000)
def has_note(client, bucket, key, modified, etag):
    # A warm worker only needs HEAD for new or changed originals.
    try:
        metadata = client.head_object(Bucket=bucket, Key=key).get("Metadata", {})
        return bool(guest_text(metadata, "message"))
    except ClientError as error:
        if error.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
            return False
        raise


def notes(client, bucket, prefix, cursor):
    # Bound each request even on a cold worker with a large collection.
    args = dict(Bucket=bucket, Prefix=prefix, MaxKeys=120)
    if cursor:
        if len(cursor) > 4096:
            raise ValueError()
        args["ContinuationToken"] = cursor
    page = client.list_objects_v2(**args)

    def check(obj):
        return has_note(client, bucket, obj["Key"], obj["LastModified"], obj["ETag"])

    files = [obj for obj in page.get("Contents", []) if kind(obj["Key"][len(prefix) :])]
    with ThreadPoolExecutor(max_workers=8) as pool:
        return {"notes": sum(pool.map(check, files)), "next": page.get("NextContinuationToken")}


def guest_text(metadata, key):
    try:
        return base64.b64decode(metadata.get(key, ""), validate=True).decode() or None
    except (ValueError, TypeError):
        return None


def describe(client, bucket, prefix, name, download=False):
    category = kind(name)
    if not category:
        raise ValueError()
    params = {"Bucket": bucket, "Key": prefix + name}
    head = client.head_object(**params)
    metadata = head.get("Metadata", {})
    original = unquote(metadata.get("original-filename", "")) or name
    filename = re.sub(r"[/\\\x00-\x1f\x7f]", "_", original)[:255]
    item = dict(
        id=name,
        name=filename,
        kind=category,
        bytes=head["ContentLength"],
        senderName=guest_text(metadata, "sender-name"),
        message=guest_text(metadata, "message"),
        modified=head["LastModified"].isoformat(),
    )
    mime = EXTENSIONS[name.split(".")[1]]
    if download or mime not in ("image/heic", "image/heif"):
        disposition = "attachment" if download else "inline"
        params.update(
            ResponseContentType="application/octet-stream" if download else mime,
            ResponseContentDisposition=disposition + "; filename*=UTF-8''" + quote(filename, safe=""),
            ResponseCacheControl="private, no-store",
        )
        item["url"] = client.generate_presigned_url("get_object", Params=params, ExpiresIn=TTL)
    return item


def media(client, bucket, prefix, query):
    category = query.get("type", "all")
    cursor = query.get("cursor")
    if category not in ("all", "image", "video") or (cursor and len(cursor) > 4096):
        raise ValueError()
    names = []
    # Never skip unreturned matches. Cap work for sparse filters.
    for _ in range(8):
        args = dict(Bucket=bucket, Prefix=prefix, MaxKeys=PAGE - len(names))
        if cursor:
            args["ContinuationToken"] = cursor
        result = client.list_objects_v2(**args)
        for obj in result.get("Contents", []):
            name = obj["Key"][len(prefix) :]
            if kind(name) and category in ("all", kind(name)):
                names.append(name)
        cursor = result.get("NextContinuationToken")
        if not cursor or len(names) == PAGE:
            break

    def lookup(name):
        try:
            return describe(client, bucket, prefix, name)
        except ClientError as error:
            if error.response["ResponseMetadata"]["HTTPStatusCode"] != 404:
                raise
            return None

    with ThreadPoolExecutor(max_workers=6) as pool:
        return {"items": list(filter(None, pool.map(lookup, names))), "next": cursor}


def media_request(client, bucket: str, collection: str, event: dict) -> dict:
    route = event["routeKey"]
    query = event.get("queryStringParameters") or {}
    args = (client, bucket, f"originals/{collection}/")
    if route == "GET /admin/stats":
        return notes(*args, query.get("cursor")) if query.get("count") == "notes" else stats(*args)
    if route == "GET /admin/media":
        return media(*args, query)
    if route != "POST /admin/media/download":
        raise ValueError()
    raw = event.get("body") or ""
    if not isinstance(raw, str) or len(raw) > 512 or event.get("isBase64Encoded"):
        raise ValueError()
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError()
    return describe(*args, data.get("id"), download=True)
