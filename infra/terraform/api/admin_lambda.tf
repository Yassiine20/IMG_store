variable "admin_key_hashes" {
  description = "Organizer aliases and SHA-256 digests of random access keys. Empty disables access."
  type        = map(string)
  sensitive   = true
  nullable    = false
  default     = {}
  validation {
    condition     = !contains(values(var.admin_key_hashes), var.invite_token_hash)
    error_message = "Administrator credentials must be separate from the guest invitation."
  }
  validation {
    condition = length(var.admin_key_hashes) <= 3 && length(distinct(values(var.admin_key_hashes))) == length(var.admin_key_hashes) && alltrue([
      for alias, digest in var.admin_key_hashes : can(regex("^[a-zA-Z0-9_-]{1,32}$", alias)) && can(regex("^[a-f0-9]{64}$", digest))
    ])
    error_message = "Provide at most three unique lowercase SHA-256 digests with short alphanumeric aliases (underscore and dash allowed)."
  }
}

locals {
  admin_name = "wedding-album-admin"
}

data "archive_file" "admin" {
  type        = "zip"
  output_path = "${path.module}/.terraform/admin.zip"
  dynamic "source" {
    for_each = setunion(fileset("${path.module}/../../../api", "admin/*.py"), toset(["uploads/__init__.py", "uploads/validation.py", "uploads/settings.py"]))
    content {
      filename = source.value
      content  = file("${path.module}/../../../api/${source.value}")
    }
  }
}

resource "aws_cloudwatch_log_group" "admin" {
  name              = "/aws/lambda/${local.admin_name}"
  retention_in_days = 14
}

resource "aws_lambda_function" "admin" {
  function_name    = local.admin_name
  role             = aws_iam_role.admin.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "admin.handler.handler"
  memory_size      = 256
  timeout          = 25
  filename         = data.archive_file.admin.output_path
  source_code_hash = data.archive_file.admin.output_base64sha256
  depends_on       = [aws_dynamodb_table_item.initial, aws_iam_role_policy.admin]
  environment {
    variables = {
      SETTINGS_TABLE       = aws_dynamodb_table.settings.name
      UPLOADS_ENABLED      = tostring(var.uploads_enabled)
      UPLOAD_BUCKET        = data.terraform_remote_state.storage.outputs.uploads_bucket_name
      ADMIN_KEY_HASHES     = jsonencode(var.admin_key_hashes)
      REHEARSAL_SECRET_ARN = data.terraform_remote_state.bootstrap.outputs.rehearsal_secret_arn
      FRONTEND_ORIGIN      = data.terraform_remote_state.hosting.outputs.frontend_origin
      EVENT_PREFIX         = var.event_prefix
      INVITE_TOKEN_HASH    = var.invite_token_hash
    }
  }
}
