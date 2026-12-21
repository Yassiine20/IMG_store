import base64
import hashlib
import json
import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

from admin.handler import handler

ORGANIZERS = ["organizer-1", "organizer-2", "organizer-3"]
AUTH_ENV = dict(
    ORGANIZER_ISSUER="https://cognito-idp.eu-west-3.amazonaws.com/eu-west-3_fixture",
    ORGANIZER_CLIENT_ID="fixtureclient",
    ORGANIZER_SCOPE="album/admin",
    ORGANIZER_ORIGIN="https://wedding-album-00000000000000000000.auth.eu-west-3.amazoncognito.com",
)


def context(subject):
    if subject not in ORGANIZERS:
        return {}
    claims = dict(
        sub=subject,
        token_use="access",
        exp="4102444800",
        iss=AUTH_ENV["ORGANIZER_ISSUER"],
        client_id=AUTH_ENV["ORGANIZER_CLIENT_ID"],
    )
    return {"authorizer": {"jwt": {"claims": claims, "scopes": ["openid", "album/admin"]}}}


PHOTO = "e" * 64 + ".jpg"
VIDEO = "f" * 64 + ".mov"
PREFIX = "originals/wedding/"


@patch.dict(os.environ, AUTH_ENV, UPLOAD_BUCKET="fixture")
class AdminTests(unittest.TestCase):
    def setUp(self):
        mock = patch("admin.handler.storage")
        self.storage = mock.start()
        self.addCleanup(mock.stop)
        self.client = self.storage.return_value
        self.client.head_object.return_value = {
            "Metadata": {"original-filename": "First%20dance.jpg"},
            "ContentLength": 10,
            "LastModified": datetime.now(timezone.utc),
        }
        self.client.generate_presigned_url.return_value = "https://example.invalid"

    def call(self, route, key=ORGANIZERS[0], status=200, body=None, **query):
        result = handler(
            {
                "routeKey": route,
                "requestContext": context(key),
                "queryStringParameters": query,
                "body": json.dumps(body),
            },
            None,
        )
        self.assertEqual(result["statusCode"], status)
        self.assertIn("no-store", result["headers"]["cache-control"])
        return json.loads(result["body"])

    @patch.dict(
        os.environ,
        EVENT_PREFIX="rehearsal",
        REHEARSAL_SECRET_ARN="fixture",
        FRONTEND_ORIGIN="https://example.invalid",
        INVITE_TOKEN_HASH=hashlib.sha256(b"z" * 43).hexdigest(),
    )
    @patch("admin.invitation.boto3.client")
    def test_invitation(self, client):
        route = "GET /admin/invitation"
        token = "z" * 43
        self.call(route, token, 401)
        with patch.dict(os.environ, EVENT_PREFIX="wedding"):
            self.call(route, status=409)
        client.assert_not_called()
        secret = client.return_value.get_secret_value
        secret.return_value = {"SecretString": "b" * 43}
        self.call(route, status=409)
        secret.return_value = {"SecretString": token + "\n"}
        for key in ORGANIZERS:
            self.assertEqual(
                self.call(route, key),
                {"url": "https://example.invalid/#invite=" + token, "event": "rehearsal"},
            )
        secret.assert_called_with(SecretId="fixture", VersionStage="AWSCURRENT")
        self.storage.assert_not_called()

    def test_unknown_route_never_accesses_storage(self):
        self.call("GET /admin/unknown", status=404, event="wedding")
        self.storage.assert_not_called()

    def test_malformed_download(self):
        for body in (None, [], "x" * 513):
            self.call("POST /admin/media/download", status=400, body=body, event="wedding")
        self.client.head_object.assert_not_called()

    def test_organizer_audit_only_contains_identifiers_and_action(self):
        event = {
            "routeKey": "GET /admin/me",
            "requestContext": {**context(ORGANIZERS[0]), "requestId": "gateway"},
            "headers": {"authorization": "Bearer private-token"},
            "queryStringParameters": {"url": "private-url"},
            "body": "private message",
        }
        with patch("builtins.print") as log:
            result = handler(event, SimpleNamespace(aws_request_id="lambda"))
        self.assertEqual(result["statusCode"], 200)
        log.assert_called_once()
        self.assertEqual(
            json.loads(log.call_args.args[0]),
            {
                "requestId": "gateway",
                "lambdaRequestId": "lambda",
                "organizer": ORGANIZERS[0],
                "action": "GET /admin/me",
                "event": None,
            },
        )

    def test_admin_exception_does_not_log_exception_text(self):
        event = {
            "routeKey": "GET /admin/invitation",
            "requestContext": {**context(ORGANIZERS[0]), "requestId": "gateway"},
        }
        with (
            patch.dict(os.environ, EVENT_PREFIX="rehearsal"),
            patch("admin.handler.invitation", side_effect=RuntimeError("private invitation")),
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

    def test_authentication(self):
        for subject in ORGANIZERS:
            self.assertEqual(self.call("GET /admin/me", subject), {"alias": subject})
        for route in (
            "GET /admin/me",
            "GET /admin/stats",
            "GET /admin/media",
            "POST /admin/media/download",
            "GET /admin/invitation",
            "GET /admin/settings",
            "POST /admin/settings",
        ):
            result = handler({"routeKey": route, "headers": {"authorization": "Bearer " + "a" * 43}}, None)
            self.assertEqual(result["statusCode"], 401)
        for override in (
            dict(token_use="id"),
            dict(client_id="other"),
            dict(iss="other"),
            dict(exp="1"),
            dict(exp="bad"),
            dict(sub=""),
            dict(sub=None),
        ):
            ctx = context(ORGANIZERS[0])
            ctx["authorizer"]["jwt"]["claims"].update(override)
            result = handler({"routeKey": "GET /admin/me", "requestContext": ctx}, None)
            self.assertEqual(result["statusCode"], 401)
        for scopes in ([], ["openid"], "album/admin", None):
            ctx = context(ORGANIZERS[0])
            ctx["authorizer"]["jwt"]["scopes"] = scopes
            self.assertEqual(
                handler({"routeKey": "GET /admin/me", "requestContext": ctx}, None)["statusCode"], 401
            )
        self.storage.assert_not_called()

    def test_verified_scope_claim_and_numeric_expiry(self):
        ctx = context(ORGANIZERS[0])
        jwt = ctx["authorizer"]["jwt"]
        del jwt["scopes"]
        event = {"routeKey": "GET /admin/me", "requestContext": ctx}
        jwt["claims"].update(scope="openid album/admin email", exp="4.1024448E9")
        self.assertEqual(handler(event, None)["statusCode"], 200)
        jwt["scopes"] = None
        self.assertEqual(handler(event, None)["statusCode"], 200)
        for bad in ("NaN", "Infinity", "1.0e2"):
            jwt["claims"]["exp"] = bad
            self.assertEqual(handler(event, None)["statusCode"], 401)
        jwt["claims"]["exp"] = "4102444800"
        for bad in ("openid album/admin-extra", "openid", "", ["album/admin"]):
            jwt["claims"]["scope"] = bad
            self.assertEqual(handler(event, None)["statusCode"], 401)
        jwt["scopes"] = ["album/admin"]
        jwt["claims"]["scope"] = "openid"
        self.assertEqual(handler(event, None)["statusCode"], 401)

    def test_login_metadata_only(self):
        data = self.call("GET /auth/config", key=None)
        self.assertEqual(
            data,
            {
                "issuer": AUTH_ENV["ORGANIZER_ISSUER"],
                "clientId": "fixtureclient",
                "origin": AUTH_ENV["ORGANIZER_ORIGIN"],
                "scope": "album/admin",
            },
        )
        self.storage.assert_not_called()

    def test_scope_and_download(self):
        for name in ("../wedding/" + PHOTO, PREFIX + PHOTO, "test.html", None):
            self.call("POST /admin/media/download", event="rehearsal", body={"id": name}, status=400)
        self.call("GET /admin/media", event="other", status=400)
        self.client.head_object.assert_not_called()
        result = self.call("POST /admin/media/download", event="wedding", body={"id": PHOTO})
        self.assertEqual(result["name"], "First dance.jpg")
        args = self.client.generate_presigned_url.call_args.kwargs
        self.assertEqual(args["ExpiresIn"], 300)
        self.assertEqual(args["Params"]["Key"], PREFIX + PHOTO)
        self.assertIn("attachment", args["Params"]["ResponseContentDisposition"])

    def test_gallery_guest_details(self):
        metadata = self.client.head_object.return_value["Metadata"]
        self.client.list_objects_v2.return_value = {"Contents": [{"Key": PREFIX + PHOTO}]}

        def item():
            return self.call("GET /admin/media", event="wedding")["items"][0]

        self.assertIsNone(item()["senderName"])
        metadata["sender-name"] = base64.b64encode("آية".encode()).decode()
        metadata["message"] = base64.b64encode("Félicitations!\n💛".encode()).decode()
        result = item()
        self.assertEqual(result["senderName"], "آية")
        self.assertEqual(result["message"], "Félicitations!\n💛")
        for bad in ("???", "/w=="):
            metadata["message"] = bad
            self.assertIsNone(item()["message"])

    def test_stats_and_gallery(self):
        pages = [
            {"Contents": [{"Key": PREFIX + PHOTO, "Size": 10}], "NextContinuationToken": "second"},
            {"Contents": [{"Key": PREFIX + VIDEO, "Size": 20}]},
        ]
        stamp = datetime.now(timezone.utc)
        for page in pages:
            page["Contents"][0].update(LastModified=stamp, ETag="tag")
        self.client.get_paginator.return_value.paginate.return_value = pages
        self.assertEqual(
            self.call("GET /admin/stats", event="wedding"),
            {"image": 1, "video": 1, "bytes": 30, "latest": stamp.isoformat()},
        )
        self.client.head_object.return_value["Metadata"]["message"] = "SGk="
        self.client.list_objects_v2.return_value = pages[0]
        self.assertEqual(
            self.call("GET /admin/stats", event="wedding", count="notes"), {"notes": 1, "next": "second"}
        )
        self.client.list_objects_v2.side_effect = pages
        result = self.call("GET /admin/media", event="wedding", type="video")
        self.assertEqual([item["id"] for item in result["items"]], [VIDEO])
        self.client.list_objects_v2.assert_called_with(
            Bucket="fixture", Prefix=PREFIX, MaxKeys=24, ContinuationToken="second"
        )
        self.assertEqual(
            self.client.generate_presigned_url.call_args.kwargs["Params"]["ResponseContentDisposition"][:6],
            "inline",
        )
