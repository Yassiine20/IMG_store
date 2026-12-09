output "state_bucket_name" {
  description = "Name to use when configuring the test environment backend."
  value       = aws_s3_bucket.terraform_state.bucket
}
