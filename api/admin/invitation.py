import os

import boto3
from uploads.validation import RequestError, authorize


def invitation(collection: str) -> dict:
    if collection != "rehearsal":
        raise RequestError(409, "INACTIVE_REHEARSAL", "Rehearsal is not active")
    secret = boto3.client("secretsmanager").get_secret_value(
        SecretId=os.environ["REHEARSAL_SECRET_ARN"], VersionStage="AWSCURRENT"
    )
    token = secret.get("SecretString", "").strip()
    try:
        authorize("Bearer " + token, os.environ["INVITE_TOKEN_HASH"])
    except RequestError as error:
        raise RequestError(409, "INVITATION_MISMATCH", "Invitation does not match the rehearsal") from error
    return {"event": collection, "url": os.environ["FRONTEND_ORIGIN"] + "/#invite=" + token}
