# Organizer dashboard

## Run on this Mac

From the repository root, use the existing Node 22.22 installation with its bundled npm QR encoder.

```sh
.wedding/node-v22.22.0-darwin-arm64/bin/node admin/server.mjs
```

Open [the local dashboard](http://127.0.0.1:4178). Paste the private key printed
in that terminal. Keep the key private. It changes on restart. Sessions last
30 minutes. Sign out when finished and stop the process with Ctrl+C.

1. Choose Rehearsal or Wedding. Both start closed and have independent files,
   invitation digests, activity history and settings.
2. Under Settings, choose a future deadline in your local timezone, enable uploads
   and save. Settings use decimal MB. To undo a change load an earlier revision,
   review the values and save. Refresh Originals to reload after a conflict.
3. Create an invitation. Save the SVG before leaving the tab. The server retains
   only the hash. Open the guest link in the same computer's browser and send
   sample files. Reopen the invitation after refreshing the guest page.
4. Refresh Originals for counts, file sizes and exact downloads. Treat files
   as untrusted. Keep private copies of anything important.

The local test guest page uses direct requests to the loopback server. It
honors collection status, deadline, size limits, batch size and concurrency.
Signature lifetime is validated and stored only. No signed forms are issued.
Local QR links point to this computer's loopback address and cannot be used
on guest phones. Never print them for the wedding.

The server stores SQLite metadata and originals in the ignored
`.wedding/organizer/` directory. Neither the guest production build nor
Terraform includes this app. Do not expose the server via a tunnel or LAN.
Node's SQLite API is experimental in this version. The encoder depends on
the npm package layout in the bundled Node distribution.

Run the offline integration and mobile viewport tests with the local browsers.

```sh
PLAYWRIGHT_BROWSERS_PATH="$PWD/.wedding/browsers" .wedding/node-v22.22.0-darwin-arm64/bin/node --test admin/test.mjs admin/browser.test.mjs
```

## Future production integration

No cloud services have been provisioned for this dashboard.

1. Define organizer access and audit requirements. Use managed sign-in with
   MFA and a dedicated authenticated API authorization boundary. Test that
   guest invitations cannot access any admin route.
2. Add read-only paginated media browsing scoped to the selected event,
   short-lived download links and object counts and byte totals. Start with
   S3 listing for the wedding scale. Keep the upload signer write-only.
3. Introduce a runtime settings source behind load_config(). Seed validated
   values from Terraform once, then move mutable settings to Parameter Store
   with one writer and explicit ownership. Keep the GET /config contract.
   Test concurrent edits, rollback and safe failure when settings are unavailable.
4. Add collection controls for open/closed, deadline, sizes, batch size and
   concurrency. Explain outstanding signed forms to organizers. Keep secret
   controls separate. Rotate invitations with a cryptographic generator,
   display the new QR privately and retain only the verification hash.
5. Rehearse access denial, token rotation, downloads, statistics, configuration
   changes and recovery against rehearsal media before wedding use.

## Current security boundary

Terraform currently supplies uploads_enabled, the UTC deadline, invitation
digest, batch and concurrency settings, file limits and a 60–3600 second
signing lifetime (default 900). The public response exposes only effective
uploadsOpen and existing public settings. Preserve this contract and the
existing QR URL when moving runtime control to the future dashboard.

Keep the [file size ceilings](UPLOADS.md#public-get-config) consistent with Lambda
and Terraform. The storage switch `emergency_upload_block` affects both events
and organizer writes. It operates independently of the public configuration.
A future pause must distinguish stopping new authorizations from blocking
outstanding signed writes. Require a separate explicit action for emergency
denial and document propagation and recovery. Warn before invalidating printed
invitations. Keep administrative read permissions separate from the guest
signer. No dashboard, identity provider or parameter store is deployed here.
