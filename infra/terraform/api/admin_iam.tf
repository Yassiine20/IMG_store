resource "aws_iam_role" "admin" {
  name = local.admin_name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

locals {
  admin_bucket   = data.terraform_remote_state.storage.outputs.uploads_bucket_arn
  admin_prefixes = ["originals/rehearsal/", "originals/wedding/"]
  admin_media_permissions = [
    {
      Effect    = "Allow"
      Action    = "s3:ListBucket"
      Resource  = local.admin_bucket
      Condition = { StringEquals = { "s3:prefix" = local.admin_prefixes } }
    },
    {
      Effect   = "Allow"
      Action   = "s3:GetObject"
      Resource = [for prefix in local.admin_prefixes : "${local.admin_bucket}/${prefix}*"]
    }
  ]
}

resource "aws_iam_role_policy" "admin" {
  name = "read-wedding-originals"
  role = aws_iam_role.admin.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(local.admin_media_permissions, [{
      Effect    = "Allow"
      Action    = "secretsmanager:GetSecretValue"
      Resource  = data.terraform_remote_state.bootstrap.outputs.rehearsal_secret_arn
      Condition = { StringEquals = { "secretsmanager:VersionStage" = "AWSCURRENT" } }
      }, {
      Effect   = "Allow"
      Action   = ["dynamodb:GetItem", "dynamodb:PutItem"]
      Resource = aws_dynamodb_table.settings.arn
      Condition = {
        "ForAllValues:StringEquals" = { "dynamodb:LeadingKeys" = [var.event_prefix] }
      }
      }, {
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.admin.arn}:*"
    }])
  })
}
