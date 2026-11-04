#!/usr/bin/env bash
# =============================================================================
# Limitzz Application Health Verification Script
# Validates container health, process status, and Spring Boot Actuator readiness.
#
# Usage:
#   bash scripts/health-check.sh [slot|url] [container_name]
# Examples:
#   bash scripts/health-check.sh blue limitzz-backend-blue
#   bash scripts/health-check.sh green limitzz-backend-green
#   bash scripts/health-check.sh production
#   bash scripts/health-check.sh http://127.0.0.1:8081/actuator/health limitzz-backend-blue
# =============================================================================

set -euo pipefail

INITIAL_WAIT="${HEALTH_INITIAL_WAIT:-5}"
RETRY_INTERVAL="${HEALTH_RETRY_INTERVAL:-5}"
MAX_WAIT="${HEALTH_MAX_WAIT:-120}"
CONSECUTIVE_SUCCESSES="${HEALTH_CONSECUTIVE_SUCCESSES:-2}"

BLUE_PORT="${BLUE_PORT:-8081}"
GREEN_PORT="${GREEN_PORT:-8082}"
PROD_PORT="${PROD_PORT:-80}"

TARGET="${1:-blue}"
CONTAINER_NAME="${2:-}"
HOST_HEADER=""

case "$TARGET" in
  blue)
    CHECK_URL="http://127.0.0.1:${BLUE_PORT}/actuator/health"
    [ -z "$CONTAINER_NAME" ] && CONTAINER_NAME="limitzz-backend-blue"
    ;;
  green)
    CHECK_URL="http://127.0.0.1:${GREEN_PORT}/actuator/health"
    [ -z "$CONTAINER_NAME" ] && CONTAINER_NAME="limitzz-backend-green"
    ;;
  production|prod)
    CHECK_URL="http://127.0.0.1:${PROD_PORT}/actuator/health"
    HOST_HEADER="${HOST_HEADER:-limitzz.duckdns.org}"
    ;;
  http://*|https://*)
    CHECK_URL="$TARGET"
    ;;
  *)
    CHECK_URL="http://127.0.0.1:${TARGET}/actuator/health"
    ;;
esac

log_info() { echo "[INFO] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [health-check] $*"; }
log_warn() { echo "[WARN] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [health-check] $*"; }
log_err()  { echo "[ERROR] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [health-check] $*"; }

log_info "Initiating health check on target: ${CHECK_URL} (container: ${CONTAINER_NAME:-none})"
log_info "Configuration: initial_wait=${INITIAL_WAIT}s, retry_interval=${RETRY_INTERVAL}s, max_wait=${MAX_WAIT}s, required_successes=${CONSECUTIVE_SUCCESSES}"

if [ "$INITIAL_WAIT" -gt 0 ]; then
  sleep "$INITIAL_WAIT"
fi

START_TIME=$(date +%s)
SUCCESS_COUNT=0
ATTEMPT=0

while true; do
  ATTEMPT=$((ATTEMPT + 1))
  CURRENT_TIME=$(date +%s)
  ELAPSED=$((CURRENT_TIME - START_TIME))

  if [ "$ELAPSED" -ge "$MAX_WAIT" ]; then
    log_err "Health verification timed out after ${ELAPSED}s (${ATTEMPT} attempts)."
    if [ -n "$CONTAINER_NAME" ] && command -v docker >/dev/null 2>&1; then
      log_err "Recent logs from container ${CONTAINER_NAME}:"
      docker logs --tail 30 "$CONTAINER_NAME" 2>&1 | sed 's/^/  [container-log] /' || true
    fi
    exit 1
  fi

  # 1. Container health and crash check (if container is tracked)
  if [ -n "$CONTAINER_NAME" ] && command -v docker >/dev/null 2>&1; then
    CONTAINER_STATUS="$(docker inspect -f '{{.State.Status}}' "$CONTAINER_NAME" 2>/dev/null || echo "missing")"
    RESTART_COUNT="$(docker inspect -f '{{.RestartCount}}' "$CONTAINER_NAME" 2>/dev/null || echo 0)"

    if [ "$CONTAINER_STATUS" = "exited" ] || [ "$CONTAINER_STATUS" = "dead" ]; then
      log_err "Container ${CONTAINER_NAME} has crashed or stopped (status: ${CONTAINER_STATUS})."
      docker logs --tail 30 "$CONTAINER_NAME" 2>&1 | sed 's/^/  [container-log] /' || true
      exit 1
    fi

    if [ "$RESTART_COUNT" -gt 2 ]; then
      log_err "Container ${CONTAINER_NAME} restarted ${RESTART_COUNT} times during startup. Aborting."
      docker logs --tail 30 "$CONTAINER_NAME" 2>&1 | sed 's/^/  [container-log] /' || true
      exit 1
    fi
  fi

  # 2. HTTP Actuator probe
  HTTP_CODE=""
  RESPONSE_BODY=""
  if [ -n "$HOST_HEADER" ]; then
    CURL_OUT="$(curl -s -w "\n%{http_code}" -H "Host: ${HOST_HEADER}" --connect-timeout 2 --max-time 4 "$CHECK_URL" 2>/dev/null || true)"
  else
    CURL_OUT="$(curl -s -w "\n%{http_code}" --connect-timeout 2 --max-time 4 "$CHECK_URL" 2>/dev/null || true)"
  fi

  if [ -n "$CURL_OUT" ]; then
    HTTP_CODE="$(echo "$CURL_OUT" | tail -n1)"
    RESPONSE_BODY="$(echo "$CURL_OUT" | sed '$d')"
  fi

  if [ "$HTTP_CODE" = "200" ] && echo "$RESPONSE_BODY" | grep -q '"status"[[:space:]]*:[[:space:]]*"UP"'; then
    SUCCESS_COUNT=$((SUCCESS_COUNT + 1))
    log_info "Attempt ${ATTEMPT} (${ELAPSED}s): HTTP ${HTTP_CODE} - status UP (${SUCCESS_COUNT}/${CONSECUTIVE_SUCCESSES} consecutive passes)"
    if [ "$SUCCESS_COUNT" -ge "$CONSECUTIVE_SUCCESSES" ]; then
      log_info "Health verification PASSED for ${CHECK_URL} after ${ELAPSED}s."
      exit 0
    fi
  else
    if [ "$SUCCESS_COUNT" -gt 0 ]; then
      log_warn "Intermittent failure detected. Resetting consecutive pass counter."
    fi
    SUCCESS_COUNT=0
    log_info "Attempt ${ATTEMPT} (${ELAPSED}s): Endpoint not ready yet (HTTP ${HTTP_CODE:-conn_failed})"
  fi

  sleep "$RETRY_INTERVAL"
done
