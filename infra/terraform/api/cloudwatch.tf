resource "aws_cloudwatch_log_group" "gateway" {
  name              = "/aws/apigateway/wedding-uploads"
  retention_in_days = 14
}

# Keep only server metadata. Use the route template instead of a raw URL.
locals {
  gateway_log_fields = {
    requestId          = "$context.requestId"
    requestTimeEpoch   = "$context.requestTimeEpoch"
    route              = "$context.routeKey"
    status             = "$context.status"
    responseLatency    = "$context.responseLatency"
    integrationLatency = "$context.integrationLatency"
    lambdaRequestId    = "$context.integration.requestId"
  }

  throttle_namespace = "WeddingAlbum/API"
  throttle_metric    = "ThrottledRequests"
}

# Expected responses such as 401 (invalid invitation) and 410 (closed)
# contribute to the 4xx graph but must not trigger throttling alerts.
resource "aws_cloudwatch_log_metric_filter" "gateway_throttles" {
  name           = "wedding-album-http-429"
  log_group_name = aws_cloudwatch_log_group.gateway.name
  pattern        = "{ $.status = \"429\" }"

  metric_transformation {
    name          = local.throttle_metric
    namespace     = local.throttle_namespace
    value         = "1"
    default_value = "0"
  }
}
