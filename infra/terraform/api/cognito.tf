locals {
  organizer_callback = "${data.terraform_remote_state.hosting.outputs.frontend_origin}/admin"
  organizer_issuer   = "https://cognito-idp.${data.aws_region.current.region}.amazonaws.com/${aws_cognito_user_pool.organizers.id}"
  organizer_origin   = "https://${aws_cognito_user_pool_domain.organizers.domain}.auth.${data.aws_region.current.region}.amazoncognito.com"
  organizer_scope    = "album/admin"
}

resource "aws_cognito_user_pool" "organizers" {
  name                     = "wedding-album-organizers"
  user_pool_tier           = "ESSENTIALS"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  mfa_configuration        = "ON"

  username_configuration {
    case_sensitive = false
  }
  admin_create_user_config {
    allow_admin_create_user_only = true
  }
  software_token_mfa_configuration {
    enabled = true
  }
  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }
  password_policy {
    minimum_length                   = 12
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = true
    temporary_password_validity_days = 7
  }
}

resource "aws_cognito_resource_server" "album" {
  user_pool_id = aws_cognito_user_pool.organizers.id
  identifier   = "album"
  name         = "Wedding album"
  scope {
    scope_name        = "admin"
    scope_description = "Manage the private wedding album"
  }
}

resource "aws_cognito_user_pool_client" "organizers" {
  name                                 = "wedding-album-web"
  user_pool_id                         = aws_cognito_user_pool.organizers.id
  generate_secret                      = false
  supported_identity_providers         = ["COGNITO"]
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email", local.organizer_scope]
  callback_urls                        = [local.organizer_callback]
  logout_urls                          = [local.organizer_callback]
  explicit_auth_flows                  = ["ALLOW_REFRESH_TOKEN_AUTH"]
  prevent_user_existence_errors        = "ENABLED"
  enable_token_revocation              = true
  access_token_validity                = 15
  id_token_validity                    = 15
  refresh_token_validity               = 8
  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "hours"
  }
  depends_on = [aws_cognito_resource_server.album]
}

resource "aws_cognito_user_pool_domain" "organizers" {
  domain                = "wedding-album-${substr(sha256(aws_cognito_user_pool.organizers.id), 0, 20)}"
  user_pool_id          = aws_cognito_user_pool.organizers.id
  managed_login_version = 2
}

resource "aws_cognito_managed_login_branding" "organizers" {
  user_pool_id                = aws_cognito_user_pool.organizers.id
  client_id                   = aws_cognito_user_pool_client.organizers.id
  use_cognito_provided_values = true
  depends_on                  = [aws_cognito_user_pool_domain.organizers]
}

resource "aws_apigatewayv2_authorizer" "organizers" {
  api_id           = aws_apigatewayv2_api.uploads.id
  name             = "album-organizers"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  jwt_configuration {
    issuer   = local.organizer_issuer
    audience = [aws_cognito_user_pool_client.organizers.id]
  }
}

# Only public OIDC client metadata is available before login.
resource "aws_apigatewayv2_route" "organizer_config" {
  api_id    = aws_apigatewayv2_api.uploads.id
  route_key = "GET /auth/config"
  target    = "integrations/${aws_apigatewayv2_integration.admin.id}"
}

resource "aws_lambda_permission" "organizer_config" {
  function_name = aws_lambda_function.admin.function_name
  action        = "lambda:InvokeFunction"
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.uploads.execution_arn}/$default/GET/auth/config"
}
