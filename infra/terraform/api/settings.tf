resource "aws_dynamodb_table" "settings" {
  name         = "wedding-album-settings"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "album"
  attribute {
    name = "album"
    type = "S"
  }
  lifecycle {
    prevent_destroy = true
  }
}

# Retain rehearsal when the wedding is activated. Once initialized, settings
# belong to the dashboard. Never reset them on an API redeploy.
resource "aws_dynamodb_table_item" "initial" {
  for_each   = toset(["rehearsal", var.event_prefix])
  table_name = aws_dynamodb_table.settings.name
  hash_key   = aws_dynamodb_table.settings.hash_key
  item = jsonencode({
    album    = { S = each.key }
    revision = { N = "0" }
    settings = { S = jsonencode({
      uploadDeadline = var.upload_deadline
      maxImageBytes  = var.max_image_bytes
      maxVideoBytes  = var.max_video_bytes
      paused         = !var.uploads_enabled
    }) }
  })
  lifecycle {
    ignore_changes  = [item]
    prevent_destroy = true
  }
}
