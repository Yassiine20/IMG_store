import hashlib
import hmac
import json
import os
import re


def authenticate(header):
    match = re.fullmatch(r"Bearer ([A-Za-z0-9_-]{43})", header, re.IGNORECASE)
    if not match:
        return None
    keys = json.loads(os.environ.get("ADMIN_KEY_HASHES", "{}"))
    if not isinstance(keys, dict) or not 1 <= len(keys) <= 3:
        return None
    digest = hashlib.sha256(match[1].encode()).hexdigest()
    matches = [alias for alias, expected in keys.items()
               if hmac.compare_digest(digest, expected)]
    return matches[0] if len(matches) == 1 else None
