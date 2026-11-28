#!/usr/bin/env bash
set -u
log="$HOME/.local/state/done/codex-canary.jsonl"
mkdir -p "$(dirname "$log")"
schema="$HOME/.local/state/done/canary-schema.json"
cat > "$schema" <<'JSON'
{"type":"object","additionalProperties":false,"required":["kind","due"],"properties":{"kind":{"type":"string","enum":["test","activity","material","announcement"]},"due":{"type":["string","null"]}}}
JSON
post='Classify this Google Classroom post. Post: "Lista 3 de integrais. Entregar até sexta, 05/12, às 23:59 pelo Classroom." Return kind and due date in ISO format or null.'
status=$(codex login status 2>&1 | tail -1)
start=$(date +%s.%N)
out=$(cd /tmp && timeout 180 codex exec --skip-git-repo-check --sandbox read-only --output-schema "$schema" -o /tmp/canary-out.json "$post" 2>&1)
code=$?
end=$(date +%s.%N)
result=$(cat /tmp/canary-out.json 2>/dev/null || echo null)
valid=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);print(str(d.get("kind") in ("test","activity","material","announcement")).lower())' "$result" 2>/dev/null || echo false)
tokens=$(printf '%s' "$out" | grep -A1 'tokens used' | tail -1 | tr -d ',')
rm -f /tmp/canary-out.json
python3 -c 'import json,sys;print(json.dumps({"at":sys.argv[1],"login":sys.argv[2],"exit":int(sys.argv[3]),"seconds":round(float(sys.argv[4]),1),"valid":sys.argv[5]=="true","tokens":sys.argv[6],"result":sys.argv[7][:300]}))' \
  "$(date -Is)" "$status" "$code" "$(echo "$end - $start" | bc)" "$valid" "$tokens" "$result" >> "$log"
