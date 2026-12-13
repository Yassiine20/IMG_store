# Use the existing local bootstrap output to locate both independent states.
data "terraform_remote_state" "bootstrap" {
  backend = "local"
  config  = { path = "${path.module}/../bootstrap/terraform.tfstate" }
}

data "aws_region" "current" {}

data "terraform_remote_state" "hosting" {
  backend = "s3"

  config = {
    bucket = data.terraform_remote_state.bootstrap.outputs.state_bucket_name
    key    = "wedding-qr-album/hosting/terraform.tfstate"
    region = data.aws_region.current.region
  }
}

data "terraform_remote_state" "storage" {
  backend = "s3"

  config = {
    bucket = data.terraform_remote_state.bootstrap.outputs.state_bucket_name
    key    = "wedding-qr-album/test/terraform.tfstate"
    region = data.aws_region.current.region
  }
}
