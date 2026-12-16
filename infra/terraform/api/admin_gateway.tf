locals {
  admin_routes = toset(["GET /admin/settings", "POST /admin/settings", "GET /admin/me", "GET /admin/invitation", "GET /admin/stats", "GET /admin/media", "POST /admin/media/download"])
}

resource "aws_apigatewayv2_integration" "admin" {
  api_id                 = aws_apigatewayv2_api.uploads.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.admin.invoke_arn
  integration_method     = "POST"
  payload_format_version = "2.0"
  timeout_milliseconds   = 28000
}

# The admin handler authenticates before performing any S3 operation.
resource "aws_apigatewayv2_route" "admin" {
  for_each  = local.admin_routes
  api_id    = aws_apigatewayv2_api.uploads.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.admin.id}"
}

resource "aws_lambda_permission" "admin" {
  for_each      = local.admin_routes
  function_name = aws_lambda_function.admin.function_name
  action        = "lambda:InvokeFunction"
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.uploads.execution_arn}/$default/${replace(each.value, " ", "")}"
}
