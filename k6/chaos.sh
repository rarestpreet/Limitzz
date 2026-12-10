#!/usr/bin/env bash
# E3 chaos run: drives k6/e2e-workload.js in chaos mode while Redis and PostgreSQL are stopped or slowed.
# Local stack only (docker compose). Every phase must end with zero 5xx (k6 threshold e2e_5xx_errors rate==0).
#
# Timeline (seconds after traffic starts):
#   0-20    normal
#   20-40   Redis stopped (connection refused)        -> fail-open / fail-closed answers, no 5xx
#   40-55   Redis back, recovery
#   55-75   slow Redis (CLIENT PAUSE 250 ms, repeated)  -> slower answers, no 5xx
#   80      SCRIPT FLUSH (scripts lost)                 -> NOSCRIPT reload, no 5xx
# The backend runs with a 1-row history queue and bans after 10 refusals, so attackers raise many level changes.
#   85-115  PostgreSQL stopped                          -> cached keys and policies keep answering; history rows
#                                                          fail and the (shrunk) history queue fills and drops
#   115-150 PostgreSQL back, recovery
set -euo pipefail
cd "$(dirname "$0")/.."

log() { printf '[chaos %s] %s\n' "$(date +%H:%M:%S)" "$*"; }

wait_healthy() {
  for _ in $(seq 1 60); do
    if curl -fs http://localhost:8081/actuator/health >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  log "backend did not become healthy"; exit 1
}

log "recreating backend with a 1-row red zone history queue"
LIMITZZ_RED_ZONE_HISTORY_QUEUE=1 LIMITZZ_BAN_STRIKE_THRESHOLD=10 docker compose up -d --no-deps backend >/dev/null
wait_healthy

mkdir -p k6/reports
k6 run -e K6_MODE=chaos -e CHAOS_DURATION=150s k6/e2e-workload.js 2>&1 | tee k6/reports/chaos-latest.log &
K6_PID=$!

# Wait for setup to finish (the traffic scenario starts right after)
sleep 8
log "phase 1: normal traffic"; sleep 20
log "phase 2: Redis stopped"; docker compose stop redis >/dev/null; sleep 20
log "phase 3: Redis started"; docker compose start redis >/dev/null; sleep 15
log "phase 4: slow Redis"
end=$((SECONDS + 20))
while [ $SECONDS -lt $end ]; do
  docker compose exec -T redis redis-cli CLIENT PAUSE 250 ALL >/dev/null 2>&1 || true
  sleep 0.3
done
log "phase 5: recovery"; sleep 5
log "phase 5b: SCRIPT FLUSH"; docker compose exec -T redis redis-cli SCRIPT FLUSH >/dev/null; sleep 5
log "phase 6: PostgreSQL stopped"; docker compose stop postgres >/dev/null; sleep 30
log "phase 7: PostgreSQL started"; docker compose start postgres >/dev/null

wait "$K6_PID" || STATUS=$?
log "firewall status: $(curl -s http://localhost:8081/actuator/firewall)"
docker compose logs --no-log-prefix backend > k6/reports/chaos-backend.log 2>&1 || true
log "backend log saved to k6/reports/chaos-backend.log"
log "restoring the default history queue"
docker compose up -d --no-deps backend >/dev/null
exit "${STATUS:-0}"
