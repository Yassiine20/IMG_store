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

override_data {
  target = data.aws_caller_identity.current
  values = { account_id = "123456789012" }
}

override_data {
  target = data.aws_region.current
  values = { region = "eu-west-3" }
}

override_resource {
  override_during = plan
  target          = aws_s3_bucket.audit
  values          = { arn = "arn:aws:s3:::mock-audit", id = "mock-audit" }
}

run "private_audit_delivery" {
  command = plan
  assert {
    condition = (
      !aws_s3_bucket.audit.force_destroy &&
      aws_s3_bucket.audit.bucket != aws_s3_bucket.uploads.bucket &&
      aws_s3_bucket_public_access_block.audit.block_public_acls &&
      aws_s3_bucket_public_access_block.audit.ignore_public_acls &&
      aws_s3_bucket_public_access_block.audit.block_public_policy &&
      aws_s3_bucket_public_access_block.audit.restrict_public_buckets &&
      one(aws_s3_bucket_ownership_controls.audit.rule).object_ownership == "BucketOwnerEnforced" &&
      one(one(aws_s3_bucket_server_side_encryption_configuration.audit.rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256" &&
      one(aws_s3_bucket_versioning.audit.versioning_configuration).status == "Enabled"
    )
    error_message = "Audit files require a separate private, encrypted and versioned bucket."
  }
  assert {
    condition = (
      local.trail_arn == "arn:aws:cloudtrail:eu-west-3:123456789012:trail/wedding-album-audit" &&
      length(jsondecode(aws_s3_bucket_policy.audit.policy).Statement) == 3 &&
      jsondecode(aws_s3_bucket_policy.audit.policy).Statement[0].Effect == "Deny" &&
      jsondecode(aws_s3_bucket_policy.audit.policy).Statement[0].Condition.Bool["aws:SecureTransport"] == "false" &&
      alltrue([for s in jsondecode(aws_s3_bucket_policy.audit.policy).Statement :
        s.Principal.Service == "cloudtrail.amazonaws.com" && s.Condition.StringEquals["aws:SourceArn"] == local.trail_arn
        if s.Effect == "Allow"
      ]) &&
      jsondecode(aws_s3_bucket_policy.audit.policy).Statement[1].Action == "s3:GetBucketAcl" &&
      jsondecode(aws_s3_bucket_policy.audit.policy).Statement[2].Action == "s3:PutObject" &&
      jsondecode(aws_s3_bucket_policy.audit.policy).Statement[2].Resource == "arn:aws:s3:::mock-audit/AWSLogs/123456789012/*" &&
      jsondecode(aws_s3_bucket_policy.audit.policy).Statement[2].Condition.StringEquals["s3:x-amz-acl"] == "bucket-owner-full-control"
    )
    error_message = "Only the intended trail may deliver files under the account's audit prefix."
  }
  assert {
    condition = (
      alltrue([for r in aws_s3_bucket_lifecycle_configuration.audit.rule : r.status == "Enabled"]) &&
      anytrue([for r in aws_s3_bucket_lifecycle_configuration.audit.rule :
        try(one(r.expiration).days == 90 && one(r.noncurrent_version_expiration).noncurrent_days == 1, false)
      ]) &&
      anytrue([for r in aws_s3_bucket_lifecycle_configuration.audit.rule : one(r.expiration).expired_object_delete_marker == true])
    )
    error_message = "Expire logs and digests at 90 days and remove stale versions and markers."
  }
}

run "originals_only" {
  command = plan
  assert {
    condition = (
      aws_s3_bucket_metric.originals.bucket == "mock-uploads" &&
      one(aws_s3_bucket_metric.originals.filter).prefix == "originals/" &&
      output.originals_metrics_id == "album-originals" &&
      aws_cloudtrail.album.enable_logging && aws_cloudtrail.album.enable_log_file_validation &&
      !aws_cloudtrail.album.is_multi_region_trail && !aws_cloudtrail.album.include_global_service_events &&
      aws_cloudtrail.album.s3_bucket_name == "mock-audit" &&
      length(aws_cloudtrail.album.advanced_event_selector) == 1
    )
    error_message = "Enable S3 request metrics and one regional data trail with digest validation."
  }
  assert {
    condition = (
      { for f in one(aws_cloudtrail.album.advanced_event_selector).field_selector :
        f.field => sort(tolist(f.field == "resources.ARN" ? f.starts_with : f.equals))
        } == {
        "eventCategory"  = tolist(["Data"])
        "resources.type" = tolist(["AWS::S3::Object"])
        "resources.ARN"  = tolist(["arn:aws:s3:::mock-uploads/originals/rehearsal/", "arn:aws:s3:::mock-uploads/originals/wedding/"])
        "eventName"      = tolist(["CompleteMultipartUpload", "DeleteObject", "DeleteObjects", "PutObject"])
      }
    )
    error_message = "Record uploads and deletions only in the two original-media prefixes."
  }
}
