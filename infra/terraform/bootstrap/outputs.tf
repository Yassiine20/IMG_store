output "state_bucket_name" {
  description = "Name to use when configuring the storage and hosting backends."
  value       = aws_s3_bucket.terraform_state.bucket
}
