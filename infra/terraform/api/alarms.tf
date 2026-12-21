locals {
  api_dimensions   = { ApiId = aws_apigatewayv2_api.uploads.id }
  table_dimensions = { TableName = aws_dynamodb_table.settings.name }
  s3_dimensions = {
    BucketName = data.terraform_remote_state.storage.outputs.uploads_bucket_name
    FilterId   = data.terraform_remote_state.storage.outputs.originals_metrics_id
  }
  functions = {
    signer = aws_lambda_function.signer.function_name
    admin  = aws_lambda_function.admin.function_name
  }

  request_alarms = {
    api-errors = {
      namespace  = "AWS/ApiGateway"
      metric     = "5xx"
      dimensions = local.api_dimensions
      threshold  = 3
    }
    api-throttles = {
      namespace  = local.throttle_namespace
      metric     = local.throttle_metric
      dimensions = {}
      threshold  = 10
    }
    s3-server-errors = {
      namespace  = "AWS/S3"
      metric     = "5xxErrors"
      dimensions = local.s3_dimensions
      threshold  = 2
    }
    s3-client-errors = {
      namespace  = "AWS/S3"
      metric     = "4xxErrors"
      dimensions = local.s3_dimensions
      threshold  = 10
    }
  }

  table_alarms = {
    for operation in ["Read", "Write"] : "settings-${lower(operation)}-throttles" => {
      namespace  = "AWS/DynamoDB"
      metric     = "${operation}ThrottleEvents"
      dimensions = local.table_dimensions
      threshold  = 1
    }
  }

  function_alarms = [
    for key, function_name in local.functions : {
      for metric, threshold in { Errors = 2, Throttles = 1 } : "${key}-${lower(metric)}" => {
        namespace  = "AWS/Lambda"
        metric     = metric
        dimensions = { FunctionName = function_name }
        threshold  = threshold
      }
    }
  ]

  alarms = merge(local.request_alarms, local.table_alarms, local.function_alarms...)
}

resource "aws_cloudwatch_metric_alarm" "album" {
  for_each = local.alarms

  alarm_name          = "wedding-album-${each.key}"
  alarm_description   = "${each.value.metric} reached ${each.value.threshold} in 5 minutes. Check the wedding-album dashboard in Paris."
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  depends_on = [aws_sns_topic_policy.alerts, aws_cloudwatch_log_metric_filter.gateway_throttles]
}
