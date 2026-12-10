#!/bin/bash
# E2E: 3 anonymous players, 1 round, 3 answers, embed each, read round_results.
set -e
U=$(sed -nE 's/.*url: "([^"]+)".*/\1/p' "$(dirname "$0")/../config.js")
K=$(sed -nE 's/.*key: "([^"]+)".*/\1/p' "$(dirname "$0")/../config.js")
tok() { curl -s -X POST "$U/auth/v1/signup" -H "apikey: $K" -H "Content-Type: application/json" -d '{}' | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["access_token"],d["user"]["id"])'; }
read T1 ID1 <<<"$(tok)"; read T2 ID2 <<<"$(tok)"; read T3 ID3 <<<"$(tok)"
[ -n "$T1" ] && [ -n "$T2" ] && [ -n "$T3" ] || { echo "Anonymous sign-up failed (enabled? auth rate limit per IP? wait a few minutes)"; exit 1; }
RID=$(curl -s "$U/rest/v1/rounds" -H "apikey: $K" -H "Authorization: Bearer $T1" -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d "{\"prompt\":\"E2E: What do dogs dream about?\",\"created_by\":\"$ID1\"}" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d[0]["id"] if isinstance(d,list) else d)')
echo "round: $RID"
ans() { curl -s "$U/rest/v1/answers" -H "apikey: $K" -H "Authorization: Bearer $1" -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d "{\"round_id\":$RID,\"username\":\"$2\",\"color\":\"#f5b301\",\"content\":\"$3\"}" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d[0]["id"] if isinstance(d,list) else d)'; }
A1=$(ans $T1 Ana "chasing squirrels"); A2=$(ans $T2 Bo "chasing cats in the park"); A3=$(ans $T3 Cy "quantum tax returns")
echo "answers: $A1 $A2 $A3"
for p in "$T1 $A1" "$T2 $A2" "$T3 $A3"; do set -- $p; curl -s "$U/functions/v1/embed" -H "apikey: $K" -H "Authorization: Bearer $1" -H "Content-Type: application/json" -d "{\"id\":$2}"; echo; done
echo "cheat test (Bo embeds Ana's answer):"; curl -s "$U/functions/v1/embed" -H "apikey: $K" -H "Authorization: Bearer $T2" -H "Content-Type: application/json" -d "{\"id\":$A1}"; echo
echo "results:"; curl -s "$U/rest/v1/rpc/round_results" -H "apikey: $K" -H "Authorization: Bearer $T1" -H "Content-Type: application/json" -d "{\"p_round_id\":$RID}"; echo
echo "Round $RID uses the prompt prefix 'E2E:'. Clean up with:"
echo "  npx supabase db query --remote --yes \"delete from public.rounds where prompt like 'E2E:%'\""
