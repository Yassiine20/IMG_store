locals {
  function_name = "wedding-upload-signer"
}

data "archive_file" "signer" {
  type        = "zip"
  output_path = "${path.module}/.terraform/uploads.zip"
  dynamic "source" {
    for_each = fileset("${path.module}/../../../api/uploads", "*.py")
    content {
      filename = "uploads/${source.value}"
      content  = file("${path.module}/../../../api/uploads/${source.value}")
    }
  }
}

resource "aws_cloudwatch_log_group" "signer" {
  name              = "/aws/lambda/${local.function_name}"
  retention_in_days = 14
}

resource "aws_lambda_function" "signer" {
  function_name    = local.function_name
  role             = aws_iam_role.signer.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "uploads.handler.handler"
  memory_size      = 128
  timeout          = 15
  filename         = data.archive_file.signer.output_path
  source_code_hash = data.archive_file.signer.output_base64sha256
  depends_on       = [aws_dynamodb_table_item.initial, aws_iam_role_policy.signer]

  environment {
    variables = merge({
      SETTINGS_TABLE         = aws_dynamodb_table.settings.name
      UPLOADS_ENABLED        = tostring(var.uploads_enabled)
      UPLOAD_BUCKET          = data.terraform_remote_state.storage.outputs.uploads_bucket_name
      EVENT_PREFIX           = var.event_prefix
      INVITE_TOKEN_HASH      = var.invite_token_hash
      UPLOAD_DEADLINE        = var.upload_deadline
      MAX_IMAGE_BYTES        = var.max_image_bytes
      MAX_VIDEO_BYTES        = var.max_video_bytes
      MAX_BATCH_SIZE         = var.max_batch_size
      MAX_CONCURRENT_UPLOADS = var.max_concurrent_uploads
      PRESIGN_TTL_SECONDS    = var.presign_ttl_seconds
    }, var.testing == null ? {} : {
      TEST_INVITE_HASH    = var.testing.invite_hash
      TEST_INVITE_EXPIRES = var.testing.expires
    })
  }
}
