resource "aws_apigatewayv2_route" "verify" {
  api_id    = aws_apigatewayv2_api.uploads.id
  route_key = "POST /invite/verify"
  target    = "integrations/${aws_apigatewayv2_integration.signer.id}"
}

resource "aws_lambda_permission" "verify" {
  function_name = aws_lambda_function.signer.function_name
  action        = "lambda:InvokeFunction"
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.uploads.execution_arn}/$default/POST/invite/verify"
}

resource "aws_apigatewayv2_api" "uploads" {
  name          = "wedding-uploads"
  protocol_type = "HTTP"
  cors_configuration {
    allow_origins  = [data.terraform_remote_state.hosting.outputs.frontend_origin]
    allow_methods  = ["GET", "POST"]
    expose_headers = ["Retry-After"]
    allow_headers  = ["Authorization", "Content-Type"]
    max_age        = 3600
  }
}

resource "aws_apigatewayv2_integration" "signer" {
  api_id                 = aws_apigatewayv2_api.uploads.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.signer.invoke_arn
  integration_method     = "POST"
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "uploads" {
  api_id    = aws_apigatewayv2_api.uploads.id
  route_key = "POST /uploads"
  target    = "integrations/${aws_apigatewayv2_integration.signer.id}"
}

resource "aws_lambda_permission" "gateway" {
  function_name = aws_lambda_function.signer.function_name
  action        = "lambda:InvokeFunction"
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.uploads.execution_arn}/$default/POST/uploads"
}

resource "aws_apigatewayv2_route" "config" {
  api_id    = aws_apigatewayv2_api.uploads.id
  route_key = "GET /config"
  target    = "integrations/${aws_apigatewayv2_integration.signer.id}"
}

resource "aws_lambda_permission" "config" {
  function_name = aws_lambda_function.signer.function_name
  action        = "lambda:InvokeFunction"
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.uploads.execution_arn}/$default/GET/config"
}

resource "aws_apigatewayv2_stage" "live" {
  api_id      = aws_apigatewayv2_api.uploads.id
  name        = "$default"
  auto_deploy = true
  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.gateway.arn
    format          = jsonencode(local.gateway_log_fields)
  }

  dynamic "route_settings" {
    for_each = aws_apigatewayv2_route.admin
    content {
      route_key              = route_settings.value.route_key
      throttling_rate_limit  = route_settings.key == "GET /admin/me" ? 1 : 4
      throttling_burst_limit = 6
    }
  }
  default_route_settings {
    throttling_rate_limit  = 10
    throttling_burst_limit = 20
  }
  depends_on = [aws_apigatewayv2_route.uploads, aws_lambda_permission.gateway, aws_apigatewayv2_route.config, aws_lambda_permission.config]
}
