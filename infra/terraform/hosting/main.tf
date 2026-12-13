data "aws_secretsmanager_secret" "amplify_github" {
  name = "wedding-qr-album/amplify/github"
}

# CloudFormation resolves the token inside AWS. Terraform only sees the ARN.
resource "aws_cloudformation_stack" "hosting" {
  name = "wedding-qr-album-hosting"
  template_body = jsonencode({
    Resources = {
      Website = {
        Type = "AWS::Amplify::App"
        Properties = {
          Name        = "IMG_store"
          Platform    = "WEB"
          Repository  = "https://github.com/Yassiine20/IMG_store"
          AccessToken = "{{resolve:secretsmanager:${data.aws_secretsmanager_secret.amplify_github.arn}:SecretString}}"
          CustomRules = [{
            Source = "/<*>"
            Target = "/index.html"
            Status = "404-200"
          }]
        }
      }
    }
    Outputs = {
      AppId         = { Value = { "Fn::GetAtt" = ["Website", "AppId"] } }
      DefaultDomain = { Value = { "Fn::GetAtt" = ["Website", "DefaultDomain"] } }
    }
  })
}

resource "aws_amplify_branch" "main" {
  app_id                = aws_cloudformation_stack.hosting.outputs["AppId"]
  branch_name           = "main"
  framework             = "Web"
  stage                 = "PRODUCTION"
  enable_auto_build     = true
  environment_variables = local.api_url == null ? {} : { VITE_API_BASE_URL = local.api_url }
}

# A new branch needs an initial release before the next GitHub push.
resource "terraform_data" "initial_release" {
  triggers_replace = [aws_amplify_branch.main.id, local.api_url]

  provisioner "local-exec" {
    environment = {
      AWS_REGION     = data.aws_region.current.region
      AMPLIFY_APP    = aws_amplify_branch.main.app_id
      AMPLIFY_BRANCH = aws_amplify_branch.main.branch_name
    }
    command = "aws amplify start-job --app-id \"$AMPLIFY_APP\" --branch-name \"$AMPLIFY_BRANCH\" --job-type RELEASE --query jobSummary.jobId --output text"
  }
}
