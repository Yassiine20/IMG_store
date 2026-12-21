# One request metrics configuration covers both collections and excludes audit traffic.
resource "aws_s3_bucket_metric" "originals" {
  bucket = aws_s3_bucket.uploads.id
  name   = "album-originals"

  filter {
    prefix = "originals/"
  }
}
