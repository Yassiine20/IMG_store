import unittest
from uuid import uuid4

from uploads.validation import RequestError, parse_upload


class ValidationTests(unittest.TestCase):
    def setUp(self):
        self.data = dict(
            uploadId=str(uuid4()),
            filename="café.HEIC",
            contentType="",
            sizeBytes=1,
            checksumSha256="A" * 43 + "=",
        )

    def parse(self, **changes):
        return parse_upload({**self.data, **changes}, 25_000_000, 500_000_000)

    def test_phone_types_and_limits(self):
        self.assertEqual(self.parse().mime, "image/heic")
        for mime, limit in [("image/jpeg", 25_000_000), ("video/quicktime", 500_000_000)]:
            self.assertEqual(self.parse(contentType=mime, sizeBytes=limit).size, limit)
            with self.assertRaises(RequestError) as error:
                self.parse(contentType=mime, sizeBytes=limit + 1)
            self.assertEqual(error.exception.status, 413)

    def test_malformed_files(self):
        for changes in (
            dict(checksumSha256="bad"),
            dict(sizeBytes=True),
            dict(sizeBytes=0),
            dict(filename="../a.jpg"),
            dict(uploadId="bad"),
            dict(contentType="text/html"),
            dict(filename="unknown"),
        ):
            with self.subTest(changes=changes), self.assertRaises(RequestError):
                self.parse(**changes)
