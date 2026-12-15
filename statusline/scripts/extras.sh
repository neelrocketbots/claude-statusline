#!/bin/bash
# What the engine does not hand a mod: the model-scoped weekly window (from the
# OAuth usage endpoint) and, on an API-key account, spend priced from the
# transcripts. Prints one JSON object. Both answers are cached in the config
# directory, in the same files the shell status line uses, so sessions share them.
# usage: extras.sh <has_limits 0|1> <has_fable 0|1>
has_limits=${1:-0}
has_fable=${2:-0}
now=$(date +%s)
config_dir="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"

# --- model-scoped weekly window ---
usage_cache="$config_dir/.usage-endpoint-cache.json"
keychain_svc="Claude Code-credentials"
if [ "$config_dir" != "$HOME/.claude" ]; then
  keychain_svc="$keychain_svc-$(printf '%s' "$config_dir" | shasum -a 256 | cut -c1-8)"
fi
token=$(security find-generic-password -s "$keychain_svc" -w 2>/dev/null \
  | jq -r '.claudeAiOauth.accessToken // empty' 2>/dev/null)
# The cache is keyed by a hash of the token, so an account switch drops it at once.
token_key=$(printf '%s' "$token" | shasum -a 256 | cut -c1-16)
cache_key_file="$usage_cache.key"
cache_age=$(( now - $(stat -f %m "$usage_cache" 2>/dev/null || echo 0) ))
if [ "$(cat "$cache_key_file" 2>/dev/null)" != "$token_key" ]; then
  rm -f "$usage_cache"; cache_age=999999
fi
# An error body never replaces the cache. The .retry file holds the epoch before
# which no new call is made (the server's Retry-After, else 60 s).
retry_at=$(cat "$usage_cache.retry" 2>/dev/null || echo 0)
if [ -n "$token" ] && [ "$cache_age" -gt 300 ] && [ "$now" -ge "${retry_at:-0}" ] 2>/dev/null; then
  echo $(( now + 60 )) > "$usage_cache.retry"
  # The token goes to curl on stdin, never on its command line.
  if printf 'header = "Authorization: Bearer %s"\n' "$token" \
      | curl -sS --max-time 4 --config - "https://api.anthropic.com/api/oauth/usage" \
          -H "anthropic-beta: oauth-2025-04-20" \
          -D "$usage_cache.hdr" -o "$usage_cache.tmp" 2>/dev/null \
      && jq -e '.limits | type == "array"' "$usage_cache.tmp" >/dev/null 2>&1; then
    mv "$usage_cache.tmp" "$usage_cache"
    printf '%s' "$token_key" > "$cache_key_file"
  else
    ra=$(tr -d '\r' < "$usage_cache.hdr" 2>/dev/null | awk 'tolower($1)=="retry-after:"{print $2}')
    case "$ra" in ''|*[!0-9]*) ra=60 ;; esac
    echo $(( $(date +%s) + ra )) > "$usage_cache.retry"
  fi
  rm -f "$usage_cache.tmp" "$usage_cache.hdr"
fi

fable=null
if [ "$has_fable" = 0 ] && [ -f "$usage_cache" ]; then
  fable=$(jq -r '[.limits[]?
    | select(.kind == "weekly_scoped" and ((.scope.model.display_name // "") | test("Fable|Opus")))
    | .percent] | first // "null"' "$usage_cache" 2>/dev/null)
  case "$fable" in ''|*[!0-9.]*) fable=null ;; esac
fi

# --- API-key billing: spend in place of rate limits ---
api_mode=false
if [ "$has_limits" = 0 ]; then
  if [ -n "$ANTHROPIC_API_KEY$ANTHROPIC_AUTH_TOKEN" ] || [ -z "$token" ]; then api_mode=true; fi
fi
today=null; week=null; levels='[]'
if [ "$api_mode" = true ]; then
  spend_cache="$config_dir/.spend-cache.tsv"
  spend_age=$(( now - $(stat -f %m "$spend_cache" 2>/dev/null || echo 0) ))
  spend_lock="$spend_cache.lock"
  # A lock older than 5 minutes is from a run that died; ignore it.
  lock_age=$(( now - $(stat -f %m "$spend_lock" 2>/dev/null || echo 0) ))
  if [ "$spend_age" -gt 120 ] && { [ ! -e "$spend_lock" ] || [ "$lock_age" -gt 300 ]; }; then
    touch "$spend_lock"
    # Per assistant message -> {id, day, usd}. Rates are $/MTok:
    # [input, output, cache read]; cache writes are 1.25x input (5m)
    # or 2x (1h); fast mode doubles everything.
    cost_jq='
def rates(m):
  if   m|test("fable-5-2|mythos-5-2") then [8,40,0.20]
  elif m|test("fable-5-1|mythos-5-1") then [10,50,0.25]
  elif m|test("fable-5|mythos-5")     then [10,50,1.0]
  elif m|test("opus-5-5")             then [4,20,0.20]
  elif m|test("opus-5|opus-4-[5-9]")  then [5,25,0.5]
  elif m|test("opus")                 then [15,75,1.5]
  elif m|test("sonnet-5-5")           then [2,10,0.10]
  elif m|test("sonnet-5")             then [2,10,0.2]
  elif m|test("sonnet")               then [3,15,0.3]
  elif m|test("haiku-5-5")            then [0.10,0.50,0.01]
  elif m|test("haiku-4")              then [1,5,0.1]
  elif m|test("haiku")                then [0.8,4,0.08]
  else [4,20,0.20] end;
select(.type=="assistant" and .message.usage != null and (.message.model // "") != "<synthetic>")
| .message as $m | $m.usage as $u
| rates($m.model) as $r
| (($u.cache_creation.ephemeral_1h_input_tokens // 0)) as $w1h
| (($u.cache_creation_input_tokens // 0) - $w1h) as $w5m
| (($u.input_tokens//0) + ($u.cache_creation_input_tokens//0) + ($u.cache_read_input_tokens//0)) as $prompt
| (if ($m.model|test("haiku-5-5")) and $prompt > 100000 then [0.5,2.5,0.05] else $r end) as $r
| (if $u.speed == "fast" then 2 else 1 end) as $f
| { id: ($m.id // .uuid), day: (.timestamp | sub("\\.[0-9]+Z$"; "Z") | fromdate | strflocaltime("%F")),
    usd: ($f * ( ($u.input_tokens//0)*$r[0] + $w5m*$r[0]*1.25 + $w1h*$r[0]*2
               + ($u.cache_read_input_tokens//0)*$r[2] + ($u.output_tokens//0)*$r[1] ) / 1e6
          + (($u.server_tool_use.web_search_requests//0) * 0.01)) }'
    find "$config_dir/projects" -name '*.jsonl' -mtime -8 -print0 2>/dev/null \
      | xargs -0 cat 2>/dev/null \
      | jq -c "$cost_jq" 2>/dev/null \
      | jq -s -r 'group_by(.id) | map(last) | group_by(.day)
          | map("\(.[0].day)\t\(map(.usd) | add)") | .[]' > "$spend_cache.tmp" 2>/dev/null \
      && mv "$spend_cache.tmp" "$spend_cache"
    rm -f "$spend_cache.tmp" "$spend_lock"
  fi

  days=""
  i=6; while [ $i -ge 0 ]; do days="$days $(date -r $(( now - i * 86400 )) +%F)"; i=$(( i - 1 )); done
  # Prints: today week level1..level7 (0 = nothing spent, 1-8 = spark height)
  spend=$(awk -F'\t' -v days="$days" '
    BEGIN { n = split(days, D, " "); for (i = 1; i <= n; i++) idx[D[i]] = i }
    $1 in idx { v[idx[$1]] += $2 }
    END {
      max = 0; week = 0
      for (i = 1; i <= n; i++) { week += v[i]; if (v[i] > max) max = v[i] }
      printf "%.4f %.4f", v[n] + 0, week
      for (i = 1; i <= n; i++) {
        l = 0
        if (v[i] > 0 && max > 0) { l = int(v[i] / max * 8 + 0.999); if (l < 1) l = 1; if (l > 8) l = 8 }
        printf " %d", l
      }
    }' "$spend_cache" 2>/dev/null)
  if [ -n "$spend" ]; then
    set -- $spend
    today=$1; week=$2; shift 2
    levels="[$(echo "$*" | tr ' ' ',')]"
  fi
fi

acct=$(basename "$config_dir"); acct=${acct#.}
jq -cn --argjson fable "$fable" --argjson apiMode "$api_mode" --arg acct "$acct" \
  --argjson today "$today" --argjson week "$week" --argjson levels "$levels" \
  '{fable: $fable, apiMode: $apiMode, acct: $acct,
    spend: (if $today == null then null else {today: $today, week: $week, levels: $levels} end)}'
