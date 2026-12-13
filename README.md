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

## Terraform foundation

The Terraform configuration supports versions from 1.8.0 up to, but not including, 2.0.0. The local project setup was prepared with Terraform 1.17.3:

```sh
terraform version
```

## Connect Terraform to AWS

Sign in to your AWS console user with the AWS CLI, then verify the identity:

```sh
aws login
aws sts get-caller-identity
```

Terraform's AWS provider reads the AWS CLI credentials automatically. Do not put access keys in Terraform files or commit credential files. The AWS user must have permission to sign in for local development and to create the resources in the Terraform plan.

## Understanding the Terraform folders

There are two Terraform folders because they manage two different jobs. `bootstrap` creates the S3 bucket where Terraform saves its state file. `environments/test` manages the wedding application's test resources, beginning with the private uploads bucket. First create the state bucket, then connect the test environment to it.

Terraform folders use these file roles where needed:

- `versions.tf` selects compatible Terraform and AWS provider versions and configures the AWS region.
- `variables.tf` names values you may supply or change; the bootstrap folder uses it for the globally unique state bucket name.
- `main.tf` describes the AWS resources for that folder.
- `outputs.tf` displays useful values after Terraform runs.
- The test folder also has `backend.tf`, which tells Terraform where its state file lives.

This organization keeps each idea in a predictable place. `bootstrap/main.tf` creates the state bucket. `environments/test/main.tf` creates the private uploads bucket. The test environment currently has no unused placeholder variables.

## Terraform remote state

The bootstrap configuration creates a Secrets Manager container and an encrypted, versioned S3 bucket in `eu-west-3`. It must be initialized and applied before the test environment can use remote state.

Create a private bootstrap variables file:

```sh
cd infra/terraform/bootstrap
cp terraform.tfvars.example terraform.tfvars
```

Change `state_bucket_name` to a globally unique S3 bucket name, then run:

```sh
terraform init
terraform fmt -check -recursive
terraform validate
terraform plan
terraform apply
```

Copy the outputs into the test environment initialization command:

```sh
cd ../environments/test
terraform init -backend-config="bucket=<state-bucket-name>"
terraform fmt -check -recursive
terraform validate
```

The bootstrap state's own state file stays on your computer. The test environment state is stored remotely at `wedding-qr-album/test/terraform.tfstate` inside the state bucket. The test environment also creates a separate private S3 bucket for wedding uploads. Its name includes your AWS account ID to reduce the chance of a global name collision. The uploads bucket blocks public access, enforces bucket-owner ownership, encrypts objects with S3-managed AES-256, and denies insecure HTTP requests. It does not use CORS until the website has a real origin, and media versioning is disabled to avoid retaining overwritten upload retries.

**Versioning** keeps earlier copies of the state file when Terraform updates it. This helps recover Terraform's record if a later copy is damaged. It does not undo changes to AWS resources.

**Encryption** scrambles the saved state file using an AWS-managed AES-256 key. S3 decrypts it for an authorized reader. The bucket policy also requires HTTPS while the file travels over the network.

## Publish the wedding page with Amplify

Terraform creates a CloudFormation stack for the Amplify app in Paris. CloudFormation
resolves the GitHub token from Secrets Manager inside AWS. Terraform manages the
production branch and starts the first release through the AWS CLI. Later pushes
to `main` deploy automatically. The root [amplify.yml](amplify.yml) defines the
build and publishes `web/dist`.

### Set up GitHub once and renew the token when needed

Keep the [Paris Amplify GitHub App](https://github.com/apps/aws-amplify-eu-west-3)
installed for `Yassiine20/IMG_store`. Follow the
[AWS GitHub instructions](https://docs.aws.amazon.com/amplify/hosting/userguide/setting-up-GitHub-access.html)
to create an expiring classic personal access token with `admin:repo_hook`.
After applying bootstrap, run this from the repository root with the same AWS profile.

```sh
zsh scripts/set-amplify-token.zsh
```

Paste the token into the hidden prompt. The script sends it through standard input
to Secrets Manager. Keep it out of Git, shell arguments, Terraform variables and
Amplify environment variables. Limit access to this secret. The setup user needs
permission to describe and write it. The CloudFormation deployment identity needs
permission to read it. Renew an expired token before rebuilding.

### Deploy or rebuild

From the repository root with the test backend initialized, run

```sh
cd infra/terraform/environments/test
terraform plan
terraform apply
terraform output -raw frontend_origin
```

Review the proposed resources before confirming. The first release runs
asynchronously. Check for `SUCCEED` before using the URL.

```sh
app_id=$(terraform output -raw hosting_app_id)
aws amplify list-jobs --region eu-west-3 --app-id "$app_id" --branch-name main --max-results 1 --query 'jobSummaries[0].status'
```

If the build fails, fix the error and push to `main`. To retry a release
manually, use `aws amplify start-job --region eu-west-3 --app-id "$app_id" --branch-name main --job-type RELEASE`.

### Tear down the test environment

Review `terraform plan -destroy` before `terraform destroy`. This targets the
site, the uploads bucket and its security settings. A nonempty bucket blocks
bucket deletion, but other resources may already have been removed. Back up
guest files before teardown. Bootstrap retains the state bucket and the billed
Secrets Manager secret between deployments. Rebuilding gives the site a new
address. Regenerate any printed QR codes that use the previous address.
