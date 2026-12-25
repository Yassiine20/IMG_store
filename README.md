# Wedding album

Guests scan a private QR code, select photos and videos, and enter their name once.
An optional message stays with every item in the batch. Originals upload directly
to private S3 storage.

Organizers sign in with Cognito at `/admin` to view the gallery, download originals
and manage the invitation. In **Settings**, they can change the schedule in Tunisia
time, pause uploads, extend the deadline, edit guest messages and adjust file limits.

## Run locally

Run commands from the repository root. Use **Node.js 22.16 or newer in the 22.x series**
with npm. If you use NVM, run `nvm install` once to select the version in [.nvmrc](.nvmrc).

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. For daily development, just run `npm run dev`.
Run `npm ci` again when the lockfile changes.

**What works locally?** Vite serves the guest page at `/` and the organizer sign-in
page at `/admin`. Uploads and sign-in require an API. To exercise both flows with
simulated services, use [the local tests](#local-checks).

## Local checks

Install Python 3.13, then run the following after `npm ci`. The npm commands use
`.venv` directly, so you can leave your shell environment unchanged.

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r api/requirements-dev.txt
npx playwright install webkit chromium
npm test
```

**`npm test`** runs frontend unit tests, Python unit tests and mobile browser tests
in sequence. It stops at the first failed suite. The browser tests start a temporary
localhost server and simulate Cognito, the API and S3 on emulated iPhone and Pixel
devices. No AWS credentials or local environment files are required.

| Command | What it does |
| --- | --- |
| `npm run check` | Run lint, verify formatting, run all tests and build the frontend |
| `npm run lint` | Check TypeScript and Python with ESLint and Ruff |
| `npm run format` | Rewrite frontend and Python files with Prettier and Ruff |
| `npm run build` | Type-check and build the frontend into `web/dist` |
| `npm run preview` | Serve the last frontend build locally |

For the 300-guest [performance rehearsal](docs/PERFORMANCE.md), use `npm run test:load`.
It previews the workload offline by default.

## Local configuration

Both `.env.local` files are optional and ignored by Git. The examples contain
placeholders for local use. Keep real credentials and invitation tokens out of them.

### Frontend

To use a separately running API, copy [web/.env.example](web/.env.example) to
`web/.env.local`. Set `VITE_API_BASE_URL` to the API base URL without a trailing
slash, then restart Vite. Leave it blank for a UI preview. Values prefixed with
`VITE_` are visible in the browser.

### Backend

The Python backend runs as Lambda handlers. To check the guest configuration
offline, use [api/.env.example](api/.env.example) to invoke `GET /config` directly.
The example below preserves an existing local file and loads it only inside a
subshell. Only source a file you trust.

```sh
[ -f api/.env.local ] || cp api/.env.example api/.env.local
(
  set -a
  . ./api/.env.local
  set +a
  unset SETTINGS_TABLE AWS_LAMBDA_FUNCTION_NAME
  PYTHONPATH=api .venv/bin/python - <<'PY'
import json
from uploads.handler import handler

response = handler({"routeKey": "GET /config"}, None)
print(response["statusCode"], json.loads(response["body"]))
PY
)
```

Expect HTTP status `200` and the configured upload limits. This command exits
after printing the response. It does not start a server for Vite.

## Project layout

| Directory | Contents |
| --- | --- |
| [web/](web/) | React and TypeScript, guest and admin features, frontend configuration and browser tests |
| [api/](api/) | Python handlers, unit tests and development dependencies |
| [infra/terraform/](infra/terraform/) | AWS infrastructure for the Paris region (`eu-west-3`) |
| [docs/](docs/) | Organizer, upload and deployment guides |

## Operations

- [Organizer access](docs/ADMIN.md) covers Cognito setup, sign-in and removing access.
- [Guest uploads and backups](docs/UPLOADS.md) covers the API contract, upload suspension and media recovery.
- [Monitoring and audit logs](docs/MONITORING.md) covers the CloudWatch dashboard, email alerts and CloudTrail rollout.
- [Deployment and recovery](docs/DEPLOYMENT.md) covers Amplify, Terraform, live rehearsal and state recovery.

Terraform operations and the live AWS rehearsal are separate from `npm test` and `npm run check`.
