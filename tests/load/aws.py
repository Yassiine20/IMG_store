"""Explicit read-only preflight and storage verification on the existing album."""

import base64
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

import boto3
from botocore.exceptions import ClientError


def require(ok):
    if not ok:
        raise SystemExit("Rehearsal identity, configuration or destination mismatch")


def preflight(target, token):
    session = boto3.Session(region_name="eu-west-3")
    account = target["account"]
    bucket = f"wedding-qr-album-test-{account}-uploads"
    require(target["bucket"] == bucket and target["table"] == "wedding-album-settings")
    require(session.client("sts").get_caller_identity()["Account"] == account)
    api = session.client("apigatewayv2")
    api_id = target["api"]
    require(api.get_api(ApiId=api_id)["Name"] == "wedding-uploads")
    stage = api.get_stage(ApiId=api_id, StageName="$default")
    limits = stage["DefaultRouteSettings"]
    require(limits["ThrottlingRateLimit"] == 10 and limits["ThrottlingBurstLimit"] == 20)
    fn = session.client("lambda").get_function_configuration(FunctionName="wedding-upload-signer")
    env = fn["Environment"]["Variables"]
    require(env["EVENT_PREFIX"] in ("rehearsal", "wedding"))
    require(env["SETTINGS_TABLE"] == target["table"] and env["UPLOAD_BUCKET"] == bucket)
    if token is not None:
        require(env.get("TEST_INVITE_HASH") == hashlib.sha256(token.encode()).hexdigest())
        require(env["TEST_INVITE_HASH"] != env["INVITE_TOKEN_HASH"])
    routes = {r["RouteKey"]: r["Target"] for r in api.get_routes(ApiId=api_id)["Items"]}
    targets = {routes[r] for r in ("GET /config", "POST /invite/verify", "POST /uploads")}
    require(len(targets) == 1)
    integration = api.get_integration(ApiId=api_id, IntegrationId=targets.pop().split("/")[-1])
    require(
        integration["IntegrationUri"]
        in (
            fn["FunctionArn"],
            f"arn:aws:apigateway:eu-west-3:lambda:path/2015-03-31/functions/{fn['FunctionArn']}/invocations",
        )
    )
    require(
        session.client("dynamodb").describe_table(TableName=target["table"])["Table"]["TableStatus"]
        == "ACTIVE"
    )
    s3 = session.client("s3")
    require(s3.get_bucket_versioning(Bucket=bucket, ExpectedBucketOwner=account).get("Status") == "Enabled")
    require(s3.get_bucket_location(Bucket=bucket)["LocationConstraint"] == "eu-west-3")
    return session


def verify(s3, bucket, guests):
    versions = Counter()
    for page in s3.get_paginator("list_object_versions").paginate(Bucket=bucket, Prefix="originals/testing/"):
        versions.update(item["Key"] for item in page.get("Versions", []))
    results = {}
    for guest in guests:
        for item in guest["files"]:
            key = item["key"]
            require(key.startswith("originals/testing/"))
            try:
                obj = s3.head_object(Bucket=bucket, Key=key, ChecksumMode="ENABLED")
            except ClientError as error:
                if error.response["Error"]["Code"] not in ("404", "NoSuchKey"):
                    raise
                results[item["id"]] = "missing"
                continue
            meta = obj["Metadata"]
            valid = (
                obj["ContentLength"] == item["file"]["size"]
                and obj.get("ChecksumSHA256") == item["checksum"]
                and meta.get("original-filename") == item["file"]["name"]
                and all(
                    meta.get(k, "") == base64.b64encode(guest[v].encode()).decode()
                    for k, v in [("sender-name", "senderName"), ("message", "message")]
                )
            )
            results[item["id"]] = "mismatch" if not valid else "ok" if versions[key] == 1 else "repeated"
    return results


def collect(session, path, target):
    """Join client evidence to independent server data once metrics have arrived."""
    import math
    from datetime import datetime, timezone

    events = [json.loads(s) for s in (path / "events.jsonl").read_text().splitlines()]
    start = next(e["time"] for e in events if e["event"] == "begin")
    end = next(e["time"] for e in events if e["event"] == "finish")
    metrics = {}

    def query(namespace, dimensions, names):
        for metric, stat in names.items():
            metrics[metric] = dict(
                Metric=dict(
                    Namespace="AWS/" + namespace,
                    MetricName=metric,
                    Dimensions=[dict(Name=k, Value=v) for k, v in dimensions.items()],
                ),
                Period=60,
                Stat=stat,
            )

    query(
        "Lambda",
        {"FunctionName": "wedding-upload-signer"},
        {
            "Invocations": "Sum",
            "Errors": "Sum",
            "Throttles": "Sum",
            "ConcurrentExecutions": "Maximum",
            "Duration": "p95",
        },
    )
    query(
        "DynamoDB",
        {"TableName": target["table"]},
        {
            "ConsumedReadCapacityUnits": "Sum",
            "ConsumedWriteCapacityUnits": "Sum",
            "ReadThrottleEvents": "Sum",
            "WriteThrottleEvents": "Sum",
        },
    )
    query(
        "S3",
        {"BucketName": target["bucket"], "FilterId": "album-originals"},
        {
            "PostRequests": "Sum",
            "4xxErrors": "Sum",
            "5xxErrors": "Sum",
            "BytesUploaded": "Sum",
        },
    )
    results = session.client("cloudwatch").get_metric_data(
        MetricDataQueries=[
            dict(Id="m" + str(i), MetricStat=v, Label=k) for i, (k, v) in enumerate(metrics.items())
        ],
        StartTime=datetime.fromtimestamp(start // 60000 * 60, timezone.utc),
        EndTime=datetime.fromtimestamp(math.ceil(end / 60000) * 60, timezone.utc),
    )
    data = {
        list(metrics)[int(row["Id"][1:])]: row["Values"]
        for row in results["MetricDataResults"]
        if row["StatusCode"] == "Complete"
    }
    logs = session.client("logs").get_paginator("filter_log_events")

    def messages(group):
        for page in logs.paginate(logGroupName=group, startTime=start - 2000, endTime=end + 3000):
            for entry in page["events"]:
                yield entry["message"]

    expected = {e["requestId"] for e in events if e["event"] == "api" and "id" in e and e.get("requestId")}
    gateway = [
        row
        for row in map(json.loads, messages("/aws/apigateway/wedding-uploads"))
        if row.get("requestId") in expected
    ]
    (path / "gateway.json").write_text(json.dumps(gateway))
    ids = {row.get("lambdaRequestId") for row in gateway}
    reports = [
        s.strip()
        for s in messages("/aws/lambda/wedding-upload-signer")
        if s.startswith("REPORT RequestId:") and s.split()[2] in ids
    ]
    (path / "lambda-reports.json").write_text(json.dumps(reports))
    score(path, events, data)


def metric_evidence(data, periods):
    required = ("Invocations", "Duration", "ConsumedReadCapacityUnits", "Errors", "Throttles")
    missing = [key for key in required if not data.get(key)]
    sparse = []
    # Count an empty event series as "nothing reported" only when the matching
    # capacity series covers the whole window and the table demonstrably served reads.
    for operation in ("Read", "Write"):
        key = operation + "ThrottleEvents"
        if key not in data:
            missing.append(key)
        elif not data[key]:
            sparse.append(key)
            capacity = data.get("Consumed" + operation + "CapacityUnits", [])
            if len(capacity) != periods or not sum(data.get("ConsumedReadCapacityUnits", [])):
                missing.append(key)
    return missing, sparse


def score(path, events, data):
    """Score only stored evidence. Incomplete CloudWatch queries have no entry in data."""
    import math

    summary = json.loads((path / "summary.json").read_text())
    gateway = json.loads((path / "gateway.json").read_text())
    reports = json.loads((path / "lambda-reports.json").read_text())
    expected = {e["requestId"] for e in events if e["event"] == "api" and "id" in e and e.get("requestId")}
    seen = {e["requestId"] for e in gateway}
    start = next(e["time"] for e in events if e["event"] == "begin")
    end = next(e["time"] for e in events if e["event"] == "finish")
    periods = math.ceil(end / 60000) - start // 60000
    missing, sparse = metric_evidence(data, periods)
    if (
        not expected
        or expected - seen
        or len(expected) != sum(r["calls"] for r in summary["routes"].values())
    ):
        missing.append("API log correlation")
    ids = {row.get("lambdaRequestId") for row in gateway}
    if not reports or ids - {line.split()[2] for line in reports}:
        missing.append("Lambda REPORT")
    failed = any(
        sum(data.get(k, []))
        for k in (
            "Errors",
            "Throttles",
            "ReadThrottleEvents",
            "WriteThrottleEvents",
            "5xxErrors",
        )
    )
    status = summary["status"]
    if status == "candidate":
        status = "fail" if failed else "inconclusive" if missing else "pass"
    result = dict(
        status=status,
        missing=missing,
        noDatapoints=sparse,
        metrics=data,
        matched=len(expected & seen),
        reports=len(reports),
    )
    (path / "cloud.json").write_text(json.dumps(result))
    print(status, "Missing evidence", missing, "No event datapoints", sparse)


if __name__ == "__main__":
    path = Path(sys.argv[1])
    if sys.argv[2:] == ["rescore"]:
        events = [json.loads(line) for line in (path / "events.jsonl").read_text().splitlines()]
        score(path, events, json.loads((path / "cloud.json").read_text())["metrics"])
        sys.exit()
    target = json.loads((path / "target.json").read_text())
    session = preflight(
        target, None if sys.argv[2:] == ["collect"] else (path.parent / "invite.token").read_text().strip()
    )
    if sys.argv[2:] == ["collect"]:
        collect(session, path, target)
        sys.exit()
    s3 = session.client("s3")
    if len(sys.argv) > 2:
        manifest = json.loads((path / "manifest.json").read_text())
        (path / "storage.json").write_text(json.dumps(verify(s3, target["bucket"], manifest)))
