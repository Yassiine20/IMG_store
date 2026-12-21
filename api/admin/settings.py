import os

from uploads.settings import DEFAULTS, read_settings, save_settings


def settings(event: dict, subject: str) -> dict:
    if event["routeKey"] == "GET /admin/settings":
        result = read_settings()
    else:
        result = save_settings(event.get("body"), subject)
    return {**result, "defaults": DEFAULTS, "suspended": os.environ.get("UPLOADS_ENABLED") == "false"}
