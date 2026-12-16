# Organizer dashboard

The React app loads the read-only gallery at `/admin` on the existing Amplify
origin. The root URL remains the guest upload page. The dashboard uses the
same VITE_API_BASE_URL and a separate Python Lambda behind the HTTP API.
The standalone Node/SQLite experiment is retired and excluded from both
deployment packages. Its local data is independent of the S3 album.

## Private setup

Access defaults to disabled. Assign one independent 32-byte random key to
each of up to three trusted people. Generate each key in a private terminal
with logging disabled, save it immediately in that person's password manager
and share it only through a secure channel. Never use a human password or
reuse a guest invitation. This command displays the key and its digest once.

```sh
python3 -c 'import secrets, hashlib; key = secrets.token_urlsafe(32); print("Private key", key); print("Terraform digest", hashlib.sha256(key.encode()).hexdigest())'
```

Put only the 64-character lowercase hexadecimal digests in the ignored
`infra/terraform/api/terraform.tfvars` alongside existing guest inputs.
Replace the example placeholder before use.

```hcl
admin_key_hashes = {
  organizer_1 = "<digest>"
}
```

During an authorized release, retain the active guest variable file. Review
the API plan for admin-only resources and the shared stage's route throttles.
Verify no guest credential, deadline, media or hosting replacement. Publish the
frontend through the existing main branch after the API is ready. Test with
rehearsal files before downloading wedding originals.

To revoke access, remove that alias and deploy the reviewed API changes.
To rotate, replace only its digest. Setting the map to {} denies all organizers.
Digests are visible to infrastructure operators in state and Lambda configuration.
Keep the raw keys out of Terraform, logs, source control, URLs and Vite settings.

## Access and limits

All three users can read both collections. The event selector scopes requests.
The handler verifies the bearer key on every request, including the initial
identity check. No database, server session, MFA or account recovery exists.
The browser keeps the key in memory. Reload, logout or 30 minutes of inactivity
clears the UI session. Stolen keys remain usable until revoked. Logs contain
the alias, action and collection for successful requests.

| Route | Behavior |
| --- | --- |
| GET /admin/me | Verify key and return organizer alias |
| GET /admin/invitation | Retrieve the private rehearsal link after checking its digest |
| GET /admin/stats | Count photos and videos and sum current bytes across the selected prefix |
| GET /admin/media | Return up to 24 originals, preview URLs and an opaque next cursor |
| POST /admin/media/download | Accept a JSON object with the listed id and return a signed attachment URL |

Supply event=wedding or event=rehearsal on all media and stats requests.
Media accepts type=all, image or video and an optional cursor. Pages use
S3 key order. Sparse filters may return an empty page with a next cursor.
Statistics count recognized guest object names and sum current object sizes,
excluding older versions. Full scans are intended for wedding-scale albums.
For media the admin role can only list the two exact prefixes and read their objects.
It can also retrieve AWSCURRENT for the dedicated rehearsal secret. It cannot
read the GitHub PAT. All organizers can open Invitation to display or download
the fixed QR. The guest endpoint verifies the link again before display.
If verification fails, check the deployment, event, secret and digest together.
The gallery selector has no effect on the active invitation. Keep exports private.
There are no media edits, collection controls or invitation changes.

Preview and download URLs are bearer links valid for up to five minutes,
including after logout. Refresh to renew previews. HEIC/HEIF and unsupported
formats offer original downloads. The gallery shows each guest’s self-reported
name and optional note. Media responses include nullable `senderName` and
`message` fields. Older uploads show “Unknown sender”. Notes stay with the
originals and are readable through signed media links. Treat guest content as untrusted.

## Offline verification

Run Python discovery with PYTHONPATH=api, the normal npm test and build
commands, and `node web/tests/mobile.mjs` with Playwright browsers installed.
The browser suite uses loopback fixtures. The API Terraform root includes
mock-provider tests for access limits and permission scoping. None of these
tests establish live IAM enforcement or deployment health.
