output "upload_endpoint" {
  value       = "${aws_apigatewayv2_api.uploads.api_endpoint}/uploads"
  description = "Endpoint for requesting a signed S3 upload form."
}

output "config_endpoint" {
  value = "${aws_apigatewayv2_api.uploads.api_endpoint}/config"
}

output "organizer_pool_id" {
  value = aws_cognito_user_pool.organizers.id
}

output "organizer_client_id" {
  value = aws_cognito_user_pool_client.organizers.id
}

output "organizer_login_origin" {
  value = local.organizer_origin
}
