# Guest upload contract

```mermaid
flowchart LR
    TF[Terraform] -->|Initial event settings| DB[DynamoDB]
    Admin[Organizer dashboard] -->|Save revision| DB
    DB --> Config[Lambda config.py]
    Config --> API[API Gateway and signer]
    QR[QR invitation] --> Web[Amplify guest site]
    Web -->|GET /config| API
    Web -->|POST /uploads with metadata| API
    API -->|Signed forms| Web
    Web -->|Original bytes| S3[Private S3]
```

## Public GET /config

The guest app reads this uncached response on load, every 30 seconds while visible and idle, and before sharing.
Only the fields below are public. The deadline and availability are illustrative.

```json
{
  "status": "open", "serverTime": "2026-12-21T12:00:00Z",
  "opensAt": null, "paused": false, "photosOnly": false, "countdown": true,
  "messages": {
    "welcome": "Share your memories.",
    "scheduled": "Our album opens soon.",
    "paused": "Back shortly.",
    "thanks": "Thank you for sharing.",
    "closed": "Sharing has ended."
  },
  "maxImageBytes": 25000000, "maxVideoBytes": 500000000,
  "maxBatchSize": 5, "maxConcurrentUploads": 2,
  "presignTtlSeconds": 900, "uploadsOpen": true,
  "uploadDeadline": "2027-01-01T00:00:00Z",
  "acceptedContentTypes": ["image/jpeg","image/png","image/webp","image/heic","image/heif","video/mp4","video/quicktime"]
}
```

Terraform and Lambda enforce whole-byte limits. `max_image_bytes` accepts
1,000,000–100,000,000 bytes (default 25 MB) and `max_video_bytes` accepts
1,000,000–1,000,000,000 bytes (default 500 MB). MB uses decimal units.
Terraform seeds each event once. Organizer changes to the schedule, messages and limits
are stored in DynamoDB. The browser uses the active limits from GET /config.
Photos-only mode removes video types from the accepted list. The public messages are
organizer-written prompts. Guest notes remain private to the organizers.

Other Terraform settings are max_batch_size (1–20), max_concurrent_uploads (1–4), presign_ttl_seconds
(integer 60–3600, default 900), uploads_enabled (boolean, default true) and upload_deadline (UTC). The initial deadline can be changed in the dashboard.
Status is one of `scheduled`, `open`, `paused` or `closed`. The API sets `uploadsOpen`
only when enabled, unpaused, at or after the opening time (if set) and strictly before the deadline. A form may have under 60 seconds remaining near closure. Temporary signing credentials can expire
earlier. Closing stops new authorizations. Existing signed forms can remain
usable until their original expiration.

## POST /invite/verify

On scan and page refresh, send the URL fragment token as a bearer credential
to this route with an empty body. A successful response includes verified=true,
event and uploadDeadline. Store the token in sessionStorage only after success.
Enable selection only after verification and an open GET /config response.
On 401 clear the invitation. A 410 indicates closure. Retry temporary failures
without discarding selected files. Each POST /uploads repeats authentication.
Previously issued forms can still work until expiry.

## POST /uploads

Send JSON with `Authorization: Bearer <invitation>`. The old single-object
request is replaced by a files array. Use 1 to maxBatchSize entries and at
most 64 KiB of UTF-8 metadata. Generate one canonical UUID v4 per selection.
Use standard padded base64 of the raw SHA-256 digest. An empty MIME type
falls back to the filename extension. Type checks are metadata-only.

```json
{"senderName":"Eya","message":"Félicitations!","files":[
  {"uploadId":"d43e83cb-0afa-4c16-83d0-503809bb8ca1","filename":"photo.jpg","contentType":"image/jpeg","sizeBytes":4853200,"checksumSha256":"<base64 digest>"},
  {"uploadId":"96472f79-1909-42a0-8597-a321bf784631","filename":"large.mov","contentType":"video/quicktime","sizeBytes":550000000,"checksumSha256":"<base64 digest>"}
]}
```

Include the same guest details in every request for a selection, including retries.
The required `senderName` accepts 1–80 Unicode code points after trimming.
The optional `message` accepts up to 200, including line breaks. Invalid details
return HTTP 400 with `INVALID_SENDER` or `INVALID_MESSAGE`.
Each signed form includes `x-amz-meta-sender-name` and, for nonblank notes,
`x-amz-meta-message` as Base64 of UTF-8 text. Together with the encoded filename
and metadata keys these must fit 2048 bytes or the file gets `METADATA_TOO_LARGE`.
Names are self-reported. Anyone with access to the original S3 object or a valid
download link can also read its metadata.

HTTP 200 returns one result per input in order. Sample fields are abbreviated.

```json
{"results":[
  {"index":0,"uploadId":"d43e83cb-0afa-4c16-83d0-503809bb8ca1","status":"authorized","upload":{"url":"https://example.invalid","fields":{"key":"..."},"expiresAt":"2027-01-01T00:00:00Z"}},
  {"index":1,"uploadId":"96472f79-1909-42a0-8597-a321bf784631","status":"rejected","error":{"code":"FILE_TOO_LARGE","message":"Maximum file size is 500 MB."}}
]}
```

Invalid entries can have a null uploadId. Rejections include INVALID_FILE,
DUPLICATE_ID, UNSUPPORTED_TYPE and FILE_TOO_LARGE. Request errors use
`{"error":{"code":"...","message":"..."}}`. Expect 400 for structure, 413 for
metadata size, 401 for invitation failure and 410 for closure. Back off on
429 and 5xx. API Gateway errors may have a different body.

```mermaid
sequenceDiagram
    participant Q as Rolling queue
    participant A as Signer
    participant S as S3
    Q->>Q: Stream SHA-256 in workers
    Q->>A: Bounded batch of ready files
    A-->>Q: Individual authorizations or errors
    loop As slots become free
        Q->>S: One presigned POST per file (multipart/form-data)
        S-->>Q: Success or failure
        opt Expired form
            Q->>A: Renew with same UUID and checksum
        end
    end
```

Append all signed fields unchanged then the original file last. Never send
the invitation to S3. The object key binds event, UUID, digest and extension.
Same-content retries reuse the key. Forms are reusable before expiry. Limits
apply per request and browser queue, with no cumulative guest quota.
Failed transfers restart from byte zero. Retry transient errors twice, then
offer manual retry. Only S3 success counts as uploaded.

## Security limits

- A shared invitation is a bearer credential. Anyone who copies the link or
  QR can request forms. There is no guest identity, per-person revocation or
  cumulative file or byte quota. Session storage is readable by same-origin
  scripts. Keep QR images, links and authorization headers out of logs.
- CORS limits cross-origin browser access. It does not authenticate clients
  or stop direct HTTP calls. Keep exact production origins. API throttles
  limit request rates, not total S3 consumption.
- The signer grants only PutObject under originals/<event>/. The POST policy
  binds the key, MIME type, original filename, exact byte count and both
  [SHA-256 fields](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/RESTObjectPOST.html).
  A checksum verifies bytes, not safety or actual file type. Treat files as
  untrusted. Replaying the same signed form before expiry can create another
  billed S3 version. No automatic pruning is configured. Monitor object and
  version counts and bytes during collection.
- Rolling transfers release a slot on retry. API throttles use Retry-After
  when available and exponential backoff with jitter. Expired or forbidden
  forms trigger bounded reauthorization. Two automatic retries are allowed per
  operation. Hash workers read 1 MiB slices. Browser memory also includes
  previews, network buffers and concurrent workers. Each presigned POST sends
  the signed fields and one original file in a single `multipart/form-data`
  request. S3 Multipart Upload is a separate API. Transfers here cannot
  resume. Retrying an interrupted video sends it again from byte zero.

## Emergency suspension

1. Use the active event inputs. Set uploads_enabled to false and review an
   API-only plan. After authorized apply, GET /config must report uploadsOpen
   false and a valid authenticated POST must return 410. Check that the
   deployed function supports this switch first. Older deployments require
   the direct S3 block below. Closing the website or rotating the invitation
   does not revoke issued forms.
2. To stop previously issued forms, set `emergency_upload_block = true` in
   `infra/terraform/storage/terraform.tfvars` (default false). Keep this input
   active on every machine running storage plans during the incident.
   Run `terraform -chdir=infra/terraform/storage plan`. The extra deny blocks
   `s3:PutObject` for everyone under `originals/*`, including organizer restores
   and both events. TLS protection stays in place. Reads and stored files
   are unaffected. This switch alone does not change GET /config.
3. Review the storage plan for the intended policy change only. After approval
   apply and verify a previously issued test form fails with AccessDenied.
   Allow for propagation and check for requests already in progress. An
   unexpected success creates a test version. Never delete existing media.
4. Keep the deny until all old forms expire after the last possible issuance
   (use the longest previously active TTL, including legacy settings). Check
   versions and costs, rotate compromised invitations and redistribute links
   if necessary. Set `emergency_upload_block = false`, review removal of only
   the emergency deny and obtain approval before applying. Reopen the API
   separately and verify a fresh form.

## Original media backup and restore

Recommended schedule: test backup and restore during rehearsal. Take a
baseline before opening, copy new versions hourly during the wedding and
daily while late uploads remain open. Make a final verified copy after
closure, outstanding form expiry and completion of in-flight transfers.
Keep two encrypted copies in separate locations, one offline. Check a
sample restore every three months while retaining the archive.

With organizer credentials, verify the bucket and event prefix before copying.
Use a new directory on an encrypted, private volume. Never use a synchronization
delete flag. For example, from the project root for the wedding event:

```sh
umask 077
bucket=$(terraform -chdir=infra/terraform/storage output -raw uploads_bucket_name)
aws s3api list-object-versions --bucket "${bucket:?}" --prefix originals/wedding/ --output json > "${BACKUP_DIR:?}/versions.json"
aws s3 sync "s3://${bucket:?}/originals/wedding/" "${BACKUP_DIR:?}/current/" --checksum-mode ENABLED
```

Sync copies only current objects. Export previous or hidden versions separately
with `aws s3api get-object --bucket "$bucket" --key "$key" --version-id "$version" --checksum-mode ENABLED "$destination"`.
Use unique local destinations per key and version, including older null versions.
Keep the version manifest and delete markers for reference. Preserve original
filename metadata separately with head-object. Compare counts, lengths and
local SHA-256 against stored checksums where available. Keep a protected
checksum manifest and verify a sample on another device. Repeat after closing
and keep an independent encrypted copy offline. To recover, download the
selected version to a separate directory, verify its hash, then use organizer
credentials and explicit authorization to restore as a new version. Preserve
all intervening versions and existing metadata.

## Authorized rehearsal checklist

Use a separate rehearsal invite and prefix. Record existing object keys,
sizes and checksums before and after infrastructure updates. Reject any plan
replacing storage. Confirm unchanged existing objects, private access, CORS,
signature expiry, altered-field rejection and renewal with the rehearsal test.
On physical iPhone Safari and Android Chrome, scan, refresh, select mixed
HEIC/JPEG/MOV/MP4, try a 500 MB video, background the tab and interrupt the
network. Verify progress, retries and downloaded checksums. Change API limits
and verify GET /config and the page update without a new Amplify job.
Simulated queues cover 5, 20, 50 and 100 guests. Live load requires separate
approval, a traffic budget and monitoring of latency, errors and throttles.


Run the [live rehearsal command](DEPLOYMENT.md#verify-the-rehearsal) only after authorization. It checks
same-length byte tampering, a changed matching digest, duplicate IDs when batch
size permits, expiration and renewal. Confirm the test key is in rehearsal.
Keep enough deadline remaining for a full TTL and retries.

- IAM: inspect inline, attached and bucket policies. Use IAM simulation for
  the actual signer ARN, not organizer credentials. Require PutObject only
  on the active prefix. Expect denial of ListBucket on the bucket and GetObject,
  GetObjectVersion, DeleteObject, DeleteObjectVersion and writes to the other
  prefix on object ARNs. Never test deletion on real media.
- Throttling: only during an approved isolated rehearsal with a traffic budget.
  Check the deployed stage limits first. Use a single capped burst of at most
  25 GET /config requests against the current 10/s, burst 20 stage. Record
  latency, status and Retry-After when exposed. Stop on 5xx or user impact.
  Verify recovery after cooldown. If no 429 occurs record inconclusive, do not
  escalate. Use mocked 429s for deterministic queue checks.
- Physical phones: record OS, browser, network and peak memory where available.
  Test a real near-limit video, over-limit rejection, HEIC, concurrency and
  session refresh. Check for tab eviction and compare downloaded original
  checksums. Emulated browsers and synthetic files do not establish device safety.
