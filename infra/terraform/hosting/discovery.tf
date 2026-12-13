data "aws_region" "current" {}

data "aws_apigatewayv2_apis" "uploads" {
  protocol_type = "HTTP"
  tags = {
    Project   = "wedding-qr-album"
    Purpose   = "uploads-api"
    ManagedBy = "terraform"
  }

  lifecycle {
    postcondition {
      condition     = length(self.ids) <= 1
      error_message = "Multiple upload APIs match this project. Resolve their tags before releasing."
    }
  }
}

data "aws_apigatewayv2_api" "uploads" {
  for_each = toset(data.aws_apigatewayv2_apis.uploads.ids)
  api_id   = each.value
}

locals {
  api_url = one([for api in data.aws_apigatewayv2_api.uploads : api.api_endpoint])
}
