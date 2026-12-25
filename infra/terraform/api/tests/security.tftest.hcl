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
  alert_emails      = []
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
      uploads_account_id   = "123456789012"
      uploads_bucket_name  = "test-uploads"
      uploads_bucket_arn   = "arn:aws:s3:::test-uploads"
      originals_metrics_id = "album-originals"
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

override_data {
  target = data.aws_region.current
  values = { region = "eu-west-3" }
}

override_resource {
  target          = aws_apigatewayv2_api.uploads
  override_during = plan
  values          = { id = "mockapi" }
}

override_resource {
  target          = aws_sns_topic.alerts
  override_during = plan
  values          = { arn = "arn:aws:sns:eu-west-3:123456789012:wedding-album-alerts" }
}

override_resource {
  target          = aws_cloudwatch_log_group.gateway
  override_during = plan
  values          = { arn = "arn:aws:logs:eu-west-3:123456789012:log-group:/aws/apigateway/wedding-uploads" }
}

run "minimal_access_logs" {
  command = plan
  assert {
    condition = (
      aws_cloudwatch_log_group.signer.retention_in_days == 14 &&
      aws_cloudwatch_log_group.admin.retention_in_days == 14 &&
      aws_cloudwatch_log_group.gateway.retention_in_days == 14 &&
      one(aws_apigatewayv2_stage.live.access_log_settings).destination_arn == aws_cloudwatch_log_group.gateway.arn &&
      jsondecode(one(aws_apigatewayv2_stage.live.access_log_settings).format) == {
        requestId          = "$context.requestId"
        requestTimeEpoch   = "$context.requestTimeEpoch"
        route              = "$context.routeKey"
        status             = "$context.status"
        responseLatency    = "$context.responseLatency"
        integrationLatency = "$context.integrationLatency"
        lambdaRequestId    = "$context.integration.requestId"
      }
    )
    error_message = "Access logs must only contain approved request identifiers, timing, route and status."
  }
  assert {
    condition = (
      aws_cloudwatch_log_metric_filter.gateway_throttles.pattern == "{ $.status = \"429\" }" &&
      aws_cloudwatch_log_metric_filter.gateway_throttles.log_group_name == aws_cloudwatch_log_group.gateway.name &&
      one(aws_cloudwatch_log_metric_filter.gateway_throttles.metric_transformation).name == aws_cloudwatch_metric_alarm.album["api-throttles"].metric_name &&
      one(aws_cloudwatch_log_metric_filter.gateway_throttles.metric_transformation).namespace == aws_cloudwatch_metric_alarm.album["api-throttles"].namespace
    )
    error_message = "Only HTTP 429 responses should count towards the API throttle alarm."
  }
}

run "monitoring" {
  command = plan
  assert {
    condition = (
      length(aws_sns_topic_subscription.email) == 0 &&
      { for key, alarm in aws_cloudwatch_metric_alarm.album : key => alarm.threshold } == {
        api-errors               = 3
        api-throttles            = 10
        signer-errors            = 2
        signer-throttles         = 1
        admin-errors             = 2
        admin-throttles          = 1
        settings-read-throttles  = 1
        settings-write-throttles = 1
        s3-client-errors         = 10
        s3-server-errors         = 2
      } &&
      alltrue([for alarm in aws_cloudwatch_metric_alarm.album :
        alarm.treat_missing_data == "notBreaching" && alarm.period == 300 &&
        alarm.statistic == "Sum" && alarm.evaluation_periods == 1 &&
        alarm.comparison_operator == "GreaterThanOrEqualToThreshold" &&
        one(alarm.alarm_actions) == aws_sns_topic.alerts.arn && one(alarm.ok_actions) == aws_sns_topic.alerts.arn
      ])
    )
    error_message = "Use the agreed five-minute thresholds with failure and recovery notifications."
  }
  assert {
    condition = (
      aws_cloudwatch_metric_alarm.album["api-errors"].dimensions["ApiId"] == "mockapi" &&
      aws_cloudwatch_metric_alarm.album["api-errors"].metric_name == "5xx" &&
      aws_cloudwatch_metric_alarm.album["signer-errors"].dimensions["FunctionName"] == local.function_name &&
      aws_cloudwatch_metric_alarm.album["admin-errors"].dimensions["FunctionName"] == local.admin_name &&
      aws_cloudwatch_metric_alarm.album["settings-read-throttles"].dimensions["TableName"] == aws_dynamodb_table.settings.name &&
      aws_cloudwatch_metric_alarm.album["s3-server-errors"].dimensions["FilterId"] == "album-originals" &&
      aws_cloudwatch_metric_alarm.album["s3-client-errors"].dimensions["BucketName"] == "test-uploads" &&
      length(jsondecode(aws_cloudwatch_dashboard.album.dashboard_body).widgets) == 10 &&
      alltrue([for w in jsondecode(aws_cloudwatch_dashboard.album.dashboard_body).widgets :
        w.properties.region == "eu-west-3" && w.properties.period == 300
      ])
    )
    error_message = "Monitor this API, both Lambda functions, the settings table and the originals filter in Paris."
  }
}

run "restricted_notifications" {
  command = plan
  variables {
    alert_emails = ["organizer@example.invalid"]
  }
  assert {
    condition = (
      one(aws_sns_topic_subscription.email).protocol == "email" &&
      one(aws_sns_topic_subscription.email).topic_arn == aws_sns_topic.alerts.arn &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[0].Principal.Service == "cloudwatch.amazonaws.com" &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[0].Condition.StringEquals["aws:SourceAccount"] == "123456789012" &&
      toset(jsondecode(aws_sns_topic_policy.alerts.policy).Statement[0].Condition.ArnEquals["aws:SourceArn"]) == toset([
        for a in aws_cloudwatch_metric_alarm.album : "arn:aws:cloudwatch:eu-west-3:123456789012:alarm:${a.alarm_name}"
      ]) &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[1].Effect == "Deny" &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[1].Condition.ArnNotEquals["aws:SourceArn"] == jsondecode(aws_sns_topic_policy.alerts.policy).Statement[0].Condition.ArnEquals["aws:SourceArn"]
    )
    error_message = "Limit alert publishing to this account's album alarms."
  }
}

run "reject_bad_email" {
  command = plan
  variables {
    alert_emails = ["invalid-address"]
  }
  expect_failures = [var.alert_emails]
}

run "testing_off_by_default" {
  command = plan
  assert {
    condition     = !contains(keys(aws_lambda_function.signer.environment[0].variables), "TEST_INVITE_HASH")
    error_message = "Normal deployments must have no test invitation."
  }
}

run "temporary_testing_invitation" {
  command = plan
  variables {
    testing = {
      invite_hash = "1111111111111111111111111111111111111111111111111111111111111111"
      expires     = "2030-01-01T00:00:00Z"
    }
  }
  assert {
    condition = (
      aws_lambda_function.signer.environment[0].variables["EVENT_PREFIX"] == var.event_prefix &&
      aws_lambda_function.signer.environment[0].variables["TEST_INVITE_HASH"] == var.testing.invite_hash &&
      aws_lambda_function.signer.environment[0].variables["TEST_INVITE_EXPIRES"] == var.testing.expires
    )
    error_message = "Testing must expire without changing the guest event."
  }
}
