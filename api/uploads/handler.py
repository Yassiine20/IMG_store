import json
import os
from dataclasses import replace
from functools import lru_cache

import boto3
from botocore.config import Config

from .config import load_config
from .settings import instant, now
from .signing import sign_upload
from .validation import RequestError, authorize, parse_batch, parse_upload


@lru_cache(maxsize=1)
def client(region):
    return boto3.client(
        "s3",
        region_name=region,
        endpoint_url=f"https://s3.{region}.amazonaws.com",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


def response(status, body):
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": "no-store"},
        "body": json.dumps(body),
    }


def authorize_batch(files, settings, name, message):
    results = []
    seen = set()
    for index, item in enumerate(files):
        uid = item.get("uploadId") if isinstance(item, dict) else None
        result = {"index": index, "uploadId": uid if isinstance(uid, str) else None}
        try:
            if isinstance(uid, str):
                if uid in seen:
                    raise RequestError(400, "DUPLICATE_ID", "Duplicate upload ID.")
                seen.add(uid)
            upload = parse_upload(item, settings.image_limit, settings.video_limit)
            if settings.photos_only and upload.mime.startswith("video/"):
                raise RequestError(415, "PHOTOS_ONLY", "Only photos are accepted right now.")
            form = sign_upload(
                client(settings.region),
                upload,
                settings.bucket,
                settings.prefix,
                settings.deadline,
                settings.ttl,
                name,
                message,
            )
        except RequestError as error:
            if error.status == 410:
                raise
            result.update(status="rejected", error={"code": error.code, "message": str(error)})
        else:
            result.update(status="authorized", upload=form)
        results.append(result)
    return results


def handler(event, context):
    def log_failure(code):
        print(
            json.dumps(
                {
                    "failure": code,
                    "requestId": (event.get("requestContext") or {}).get("requestId"),
                    "lambdaRequestId": getattr(context, "aws_request_id", None),
                }
            )
        )

    try:
        settings = load_config()
        route = event.get("routeKey")
        if route == "GET /config":
            return response(200, settings.public())
        if route not in ("POST /uploads", "POST /invite/verify"):
            return response(404, {"error": {"code": "NOT_FOUND"}})
        testing = authorize(
            (event.get("headers") or {}).get("authorization", ""),
            settings.invite_hash,
            os.environ.get("TEST_INVITE_HASH", ""),
        )
        if testing:
            try:
                expires = instant(os.environ.get("TEST_INVITE_EXPIRES", ""))
            except ValueError:
                raise RequestError(401, "INVALID_INVITE", "Testing is disabled.") from None
            if now() >= expires:
                raise RequestError(401, "INVALID_INVITE", "Testing has ended.")
            # Share the active album's controls, but never its object keys.
            settings = replace(settings, prefix="testing", deadline=min(settings.deadline, expires))
        if not settings.uploads_open:
            raise RequestError(410, "COLLECTION_CLOSED", "The wedding collection is closed.")
        if route == "POST /invite/verify":
            return response(
                200,
                {
                    "verified": True,
                    "event": settings.prefix,
                    "uploadDeadline": settings.public()["uploadDeadline"],
                },
            )
        files, name, message = parse_batch(event, settings.batch_size)
        return response(200, {"results": authorize_batch(files, settings, name, message)})
    except RequestError as error:
        if error.status >= 500:
            log_failure(error.code)
        return response(error.status, {"error": {"code": error.code, "message": str(error)}})
    except Exception as error:
        log_failure(type(error).__name__)
        if event.get("routeKey") == "POST /invite/verify":
            return response(503, {"error": {"code": "VERIFY_UNAVAILABLE"}})
        return response(500, {"error": {"code": "SIGNING_FAILED", "message": "Please try again."}})
