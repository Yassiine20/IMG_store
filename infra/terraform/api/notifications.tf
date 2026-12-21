resource "aws_sns_topic" "alerts" {
  name = "wedding-album-alerts"
}

locals {
  # Construct these ARNs before creating the alarms so the policy is ready first.
  alarm_arns = [
    for key in keys(local.alarms) :
    "arn:aws:cloudwatch:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:alarm:wedding-album-${key}"
  ]
}

resource "aws_sns_topic_policy" "alerts" {
  arn = aws_sns_topic.alerts.arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowAlbumAlarms"
        Effect    = "Allow"
        Principal = { Service = "cloudwatch.amazonaws.com" }
        Action    = "sns:Publish"
        Resource  = aws_sns_topic.alerts.arn
        Condition = {
          StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }
          ArnEquals    = { "aws:SourceArn" = local.alarm_arns }
        }
      },
      {
        Sid       = "DenyOtherPublishers"
        Effect    = "Deny"
        Principal = "*"
        Action    = "sns:Publish"
        Resource  = aws_sns_topic.alerts.arn
        Condition = { ArnNotEquals = { "aws:SourceArn" = local.alarm_arns } }
      }
    ]
  })
}

resource "aws_sns_topic_subscription" "email" {
  # Reveal only the count. Addresses must not become resource keys.
  count     = nonsensitive(length(var.alert_emails))
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_emails[count.index]

  depends_on = [aws_sns_topic_policy.alerts]
}
