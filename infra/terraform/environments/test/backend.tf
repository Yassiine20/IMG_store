terraform {
  backend "s3" {
    key     = "wedding-qr-album/test/terraform.tfstate"
    region  = "eu-west-3"
    encrypt = true
  }
}
