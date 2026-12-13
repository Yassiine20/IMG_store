output "frontend_origin" {
  description = "HTTPS origin of the wedding website."
  value       = "https://${aws_amplify_branch.main.branch_name}.${aws_cloudformation_stack.hosting.outputs["DefaultDomain"]}"
}

output "hosting_app_id" {
  description = "Amplify app ID used to inspect and start builds."
  value       = aws_amplify_branch.main.app_id
}
