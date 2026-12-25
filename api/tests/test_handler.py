import base64
import hashlib
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

TOKEN = "a" * 43
ENV = dict(
    AWS_REGION="eu-west-3",
    AWS_ACCESS_KEY_ID="test",
    AWS_SECRET_ACCESS_KEY="test",
    UPLOAD_BUCKET="test-bucket",
    EVENT_PREFIX="rehearsal",
    INVITE_TOKEN_HASH=hashlib.sha256(TOKEN.encode()).hexdigest(),
    UPLOAD_DEADLINE="2099-01-01T00:00:00Z",
    MAX_IMAGE_BYTES="25000000",
    MAX_VIDEO_BYTES="500000000",
    PRESIGN_TTL_SECONDS="900",
    MAX_BATCH_SIZE="5",
    MAX_CONCURRENT_UPLOADS="2",
)

with patch.dict(os.environ, ENV):
    from uploads.handler import handler


@patch.dict(os.environ, ENV)
class HandlerTests(unittest.TestCase):
    def test_invitation_verification(self):
        event = {"routeKey": "POST /invite/verify", "headers": {}}
        self.assertEqual(handler(event, None)["statusCode"], 401)
        event["headers"]["authorization"] = "Bearer " + TOKEN
        verified = handler(event, None)
        self.assertEqual(verified["statusCode"], 200)
        self.assertEqual(
            json.loads(verified["body"]),
            {"verified": True, "event": "rehearsal", "uploadDeadline": ENV["UPLOAD_DEADLINE"]},
        )
        for changes in ({"UPLOADS_ENABLED": "false"}, {"UPLOAD_DEADLINE": "2000-01-01T00:00:00Z"}):
            with patch.dict(os.environ, changes):
                self.assertEqual(handler(event, None)["statusCode"], 410)
        with patch.dict(os.environ, INVITE_TOKEN_HASH="0" * 64):
            self.assertEqual(handler(event, None)["statusCode"], 401)
            self.post([self.file()], 401)

    def file(self, **overrides):
        return dict(
            dict(
                filename="IMG.jpg",
                uploadId=str(uuid4()),
                contentType="image/jpeg",
                sizeBytes=100,
                checksumSha256="A" * 43 + "=",
            ),
            **overrides,
        )

    def post(self, files, status=200, sender=None):
        if sender is None:
            sender = {"senderName": "Eya"}
        event = {
            "routeKey": "POST /uploads",
            "headers": {"authorization": "Bearer " + TOKEN},
            "body": json.dumps({"files": files, **sender}),
        }
        result = handler(event, None)
        self.assertEqual(result["statusCode"], status)
        return json.loads(result["body"]).get("results")

    def test_signing_failure_logs_identifiers_without_guest_data(self):
        event = {
            "routeKey": "POST /uploads",
            "requestContext": {"requestId": "gateway", "http": {"sourceIp": "192.0.2.1"}},
            "headers": {"authorization": "Bearer " + TOKEN},
            "body": json.dumps({"senderName": "Guest", "message": "private", "files": [self.file()]}),
        }
        with (
            patch("uploads.handler.authorize_batch", side_effect=RuntimeError("private URL")),
            patch("builtins.print") as log,
        ):
            result = handler(event, SimpleNamespace(aws_request_id="lambda"))
        self.assertEqual(result["statusCode"], 500)
        log.assert_called_once()
        self.assertEqual(
            json.loads(log.call_args.args[0]),
            {
                "requestId": "gateway",
                "lambdaRequestId": "lambda",
                "failure": "RuntimeError",
            },
        )

    def test_testing_invite_is_optional_and_scoped(self):
        token = "b" * 43
        event = {"routeKey": "POST /invite/verify", "headers": {"authorization": "Bearer " + token}}
        self.assertEqual(handler(event, None)["statusCode"], 401)
        with patch.dict(os.environ, TEST_INVITE_HASH=hashlib.sha256(token.encode()).hexdigest()):
            self.assertEqual(handler(event, None)["statusCode"], 401)
            with patch.dict(os.environ, TEST_INVITE_EXPIRES="2000-01-01T00:00:00Z"):
                self.assertEqual(handler(event, None)["statusCode"], 401)
            with patch.dict(os.environ, TEST_INVITE_EXPIRES="2098-01-01T00:00:00Z"):
                result = json.loads(handler(event, None)["body"])
                self.assertEqual(result["event"], "testing")
                self.assertEqual(result["uploadDeadline"], "2098-01-01T00:00:00Z")
                event.update(
                    routeKey="POST /uploads",
                    body=json.dumps({"senderName": "Test", "prefix": "wedding", "files": [self.file()]}),
                )
                for album in ("rehearsal", "wedding"):
                    with patch.dict(os.environ, EVENT_PREFIX=album):
                        fields = json.loads(handler(event, None)["body"])["results"][0]["upload"]["fields"]
                        self.assertTrue(fields["key"].startswith("originals/testing/"))
                        ordinary = self.post(
                            [self.file()], sender={"senderName": "Guest", "prefix": "testing"}
                        )
                        self.assertTrue(
                            ordinary[0]["upload"]["fields"]["key"].startswith(f"originals/{album}/")
                        )
                with patch.dict(os.environ, UPLOADS_ENABLED="false"):
                    self.assertEqual(handler(event, None)["statusCode"], 410)

    def test_guest_validation(self):
        for sender in (
            {},
            {"senderName": None},
            {"senderName": "   "},
            {"senderName": "x" * 81},
            {"senderName": "a\nb"},
            {"senderName": "Eya", "message": "💛" * 201},
            {"senderName": "Eya", "message": 1},
            {"senderName": "Eya", "message": "\x00"},
        ):
            self.post([self.file()], 400, sender)
        for sender in ({"senderName": "Eya"}, {"senderName": "Eya", "message": "  "}):
            fields = self.post([self.file()], sender=sender)[0]["upload"]["fields"]
            self.assertNotIn("x-amz-meta-message", fields)

    def test_signed_guest_details(self):
        sender = {"senderName": "  آية ", "message": " Félicitations!\r\nمبروك 💛 "}
        files = [self.file(), self.file(filename="movie.mp4", contentType="video/mp4")]
        for result in self.post(files, sender=sender):
            fields = result["upload"]["fields"]
            conditions = json.loads(base64.b64decode(fields["policy"]))["conditions"]
            for key, value in (("sender-name", "آية"), ("message", "Félicitations!\nمبروك 💛")):
                field = "x-amz-meta-" + key
                self.assertEqual(base64.b64decode(fields[field]).decode(), value)
                self.assertIn({field: fields[field]}, conditions)

    def test_combined_metadata_limit(self):
        sender = {"senderName": "💛" * 80, "message": "💛" * 200}
        results = self.post([self.file(), self.file(filename="é" * 125 + ".jpg")], sender=sender)
        self.assertEqual(results[0]["status"], "authorized")
        self.assertEqual(results[1]["error"]["code"], "METADATA_TOO_LARGE")

    def test_access_and_deadline(self):
        event = {"routeKey": "POST /uploads", "body": "{", "headers": {}}
        self.assertEqual(handler(event, None)["statusCode"], 401)
        event["headers"]["authorization"] = "Bearer " + TOKEN
        self.assertEqual(handler(event, None)["statusCode"], 400)
        os.environ["UPLOAD_DEADLINE"] = "2000-01-01T00:00:00Z"
        self.post([self.file()], 410)
        self.assertFalse(json.loads(handler({"routeKey": "GET /config"}, None)["body"])["uploadsOpen"])

    def test_public_config(self):
        result = handler({"routeKey": "GET /config"}, None)
        self.assertEqual(result["headers"]["cache-control"], "no-store")
        settings = json.loads(result["body"])
        self.assertEqual(
            set(settings),
            {
                "maxImageBytes",
                "maxVideoBytes",
                "maxBatchSize",
                "maxConcurrentUploads",
                "uploadsOpen",
                "uploadDeadline",
                "acceptedContentTypes",
                "presignTtlSeconds",
                "serverTime",
                "status",
                "opensAt",
                "paused",
                "photosOnly",
                "countdown",
                "messages",
            },
        )
        self.assertTrue(settings["uploadsOpen"])
        self.assertEqual(settings["maxVideoBytes"], 500000000)
        self.assertNotIn(ENV["INVITE_TOKEN_HASH"], result["body"])

    def test_bounds(self):
        self.post([], 400)
        self.post([self.file() for _ in range(6)], 400)
        self.post([self.file(filename="é" * 65536)], 413)
        for count in (1, 5, 20):
            os.environ["MAX_BATCH_SIZE"] = str(count)
            files = [self.file(filename="é" * 125 + ".jpg") for _ in range(count)]
            self.assertEqual([r["status"] for r in self.post(files)], ["authorized"] * count)
            self.post(files + [self.file()], 400)

    def test_partial_and_duplicate(self):
        valid = self.file()
        results = self.post([None, valid, self.file(sizeBytes=25000001), valid, self.file()])
        self.assertEqual([r["index"] for r in results], list(range(5)))
        self.assertEqual(
            [r.get("error", {}).get("code") for r in results],
            ["INVALID_FILE", None, "FILE_TOO_LARGE", "DUPLICATE_ID", None],
        )
        for index in (0, 2, 3):
            self.assertNotIn("upload", results[index])

    def test_switch_and_deadline(self):
        for enabled in ("true", "false"):
            for expired in (True, False):
                deadline = "2000-01-01T00:00:00Z" if expired else ENV["UPLOAD_DEADLINE"]
                with patch.dict(os.environ, UPLOADS_ENABLED=enabled, UPLOAD_DEADLINE=deadline):
                    expected = enabled == "true" and not expired
                    public = json.loads(handler({"routeKey": "GET /config"}, None)["body"])
                    self.assertEqual(public["uploadsOpen"], expected)
                    self.assertNotIn("uploadsEnabled", public)
                    self.post([self.file()], 200 if expected else 410)

    def test_ttl_and_switch_validation(self):
        from uploads.config import load_config

        os.environ.pop("PRESIGN_TTL_SECONDS", None)
        os.environ.pop("UPLOADS_ENABLED", None)
        self.assertTrue(load_config().uploads_open)
        self.assertEqual(load_config().ttl, 900)
        for ttl in ("59", "3601", "60.5", "abc"):
            with patch.dict(os.environ, PRESIGN_TTL_SECONDS=ttl), self.assertRaises(ValueError):
                load_config()
        for ttl in ("60", "900", "3600"):
            with patch.dict(os.environ, PRESIGN_TTL_SECONDS=ttl):
                self.assertEqual(load_config().ttl, int(ttl))
        with patch.dict(os.environ, UPLOADS_ENABLED="yes"), self.assertRaises(ValueError):
            load_config()

    def test_config_ranges(self):
        from uploads.config import load_config

        for key, high in (
            ("MAX_BATCH_SIZE", 20),
            ("MAX_CONCURRENT_UPLOADS", 4),
            ("MAX_IMAGE_BYTES", 100_000_000),
            ("MAX_VIDEO_BYTES", 1_000_000_000),
        ):
            for value in ("0", "2.5", str(high + 1)):
                with patch.dict(os.environ, {key: value}), self.assertRaises(ValueError):
                    load_config()
            for valid in (1, high):
                with patch.dict(os.environ, {key: str(valid)}):
                    load_config()
