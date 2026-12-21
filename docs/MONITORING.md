# Wedding album monitoring and audit logs

Use the **wedding-album** dashboard in CloudWatch for operational health in Paris
(`eu-west-3`). For an individual missing photo, check the private gallery first.
A successful API response means the signer processed a request. Individual files
can still be rejected or fail to reach S3.

## First rollout

Run the following from the repository root with the deployment profile and the
existing [Terraform backends](DEPLOYMENT.md#one-time-setup). This rollout requires
no hosting changes. Keep plans, state and recipient addresses private.

### 1. Verify the account and check existing coverage

```sh
umask 077
export AWS_REGION=eu-west-3
aws sts get-caller-identity
aws cloudtrail describe-trails --include-shadow-trails --query 'trailList[].[TrailARN,HomeRegion,S3BucketName]'
aws cloudwatch list-dashboards --dashboard-name-prefix wedding-album
aws cloudwatch describe-alarms --alarm-name-prefix wedding-album-
aws logs describe-log-groups --log-group-name-prefix /aws/apigateway/wedding-uploads
aws sns list-topics --query 'Topics[?contains(TopicArn, `wedding-album-alerts`)]'
bucket=$(terraform -chdir=infra/terraform/storage output -raw uploads_bucket_name)
aws s3api list-bucket-metrics-configurations --bucket "${bucket:?}"
```

For each existing trail, inspect its selectors in its home region with
`aws cloudtrail get-event-selectors --trail-name TRAIL_ARN --region HOME_REGION`.
Check organization trails as well. Resolve duplicate S3 coverage or conflicting
names before applying. Verify permissions to manage the audit bucket and trail,
S3 metrics, alarms, dashboard, SNS, log groups and
[HTTP API access log delivery](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-logging.html).

### 2. Configure email and check both Terraform roots

Add the real recipient list to the existing ignored
`infra/terraform/api/terraform.tfvars`. Keep the current invitation hash, event and deadline.
Preserve list order to avoid replacing subscriptions unnecessarily.

```hcl
alert_emails = ["organizer@example.com"]
```

The default is an empty list. Alarms still run but nobody receives email.
Terraform marks recipients sensitive, but they remain in private state and plans.

```sh
for root in storage api; do
  terraform -chdir="infra/terraform/$root" validate || break
  terraform -chdir="infra/terraform/$root" test || break
done
```

Stop if either check fails. The Terraform tests use mocked providers and remote
state fixtures. They do not establish live delivery.

### 3. Deploy storage first

```sh
terraform -chdir=infra/terraform/storage plan -out=monitoring.tfplan
```

Expect a new audit bucket and its protections, a regional trail and one request
metrics filter on the uploads bucket. Stop on any replacement, deletion, unexpected
change to media protections or empty state. Review the plan before applying it.

```sh
terraform -chdir=infra/terraform/storage apply monitoring.tfplan
terraform -chdir=infra/terraform/storage output -raw originals_metrics_id
```

The API reads the new `album-originals` filter ID from storage state.

### 4. Deploy the API and confirm email subscriptions

```sh
terraform -chdir=infra/terraform/api plan -out=monitoring.tfplan
```

For an active rehearsal, verify the saved plan against the existing invitation
before applying. Skip this rehearsal-only check when wedding is active.

```sh
python3 infra/terraform/api/check_invitation.py infra/terraform/api/monitoring.tfplan
```

Expect in-place stage logging and Lambda code updates, a log group, metric filter,
dashboard, ten alarms, SNS topic, policy and configured subscriptions. Check that
Cognito, QR settings, access permissions and API routes remain intact. Apply only the reviewed plan.

```sh
terraform -chdir=infra/terraform/api apply monitoring.tfplan
terraform -chdir=infra/terraform/api output -raw dashboard_url
terraform -chdir=infra/terraform/api output log_group_names
topic=$(terraform -chdir=infra/terraform/api output -raw alerts_topic_arn)
aws sns list-subscriptions-by-topic --topic-arn "${topic:?}" --query 'Subscriptions[].[Protocol,SubscriptionArn]'
```

Each recipient must [confirm their subscription](https://docs.aws.amazon.com/sns/latest/dg/sns-create-subscribe-endpoint-to-topic.html)
from their inbox. Recheck for pending subscriptions. The topic accepts publishing
from the ten named CloudWatch alarms only. Direct SNS publishing is denied.

## Verify before the wedding

1. Open the dashboard URL. The five rows show the API, guest signer, admin
   Lambda, S3 originals and settings table over three hours in five-minute periods.
2. During an authorized rehearsal, upload a disposable image through the guest
   page. Check that it appears in the organizer gallery, then inspect the gateway
   log for `POST /uploads` and check S3 activity. Keep the real QR and tokens private.
3. Check trail health, delivery and selectors with the commands below. Confirm
   a **successful** event for that object's key under `originals/rehearsal/`.
   The app uses presigned POST forms. Investigate selector coverage before relying
   on it if an upload is missing. No deletion test is required.
4. Test email during a quiet rehearsal window only. The optional command below
   changes an alarm state and sends real notifications. Check that the alarm
   starts in OK, tell recipients, and wait for normal evaluation to restore OK.
   Confirm both emails. Never force OK over a real incident.

```sh
trail=$(terraform -chdir=infra/terraform/storage output -raw album_trail_arn)
audit=$(terraform -chdir=infra/terraform/storage output -raw audit_bucket_name)
account=$(aws sts get-caller-identity --query Account --output text)
aws cloudtrail get-trail-status --name "${trail:?}" --query '[IsLogging,LatestDeliveryTime,LatestDeliveryError,LatestDigestDeliveryError]'
aws cloudtrail get-event-selectors --trail-name "${trail:?}"
prefix="AWSLogs/${account:?}/CloudTrail/eu-west-3/$(date -u +%Y/%m/%d)/"
aws s3api list-objects-v2 --bucket "${audit:?}" --prefix "$prefix" --query 'Contents[].Key'
```

Use the UTC date of the upload. Delivery is asynchronous. To inspect a selected
gzip file privately, set `key` to one of the listed keys and run the following
with `jq` installed. This prints time, operation, object key and any error code.

```sh
aws s3 cp "s3://${audit:?}/${key:?}" - | gzip -dc |
  jq -r '.Records[] | [.eventTime,.eventName,.requestParameters.key,.errorCode] | @tsv'
```

For the optional email test, check the current alarm state first.

```sh
aws cloudwatch describe-alarms --alarm-names wedding-album-api-errors --query 'MetricAlarms[].StateValue'
```

```sh
aws cloudwatch set-alarm-state --alarm-name wedding-album-api-errors --state-value ALARM --state-reason "Scheduled rehearsal email test"
```

## Alert response

Each alarm uses the sum over one five-minute period. Missing data is treated as
non-breaching. ALARM and OK transitions notify confirmed subscribers. Quiet
graphs can also mean missing telemetry. Check log timestamps and trail delivery.

| Signal | Threshold | First check |
| --- | ---: | --- |
| HTTP API 5xx | 3 | Find the failing route and request ID, then check Lambda logs |
| HTTP 429 | 10 | Check route traffic and gateway limits. Other 4xx responses do not count |
| Lambda errors, per function | 2 | Inspect runtime exceptions and timeouts |
| Lambda throttles, per function | 1 | Check concurrency and invocation bursts |
| S3 5xx | 2 | Check storage service errors and transfer retries |
| S3 4xx | 10 | Check expired signatures, rejected forms, permissions and organizer reads |
| DynamoDB read or write throttles, separately | 1 | Check the settings table and request bursts |

Handled Lambda failures can produce API 5xx without Lambda runtime errors.
S3 errors include organizer requests under `originals/`. Network failures before a
request reaches AWS may be invisible. POST counts and bytes are [best-effort metrics](https://docs.aws.amazon.com/AmazonS3/latest/userguide/metrics-dimensions.html),
not unique photo counts.

## CloudWatch Logs Insights

Select `/aws/apigateway/wedding-uploads` to find errors and throttles.

```text
fields @timestamp, route, status, requestId, lambdaRequestId, responseLatency
| filter status = "429" or status like /^5/
| sort @timestamp desc
| limit 50
```

Select the gateway group and both Lambda groups, `/aws/lambda/wedding-upload-signer`
and `/aws/lambda/wedding-album-admin`. Replace the example ID with a gateway request ID.

```text
fields @timestamp, @log, route, status, action, event, failure, lambdaRequestId
| filter requestId = "REPLACE_WITH_REQUEST_ID"
| sort @timestamp asc
```

For successful organizer settings edits, select the admin group.

```text
fields @timestamp, organizer, action, event, requestId
| filter action = "POST /admin/settings"
| sort @timestamp desc
| limit 50
```

## Privacy, retention and cost

- CloudWatch logs expire after 14 days. The admin audit records the organizer's
  Cognito subject. Keep request bodies, signed URLs, tokens and guest details out
  of troubleshooting messages.
- CloudTrail selects S3 object data events for `PutObject`, `CompleteMultipartUpload`,
  `DeleteObject` and `DeleteObjects` under the rehearsal and wedding originals prefixes.
  It excludes gallery reads and creates no management event archive. The default
  [90-day management history](https://aws.amazon.com/cloudtrail/faqs/) is separate.
- The private AES256-encrypted audit bucket stores logs and validation digests.
  Records can include IP addresses and request metadata. Limit read access to
  authorized operators. A presigned request identifies the signing principal,
  not the person holding the phone. Neither application Lambda role gets audit access.
- Current files expire after 90 days. Noncurrent versions expire one day after
  becoming noncurrent, and expired delete markers are cleaned up. Cleanup is
  asynchronous. Versioning and digest validation do not enforce immutable retention.
- [CloudTrail pricing](https://aws.amazon.com/cloudtrail/pricing/) lists $0.10 per
  100,000 S3 data events delivered to S3, plus storage and requests. Bulk deletes
  can produce multiple events. [S3 request metrics](https://aws.amazon.com/s3/faqs/)
  incur custom metric charges. Budget for the HTTP 429 custom metric, ten alarms,
  dashboard, log ingestion, storage, queries and [SNS notifications](https://aws.amazon.com/sns/pricing/).
  Check [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/) and current
  account allowances before applying. Monitoring continues after uploads close.
