import json
import os
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from uploads.settings import DEFAULTS, read_settings, save_settings
from uploads.validation import authorize, RequestError

from .auth import authenticate, login_config
from .media import describe, media, notes, stats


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
        route = event.get("routeKey")
        if route == "GET /auth/config":
            return response(200, login_config())
        subject = authenticate(event)
        if not subject:
            return response(401, {"error": "Unauthorized", "code": "ORGANIZER_CONTEXT_REJECTED"})
        if route == "GET /admin/me":
            result = {"alias": subject}
            collection = None
        elif route in ("GET /admin/settings", "POST /admin/settings"):
            collection = os.environ["EVENT_PREFIX"]
            result = read_settings() if route.startswith("GET") else save_settings(event.get("body"), subject)
            result["defaults"] = DEFAULTS
            result["suspended"] = os.environ.get("UPLOADS_ENABLED") == "false"
        elif route == "GET /admin/invitation":
            collection = os.environ["EVENT_PREFIX"]
            if collection != "rehearsal":
                return response(409, {"error": "Rehearsal is not active"})
            secret = boto3.client("secretsmanager").get_secret_value(
                SecretId=os.environ["REHEARSAL_SECRET_ARN"], VersionStage="AWSCURRENT")
            token = secret.get("SecretString", "").strip()
            try:
                authorize("Bearer " + token, os.environ["INVITE_TOKEN_HASH"])
            except RequestError:
                return response(409, {"error": "Invitation does not match the rehearsal"})
            result = {"event": collection, "url": os.environ["FRONTEND_ORIGIN"] + "/#invite=" + token}
        else:
            query = event.get("queryStringParameters") or {}
            collection = query.get("event")
            if collection not in ("wedding", "rehearsal"):
                raise ValueError()
            args = (storage(), os.environ["UPLOAD_BUCKET"], f"originals/{collection}/")
            if route == "GET /admin/stats":
                result = notes(*args, query.get("cursor")) if query.get("count") == "notes" else stats(*args)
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
        print(json.dumps({"organizer": subject, "action": route, "event": collection}))
        return response(200, result)
    except RequestError as error:
        return response(error.status, {"error": str(error)})
    except ValueError:
        return response(400, {"error": "Invalid request"})
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") in ("404", "NoSuchKey"):
            return response(404, {"error": "Original unavailable"})
        return response(503, {"error": "Storage unavailable"})
    except Exception as error:
        print(json.dumps({"failure": type(error).__name__}))
        return response(500, {"error": "Dashboard unavailable"})
