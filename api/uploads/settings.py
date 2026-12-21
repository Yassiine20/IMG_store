"""Shared event settings. Terraform seeds the record once, admins own subsequent revisions."""

import json
import os
import re
from datetime import datetime, timezone
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .validation import RequestError

MESSAGES = {
    "welcome": "Help us capture our special day.",
    "scheduled": "Our wedding album opens soon!",
    "paused": "We'll be back shortly.",
    "thanks": "Thank you for being part of our story.",
    "closed": "Our album is complete. Thank you for sharing your beautiful memories.",
}
DEFAULTS = dict(
    opensAt=None,
    paused=False,
    countdown=True,
    photosOnly=False,
    maxImageBytes=25000000,
    maxVideoBytes=500000000,
    messages=MESSAGES,
)


def now():
    return datetime.now(timezone.utc)


def utc(dt):
    return dt.isoformat().replace("+00:00", "Z")


def instant(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z", value
    ):
        raise ValueError()
    return datetime.fromisoformat(value[:-1] + "+00:00")


def validate(values):
    if not isinstance(values, dict) or set(values) != set(DEFAULTS) | {"uploadDeadline"}:
        raise ValueError()
    end = instant(values["uploadDeadline"])
    if values["opensAt"] is not None and instant(values["opensAt"]) >= end:
        raise ValueError()
    for key in ("paused", "photosOnly", "countdown"):
        if type(values[key]) is not bool:
            raise ValueError()
    for key, cap in (("maxImageBytes", 100000000), ("maxVideoBytes", 1000000000)):
        if type(values[key]) is not int or not 1000000 <= values[key] <= cap:
            raise ValueError()
    messages = values["messages"]
    if not isinstance(messages, dict) or messages.keys() != MESSAGES.keys():
        raise ValueError()
    for text in messages.values():
        if (
            not isinstance(text, str)
            or not text.strip()
            or len(text) > 300
            or re.search(r"[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]", text)
        ):
            raise ValueError()


def status(values, clock):
    if clock >= instant(values["uploadDeadline"]):
        return "closed"
    if values["paused"]:
        return "paused"
    if values["opensAt"] and clock < instant(values["opensAt"]):
        return "scheduled"
    return "open"


@lru_cache(maxsize=1)
def database():
    return boto3.client(
        "dynamodb",
        region_name=os.environ["AWS_REGION"],
        config=Config(connect_timeout=2, read_timeout=3, retries={"max_attempts": 1}),
    )


def read_settings():
    try:
        event = os.environ["EVENT_PREFIX"]
        item = database().get_item(
            TableName=os.environ["SETTINGS_TABLE"], Key={"album": {"S": event}}, ConsistentRead=True
        )["Item"]
        revision = int(item["revision"]["N"])
        values = json.loads(item["settings"]["S"])
        if revision == 0:
            values = {**DEFAULTS, **values}
        validate(values)
        clock = now()
        return dict(
            event=event,
            values=values,
            revision=revision,
            updatedBy=item.get("updatedBy", {}).get("S"),
            updatedAt=item.get("updatedAt", {}).get("S"),
            serverTime=utc(clock),
            status=status(values, clock),
        )
    except (BotoCoreError, ClientError, KeyError, TypeError, ValueError, RuntimeError, OverflowError) as exc:
        raise RequestError(503, "SETTINGS_UNAVAILABLE", "Settings are unavailable. Please retry.") from exc


def save_settings(raw, alias):
    if not isinstance(raw, str) or len(raw.encode()) > 24000:
        raise ValueError()
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("event") != os.environ["EVENT_PREFIX"]:
        raise ValueError()
    values, revision = data.get("values"), data.get("revision")
    validate(values)
    if type(revision) is not int or not 0 <= revision < 2**53:
        raise ValueError()
    current = read_settings()
    conflict = RequestError(409, "STALE_SETTINGS", "Settings changed. Reload before saving.")
    if current["revision"] != revision:
        raise conflict
    previous = current["values"]
    clock = now()
    if instant(values["uploadDeadline"]) <= clock and (
        values["uploadDeadline"] != previous["uploadDeadline"]
        or (previous["paused"] and not values["paused"])
    ):
        raise RequestError(400, "INVALID_DEADLINE", "Set a future deadline to reopen.")
    item = dict(
        album={"S": data["event"]},
        revision={"N": str(revision + 1)},
        settings={"S": json.dumps(values, ensure_ascii=False)},
        updatedBy={"S": alias},
        updatedAt={"S": utc(clock)},
    )
    try:
        database().put_item(
            TableName=os.environ["SETTINGS_TABLE"],
            Item=item,
            ConditionExpression="#version = :expected",
            ExpressionAttributeNames={"#version": "revision"},
            ExpressionAttributeValues={":expected": {"N": str(revision)}},
        )
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise conflict from error
        raise
    return dict(
        event=data["event"],
        values=values,
        revision=revision + 1,
        updatedBy=alias,
        updatedAt=utc(clock),
        serverTime=utc(clock),
        status=status(values, clock),
    )
