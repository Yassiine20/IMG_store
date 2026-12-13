terraform {
  backend "s3" {
    # Keep the original key so the uploads bucket stays in its existing state.
    key          = "wedding-qr-album/test/terraform.tfstate"
    region       = "eu-west-3"
    encrypt      = true
    use_lockfile = true
  }
}
