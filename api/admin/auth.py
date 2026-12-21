import math
import os
import time


def login_config():
    """Public metadata only. The browser is an OAuth public client."""
    return {
        "issuer": os.environ["ORGANIZER_ISSUER"],
        "clientId": os.environ["ORGANIZER_CLIENT_ID"],
        "origin": os.environ["ORGANIZER_ORIGIN"],
        "scope": os.environ["ORGANIZER_SCOPE"],
    }


def authenticate(event):
    """Only trust the JWT context supplied by the HTTP API authorizer."""
    try:
        jwt = event["requestContext"]["authorizer"]["jwt"]
        claims = jwt["claims"]
        subject = claims["sub"]
        # Gateway may supply the scopes as a list or only in the verified
        # OAuth scope claim. Never read claims from client headers or the body.
        scopes = jwt.get("scopes")
        claim = claims.get("scope")
        required = os.environ["ORGANIZER_SCOPE"]
        if claim is not None and (not isinstance(claim, str) or required not in claim.split()):
            return None
        if scopes is None and isinstance(claim, str):
            scopes = claim.split()
        expiry = float(claims["exp"])
        if (
            claims["token_use"] != "access"
            or claims["iss"] != os.environ["ORGANIZER_ISSUER"]
            or claims["client_id"] != os.environ["ORGANIZER_CLIENT_ID"]
            or not isinstance(scopes, list)
            or required not in scopes
            or not math.isfinite(expiry)
            or expiry <= time.time()
            or not isinstance(subject, str)
            or not subject.strip()
        ):
            return None
        return subject
    except (KeyError, TypeError, ValueError, OverflowError):
        return None
