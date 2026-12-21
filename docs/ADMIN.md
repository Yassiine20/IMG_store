# Organizer sign-in

Open `/admin` directly on the production Amplify origin. The guest page has no
admin link. Anyone who knows the address can see the sign-in button. Only invited
organizers can use the dashboard. Each organizer has full access to both galleries,
the rehearsal invitation and the active event's settings.

Use a separate account per organizer. The app redirects to Cognito managed login
for email, password and an authenticator code. On first use, choose a new password
and scan the MFA setup code with an authenticator app. This personal code is
different from the wedding QR. Never share it.

## Operator rollout for an existing rehearsal

Run commands yourself from the repository root with the original Terraform state,
the intended AWS account and an authenticated CLI session. Keep the old site on
the main branch until the cutover. Publishing the new frontend first will make
the old login unavailable. Keep saved plans private.

### 1. Create only the sign-in resources

Remove only the obsolete `admin_key_hashes` block from the private API tfvars.
Keep a private backup for rollback. Preserve all guest inputs, including the
current QR digest. Removing the block locally does not change the live Lambdas.
Do not apply an older saved plan.

```sh
umask 077
export AWS_REGION=eu-west-3
aws sts get-caller-identity
terraform -chdir=infra/terraform/api validate
terraform -chdir=infra/terraform/api test
terraform -chdir=infra/terraform/api plan \
  -target=aws_cognito_managed_login_branding.organizers \
  -target=aws_cognito_user_pool_domain.organizers \
  -out=organizer-setup.tfplan
```

This one-time targeted plan should create only the Cognito pool, resource server,
client, domain and branding. Check for unrelated changes before applying. The
old API and frontend must remain in place during enrollment.

```sh
terraform -chdir=infra/terraform/api apply organizer-setup.tfplan
```

### 2. Invite and verify the first organizer

Replace the example address with the organizer's actual email. The create command
sends a real email. Temporary passwords expire in seven days.

```sh
POOL=$(terraform -chdir=infra/terraform/api output -raw organizer_pool_id)
EMAIL='organizer@example.com'
aws cognito-idp admin-create-user --user-pool-id "$POOL" \
  --username "$EMAIL" --user-attributes "Name=email,Value=$EMAIL" \
  --desired-delivery-mediums EMAIL --query User.UserStatus
```

For the first enrollment only, generate the following one-time login URL. Open
it in a private browser window. The script discards the PKCE verifier so this
enrollment check cannot redeem the resulting authorization code for tokens.

```sh
python3 - <<'PY'
import base64, hashlib, secrets, subprocess
from urllib.parse import urlencode

def output(root, name):
    return subprocess.check_output(["terraform", "-chdir=infra/terraform/" + root,
                                    "output", "-raw", name], text=True).strip()

challenge = hashlib.sha256(secrets.token_urlsafe(48).encode()).digest()
params = dict(client_id=output("api", "organizer_client_id"), response_type="code",
              redirect_uri=output("hosting", "frontend_origin") + "/admin",
              scope="openid email album/admin", prompt="login", state=secrets.token_urlsafe(32),
              code_challenge_method="S256",
              code_challenge=base64.urlsafe_b64encode(challenge).decode().rstrip("="))
print(output("api", "organizer_login_origin") + "/oauth2/authorize?" + urlencode(params))
PY
```

Complete the temporary password change and authenticator setup. Expect the
original admin page on return. Close the private window without sharing the
callback URL. Verify the account and authenticator before proceeding.

```sh
aws cognito-idp admin-get-user --user-pool-id "$POOL" --username "$EMAIL" \
  --query '{Status:UserStatus,MFA:UserMFASettingList,Attributes:UserAttributes[?Name==`email_verified`]}'
```

Confirm `CONFIRMED` and `SOFTWARE_TOKEN_MFA`. Password recovery requires a
verified email. If email verification is missing, verify ownership independently
before marking the address verified in Cognito. See
[AWS password recovery](https://docs.aws.amazon.com/cognito/latest/developerguide/managing-users-passwords.html).
For subsequent invitations repeat the create command and direct the organizer
to the new dashboard.

### 3. Switch over the API and publish the site

```sh
terraform -chdir=infra/terraform/api plan -out=organizer-cutover.tfplan
python3 infra/terraform/api/check_invitation.py infra/terraform/api/organizer-cutover.tfplan
```

The invitation check is for rehearsal. Review the complete plan, including
the JWT authorizer, all seven admin routes, public login metadata route,
Lambda permissions and admin Lambda code and environment. Stop on unexpected
guest, QR, storage, settings or hosting changes. Do not use `--repair-only`
for this migration.

```sh
terraform -chdir=infra/terraform/api apply organizer-cutover.tfplan
```

Publish the reviewed frontend through the normal main branch release immediately
afterward. Only the admin dashboard has a transition window between releases.
No additional Amplify variables are required. Verify that an unauthenticated
request to `/admin/me` on the API returns 401. Test sign-in, gallery, Settings,
the existing rehearsal QR, downloads and sign-out, then scan the guest QR on
another device. Retire the old private keys. If the frontend release fails,
retry it with the new build and keep the protected API in place.

## Sessions and removing access

Refreshing `/admin` in the same tab briefly redirects through Cognito and returns
to the gallery. The browser keeps tokens in memory. Tab storage holds the
short-lived PKCE transaction and a hint containing the organizer's subject ID and
idle deadline. The hint permits one [silent sign-in attempt](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html)
with `prompt=none`. The dashboard opens only after the same account returns and
`/admin/me` accepts its fresh token. Opening a new tab requires interactive sign-in.

The [Cognito managed login cookie](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html)
lasts one hour. After it expires, refreshing requires signing in again. An open
dashboard can renew 15-minute access tokens using its eight-hour refresh token.
Reloading does not reset the 30-minute inactivity deadline. Sign-out clears the
hint, attempts to revoke the current refresh token and redirects through
[Cognito logout](https://docs.aws.amazon.com/cognito/latest/developerguide/logout-endpoint.html).
A disconnected browser may be unable to finish those requests.

To remove access, disable the individual account. Recheck the email first.

```sh
aws cognito-idp admin-disable-user --user-pool-id "$POOL" --username "$EMAIL"
```

An already issued JWT may continue to pass API Gateway checks until expiration.
Signed media links remain valid until their own expiration. Keep all links private.

## API

The frontend uses [authorization code with PKCE](https://docs.aws.amazon.com/cognito/latest/developerguide/using-pkce-in-authorization-code.html).
[API Gateway validates the JWT](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html)
and requires the `album/admin` scope. The Lambda accepts the gateway's verified
access-token context and uses the Cognito subject for the audit log and settings changes.

| Route | Behavior |
| --- | --- |
| GET /auth/config | Public issuer, client ID, managed login origin and scope |
| GET /admin/me | Return Cognito subject in the existing alias field |
| GET /admin/settings | Read active event settings |
| POST /admin/settings | Update settings with revision check |
| GET /admin/invitation | Retrieve the private rehearsal link after checking its digest |
| GET /admin/stats | Count photos, videos, bytes and latest upload, or page through note counts |
| GET /admin/media | Return up to 24 originals, preview URLs and an opaque next cursor |
| POST /admin/media/download | Accept the listed id and return a signed attachment URL |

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
All organizers can change the active collection's schedule, messages and upload
limits in Settings. This does not switch the active event or rotate its QR.
The gallery cannot edit originals.

Preview and download URLs are bearer links valid for up to five minutes,
including after logout. Refresh to renew previews. HEIC/HEIF and unsupported
formats offer original downloads. The gallery shows each guest’s self-reported
name and optional note. Media responses include nullable `senderName` and
`message` fields. Older uploads show “Unknown sender”. Notes stay with the
originals and are readable through signed media links. Treat guest content as untrusted.

## Offline verification

Follow the [local setup](../README.md#local-checks), then run `npm test` for the
frontend, Python and mobile suites. Use `npm run check` to include lint,
formatting checks and the production build.
The browser suite uses loopback fixtures. The API Terraform root includes
mock-provider tests for Cognito and route permissions. None of these
tests establish live IAM enforcement or deployment health.
