variable "emergency_upload_block" {
  description = "Deny all writes to originals/*, including previously issued guest forms."
  type        = bool
  default     = false
  nullable    = false
}
