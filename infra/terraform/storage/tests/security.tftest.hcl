mock_provider "aws" {}

override_resource {
  override_during = plan
  target          = aws_s3_bucket.uploads
  values          = { arn = "arn:aws:s3:::mock-uploads", id = "mock-uploads" }
}

run "normal" {
  command = plan
  assert {
    condition = (
      length(jsondecode(aws_s3_bucket_policy.uploads_require_tls.policy).Statement) == 1 &&
      jsondecode(aws_s3_bucket_policy.uploads_require_tls.policy).Statement[0].Condition.Bool["aws:SecureTransport"] == "false" &&
      aws_s3_bucket_versioning.uploads.versioning_configuration[0].status == "Enabled" &&
      !aws_s3_bucket.uploads.force_destroy
    )
    error_message = "Expected TLS protection, versioning and no emergency block."
  }
}

run "emergency" {
  command = plan
  variables {
    emergency_upload_block = true
  }
  assert {
    condition = (
      length(jsondecode(aws_s3_bucket_policy.uploads_require_tls.policy).Statement) == 2 &&
      jsondecode(aws_s3_bucket_policy.uploads_require_tls.policy).Statement[0].Sid == "DenyInsecureTransport" &&
      jsondecode(aws_s3_bucket_policy.uploads_require_tls.policy).Statement[1] == {
        Sid       = "EmergencyPauseOriginalWrites"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "arn:aws:s3:::mock-uploads/originals/*"
      }
    )
    error_message = "Emergency mode must retain TLS and deny PutObject only under originals/."
  }
}
