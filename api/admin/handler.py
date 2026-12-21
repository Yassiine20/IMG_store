import json
import os
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from uploads.validation import RequestError

from .auth import authenticate, login_config
from .invitation import invitation
from .media import media_request
from .settings import settings


@lru_cache(maxsize=1)
def storage():
    region = os.environ["AWS_REGION"]
    return boto3.client(
        "s3",
        region_name=region,
        endpoint_url=f"https://s3.{region}.amazonaws.com",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


def response(status, body):
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": "private, no-store"},
        "body": json.dumps(body),
    }


def handler(event, context):
    # Only include gateway and Lambda identifiers, never the request or response.
    def audit(**fields):
        print(
            json.dumps(
                {
                    "requestId": (event.get("requestContext") or {}).get("requestId"),
                    "lambdaRequestId": getattr(context, "aws_request_id", None),
                    **fields,
                }
            )
        )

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
            result = settings(event, subject)
        elif route == "GET /admin/invitation":
            collection = os.environ["EVENT_PREFIX"]
            result = invitation(collection)
        elif route in ("GET /admin/stats", "GET /admin/media", "POST /admin/media/download"):
            collection = (event.get("queryStringParameters") or {}).get("event")
            if collection not in ("wedding", "rehearsal"):
                raise ValueError()
            result = media_request(storage(), os.environ["UPLOAD_BUCKET"], collection, event)
        else:
            return response(404, {"error": "Unknown route"})
        audit(organizer=subject, action=route, event=collection)
        return response(200, result)
    except RequestError as error:
        if error.status >= 500:
            audit(failure=error.code)
        return response(error.status, {"error": str(error)})
    except ValueError:
        return response(400, {"error": "Invalid request"})
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") in ("404", "NoSuchKey"):
            return response(404, {"error": "Original unavailable"})
        audit(failure="StorageUnavailable")
        return response(503, {"error": "Storage unavailable"})
    except Exception as error:
        audit(failure=type(error).__name__)
        return response(500, {"error": "Dashboard unavailable"})
