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

output "dashboard_url" {
  value = "https://${data.aws_region.current.region}.console.aws.amazon.com/cloudwatch/home?region=${data.aws_region.current.region}#dashboards:name=${aws_cloudwatch_dashboard.album.dashboard_name}"
}

output "log_group_names" {
  value = {
    gateway = aws_cloudwatch_log_group.gateway.name
    signer  = aws_cloudwatch_log_group.signer.name
    admin   = aws_cloudwatch_log_group.admin.name
  }
}

output "alerts_topic_arn" {
  value = aws_sns_topic.alerts.arn
}
