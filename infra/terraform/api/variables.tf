variable "event_prefix" {
  type    = string
  default = "rehearsal"
  validation {
    condition     = contains(["rehearsal", "wedding"], var.event_prefix)
    error_message = "Choose rehearsal or wedding."
  }
}
variable "invite_token_hash" {
  type      = string
  sensitive = true
  validation {
    condition     = can(regex("^[a-f0-9]{64}$", var.invite_token_hash))
    error_message = "Supply the lowercase SHA-256 hex digest."
  }
}
variable "upload_deadline" {
  type = string
  validation {
    condition     = can(timecmp(var.upload_deadline, var.upload_deadline)) && endswith(var.upload_deadline, "Z")
    error_message = "Use a UTC RFC3339 timestamp ending in Z."
  }
}


variable "max_image_bytes" {
  type    = number
  default = 25000000
  validation {
    condition     = var.max_image_bytes == floor(var.max_image_bytes) && var.max_image_bytes >= 1000000 && var.max_image_bytes <= 100000000
    error_message = "Use an integer from 1000000 through 100000000 bytes."
  }
}

variable "max_video_bytes" {
  type    = number
  default = 500000000
  validation {
    condition     = var.max_video_bytes == floor(var.max_video_bytes) && var.max_video_bytes >= 1000000 && var.max_video_bytes <= 1000000000
    error_message = "Use an integer from 1000000 through 1000000000 bytes."
  }
}

variable "max_batch_size" {
  type    = number
  default = 5
  validation {
    condition     = var.max_batch_size == floor(var.max_batch_size) && var.max_batch_size >= 1 && var.max_batch_size <= 20
    error_message = "Use a positive integer up to 20."
  }
}

variable "max_concurrent_uploads" {
  type    = number
  default = 2
  validation {
    condition     = var.max_concurrent_uploads == floor(var.max_concurrent_uploads) && var.max_concurrent_uploads >= 1 && var.max_concurrent_uploads <= 4
    error_message = "Use a positive integer up to 4."
  }
}

variable "presign_ttl_seconds" {
  type    = number
  default = 900
  validation {
    condition     = var.presign_ttl_seconds == floor(var.presign_ttl_seconds) && var.presign_ttl_seconds >= 60 && var.presign_ttl_seconds <= 3600
    error_message = "Use an integer from 60 through 3600 seconds."
  }
}

variable "uploads_enabled" {
  description = "Allow new upload authorizations while the collection deadline is in the future."
  type        = bool
  default     = true
  nullable    = false
}

variable "alert_emails" {
  description = "Private SNS recipients. Each owner must confirm their subscription. Empty disables email delivery."
  type        = list(string)
  default     = []
  sensitive   = true
  nullable    = false

  validation {
    condition = (
      length(distinct(var.alert_emails)) == length(var.alert_emails) &&
      alltrue([for email in var.alert_emails : can(regex("^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$", email))])
    )
    error_message = "Use distinct email addresses without spaces."
  }
}

variable "testing" {
  description = "Optional expiring benchmark invitation. Omit to disable testing."
  type        = object({ invite_hash = string, expires = string })
  default     = null
  sensitive   = true
  validation {
    condition = var.testing == null ? true : (
      can(regex("^[0-9a-f]{64}$", var.testing.invite_hash)) &&
      var.testing.invite_hash != var.invite_token_hash &&
      can(timecmp(var.testing.expires, var.testing.expires)) &&
      can(regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$", var.testing.expires))
    )
    error_message = "Use a distinct testing invite hash and a UTC expiry in YYYY-MM-DDTHH:MM:SSZ format."
  }
}
