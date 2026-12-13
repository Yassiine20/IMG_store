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

The bootstrap configuration creates one encrypted, versioned S3 bucket in `eu-west-3`. It must be initialized and applied before the test environment can use remote state.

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
terraform plan
```

The bootstrap state's own state file stays on your computer. The test environment state is stored remotely at `wedding-qr-album/test/terraform.tfstate` inside the state bucket. The test environment also creates a separate private S3 bucket for wedding uploads. Its name includes your AWS account ID to reduce the chance of a global name collision. The uploads bucket blocks public access, enforces bucket-owner ownership, encrypts objects with S3-managed AES-256, and denies insecure HTTP requests. It does not use CORS until the website has a real origin, and media versioning is disabled to avoid retaining overwritten upload retries.

**Versioning** keeps earlier copies of the state file when Terraform updates it. This helps recover Terraform's record if a later copy is damaged. It does not undo changes to AWS resources.

**Encryption** scrambles the saved state file using an AWS-managed AES-256 key. S3 decrypts it for an authorized reader. The bucket policy also requires HTTPS while the file travels over the network.

## Publish the wedding page with Amplify

The site is connected to GitHub repository `Yassiine20/IMG_store` and branch
`main` in the Amplify console for Paris (`eu-west-3`). The existing app is
named `IMG_store` and has ID `d14qinuh7ocee1`. The repository's `amplify.yml`
defines the build (`npm run build`, output `web/dist`). GitHub access uses the
Amplify GitHub App; no GitHub token is stored in Terraform state.

The existing app and `main` branch are already imported into the test
environment's Terraform state. To inspect them from the repository root, run:

```sh
cd infra/terraform/environments/test
terraform state list
terraform plan
terraform output -raw frontend_origin
```

If the remote state ever needs to be recreated, import the existing resources
once with `terraform import aws_amplify_app.wedding d14qinuh7ocee1` and
`terraform import aws_amplify_branch.main d14qinuh7ocee1/main` before planning.
Review any future plan before applying it. Pushes to GitHub `main` trigger new
deployments at the same site address.

### Removing and rebuilding the test site

There is no pause switch for this static site. `terraform destroy` in
`environments/test` can delete the Amplify app and branch. It can also delete
the uploads bucket if it is empty; `force_destroy = false` prevents Terraform
from emptying a bucket that contains guest files. The separate bootstrap state
bucket remains. Always inspect the destroy plan before proceeding.

Deleting the Amplify app loses its current `amplifyapp.com` address. To rebuild
without storing a GitHub token in Terraform state, connect the repository and
`main` branch to a new Amplify app in the console, then import that app and
branch into the test environment state before running `terraform apply`. The
new app ID gives a new address, so update any QR code that uses the old one.
