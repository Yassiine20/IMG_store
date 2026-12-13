resource "aws_amplify_app" "wedding" {
  name                        = "IMG_store"
  repository                  = "https://github.com/Yassiine20/IMG_store"
  platform                    = "WEB"
  build_spec                  = file("${path.module}/../../../../amplify.yml")
  enable_branch_auto_build    = false
  enable_branch_auto_deletion = false

  custom_rule {
    source = "/<*>"
    target = "/index.html"
    status = "404-200"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_amplify_branch" "main" {
  app_id            = aws_amplify_app.wedding.id
  branch_name       = "main"
  framework         = "Web"
  stage             = "PRODUCTION"
  enable_auto_build = true

  lifecycle {
    prevent_destroy = true
  }
}
