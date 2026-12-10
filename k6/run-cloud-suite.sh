#!/usr/bin/env bash
# Runs the Limitzz cloud tests in a fixed order and labels every result with who measured it.
# Same script for both client locations; only CLIENT_LABEL differs. Accounts are created by the workflow phase
# itself (sign-up abuse test) and saved to k6/results/accounts-<client>.json for the later phases.
#
#   PHASE=workflow  server config 1 (default quotas, SIGNUP_ABUSE=ENFORCE)   feature workflow incl. sign-up rules, quota end
#   PHASE=bench     server config 2 (raised quotas)                          smoke, concurrency, latency, capacity
#   PHASE=loadshed  server config 3 (raised quotas + LOAD_SHED=ENFORCE and low thresholds)   load shedding
#   PHASE=failmode  any config; needs REDIS_STOP_CMD / REDIS_START_CMD       FAIL_OPEN / FAIL_CLOSED with Redis down
#
#   BASE_URL=https://limitzz.duckdns.org \
#   CLIENT_LABEL="home laptop, India -> ap-south-1"            # or "ec2 c6i.large ap-south-1 same VPC"
#   TARGET_LABEL="ec2 c6i.large ap-south-1, nginx+app+pg+redis, TLS" \
#   PHASE=workflow ./k6/run-cloud-suite.sh
#
# Run from the RLaaS repo root. Optional: RUN_LABEL, RATES="200 500 1000", STEPS="500,1000,...", FLOOD=1 (workflow:
# locks this client's IP out of login ~15 min), SIGNUP_MODE=shadow, EXPECT_TENANT_SHED=1 (loadshed from the EC2 client),
# PRESSURE_VUS=300, REDIS_STOP_CMD="ssh ubuntu@host docker stop limitzz-redis", REDIS_START_CMD="... docker start limitzz-redis".
set -euo pipefail
: "${BASE_URL:?}" "${PHASE:?workflow, bench, loadshed or failmode}" "${CLIENT_LABEL:?describe where k6 runs}" "${TARGET_LABEL:?describe the server}"
ulimit -n 65535 2>/dev/null || echo "warning: could not raise the open-file limit" >&2
slug=$(echo "$CLIENT_LABEL" | tr -c "A-Za-z0-9\n" "-" | sed "s/-*$//" | cut -c1-24)
RUN_LABEL="${RUN_LABEL:-${slug}-$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p k6/results
ACCOUNTS_FILE="${ACCOUNTS_FILE:-$(pwd)/k6/results/accounts-${slug}.json}"
COMMON=(-e "BASE_URL=$BASE_URL" -e "CLIENT_LABEL=$CLIENT_LABEL" -e "TARGET_LABEL=$TARGET_LABEL")
use_accounts() { [ -s "$ACCOUNTS_FILE" ] || { echo "no accounts yet: run PHASE=workflow first from this client ($ACCOUNTS_FILE)" >&2; exit 1; }
                 COMMON+=(-e "ACCOUNTS_FILE=$ACCOUNTS_FILE"); }
curl -fsS "$BASE_URL/actuator/health" >/dev/null || { echo "server not healthy at $BASE_URL" >&2; exit 1; }
echo "limits on server: $(curl -fsS "$BASE_URL/limits")"
k() { k6 run --quiet --no-usage-report "${COMMON[@]}" "$@"; }

case "$PHASE" in
  workflow)
    if [ -s "$ACCOUNTS_FILE" ]; then
      echo "reusing accounts from $ACCOUNTS_FILE (no sign-up test: delete the file to sign up again)"; use_accounts
    fi
    log="k6/results/${RUN_LABEL}-workflow.log"
    k -e "RUN_LABEL=$RUN_LABEL" -e "FLOOD=${FLOOD:-0}" -e "SIGNUP_MODE=${SIGNUP_MODE:-enforce}" -e "EDGE=${EDGE:-nginx}" k6/cloud-workflow.js 2>&1 | tee "$log" || true
    raw=$(grep -h "ACCOUNTS_JSON" "$log" | head -1 | sed -E 's/^.*ACCOUNTS_JSON //; s/" *source=console.*$//; s/\\"/"/g') || true
    if [ -n "$raw" ] && [ ! -s "$ACCOUNTS_FILE" ]; then echo "$raw" > "$ACCOUNTS_FILE"; chmod 600 "$ACCOUNTS_FILE"; echo "saved accounts to $ACCOUNTS_FILE"; fi ;;
  bench)
    use_accounts
    run() { local name=$1; shift
      echo "=== $name"; k -e "RUN_LABEL=${RUN_LABEL}-$name" "$@" k6/cloud-benchmark.js || true
      sleep 20; }
    run smoke       -e SCENARIO=smoke
    run concurrency -e SCENARIO=concurrency -e CONCURRENCY=500
    for r in ${RATES:-200 500 1000}; do run "latency-$r" -e SCENARIO=latency -e "RATE=$r" -e DURATION=3m; done
    run capacity    -e SCENARIO=capacity -e "STEPS=${STEPS:-500,1000,2000,3000,4000,6000}" ;;
  loadshed)
    use_accounts
    k -e "RUN_LABEL=$RUN_LABEL" -e "EXPECT_TENANT_SHED=${EXPECT_TENANT_SHED:-0}" -e "PRESSURE_VUS=${PRESSURE_VUS:-300}" k6/cloud-loadshed.js || true ;;
  failmode)
    use_accounts
    : "${REDIS_STOP_CMD:?command that stops Redis on the server}" "${REDIS_START_CMD:?command that starts it again}"
    log="k6/results/${RUN_LABEL}-failmode.log"
    k -e STAGE=before k6/cloud-failmode.js 2>&1 | tee "$log" || true
    st=$(mktemp); grep -h "FAILMODE_STATE" "$log" | head -1 | sed -E 's/^.*FAILMODE_STATE //; s/" *source=console.*$//; s/\\"/"/g' > "$st"
    [ -s "$st" ] || { echo "stage 'before' did not produce state" >&2; exit 1; }
    sh -c "$REDIS_STOP_CMD"; sleep 6
    k -e STAGE=during -e "FAILMODE_STATE=$st" k6/cloud-failmode.js || true
    sh -c "$REDIS_START_CMD"
    for _ in $(seq 1 30); do curl -fsS "$BASE_URL/actuator/health" >/dev/null 2>&1 && break; sleep 2; done
    k -e STAGE=after -e "FAILMODE_STATE=$st" k6/cloud-failmode.js || true
    rm -f "$st" ;;
  *) echo "PHASE must be workflow, bench, loadshed or failmode" >&2; exit 2 ;;
esac
echo "results: k6/results/${RUN_LABEL}*"
