output "upload_endpoint" {
  value       = "${aws_apigatewayv2_api.uploads.api_endpoint}/uploads"
  description = "Endpoint for requesting a signed S3 upload form."
}

output "config_endpoint" {
  value = "${aws_apigatewayv2_api.uploads.api_endpoint}/config"
}
