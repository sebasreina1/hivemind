#!/bin/bash
# FAKER E2E against the live API (contract: docs/FAKER.md).
#   create_game → 3× join_game → start_round → my_role (faker has NO word) → clues + `clue` fn → similarity
#   → start_vote → votes → reveal → last_result (caught, ai_suspect, scores) + security checks.
# Player 1 is also the host. Sessions are cached in $HM_TOKENS (refresh tokens, outside the repo), so
# only the first run uses anonymous sign-ups (Supabase allows ~30/h per IP).
# Then a SOLO game (v2): 1 human + AI players (add_bot/remove_bot, bots fn, bot votes, bot faker).
# Usage: bash scripts/e2e-api.sh        Exit code 0 = all checks passed.
set -euo pipefail
CFG="$(cd "$(dirname "$0")/.." && pwd)/config.js"
export HM_URL=$(sed -nE 's/.*url: *"([^"]+)".*/\1/p' "$CFG")
export HM_KEY=$(sed -nE 's/.*key: *"([^"]+)".*/\1/p' "$CFG")
export HM_TOKENS="${HM_TOKENS:-$HOME/.cache/hm-e2e-tokens.json}"
mkdir -p "$(dirname "$HM_TOKENS")"
exec python3 -I - <<'PY'
import json, os, ssl, sys, time, urllib.request, urllib.error
CA = next((f for f in [os.environ.get("SSL_CERT_FILE"), "/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt"] if f and os.path.exists(f)), None)
CTX = ssl.create_default_context(cafile=CA)
U, K, TOK = os.environ["HM_URL"], os.environ["HM_KEY"], os.environ["HM_TOKENS"]
fails = 0
def check(name, ok, info=""):
    global fails
    fails += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  — {info}" if info else ""))
def req(method, path, token=None, body=None, prefer=None, retry=True):
    h = {"apikey": K, "Content-Type": "application/json", "User-Agent": "faker-e2e/1.0"}
    if token: h["Authorization"] = "Bearer " + token
    if prefer: h["Prefer"] = prefer
    r = urllib.request.Request(U + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(r, timeout=60, context=CTX) as res:
            t = res.read().decode(); return res.status, (json.loads(t) if t else None)
    except (ConnectionError, urllib.error.URLError) as e:
        if isinstance(e, urllib.error.HTTPError): raise_http = e
        else:
            if retry: time.sleep(1); return req(method, path, token, body, prefer, retry=False)
            return 0, f"network error: {e}"
        e = raise_http
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t
rpc = lambda tok, name, args: req("POST", f"/rest/v1/rpc/{name}", tok, args)

# ---- sessions: refresh cached ones, sign up only what's missing ----
cache = json.load(open(TOK)) if os.path.exists(TOK) else {}
players = []
for name in ["Ana", "Bo", "Cy"]:
    s = None
    if name in cache:
        st, d = req("POST", "/auth/v1/token?grant_type=refresh_token", body={"refresh_token": cache[name]})
        if st == 200: s = d
    if not s:
        st, d = req("POST", "/auth/v1/signup", body={})
        if st != 200: print(f"Anonymous sign-up failed for {name}: {st} {d}\n(429 = per-IP limit, wait a few minutes)"); sys.exit(1)
        s = d
    cache[name] = s["refresh_token"]
    players.append({"name": name, "tok": s["access_token"], "uid": s["user"]["id"]})
json.dump(cache, open(TOK, "w")); os.chmod(TOK, 0o600)
A, B, C = players
check("3 anonymous sessions", True, "reused" if len(cache) == 3 else "")

# ---- lobby ----
st, g = rpc(A["tok"], "create_game", {})
g = g[0] if isinstance(g, list) else g
check("create_game returns a 4-letter PIN", st == 200 and isinstance(g, dict) and len(str(g.get("pin", ""))) == 4 and str(g["pin"]).isupper(), f"{st} {str(g)[:120]}")
if st != 200: sys.exit(1)
gid, pin = g["id"], g["pin"]
check("new game starts in lobby", g.get("phase") == "lobby", g.get("phase"))
st, _ = rpc(B["tok"], "start_round", {"p_game": gid})
check("start_round with <3 players is refused", st >= 400, str(st))
colors = ["#f5b301", "#ff5a36", "#3ddc97"]
for p, c in zip(players, colors):
    st, j = rpc(p["tok"], "join_game", {"p_pin": pin.lower() if p is C else pin, "p_name": p["name"], "p_color": c})
    check(f"join_game {p['name']}" + (" (lowercase PIN)" if p is C else ""), st == 200, f"{st} {str(j)[:100]}")
st, j = rpc(B["tok"], "join_game", {"p_pin": pin, "p_name": "Bo", "p_color": "url(x)"})
check("join_game rejects a non-#hex color", st >= 400, str(st))
st, pl = req("GET", f"/rest/v1/players?game_id=eq.{gid}&select=user_id,name", A["tok"])
check("players table lists 3 players", st == 200 and len(pl) == 3, f"{st} {pl if st != 200 else len(pl)}")

# ---- round ----
st, _ = rpc(B["tok"], "start_round", {"p_game": gid})
check("start_round by a non-host is refused", st >= 400, str(st))
st, g = rpc(A["tok"], "start_round", {"p_game": gid})
g = g[0] if isinstance(g, list) else g
check("start_round by host → phase clue, round 1, timer set", st == 200 and g.get("phase") == "clue" and g.get("round") == 1 and g.get("phase_ends_at"), f"{st} {str(g)[:140]}")
rnd = g.get("round", 1)
roles = {}
for p in players:
    st, r = rpc(p["tok"], "my_role", {"p_game": gid})
    r = r[0] if isinstance(r, list) else r
    roles[p["name"]] = r
    print(f"     my_role {p['name']}: {r}")
fakers = [n for n, r in roles.items() if isinstance(r, dict) and r.get("is_faker")]
check("exactly one faker", len(fakers) == 1, str(fakers))
if len(fakers) != 1: sys.exit(1)
F = next(p for p in players if p["name"] == fakers[0]); inn = [p for p in players if p is not F]
check("faker gets NO word", roles[F["name"]].get("word") in (None, ""), str(roles[F["name"]]))
check("faker still gets the category", bool(roles[F["name"]].get("category")))
word = roles[inn[0]["name"]].get("word")
check("innocents get the same word", word and all(roles[p["name"]].get("word") == word for p in inn), word)
st, rr = req("GET", f"/rest/v1/roles?game_id=eq.{gid}&select=user_id,is_faker", B["tok"])
check("roles: a player reads only their own row", st == 200 and len(rr) <= 1 or st in (401, 403), f"{st} rows={len(rr) if isinstance(rr, list) else rr}")
st, wb = req("GET", "/rest/v1/word_bank?select=word&limit=1", B["tok"])
check("word_bank is unreadable", st in (401, 403, 404) or (st == 200 and wb == []), f"{st} {str(wb)[:80]}")
st, gg = req("GET", f"/rest/v1/games?id=eq.{gid}&select=*", B["tok"])
check("games row doesn't leak the word", st == 200 and gg and "word" not in gg[0] and word.lower() not in json.dumps({k: v for k, v in gg[0].items() if k != "last_result"}).lower(), str(list(gg[0].keys()) if gg else gg))

# ---- clues ----
def clue(p, text, game=None, rnd_=None):
    st, row = req("POST", "/rest/v1/clues", p["tok"], {"game_id": game or gid, "round": rnd_ or rnd, "clue": text}, prefer="return=representation")
    if st >= 300: return st, row, None
    row = row[0]
    t0 = time.time(); st2, fn = req("POST", "/functions/v1/clue", p["tok"], {"clue_id": row["id"]})
    return st2, fn, round(time.time() - t0, 1), row["id"]
st, j = req("POST", "/rest/v1/clues", inn[0]["tok"], {"game_id": gid, "round": rnd, "clue": "two words"})
check("clue with a space is rejected", st >= 400, str(st))
CLUES = { "camel": "hump", "elephant": "trunk", "giraffe": "neck", "kangaroo": "pouch", "octopus": "tentacles", "owl": "hoot", "penguin": "tuxedo", "rabbit": "carrot", "shark": "fin", "snake": "hiss",
  "banana": "peel", "cheese": "cheddar", "chocolate": "cocoa", "donut": "glazed", "pancake": "syrup", "pizza": "pepperoni", "popcorn": "cinema", "soup": "spoon", "sushi": "wasabi", "taco": "tortilla",
  "astronaut": "rocket", "chef": "kitchen", "dentist": "teeth", "detective": "clues", "farmer": "tractor", "firefighter": "hose", "lifeguard": "whistle", "pilot": "cockpit", "plumber": "pipes", "teacher": "classroom",
  "backpack": "straps", "balloon": "helium", "candle": "wax", "ladder": "rungs", "mirror": "reflection", "pillow": "feathers", "scissors": "cut", "telescope": "stars", "toothbrush": "bristles", "umbrella": "rain",
  "airport": "runway", "beach": "sand", "castle": "moat", "desert": "dunes", "hospital": "nurse", "jungle": "vines", "library": "books", "museum": "exhibit", "supermarket": "checkout", "volcano": "lava",
  "basketball": "hoop", "bowling": "pins", "boxing": "gloves", "golf": "putt", "karate": "dojo", "skiing": "slopes", "soccer": "goal", "surfing": "waves", "swimming": "pool", "tennis": "racket" }
related = CLUES.get(word.lower(), "thing")
# #6: the secret word itself must be rejected, and the player must still be able to give a real clue
res = clue(inn[0], word)
check("#6 secret word as clue is rejected", res[0] >= 400 or (isinstance(res[1], dict) and not res[1].get("ok")), f"{res[0]} {str(res[1])[:100]}")
res = clue(inn[0], word.upper() + "S")
check("#6 variant (UPPERCASE + plural) is rejected", res[0] >= 400 or (isinstance(res[1], dict) and not res[1].get("ok")), f"{res[0]} {str(res[1])[:100]}")
innocent_clues = [related, related]
clue_ids = {}
for p, text in [(inn[0], innocent_clues[0]), (inn[1], innocent_clues[1]), (F, "spreadsheet")]:
    res = clue(p, text)
    ok = res[0] == 200 and isinstance(res[1], dict) and res[1].get("ok")
    check(f"clue '{text}' by {p['name']}{' (faker)' if p is F else ''} → clue fn", ok, f"{res[0]} {str(res[1])[:80]} {res[2] if len(res) > 2 else ''}s")
    if len(res) > 3: clue_ids[p["name"]] = res[3]
if F["name"] in clue_ids:
    st, fn = req("POST", "/functions/v1/clue", inn[0]["tok"], {"clue_id": clue_ids[F["name"]]})
    check("clue fn on someone else's clue is refused", st in (401, 403, 404), f"{st} {fn}")
st, cl = req("GET", f"/rest/v1/clues?game_id=eq.{gid}&round=eq.{rnd}&select=user_id,clue,similarity", A["tok"])
check("3 clues with similarity", st == 200 and len(cl) == 3 and all(c["similarity"] is not None for c in cl), str(cl))
for c in sorted(cl, key=lambda c: -(c["similarity"] or 0)): print(f"     {c['clue']:<14} {c['similarity']}")

# ---- vote + reveal ----
st, g = rpc(B["tok"], "start_vote", {"p_game": gid})
check("start_vote by a non-host is refused", st >= 400, str(st))
st, g = rpc(A["tok"], "start_vote", {"p_game": gid})
g = g[0] if isinstance(g, list) else g
check("start_vote → phase vote", st == 200 and g.get("phase") == "vote", f"{st} {str(g)[:100]}")
for p in players:
    suspect = F["uid"] if p is not F else inn[0]["uid"]
    st, v = req("POST", "/rest/v1/votes", p["tok"], {"game_id": gid, "round": rnd, "suspect_id": suspect})
    check(f"vote by {p['name']}", st in (200, 201, 204), f"{st} {str(v)[:80]}")
st, vv = req("GET", f"/rest/v1/votes?game_id=eq.{gid}&select=voter_id", B["tok"])
check("votes: a player reads only their own vote", st == 200 and len(vv) <= 1, f"{st} {vv}")
st, res = rpc(A["tok"], "reveal", {"p_game": gid})
res = res[0] if isinstance(res, list) and res and isinstance(res[0], dict) and "faker" in res[0] else res
check("reveal returns last_result", st == 200 and isinstance(res, dict) and "faker" in res, f"{st} {str(res)[:160]}")
if isinstance(res, dict) and "faker" in res:
    print("     last_result:", json.dumps(res, ensure_ascii=False)[:600])
    check("last_result.word = the word", res.get("word") == word)
    check("faker unmasked correctly", res["faker"]["user_id"] == F["uid"])
    check("caught = true (2 of 3 voted for the faker)", res.get("caught") is True)
    check("AI accuses the clue furthest from the word (the faker's)", (res.get("ai_suspect") or {}).get("user_id") == F["uid"], str(res.get("ai_suspect")))
    check("clues ordered by similarity desc", [c["similarity"] for c in res["clues"]] == sorted([c["similarity"] for c in res["clues"]], reverse=True))
    deltas = {s["user_id"]: s.get("delta") for s in res.get("scores", [])}
    check("scoring: innocents +100, caught faker +0", all(deltas.get(p["uid"]) == 100 for p in inn) and deltas.get(F["uid"]) == 0, str(deltas))
st, gg = req("GET", f"/rest/v1/games?id=eq.{gid}&select=phase", A["tok"])
check("phase = reveal", st == 200 and gg and gg[0]["phase"] == "reveal", str(gg))

# ================= SOLO (v2): 1 human + AI players =================
print("\n--- solo game: Ana + 🤖 ---")
st, g = rpc(A["tok"], "create_game", {}); g = g[0] if isinstance(g, list) else g
sg = g["id"]
rpc(A["tok"], "join_game", {"p_pin": g["pin"], "p_name": "Ana", "p_color": "#f5b301"})
st, _ = rpc(B["tok"], "add_bot", {"p_game": sg})
check("solo: add_bot by a non-host is refused", st >= 400, str(st))
st, b1 = rpc(A["tok"], "add_bot", {"p_game": sg}); b1 = b1[0] if isinstance(b1, list) else b1
st2, b2 = rpc(A["tok"], "add_bot", {"p_game": sg}); b2 = b2[0] if isinstance(b2, list) else b2
check("solo: add_bot ×2 → bot players with is_bot", st == 200 and st2 == 200 and b1.get("is_bot") and b2.get("is_bot"), f"{b1.get('name')}, {b2.get('name')}")
st, _ = rpc(A["tok"], "remove_bot", {"p_game": sg, "p_player": b2["id"]})
check("solo: remove_bot in the lobby", st in (200, 204), str(st))
seen_bot_faker = seen_human_faker = False
for rnd_i in range(1, 7):
    st, g = rpc(A["tok"], "start_round", {"p_game": sg}); g = g[0] if isinstance(g, list) else g
    if st != 200: check(f"solo r{rnd_i}: start_round", False, f"{st} {g}"); break
    r = g["round"]
    st, pl = req("GET", f"/rest/v1/players?game_id=eq.{sg}&select=user_id,name,is_bot", A["tok"])
    bots = [x for x in pl if x["is_bot"]]; humans = [x for x in pl if not x["is_bot"]]
    if rnd_i == 1: check("solo: start_round fills up to 3 players with bots (1 human + 2 bots)", len(humans) == 1 and len(bots) == 2, f"{len(humans)} human, {len(bots)} bots: {[b['name'] for b in bots]}")
    st, role = rpc(A["tok"], "my_role", {"p_game": sg}); role = role[0] if isinstance(role, list) else role
    ana_faker = role.get("is_faker")
    if rnd_i == 1:
        st, _ = req("POST", "/functions/v1/bots", B["tok"], {"game_id": sg})
        check("solo: bots fn by a non-host is refused", st in (401, 403), str(st))
    t0 = time.time(); st, bf = req("POST", "/functions/v1/bots", A["tok"], {"game_id": sg})
    check(f"solo r{rnd_i}: bots give their clues", st == 200 and isinstance(bf, dict) and bf.get("clues") == 2, f"{st} {bf} {time.time()-t0:.1f}s")
    my = "spreadsheet" if ana_faker else CLUES.get((role.get("word") or "").lower(), "thing")
    cl = clue(A, my, sg, r)
    if not (len(cl) > 1 and isinstance(cl[1], dict) and cl[1].get("ok")): print(f"     ! Ana clue {my!r} failed: {cl}")
    st, cls = req("GET", f"/rest/v1/clues?game_id=eq.{sg}&round=eq.{r}&select=user_id,clue,similarity", A["tok"])
    botclues = [c for c in cls if c["user_id"] in {b["user_id"] for b in bots}]
    check(f"solo r{rnd_i}: 3 clues with similarity", len(cls) == 3 and all(c["similarity"] is not None for c in cls), ", ".join(f"{c['clue']}={c['similarity']:.2f}" for c in cls if c['similarity'] is not None))
    st, g = rpc(A["tok"], "start_vote", {"p_game": sg})
    others = sorted([c for c in cls if c["user_id"] != A["uid"]], key=lambda c: c["similarity"] or 0)
    req("POST", "/rest/v1/votes", A["tok"], {"game_id": sg, "round": r, "suspect_id": others[0]["user_id"]})
    st, res = rpc(A["tok"], "reveal", {"p_game": sg})
    if st != 200 or not isinstance(res, dict): check(f"solo r{rnd_i}: reveal", False, f"{st} {res}"); break
    faker_is_bot = bool(res["faker"].get("is_bot"))
    word_r = res.get("word")
    check(f"solo r{rnd_i}: bots never use the secret word", all(c["clue"].lower() != (word_r or "").lower() for c in botclues), str([c["clue"] for c in botclues]))
    total_votes = sum(c.get("votes", 0) for c in res["clues"])
    check(f"solo r{rnd_i}: bots voted (3 votes counted)", total_votes == 3, f"{total_votes} votes")
    print(f"     r{rnd_i} word={word_r} faker={res['faker']['name']}{' 🤖' if faker_is_bot else ''} caught={res['caught']} ai={ (res.get('ai_suspect') or {}).get('name') } clues=" + ", ".join(f"{c['name']}:{c['clue']}({c['votes']}🗳)" for c in res['clues']))
    seen_bot_faker |= faker_is_bot; seen_human_faker |= not faker_is_bot
    if seen_bot_faker and seen_human_faker and rnd_i >= 2: break
check("solo: the faker can be a bot (seen within 6 rounds)", seen_bot_faker)
check("solo: the faker can be the human (seen within 6 rounds)", seen_human_faker)
print(f"\n{'ALL PASSED' if not fails else str(fails) + ' FAILED'}. Game {gid} (PIN {pin}).")
sys.exit(1 if fails else 0)
PY
