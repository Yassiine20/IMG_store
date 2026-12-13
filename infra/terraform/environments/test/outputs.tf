output "aws_region" {
  description = "AWS region used for this environment."
  value       = "eu-west-3"
}

output "uploads_bucket_name" {
  description = "Name of the private S3 bucket for wedding photos and videos."
  value       = aws_s3_bucket.uploads.bucket
}

output "uploads_bucket_arn" {
  description = "ARN of the private S3 bucket for wedding photos and videos."
  value       = aws_s3_bucket.uploads.arn
}

output "frontend_origin" {
  description = "HTTPS origin of the wedding website."
  value       = "https://${aws_amplify_branch.main.branch_name}.${aws_cloudformation_stack.hosting.outputs["DefaultDomain"]}"
}

output "hosting_app_id" {
  description = "Amplify app ID used to inspect and start builds."
  value       = aws_amplify_branch.main.app_id
}
