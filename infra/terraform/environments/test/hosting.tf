resource "aws_amplify_app" "wedding" {
  name                        = "Wedding-Images"
  repository                  = "https://github.com/Yassiine20/IMG_store"
  platform                    = "WEB"
  enable_branch_auto_build    = true
  enable_branch_auto_deletion = false

  lifecycle {
    prevent_destroy = true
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
