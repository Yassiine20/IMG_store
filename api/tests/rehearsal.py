"""Prepare credentials locally or explicitly run the authorized live rehearsal."""

import argparse
import base64
import hashlib
import os
import secrets
import subprocess
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import imageio_ffmpeg
import requests
from PIL import Image


def prepare(folder):
    """Generate new local artifacts without replacing a previous invitation."""
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    deadline = (datetime.now(timezone.utc) + timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
    values = (
        'event_prefix = "rehearsal"\n'
        f'invite_token_hash = "{digest}"\n'
        f'upload_deadline = "{deadline}"\n'
        "uploads_enabled = true\n"
        "presign_ttl_seconds = 900\n"
    )
    for name, value in (("invite.token", token), ("rehearsal.tfvars", values)):
        with os.fdopen(os.open(folder / name, os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "w") as file:
            file.write(value)
    return deadline


def output(directory, name):
    return subprocess.check_output(
        ["terraform", f"-chdir=infra/terraform/{directory}", "output", "-raw", name],
        text=True,
    ).strip()


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(directory, folder):
    api = output("api", "upload_endpoint")
    origin = output("hosting", "frontend_origin")
    bucket = output("storage", "uploads_bucket_name")
    token = (folder / "invite.token").read_text().strip()
    headers = {"Origin": origin, "Authorization": "Bearer " + token}
    config_response = requests.get(output("api", "config_endpoint"), headers={"Origin": origin}, timeout=15)
    config_response.raise_for_status()
    config = config_response.json()
    check(config["uploadsOpen"], "Rehearsal closed")
    check(config_response.headers.get("Access-Control-Allow-Origin") == origin, "GET CORS failed")
    preflight = {
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
    }
    for site in (origin, "https://example.invalid"):
        result = requests.options(api, headers={**preflight, "Origin": site}, timeout=15)
        allowed = result.headers.get("Access-Control-Allow-Origin")
        check(allowed == origin if site == origin else allowed not in ("*", site), "API CORS failed")
    check(requests.post(api, json={}, timeout=15).status_code == 401, "Missing invitation accepted")
    bad = {"Authorization": "Bearer " + "x" * 43}
    check(
        requests.post(api, json={}, headers=bad, timeout=15).status_code == 401, "Invalid invitation accepted"
    )

    jpg, mov = directory / "test.jpg", directory / "test.mov"
    Image.new("RGB", (96, 96), "teal").save(jpg)
    subprocess.run(
        [
            imageio_ffmpeg.get_ffmpeg_exe(),
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=teal:s=96x96:d=1",
            "-c:v",
            "mpeg4",
            str(mov),
        ],
        check=True,
    )

    for path, mime in [(jpg, "image/jpeg"), (mov, "video/quicktime")]:
        body = path.read_bytes()
        data = dict(
            uploadId=str(uuid4()),
            filename=path.name,
            contentType=mime,
            sizeBytes=len(body),
            checksumSha256=base64.b64encode(hashlib.sha256(body).digest()).decode(),
        )

        def request_form(error=None, *, data=data, **changes):
            files = [{**data, **changes}]
            if error and config["maxBatchSize"] > 1:
                files.append({**data, "uploadId": str(uuid4())})
            result = requests.post(
                api,
                headers=headers,
                json={"senderName": "Test", "message": "Félicitations!", "files": files},
                timeout=15,
            )
            check(result.status_code == 200, f"Authorization returned {result.status_code}")
            items = result.json()["results"]
            if error:
                check(items[0]["error"]["code"] == error, "Incorrect rejection")
                if len(files) > 1:
                    check(items[1]["status"] == "authorized", "Partial batch failed")
                return
            return items[0]["upload"]

        limit = config["maxImageBytes" if path == jpg else "maxVideoBytes"]
        request_form("FILE_TOO_LARGE", sizeBytes=limit + 1)
        request_form("UNSUPPORTED_TYPE", contentType="text/html")
        form = request_form()
        key = form["fields"]["key"]
        check(key.startswith("originals/rehearsal/"), "Use a rehearsal invitation and prefix")
        check(request_form()["fields"]["key"] == key, "Retry changed key")
        url = form["url"].rstrip("/")
        check(url == f"https://{bucket}.s3.eu-west-3.amazonaws.com", "Unexpected upload target")

        def post(content, *, url=url, form=form, path=path, mime=mime, **changes):
            return requests.post(
                url + "/",
                data={**form["fields"], **changes},
                files={"file": (path.name, content, mime)},
                headers={"Origin": origin},
                timeout=20,
            )

        check(post(body, key=key + ".changed").status_code == 403, "Modified key accepted")
        for field in ("x-amz-meta-sender-name", "x-amz-meta-message"):
            check(post(body, **{field: "YWJj"}).status_code == 403, "Modified guest details accepted")
        check(post(body + b"x").status_code in (400, 403), "Modified size accepted")
        altered = bytes([body[0] ^ 1]) + body[1:]
        altered_digest = base64.b64encode(hashlib.sha256(altered).digest()).decode()
        check(form["fields"]["x-amz-checksum-algorithm"] == "SHA256", "Wrong checksum algorithm")
        check(form["fields"]["x-amz-checksum-sha256"] == data["checksumSha256"], "Wrong checksum field")
        check(post(altered).status_code in (400, 403), "Altered bytes accepted")
        check(
            post(altered, **{"x-amz-checksum-sha256": altered_digest}).status_code in (400, 403),
            "Altered bytes and matching altered checksum accepted",
        )
        if config["maxBatchSize"] >= 2:
            duplicate = requests.post(
                api,
                headers=headers,
                json={"senderName": "Test", "message": "Félicitations!", "files": [data, data]},
                timeout=15,
            )
            check(duplicate.json()["results"][1]["error"]["code"] == "DUPLICATE_ID", "Duplicate accepted")
        if path == jpg:
            expiration = datetime.fromisoformat(form["expiresAt"].replace("Z", "+00:00"))
            time.sleep(max(0, (expiration - datetime.now(timezone.utc)).total_seconds() + 2))
            check(post(body).status_code == 403, "Expired signature accepted")
            form = request_form()
            check(form["fields"]["key"] == key, "Renewal changed key")
            check(form["url"].rstrip("/") == url, "Renewal changed bucket")
        result = post(body)
        check(result.status_code == 204, f"S3 returned {result.status_code}")
        check(result.headers.get("Access-Control-Allow-Origin") == origin, "S3 CORS failed")
        check(requests.get(url + "/" + key, timeout=15).status_code == 403, "Public download allowed")
        copy = directory / "download"
        subprocess.run(
            [
                "aws",
                "s3api",
                "get-object",
                "--region",
                "eu-west-3",
                "--bucket",
                bucket,
                "--key",
                key,
                str(copy),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        check(
            hashlib.sha256(copy.read_bytes()).digest() == hashlib.sha256(body).digest(), "Checksum mismatch"
        )
        print(f"Verified {key}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["prepare", "live"])
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    if args.action == "prepare":
        print("Local invitation generated. Rehearsal closes", prepare(args.folder))
    else:
        with tempfile.TemporaryDirectory() as directory:
            run(Path(directory), args.folder)
