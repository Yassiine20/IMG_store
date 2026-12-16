"""Read-only preflight for a saved rehearsal API plan. Never print the secret or plan JSON."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

ADMIN = "aws_lambda_function.admin"
SIGNER = "aws_lambda_function.signer"


def check(plan, digest, repair_only):
    targets = {ADMIN, SIGNER}
    resources = {r["address"]: r["change"] for r in plan["resource_changes"]}
    if repair_only:
        changes = {r["address"] for r in plan["resource_changes"]
                   if r["mode"] == "managed" and r["change"]["actions"] != ["no-op"]}
        if changes != targets:
            raise ValueError("Expected exactly two Lambda updates. Review the plan.")
    for address in targets:
        change = resources[address]
        after = change["after"]
        env = after["environment"][0]["variables"]
        if env["EVENT_PREFIX"] != "rehearsal" or env["INVITE_TOKEN_HASH"] != digest:
            raise ValueError("The plan does not match the current rehearsal QR.")
        if repair_only:
            before = change["before"]
            previous = before["environment"][0]["variables"]
            expected = dict(previous, INVITE_TOKEN_HASH=digest)
            if (change["actions"] != ["update"] or env != expected or env == previous
                    or after != dict(before, environment=[{"variables": expected}])
                    or any(change.get("after_unknown", {}).get(key) is True for key in after)):
                raise ValueError("Unexpected Lambda changes. Review the plan.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("--repair-only", action="store_true")
    args = parser.parse_args()
    plan = json.loads(subprocess.check_output(
        ["terraform", "show", "-json", str(args.plan.resolve())], cwd=Path(__file__).resolve().parent))
    admin = next(r["change"] for r in plan["resource_changes"] if r["address"] == ADMIN)
    secret = admin["after"]["environment"][0]["variables"]["REHEARSAL_SECRET_ARN"]
    if not re.fullmatch(r"arn:aws:secretsmanager:eu-west-3:\d{12}:secret:[\w/+=.@-]+", secret):
        raise ValueError("Unexpected rehearsal secret ARN.")
    token = json.loads(subprocess.check_output([
        "aws", "secretsmanager", "get-secret-value", "--region", "eu-west-3",
        "--secret-id", secret, "--version-stage", "AWSCURRENT", "--query", "SecretString",
        "--output", "json", "--no-cli-pager"])).strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise ValueError("Invalid rehearsal invitation format.")
    check(plan, hashlib.sha256(token.encode()).hexdigest(), args.repair_only)
    print("Both planned functions match the stored rehearsal QR. No AWS changes made.")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, IndexError, TypeError, AttributeError, StopIteration, subprocess.CalledProcessError):
        raise SystemExit("Could not verify the rehearsal plan. Do not apply.") from None
    except ValueError as error:
        raise SystemExit(str(error)) from None
