#!/bin/zsh
set -eu
unsetopt XTRACE

secret=wedding-qr-album/amplify/github
region=eu-west-3
arn=$(aws secretsmanager describe-secret --region "$region" --secret-id "$secret" --query ARN --output text)
print "Updating $arn"
read -rs 'github_setup_token?GitHub setup token (hidden): '
print
[[ -n "$github_setup_token" ]] || { print -u2 "Empty token. Nothing saved."; exit 1; }
print -rn -- "$github_setup_token" | aws secretsmanager put-secret-value \
  --region "$region" --secret-id "$arn" --secret-string file:///dev/stdin \
  --query VersionId --output text
