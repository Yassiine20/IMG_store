resource "aws_amplify_app" "wedding" {
  name                        = "wedding-qr-album"
  repository                  = "https://github.com/Yassiine20/IMG_store"
  access_token                = var.github_access_token
  platform                    = "WEB"
  enable_branch_auto_build    = true
  enable_branch_auto_deletion = false

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [access_token] # Used only to connect the repository at creation.
  }
}

resource "aws_amplify_branch" "main" {
  app_id            = aws_amplify_app.wedding.id
  branch_name       = "main"
  stage             = "PRODUCTION"
  enable_auto_build = true

  lifecycle {
    prevent_destroy = true
  }
}
