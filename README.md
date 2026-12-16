# Wedding album page

Guests scan a shared invitation, review originals and upload photos and videos directly to private S3. React and TypeScript run on Amplify.

Terraform infrastructure lives under `infra/terraform`. AWS resources are deployed to the Paris region, `eu-west-3`.

## Run

Requires Node.js 22.16 or newer and npm to run the website. Terraform and AWS CLI are only needed for infrastructure work.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Run `npm run build` to check the production build. Set `VITE_API_BASE_URL` to a local mock API for development. Missing configuration disables sharing. Production CORS is restricted to the hosted origin.

## Files

- `web/src/App.tsx` — page layout and local file selection
- `web/src/style.css` — typography, colours and responsive layout
- `web/src/main.tsx` — React entry point
- `web/index.html` — HTML document
- `web/vite.config.ts` — development server configuration

Google Fonts supplies DM Sans and Instrument Serif, with local fallback fonts.

## Infrastructure in Paris

One site deploys from `Yassiine20/IMG_store` on `main`. Run the commands below
from the repository root with Terraform 1.10 or later (below 2.0) and AWS CLI v2
on your PATH. Use the same AWS account and profile for both tools.

| Terraform directory | Owns | State |
| --- | --- | --- |
| `bootstrap` | Encrypted, versioned state bucket and separate GitHub and rehearsal secret containers | Local, keep a private backup |
| `storage` | Versioned private uploads bucket, ownership, encryption, public access block and HTTPS policy | S3 key `wedding-qr-album/test/terraform.tfstate` |
| `hosting` | Amplify app via CloudFormation, production branch and first release | S3 key `wedding-qr-album/hosting/terraform.tfstate` |
| `api` | Upload signer, HTTP routes and upload CORS | S3 key `wedding-qr-album/api/terraform.tfstate` |

The legacy `test` key, bucket name and tag preserve existing uploads in this
single environment. Only run website teardown in `hosting`. Discard any old
saved plans from `environments/test` and stop using that directory.

## One-time setup

Sign in and verify the account. Reuse the original bootstrap working directory
and state if the bucket already exists. For a new installation, copy
`infra/terraform/bootstrap/terraform.tfvars.example` to `terraform.tfvars`
in the same directory and choose a globally unique bucket name.

```sh
aws login --region eu-west-3
aws sts get-caller-identity
terraform -chdir=infra/terraform/bootstrap init
terraform -chdir=infra/terraform/bootstrap plan
terraform -chdir=infra/terraform/bootstrap apply
```

Initialize the three S3 backends below. Restore the original local bootstrap
state on a new machine first. Each root keeps its existing state key. Use
`-reconfigure` for the native S3 locking change **only after confirming the same
bucket, region, workspace and keys**. Never accept an unexpected empty state.
Keep each root's dependency lockfile. All use AWS ~> 6.75.0, with archive ~> 2.7 in API.

```sh
state_bucket=$(terraform -chdir=infra/terraform/bootstrap output -raw state_bucket_name)
for root in storage hosting api; do
  terraform -chdir="infra/terraform/$root" init -reconfigure -lockfile=readonly -backend-config="bucket=$state_bucket" || break
done
```

The operator needs bucket listing and state read/write, plus GetObject,
PutObject and DeleteObject on **each exact state key with .tflock appended**.
See [S3 locking permissions](https://developer.hashicorp.com/terraform/language/backend/s3).
The guest signer receives none of these rights. Never bypass locking for
deployments. Investigate stale locks with the holder before force-unlocking.
Terraform lifecycle guards protect both buckets and the secret while their
declarations remain present. They cannot prevent console deletion or removal
of their resource blocks. Both buckets keep force_destroy disabled.

## Existing site deployment order

These are operator instructions after authorization. Generating plans, merging
to main, applying Terraform and running live tests are separate actions.

1. Check the account, back up state and media, verify the current frontend
   origin, and pause concurrent changes. Keep the existing Amplify app and main
   branch. Do not destroy or recreate either during the QR collection period.
2. Plan storage with locking. With versioning and the account ID output
   already present, expect no changes during normal operation.
   Stop on any bucket replacement, deletion, weakened
   protection or unexpected drift. After approved apply verify versioning,
   encryption, public access block, ownership and TLS policy. [Wait 15 minutes
   after first enabling versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/manage-versioning-examples.html)
   before writes. No old versions expire automatically. Existing objects remain.
3. Prepare a rehearsal as described below. Plan API again after storage.
   Confirm only rehearsal paths and the intended deadline. After authorization,
   apply the batch API before the new frontend. Single-file clients are
   incompatible. Verify GET /config, OPTIONS and invalid invitation rejection.
4. Review hosting discovery. If the endpoint is already configured and
   unchanged, skip the hosting apply. Otherwise, after the API works, review
   the in-place branch change and replacement of the release marker before
   applying. This starts a build of the current GitHub main, **not local files**.
   Wait for that job before separately authorizing the merge of the compatible
   frontend. If it is already on main, only the endpoint rebuild is needed.
5. Verify the same frontend_origin and successful build commit. Run the
   authorized rehearsal checklist in [UPLOADS.md](UPLOADS.md). Settings-only
   changes should produce no hosting changes or new release. On trouble suspend
   issuance, retain the URL and roll back compatible API and frontend revisions
   together. Never roll back by deleting a bucket or restoring stale state.
6. Only after rehearsal, prepare a distinct wedding invitation, future UTC
   deadline and wedding prefix in a private input file. Re-plan IAM and Lambda
   together. Verify the deployed invitation on two phones before printing.
   Keep the exact app, branch, invitation and open deadline through collection.
   Extending the deadline with the same token preserves printed links. Rotating
   the token or replacing hosting invalidates them.

## Configure or rotate the GitHub token

1. Install the [Paris Amplify GitHub App](https://github.com/apps/aws-amplify-eu-west-3)
   for `Yassiine20/IMG_store` only. Keep it installed between rebuilds.
2. Follow [AWS's programmatic setup guide](https://docs.aws.amazon.com/amplify/hosting/userguide/setting-up-GitHub-access.html)
   to create an expiring GitHub classic personal access token (PAT) with `admin:repo_hook`.
3. In [Secrets Manager in Paris](https://eu-west-3.console.aws.amazon.com/secretsmanager/listsecrets?region=eu-west-3),
   open `wedding-qr-album/amplify/github`. Choose **Set secret value** for the
   empty container. For rotation, choose **Retrieve secret value → Edit**.
4. Select **Plaintext**, paste only the raw token without quotes, JSON or a
   trailing newline, and save. For rotation, revoke the superseded token in GitHub.

Terraform looks up only the secret ARN. CloudFormation resolves the current
secret version when it creates or updates the app. Grant the deployment identity
`secretsmanager:GetSecretValue` on this secret. Keep the PAT out of Git,
Terraform inputs, plans, CLI arguments and build variables. Rotation alone
does not trigger a build. Renew the PAT before it expires for future rebuilds.

## Deploy or rebuild

```sh
terraform -chdir=infra/terraform/hosting plan
terraform -chdir=infra/terraform/hosting apply
terraform -chdir=infra/terraform/hosting output -raw frontend_origin
```

Creating the branch starts an asynchronous release of `main` via AWS CLI.
Amplify reads [amplify.yml](amplify.yml) from GitHub and publishes `web/dist`.
Later pushes to `main` deploy automatically. Check the latest job before
sharing the URL. Wait for `SUCCEED` and open the site on a phone.

```sh
app_id=$(terraform -chdir=infra/terraform/hosting output -raw hosting_app_id)
aws amplify list-jobs --region eu-west-3 --app-id "$app_id" --branch-name main --max-results 1 --query 'jobSummaries[0].status'
```

If the build fails, fix the error and push to `main`. To retry the same release,
run `aws amplify start-job --region eu-west-3 --app-id "$app_id" --branch-name main --job-type RELEASE`.

## Optional teardown after collection and verified backups only

For a temporary suspension use the runbook in UPLOADS.md. For full teardown, remove the API first and run the hosting destroy only once.

```sh
terraform -chdir=infra/terraform/hosting plan -destroy
terraform -chdir=infra/terraform/hosting destroy
```

Review the plan for only the hosting stack, branch and initial release marker.
Uploads, bucket protections, state and the secret persist and can incur charges.
Run the hosting apply again to rebuild with a valid PAT and AWS session.
The new app gets a new URL. Regenerate the QR code before printing.

## Upload API

The independent `api` Terraform root owns API Gateway, the Python 3.13 signer,
its role and log group, and the uploads bucket's CORS rule. Storage owns the
bucket and its privacy controls. The API reads the state bucket from the local bootstrap state. Keep its backup private. When the older storage output lacks uploads_account_id the API checks exact
bucket ownership using a region and prefix filtered S3 list. This requires
s3:ListAllMyBuckets for the operator until the storage output is available.
The API remote-state data sources read `wedding-qr-album/hosting/terraform.tfstate`
and `wedding-qr-album/test/terraform.tfstate` from the encrypted state bucket.
Apply hosting and storage before applying the API. Destroy the API before
destroying hosting, because the API needs the hosting outputs during planning.

Use Python 3.13 for the rehearsal environment (setup below). The local preparation
command generates a seven-day rehearsal invitation in a **new** private folder.
It refuses to overwrite an existing folder. Skip preparation if already generated.
Use a new directory for a later rehearsal and change both paths consistently.

```sh
.wedding/venv/bin/python api/tests/rehearsal.py prepare .wedding/hardening
```

Keep invite.token private. Generated rehearsal.tfvars belongs to its original
invitation. For an existing family QR, use the active Terraform inputs in
infra/terraform/api/terraform.tfvars. An older rehearsal.tfvars passed on the
command line overrides those values and can invalidate the printed QR.
Keep inputs and invitation backups private and outside Git.

For the fixed family QR, first review and apply bootstrap after authorization.
The API root needs the new rehearsal_secret_arn output. Confirm the correct AWS
account and Paris region. Initialize only the new empty rehearsal secret with
the matching file. This separate authorized write keeps the value out of state.
Skip this step if already initialized. Never overwrite a shared invitation by
rerunning initialization.

```sh
secret_arn=$(terraform -chdir=infra/terraform/bootstrap output -raw rehearsal_secret_arn)
aws secretsmanager put-secret-value --region eu-west-3 --secret-id "${secret_arn:?}" --secret-string file://.wedding/hardening/invite.token --query VersionId
```

For the first Cognito release, follow the [two-stage organizer migration](ADMIN.md)
before running a full API plan. This lets the first organizer complete MFA enrollment
before the existing access key is retired.

Review and deploy the API before publishing the frontend. The frontend needs
POST /invite/verify to enable selection. Preserve the Amplify app and main branch.

```sh
umask 077
terraform -chdir=infra/terraform/api validate
terraform -chdir=infra/terraform/api plan -out=review.tfplan
python3 infra/terraform/api/check_invitation.py infra/terraform/api/review.tfplan
```

The check reads the current rehearsal secret in memory and compares its digest
with both planned functions. For a hash-only repair, add `--repair-only` to
reject unrelated resource changes. Review the saved plan before applying it.
This check is for rehearsal only. Keep plan files private.

After creating or replacing the API, plan and apply hosting again to connect
the new endpoint. Hosting discovers tagged HTTP APIs in the configured region.
Zero matches disables sharing, one sets VITE_API_BASE_URL, multiple block the plan.
A changed endpoint or branch ID triggers a release. Pushes to main retain native CD.
For settings-only changes, apply just the API. Refreshing the page or starting a
new batch of selections fetches current limits without an Amplify build.

Open /admin → Invitation on the deployed site. Save the verified rehearsal PNG
or SVG. Use Copy link for relatives opening it on the same phone.
Anyone with this link can upload until the deadline. The browser clears the
fragment and keeps the invitation in sessionStorage for tab refreshes. If storage
is unavailable, rescan after refreshing. Reselect local files after a refresh.
Never log tokens, signed forms or QR links. Regenerate the QR after URL or token changes.

See [API contract and architecture](UPLOADS.md) and [organizer sign-in and staged Cognito migration](ADMIN.md).

### Verify the rehearsal

```sh
python3 -m venv .wedding/venv
.wedding/venv/bin/python -m pip install boto3 requests pillow imageio-ffmpeg
PYTHONPATH=api .wedding/venv/bin/python -m unittest discover -s api/tests -v
```

Run `npm test` for simulated queues and `npm run build` for type checking.
For loopback browser tests run `npx playwright install webkit chromium`
and `node web/tests/mobile.mjs`. Use `terraform -chdir=infra/terraform/hosting test`
to exercise discovery with mocked providers.

After separate approval for AWS testing, run the following with the rehearsal invitation and organizer
AWS credentials. It uploads two generated files under `originals/rehearsal/`,
checks CORS and negative cases, and compares the downloaded SHA-256 checksums.
The test waits for the first policy to expire (default 15 minutes). Use a shorter rehearsal TTL for a faster check. The two objects remain in the rehearsal folder.

```sh
.wedding/venv/bin/python api/tests/rehearsal.py live .wedding/hardening
```

### Permanent teardown after collection

Set event_file to the active private input file relative to the API root. Remove the API before destroying hosting. The API teardown removes the CORS
rule and the signer's log group. Stored originals and the bucket remain. After
rebuilding hosting, apply the API again; it reads the new hosting URL
automatically. Its endpoint can change.

```sh
terraform -chdir=infra/terraform/api plan -destroy -var-file="$event_file"
terraform -chdir=infra/terraform/api destroy -var-file="$event_file"
```

## Encrypted state backup and recovery

Take an encrypted snapshot before and after each infrastructure change,
including state migrations. Verify a sample restore during rehearsal and
every three months thereafter. Follow the separate [media backup schedule](UPLOADS.md#original-media-backup-and-restore)
for guest originals. For outstanding signed forms, use the storage
[`emergency_upload_block` procedure](UPLOADS.md#emergency-suspension).

- Use a private working directory, `umask 077`, encrypted local storage and
  an independent encrypted offline volume. Restrict bootstrap terraform.tfstate
  and terraform.tfstate.backup to mode 600, rechecking after Terraform writes.
  Store recovery keys separately. Keep raw invitations separate from state.
- Before deployment or recovery, stop writers, confirm the AWS account and
  workspace, copy both bootstrap files, and export each remote state directly
  to a different file on the mounted encrypted volume. For example, with
  BACKUP_DIR set to a new private directory on that volume, run
  `terraform -chdir=infra/terraform/storage state pull > "${BACKUP_DIR:?}/storage.tfstate"`.
  Repeat for hosting and api. Never print state to shared logs. Verify nonempty
  JSON, lineage, serial, hashes and a test restore on an isolated offline copy.
  Record corresponding S3 version IDs. Eject the volume. Local .backup files
  and S3 version history alone do not constitute an independent backup.
- For recovery, stop all deployments, preserve the damaged snapshot and
  compare account, state key, lineage and serial with the known-good backup.
  Restore local bootstrap files with owner-only permissions. For a remote key,
  recover the reviewed S3 version by copying it to the same key as a new
  version under exclusive maintenance, keeping intervening versions. Never
  restore .tflock objects. If relying on an offline export, investigate serial
  or lineage conflicts before using Terraform state recovery. Never force a push
  to bypass those checks. Review refresh-only and normal plans before resuming.
  State restoration does not restore deleted infrastructure or media.
