#!/bin/sh
# PreToolUse hook: commits and PRs must not credit Claude; the user is the sole author.
cmd=$(jq -r '.tool_input.command // ""')
if printf '%s' "$cmd" | grep -qE '(^|[^[:alnum:]_.-])(git|gh)[[:space:]]' &&
   printf '%s' "$cmd" | grep -qiE 'co-authored-by:.*(claude|anthropic)|noreply@anthropic\.com|claude-session:|generated with \[?claude code'; then
  cat <<'JSON'
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Project rule: no Claude/Anthropic attribution in commits or PRs. Remove the Co-Authored-By / Generated-with lines; the user is the sole author."}}
JSON
fi
exit 0
