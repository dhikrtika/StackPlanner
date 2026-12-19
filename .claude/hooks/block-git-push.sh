#!/bin/sh
# PreToolUse hook: the user pushes to GitHub themselves; block any push from Claude.
cmd=$(jq -r '.tool_input.command // ""')
if printf '%s' "$cmd" | grep -qE '(^|[^[:alnum:]_.-])git([[:space:]]+-{1,2}[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?)*[[:space:]]+push([[:space:]]|$)|(^|[^[:alnum:]_.-])gh[[:space:]].*--push'; then
  cat <<'JSON'
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Project rule: the user pushes to GitHub themselves. Do not push; tell the user the branch is ready to push instead."}}
JSON
fi
exit 0
