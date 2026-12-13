locals {
  storage_owner = try(data.terraform_remote_state.storage.outputs.uploads_account_id, null)
}

# The original storage state predates uploads_account_id. During migration only,
# verify exact membership in the deployment account's regional bucket list.
data "aws_s3_buckets" "legacy_uploads" {
  count         = local.storage_owner == null ? 1 : 0
  prefix        = data.terraform_remote_state.storage.outputs.uploads_bucket_name
  bucket_region = data.aws_region.current.region
}

resource "aws_s3_bucket_cors_configuration" "uploads" {
  bucket = data.terraform_remote_state.storage.outputs.uploads_bucket_name
  cors_rule {
    allowed_origins = [data.terraform_remote_state.hosting.outputs.frontend_origin]
    allowed_methods = ["POST"]
    allowed_headers = ["Content-Type"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
  }
  lifecycle {
    precondition {
      condition = local.storage_owner == null ? contains(
        data.aws_s3_buckets.legacy_uploads[0].buckets[*].name,
        data.terraform_remote_state.storage.outputs.uploads_bucket_name
      ) : local.storage_owner == data.aws_caller_identity.current.account_id
      error_message = "Check the storage output and AWS account."
    }
  }
}
