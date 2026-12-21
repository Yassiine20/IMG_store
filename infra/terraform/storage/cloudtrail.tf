data "aws_region" "current" {}

locals {
  trail_name = "wedding-album-audit"
  # The delivery policy must exist before the trail can be created.
  trail_arn = "arn:aws:cloudtrail:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:trail/${local.trail_name}"
}

resource "aws_cloudtrail" "album" {
  name                          = local.trail_name
  s3_bucket_name                = aws_s3_bucket.audit.id
  enable_logging                = true
  enable_log_file_validation    = true
  is_multi_region_trail         = false
  include_global_service_events = false

  advanced_event_selector {
    name = "Album uploads and deletions"

    field_selector {
      field  = "eventCategory"
      equals = ["Data"]
    }

    field_selector {
      field  = "resources.type"
      equals = ["AWS::S3::Object"]
    }

    field_selector {
      field = "resources.ARN"
      starts_with = [
        "${aws_s3_bucket.uploads.arn}/originals/rehearsal/",
        "${aws_s3_bucket.uploads.arn}/originals/wedding/",
      ]
    }

    field_selector {
      field  = "eventName"
      equals = ["PutObject", "CompleteMultipartUpload", "DeleteObject", "DeleteObjects"]
    }
  }

  depends_on = [
    aws_s3_bucket_policy.audit,
    aws_s3_bucket_server_side_encryption_configuration.audit,
    aws_s3_bucket_lifecycle_configuration.audit,
  ]
}
