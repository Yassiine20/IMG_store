data "aws_caller_identity" "current" {}

resource "aws_iam_role" "signer" {
  name = "wedding-upload-signer"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "signer" {
  name = "sign-wedding-uploads"
  role = aws_iam_role.signer.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([{
      Effect   = "Allow"
      Action   = "s3:PutObject"
      Resource = "${data.terraform_remote_state.storage.outputs.uploads_bucket_arn}/originals/${var.event_prefix}/*"
      }, {
      Effect   = "Allow"
      Action   = ["dynamodb:GetItem"]
      Resource = aws_dynamodb_table.settings.arn
      Condition = {
        "ForAllValues:StringEquals" = { "dynamodb:LeadingKeys" = [var.event_prefix] }
      }
      }, {
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.signer.arn}:*"
    }], var.testing == null ? [] : [{
      Effect    = "Allow"
      Action    = "s3:PutObject"
      Resource  = "${data.terraform_remote_state.storage.outputs.uploads_bucket_arn}/originals/testing/*"
      Condition = { DateLessThan = { "aws:CurrentTime" = var.testing.expires } }
    }])
  })
}
