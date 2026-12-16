mock_provider "aws" {}
mock_provider "archive" {}

run "admin_read_only" {
  command = plan
  assert {
    condition     = contains(local.admin_routes, "GET /admin/invitation") && join(",", local.admin_media_permissions[*].Action) == "s3:ListBucket,s3:GetObject" && local.admin_media_permissions[0].Condition.StringEquals["s3:prefix"] == local.admin_prefixes && length(local.admin_media_permissions[1].Resource) == 2
    error_message = "Admin must support invitations and read-only access scoped to both event prefixes."
  }
  assert {
    condition     = aws_apigatewayv2_route.verify.route_key == "POST /invite/verify" && !contains(keys(aws_lambda_function.signer.environment[0].variables), "REHEARSAL_SECRET_ARN") && aws_lambda_function.admin.environment[0].variables["INVITE_TOKEN_HASH"] == aws_lambda_function.signer.environment[0].variables["INVITE_TOKEN_HASH"]
    error_message = "Only admin may retrieve the token. Both handlers must agree on its digest."
  }
}

run "organizer_authentication" {
  command = plan
  assert {
    condition     = alltrue([for route in aws_apigatewayv2_route.admin : route.authorization_type == "JWT" && contains(route.authorization_scopes, "album/admin")])
    error_message = "Every admin operation requires the organizer scope."
  }
  assert {
    condition     = aws_cognito_user_pool.organizers.mfa_configuration == "ON" && aws_cognito_user_pool.organizers.admin_create_user_config[0].allow_admin_create_user_only && aws_cognito_user_pool.organizers.software_token_mfa_configuration[0].enabled
    error_message = "Require invited accounts with authenticator MFA."
  }
  assert {
    condition     = !aws_cognito_user_pool_client.organizers.generate_secret && one(aws_cognito_user_pool_client.organizers.allowed_oauth_flows) == "code" && one(aws_cognito_user_pool_client.organizers.callback_urls) == "https://example.invalid/admin"
    error_message = "Use a public authorization-code client with a fixed callback."
  }
}

variables {
  invite_token_hash = "0000000000000000000000000000000000000000000000000000000000000000"
  upload_deadline   = "2099-01-01T00:00:00Z"
}

override_data {
  target = data.terraform_remote_state.bootstrap
  values = { outputs = { state_bucket_name = "mock-state", rehearsal_secret_arn = "arn:aws:secretsmanager:eu-west-3:123456789012:secret:rehearsal-abcdef" } }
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

run "event_controls" {
  command = plan
  assert {
    condition     = contains(local.admin_routes, "GET /admin/settings") && contains(local.admin_routes, "POST /admin/settings")
    error_message = "Settings need authenticated admin read and write routes."
  }
  assert {
    condition     = aws_lambda_function.admin.environment[0].variables["SETTINGS_TABLE"] == aws_dynamodb_table.settings.name && aws_lambda_function.signer.environment[0].variables["SETTINGS_TABLE"] == aws_dynamodb_table.settings.name
    error_message = "The admin and upload services must agree on the settings table."
  }
  assert {
    condition     = jsondecode(jsondecode(aws_dynamodb_table_item.initial["rehearsal"].item).settings.S).uploadDeadline == var.upload_deadline
    error_message = "Initial settings must preserve the deployed deadline."
  }
}

run "wedding_keeps_rehearsal" {
  command = plan
  variables {
    event_prefix = "wedding"
  }
  assert {
    condition     = length(aws_dynamodb_table_item.initial) == 2
    error_message = "Activating wedding must retain the rehearsal settings."
  }
}
