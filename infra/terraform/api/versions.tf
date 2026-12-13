terraform {
  required_version = ">= 1.10.0, < 2.0.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }
}
provider "aws" {
  region = "eu-west-3"
  default_tags {
    tags = {
      Project   = "wedding-qr-album"
      Purpose   = "uploads-api"
      ManagedBy = "terraform"
    }
  }
}
