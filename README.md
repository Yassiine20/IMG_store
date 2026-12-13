# Wedding album page

A responsive React page layout, built with TypeScript and Vite. The file picker displays selected filenames locally. Files stay on the device.

Terraform infrastructure lives under `infra/terraform`. AWS resources are deployed to the Paris region, `eu-west-3`.

## Run

Requires Node.js 22.16 or newer and npm to run the website. Terraform and AWS CLI are only needed for infrastructure work.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Run `npm run build` to check the production build.

## Files

- `web/src/App.tsx` — page layout and local file selection
- `web/src/style.css` — typography, colours and responsive layout
- `web/src/main.tsx` — React entry point
- `web/index.html` — HTML document
- `web/vite.config.ts` — development server configuration

Wedding copy is placeholder text. Google Fonts supplies DM Sans and Instrument Serif, with local fallback fonts.

## Infrastructure in Paris

One site deploys from `Yassiine20/IMG_store` on `main`. Run the commands below
from the repository root with Terraform 1.8 or later (below 2.0) and AWS CLI v2
on your PATH. Use the same AWS account and profile for both tools.

| Terraform directory | Owns | State |
| --- | --- | --- |
| `bootstrap` | Encrypted, versioned state bucket and empty secret container | Local, keep a private backup |
| `storage` | Private uploads bucket, ownership, encryption, public access block and HTTPS policy | S3 key `wedding-qr-album/test/terraform.tfstate` |
| `hosting` | Amplify app via CloudFormation, production branch and first release | S3 key `wedding-qr-album/hosting/terraform.tfstate` |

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

Initialize both backends once per checkout. On a new machine with an existing
bootstrap, set `state_bucket` to the existing bucket name directly.

```sh
state_bucket=$(terraform -chdir=infra/terraform/bootstrap output -raw state_bucket_name)
terraform -chdir=infra/terraform/storage init -backend-config="bucket=$state_bucket"
terraform -chdir=infra/terraform/hosting init -backend-config="bucket=$state_bucket"
terraform -chdir=infra/terraform/storage plan
```

Existing storage should show no changes. For a new installation, review the
plan and run `terraform -chdir=infra/terraform/storage apply` once.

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

## Take the website offline

```sh
terraform -chdir=infra/terraform/hosting plan -destroy
terraform -chdir=infra/terraform/hosting destroy
```

Review the plan for only the hosting stack, branch and initial release marker.
Uploads, bucket protections, state and the secret persist and can incur charges.
Run the hosting apply again to rebuild with a valid PAT and AWS session.
The new app gets a new URL. Regenerate the QR code before printing.
