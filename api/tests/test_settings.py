import hashlib
import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from admin.handler import handler as admin
from botocore.exceptions import ClientError
from test_admin import AUTH_ENV, ORGANIZERS, context
from test_handler import ENV
from uploads.handler import handler as guest
from uploads.settings import DEFAULTS, instant, status

TOKEN = "z" * 43


@patch.dict(
    os.environ,
    {**ENV, **AUTH_ENV},
    INVITE_TOKEN_HASH=hashlib.sha256(TOKEN.encode()).hexdigest(),
    SETTINGS_TABLE="settings",
)
class SettingsTests(unittest.TestCase):
    def setUp(self):
        db = patch("uploads.settings.database")
        self.db = db.start().return_value
        self.addCleanup(db.stop)
        self.controls = dict(DEFAULTS, uploadDeadline="2099-01-01T00:00:00Z")
        self.record = {"settings": {"S": json.dumps(self.controls)}, "revision": {"N": "0"}}
        self.db.get_item.side_effect = lambda **kwargs: {"Item": self.record}
        self.db.put_item.side_effect = self.write

    def write(self, **params):
        self.assertEqual(params["ConditionExpression"], "#version = :expected")
        self.assertEqual(params["ExpressionAttributeValues"][":expected"], self.record["revision"])
        self.record = params["Item"]

    def call(self, values=None, key=ORGANIZERS[0], revision=0, event="rehearsal", code=200):
        route = "GET" if values is None else "POST"
        result = admin(
            {
                "routeKey": route + " /admin/settings",
                "requestContext": context(key),
                "body": json.dumps(dict(values=values, event=event, revision=revision)),
            },
            None,
        )
        self.assertEqual(result["statusCode"], code)
        return json.loads(result["body"])

    def upload(self, mime="image/jpeg", size=100, code=200):
        item = dict(
            uploadId=str(uuid4()),
            filename="file",
            contentType=mime,
            sizeBytes=size,
            checksumSha256="A" * 43 + "=",
        )
        result = guest(
            {
                "routeKey": "POST /uploads",
                "headers": {"authorization": "Bearer " + TOKEN},
                "body": json.dumps({"files": [item], "senderName": "Guest"}),
            },
            None,
        )
        self.assertEqual(result["statusCode"], code)
        return json.loads(result["body"])

    def test_all_admins_and_stale_writes(self):
        self.call(self.controls, key=TOKEN, code=401)
        self.call(self.controls, event="wedding", code=400)
        self.db.put_item.assert_not_called()
        for revision, key in enumerate(ORGANIZERS):
            updated = self.call(self.controls, key=key, revision=revision)
            self.assertEqual(updated["revision"], revision + 1)
            self.assertEqual(self.call()["updatedBy"], key)
        self.call(self.controls, code=409)
        self.db.put_item.side_effect = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem"
        )
        self.call(self.controls, revision=3, code=409)

    def test_boundaries(self):
        values = dict(self.controls, opensAt="2098-01-01T00:00:00Z")
        self.assertEqual(status(values, instant("2097-12-31T23:59:59Z")), "scheduled")
        self.assertEqual(status(values, instant(values["opensAt"])), "open")
        self.assertEqual(status(values, instant(values["uploadDeadline"])), "closed")
        self.call(values)
        self.upload(code=410)
        self.call(dict(self.controls, paused=True), revision=1)
        self.upload(code=410)
        self.call(self.controls, revision=2)
        self.assertEqual(self.upload()["results"][0]["status"], "authorized")

    def test_options(self):
        self.call(
            dict(
                self.controls,
                messages=dict(DEFAULTS["messages"], welcome="أهلاً 💛"),
                maxImageBytes=1000000,
                photosOnly=True,
            )
        )
        config = json.loads(guest({"routeKey": "GET /config"}, None)["body"])
        self.assertEqual(config["messages"]["welcome"], "أهلاً 💛")
        self.assertNotIn("video/mp4", config["acceptedContentTypes"])
        self.assertEqual(self.upload("video/mp4")["results"][0]["error"]["code"], "PHOTOS_ONLY")
        self.assertEqual(self.upload(size=1000001)["results"][0]["error"]["code"], "FILE_TOO_LARGE")

    def test_bad_input_and_outage(self):
        for invalid in (
            dict(opensAt=self.controls["uploadDeadline"]),
            dict(uploadDeadline="2020-01-01T00:00:00Z"),
            dict(maxVideoBytes=1000000001),
            dict(paused=1),
            dict(messages={}),
            dict(countdown="yes"),
        ):
            self.call(dict(self.controls, **invalid), code=400)
        self.db.get_item.side_effect = RuntimeError()
        self.upload(code=503)
        self.call(code=503)
