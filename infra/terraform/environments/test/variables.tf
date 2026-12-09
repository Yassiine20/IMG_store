variable "github_access_token" {
  description = "GitHub setup token required on first creation of the Amplify app."
  type        = string
  sensitive   = true
  default     = null
}
