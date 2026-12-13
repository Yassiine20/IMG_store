# Only the secret container belongs in Terraform. Supply its value separately.
resource "aws_secretsmanager_secret" "rehearsal" {
  name        = "wedding-qr-album/invitations/rehearsal"
  description = "Private guest invitation for family testing"
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_secretsmanager_secret" "amplify_github" {
  name        = "wedding-qr-album/amplify/github"
  description = "GitHub setup token for the Amplify repository connection"
  tags        = { Purpose = "amplify-github" }

  lifecycle {
    prevent_destroy = true
  }
}
