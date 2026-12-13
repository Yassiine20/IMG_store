mock_provider "aws" {}

run "bootstrap" {
  command = plan
  override_data {
    target = data.aws_apigatewayv2_apis.uploads
    values = { ids = [] }
  }
  assert {
    condition     = local.api_url == null
    error_message = "No API should leave uploads disabled."
  }
}

run "connected" {
  command = plan
  override_data {
    target = data.aws_apigatewayv2_apis.uploads
    values = { ids = ["abc"] }
  }
  override_data {
    target = data.aws_apigatewayv2_api.uploads
    values = { api_endpoint = "https://api.example.org" }
  }
  assert {
    condition     = aws_amplify_branch.main.environment_variables["VITE_API_BASE_URL"] == "https://api.example.org"
    error_message = "Expected discovered API endpoint."
  }
}

run "ambiguous" {
  command = plan
  override_data {
    target = data.aws_apigatewayv2_apis.uploads
    values = { ids = ["abc", "def"] }
  }
  expect_failures = [data.aws_apigatewayv2_apis.uploads]
}
