locals {
  # Two charts per row. Keep request counts apart from durations and byte totals.
  dashboard_charts = concat(
    [
      {
        title = "HTTP API · Requests and responses"
        metrics = [
          ["AWS/ApiGateway", "Count", "ApiId", local.api_dimensions.ApiId, { stat = "SampleCount" }],
          ["AWS/ApiGateway", "4xx", "ApiId", local.api_dimensions.ApiId],
          ["AWS/ApiGateway", "5xx", "ApiId", local.api_dimensions.ApiId],
          [local.throttle_namespace, local.throttle_metric, { label = "HTTP 429" }],
        ]
      },
      {
        title = "HTTP API · p95 latency (ms)"
        metrics = [
          for metric in ["Latency", "IntegrationLatency"] :
          ["AWS/ApiGateway", metric, "ApiId", local.api_dimensions.ApiId, { stat = "p95" }]
        ]
      },
    ],
    flatten([for key in ["signer", "admin"] : [
      {
        title = "${local.functions[key]} · Activity"
        metrics = [
          for metric in ["Invocations", "Errors", "Throttles"] :
          ["AWS/Lambda", metric, "FunctionName", local.functions[key]]
        ]
      },
      {
        title = "${local.functions[key]} · Duration (ms)"
        metrics = [
          for stat in ["p95", "Maximum"] :
          ["AWS/Lambda", "Duration", "FunctionName", local.functions[key], { stat = stat, label = stat }]
        ]
      },
    ]]),
    [
      {
        title = "S3 originals · POST requests and errors across all operations"
        metrics = [
          for metric in ["PostRequests", "4xxErrors", "5xxErrors"] :
          ["AWS/S3", metric, "BucketName", local.s3_dimensions.BucketName, "FilterId", local.s3_dimensions.FilterId]
        ]
      },
      {
        title = "S3 originals · Bytes uploaded"
        metrics = [
          ["AWS/S3", "BytesUploaded", "BucketName", local.s3_dimensions.BucketName, "FilterId", local.s3_dimensions.FilterId],
        ]
      },
      {
        title = "Settings · Throttles and system errors"
        metrics = concat(
          [for metric in ["ReadThrottleEvents", "WriteThrottleEvents"] :
            ["AWS/DynamoDB", metric, "TableName", local.table_dimensions.TableName]
          ],
          [for operation in ["GetItem", "PutItem"] :
            ["AWS/DynamoDB", "SystemErrors", "TableName", local.table_dimensions.TableName, "Operation", operation, { label = "${operation} errors" }]
          ],
        )
      },
      {
        title = "Settings · Consumed capacity units"
        metrics = [
          for metric in ["ConsumedReadCapacityUnits", "ConsumedWriteCapacityUnits"] :
          ["AWS/DynamoDB", metric, "TableName", local.table_dimensions.TableName]
        ]
      },
    ],
  )
}

resource "aws_cloudwatch_dashboard" "album" {
  dashboard_name = "wedding-album"
  dashboard_body = jsonencode({
    start          = "-PT3H"
    periodOverride = "inherit"
    widgets = [
      for index, chart in local.dashboard_charts : {
        type   = "metric"
        x      = (index % 2) * 12
        y      = floor(index / 2) * 6
        width  = 12
        height = 6
        properties = {
          title   = chart.title
          region  = data.aws_region.current.region
          view    = "timeSeries"
          stat    = "Sum"
          period  = 300
          metrics = chart.metrics
        }
      }
    ]
  })
}
