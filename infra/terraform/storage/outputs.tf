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

output "uploads_account_id" {
  value = data.aws_caller_identity.current.account_id
}

output "originals_metrics_id" {
  description = "CloudWatch S3 FilterId used by the API dashboard and alarms."
  value       = aws_s3_bucket_metric.originals.name
}

output "audit_bucket_name" {
  value = aws_s3_bucket.audit.bucket
}

output "album_trail_arn" {
  value = aws_cloudtrail.album.arn
}
