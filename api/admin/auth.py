import os
import time


def login_config():
    """Public metadata only. The browser is an OAuth public client."""
    return {"issuer": os.environ["ORGANIZER_ISSUER"],
            "clientId": os.environ["ORGANIZER_CLIENT_ID"],
            "origin": os.environ["ORGANIZER_ORIGIN"],
            "scope": os.environ["ORGANIZER_SCOPE"]}


def authenticate(event):
    """Only trust the JWT context supplied by the HTTP API authorizer."""
    try:
        jwt = event["requestContext"]["authorizer"]["jwt"]
        claims = jwt["claims"]
        subject = claims["sub"]
        if (claims["token_use"] != "access"
                or claims["iss"] != os.environ["ORGANIZER_ISSUER"]
                or claims["client_id"] != os.environ["ORGANIZER_CLIENT_ID"]
                or not isinstance(jwt["scopes"], list)
                or os.environ["ORGANIZER_SCOPE"] not in jwt["scopes"]
                or int(claims["exp"]) <= time.time()
                or not isinstance(subject, str) or not subject.strip()):
            return None
        return subject
    except (KeyError, TypeError, ValueError, OverflowError):
        return None
