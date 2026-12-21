import base64
import json
import unittest
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import boto3
from botocore.config import Config
from uploads.signing import sign_upload
from uploads.validation import Upload


class SigningTests(unittest.TestCase):
    def test_signed_constraints_and_retry(self):
        client = boto3.client(
            "s3",
            region_name="eu-west-3",
            aws_access_key_id="test",
            aws_secret_access_key="test",
            config=Config(signature_version="s3v4"),
        )
        deadline = datetime.now(timezone.utc) + timedelta(seconds=60)
        upload = Upload(str(uuid4()), "été.jpg", "image/jpeg", 125, "A" * 43 + "=")

        def sign():
            return sign_upload(client, upload, "test-bucket", "rehearsal", deadline, 600, "Eya", "Cheers!")

        form = sign()
        fields = form["fields"]
        self.assertEqual(sign()["fields"]["key"], fields["key"])
        self.assertRegex(fields["key"], r"^originals/rehearsal/[a-f0-9]{64}\.jpg$")
        conditions = json.loads(base64.b64decode(fields["policy"]))["conditions"]
        self.assertIn(["content-length-range", 125, 125], conditions)
        self.assertEqual(fields["x-amz-checksum-algorithm"], "SHA256")
        self.assertEqual(fields["x-amz-checksum-sha256"], upload.checksum)
        self.assertIn({"x-amz-checksum-algorithm": "SHA256"}, conditions)
        self.assertIn({"x-amz-checksum-sha256": upload.checksum}, conditions)
        from dataclasses import replace

        other = sign_upload(
            client,
            replace(upload, checksum="B" * 42 + "A="),
            "test-bucket",
            "rehearsal",
            deadline,
            600,
            "Eya",
            "Cheers!",
        )
        self.assertNotEqual(other["fields"]["key"], fields["key"])
        self.assertIn({"key": fields["key"]}, conditions)
        self.assertIn({"Content-Type": "image/jpeg"}, conditions)
        self.assertIn({"x-amz-meta-original-filename": "%C3%A9t%C3%A9.jpg"}, conditions)
        self.assertLessEqual(datetime.fromisoformat(form["expiresAt"].replace("Z", "+00:00")), deadline)
