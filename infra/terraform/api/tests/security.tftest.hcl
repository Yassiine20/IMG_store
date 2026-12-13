mock_provider "aws" {}
mock_provider "archive" {}

variables {
  invite_token_hash = "0000000000000000000000000000000000000000000000000000000000000000"
  upload_deadline   = "2099-01-01T00:00:00Z"
}

override_data {
  target = data.terraform_remote_state.bootstrap
  values = { outputs = { state_bucket_name = "mock-state" } }
}

override_data {
  target = data.terraform_remote_state.hosting
  values = { outputs = { frontend_origin = "https://example.invalid" } }
}

override_data {
  target = data.terraform_remote_state.storage
  values = {
    outputs = {
      uploads_account_id  = "123456789012"
      uploads_bucket_name = "test-uploads"
      uploads_bucket_arn  = "arn:aws:s3:::test-uploads"
    }
  }
}

override_data {
  target = data.aws_caller_identity.current
  values = { account_id = "123456789012" }
}

run "defaults" {
  command = plan
  assert {
    condition     = aws_lambda_function.signer.environment[0].variables["PRESIGN_TTL_SECONDS"] == "900" && aws_lambda_function.signer.environment[0].variables["UPLOADS_ENABLED"] == "true"
    error_message = "Unexpected signer defaults."
  }
}

run "suspend" {
  command = plan
  variables {
    uploads_enabled     = false
    presign_ttl_seconds = 60
  }
  assert {
    condition     = aws_lambda_function.signer.environment[0].variables["UPLOADS_ENABLED"] == "false"
    error_message = "Suspension must reach the signing Lambda."
  }
}

run "wrong_account" {
  command = plan
  override_data {
    target = data.aws_caller_identity.current
    values = { account_id = "999999999999" }
  }
  expect_failures = [aws_s3_bucket_cors_configuration.uploads]
}

run "maximum" {
  command = plan
  variables {
    presign_ttl_seconds = 3600
    max_image_bytes     = 100000000
    max_video_bytes     = 1000000000
  }
}

run "oversized_limits" {
  command = plan
  variables {
    max_image_bytes = 100000001
    max_video_bytes = 1000000001
  }
  expect_failures = [var.max_image_bytes, var.max_video_bytes]
}

run "too_short" {
  command = plan
  variables {
    presign_ttl_seconds = 59
  }
  expect_failures = [var.presign_ttl_seconds]
}

run "too_long" {
  command = plan
  variables {
    presign_ttl_seconds = 3601
  }
  expect_failures = [var.presign_ttl_seconds]
}

run "fractional" {
  command = plan
  variables {
    presign_ttl_seconds = 60.5
  }
  expect_failures = [var.presign_ttl_seconds]
}
