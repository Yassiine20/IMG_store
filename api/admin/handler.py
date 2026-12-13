import json
import os
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from .auth import authenticate
from .media import describe, media, stats


@lru_cache(maxsize=1)
def storage():
    region = os.environ["AWS_REGION"]
    return boto3.client("s3", region_name=region, endpoint_url=f"https://s3.{region}.amazonaws.com",
                        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}))


def response(status, body):
    return {"statusCode": status, "headers": {"content-type": "application/json",
            "cache-control": "private, no-store"}, "body": json.dumps(body)}


def handler(event, context):
    try:
        headers = event.get("headers") or {}
        alias = authenticate(headers.get("authorization", ""))
        if not alias:
            return response(401, {"error": "Unauthorized"})
        route = event.get("routeKey")
        if route == "GET /admin/me":
            result = {"alias": alias}
            collection = None
        else:
            query = event.get("queryStringParameters") or {}
            collection = query.get("event")
            if collection not in ("wedding", "rehearsal"):
                raise ValueError()
            args = (storage(), os.environ["UPLOAD_BUCKET"], f"originals/{collection}/")
            if route == "GET /admin/stats":
                result = stats(*args)
            elif route == "GET /admin/media":
                result = media(*args, query)
            elif route == "POST /admin/media/download":
                raw = event.get("body") or ""
                if len(raw) > 512 or event.get("isBase64Encoded"):
                    raise ValueError()
                data = json.loads(raw)
                if not isinstance(data, dict):
                    raise ValueError()
                result = describe(*args, data.get("id"), download=True)
            else:
                return response(404, {"error": "Unknown route"})
        print(json.dumps({"organizer": alias, "action": route, "event": collection}))
        return response(200, result)
    except ValueError:
        return response(400, {"error": "Invalid request"})
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") in ("404", "NoSuchKey"):
            return response(404, {"error": "Original unavailable"})
        return response(503, {"error": "Storage unavailable"})
    except Exception as error:
        print(json.dumps({"failure": type(error).__name__}))
        return response(500, {"error": "Dashboard unavailable"})
