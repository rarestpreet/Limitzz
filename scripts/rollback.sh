#!/usr/bin/env bash
# =============================================================================
# Limitzz Rollback Script (Manual & Automatic)
# Restores production traffic to the previous known-good release and slot.
#
# Usage:
#   sudo bash scripts/rollback.sh [target_slot]
# Examples:
#   sudo bash scripts/rollback.sh
#   sudo bash scripts/rollback.sh blue
#   sudo bash scripts/rollback.sh green
# =============================================================================

set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-$([ -d /opt/limitzz ] && echo /opt/limitzz || echo "$PWD")}"
STATE_DIR="${STATE_DIR:-${DEPLOY_DIR}/deploy-state}"
COMPOSE_PROJECT="limitzz"
NGINX_CONF_DIR="${NGINX_CONF_DIR:-/etc/nginx/conf.d}"
LOCAL_NGINX_DIR="${DEPLOY_DIR}/nginx"

log_info()    { echo "[INFO] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [rollback] $*"; }
log_warn()    { echo "[WARN] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [rollback] $*"; }
log_err()     { echo "[ERROR] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [rollback] $*"; }
log_success() { echo "[SUCCESS] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [rollback] $*"; }

run_priv() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    "$@"
  fi
}

compose() {
  docker compose -p "$COMPOSE_PROJECT" -f "${DEPLOY_DIR}/docker-compose.prod.yml" "$@"
}

atomic_write() {
  local target_file="$1"
  local content="$2"
  local temp_file="${target_file}.tmp.$$"
  echo "$content" > "$temp_file"
  mv -f "$temp_file" "$target_file"
}

# 1. State extraction
if [ ! -d "$STATE_DIR" ]; then
  mkdir -p "$STATE_DIR"
fi

ACTIVE_SLOT=""
CURRENT_IMAGE=""
PREVIOUS_IMAGE=""

[ -f "${STATE_DIR}/active-slot" ] && ACTIVE_SLOT="$(cat "${STATE_DIR}/active-slot" | tr -d '[:space:]')"
[ -f "${STATE_DIR}/current-image" ] && CURRENT_IMAGE="$(cat "${STATE_DIR}/current-image" | tr -d '[:space:]')"
[ -f "${STATE_DIR}/previous-image" ] && PREVIOUS_IMAGE="$(cat "${STATE_DIR}/previous-image" | tr -d '[:space:]')"

log_info "Current deployment state:"
log_info "  - Active slot:    ${ACTIVE_SLOT:-unknown}"
log_info "  - Current image:  ${CURRENT_IMAGE:-unknown}"
log_info "  - Previous image: ${PREVIOUS_IMAGE:-unknown}"

# 2. Determine target rollback slot
EXPLICIT_TARGET="${1:-}"

if [ -n "$EXPLICIT_TARGET" ]; then
  TARGET_SLOT="$EXPLICIT_TARGET"
else
  if [ "$ACTIVE_SLOT" = "green" ]; then
    TARGET_SLOT="blue"
  else
    TARGET_SLOT="green"
  fi
fi

TARGET_CONTAINER="limitzz-backend-${TARGET_SLOT}"
log_info "Target rollback slot selected: ${TARGET_SLOT} (container: ${TARGET_CONTAINER})"

# Determine target image
TARGET_IMAGE="${PREVIOUS_IMAGE}"
if [ -z "$TARGET_IMAGE" ]; then
  log_warn "No previous-image recorded in state. Attempting to use existing container or current-image."
  TARGET_IMAGE="${CURRENT_IMAGE}"
fi

# 3. Ensure target container is running
TARGET_STATUS="$(docker inspect -f '{{.State.Status}}' "$TARGET_CONTAINER" 2>/dev/null || echo "missing")"

if [ "$TARGET_STATUS" != "running" ]; then
  log_info "Container ${TARGET_CONTAINER} is not running (status: ${TARGET_STATUS}). Starting service backend-${TARGET_SLOT}..."
  if [ "$TARGET_SLOT" = "blue" ]; then
    export BLUE_IMAGE="${TARGET_IMAGE}"
    compose up -d --no-deps backend-blue
  else
    export GREEN_IMAGE="${TARGET_IMAGE}"
    compose up -d --no-deps backend-green
  fi
else
  log_info "Container ${TARGET_CONTAINER} is already running."
fi

# 4. Verify target slot health before switching traffic
log_info "Verifying health of rollback target slot: ${TARGET_SLOT}..."
if [ -f "${DEPLOY_DIR}/scripts/health-check.sh" ]; then
  HEALTH_INITIAL_WAIT=2 HEALTH_MAX_WAIT=60 bash "${DEPLOY_DIR}/scripts/health-check.sh" "$TARGET_SLOT" "$TARGET_CONTAINER"
else
  log_warn "health-check.sh not found at ${DEPLOY_DIR}/scripts/health-check.sh; performing bounded inline curl probe..."
  PORT="8081"
  [ "$TARGET_SLOT" = "green" ] && PORT="8082"
  probe_i=0
  until curl -s "http://127.0.0.1:${PORT}/actuator/health" | grep -q '"status"[[:space:]]*:[[:space:]]*"UP"'; do
    probe_i=$((probe_i + 1))
    if [ "$probe_i" -ge 15 ]; then
      log_err "Inline health check probe failed for slot ${TARGET_SLOT} on port ${PORT}."
      exit 1
    fi
    sleep 2
  done
fi
log_info "Rollback candidate container ${TARGET_CONTAINER} is HEALTHY."

# 5. Switch Nginx traffic back to target slot
SOURCE_CONF="${LOCAL_NGINX_DIR}/${TARGET_SLOT}.conf"
if [ ! -f "$SOURCE_CONF" ]; then
  log_err "Missing Nginx source config for ${TARGET_SLOT} at ${SOURCE_CONF}"
  exit 1
fi

UPSTREAM_CONF_TARGET="${NGINX_CONF_DIR}/limitzz-upstream.conf"
LOCAL_ACTIVE_CONF="${LOCAL_NGINX_DIR}/upstream.conf"

# Update local upstream.conf atomically
TMP_LOCAL="${LOCAL_ACTIVE_CONF}.tmp.$$"
cp "$SOURCE_CONF" "$TMP_LOCAL"
mv -f "$TMP_LOCAL" "$LOCAL_ACTIVE_CONF"

if [ -d "$NGINX_CONF_DIR" ] && command -v nginx >/dev/null 2>&1; then
  # Ensure /etc/nginx/sites-available/limitzz and sites-enabled/limitzz are created and active
  if [ -d "/etc/nginx/sites-available" ]; then
    log_info "Synchronizing /etc/nginx/sites-available/limitzz..."
    run_priv cp "${LOCAL_NGINX_DIR}/limitzz.conf" /etc/nginx/sites-available/limitzz
    run_priv mkdir -p /etc/nginx/sites-enabled
    run_priv ln -sf /etc/nginx/sites-available/limitzz /etc/nginx/sites-enabled/limitzz
    for superseded in default rlaas; do
      if [ -f "/etc/nginx/sites-enabled/${superseded}" ] || [ -L "/etc/nginx/sites-enabled/${superseded}" ]; then
        log_info "Disabling superseded /etc/nginx/sites-enabled/${superseded}..."
        run_priv rm -f "/etc/nginx/sites-enabled/${superseded}"
      fi
    done
  fi

  TMP_NGINX="/tmp/limitzz-upstream.conf.tmp.$$"
  cp "$SOURCE_CONF" "$TMP_NGINX"
  run_priv cp -f "$TMP_NGINX" "$UPSTREAM_CONF_TARGET"
  run_priv chmod 644 "$UPSTREAM_CONF_TARGET"
  rm -f "$TMP_NGINX"

  log_info "Validating restored Nginx configuration (nginx -t)..."
  local nginx_test_output
  if ! nginx_test_output=$(run_priv nginx -t 2>&1); then
    log_err "Restored Nginx configuration test failed:"
    echo "$nginx_test_output" | sed 's/^/  [nginx-err] /'
    exit 1
  fi

  log_info "Reloading Nginx service..."
  if command -v systemctl >/dev/null 2>&1 && run_priv systemctl is-active --quiet nginx; then
    run_priv systemctl reload nginx
  else
    run_priv nginx -s reload
  fi
else
  log_warn "Nginx not detected in standard system path. Local upstream.conf updated."
fi

# 6. Verify production endpoint after switch
log_info "Verifying production endpoint after rollback traffic switch..."
if command -v nginx >/dev/null 2>&1 && [ -f "${DEPLOY_DIR}/scripts/health-check.sh" ]; then
  HEALTH_INITIAL_WAIT=1 HEALTH_MAX_WAIT=20 bash "${DEPLOY_DIR}/scripts/health-check.sh" production || {
    log_warn "Production endpoint probe failed or not bound to port 80 locally."
  }
fi

# 7. Update deployment state atomically
atomic_write "${STATE_DIR}/active-slot" "$TARGET_SLOT"
atomic_write "${STATE_DIR}/deployment-status" "ROLLED_BACK"

if [ -n "$TARGET_IMAGE" ]; then
  # Swap image pointers so subsequent rollback or state inspection remains coherent
  atomic_write "${STATE_DIR}/previous-image" "${CURRENT_IMAGE:-none}"
  atomic_write "${STATE_DIR}/current-image" "$TARGET_IMAGE"
fi

log_success "Rollback completed successfully. Production traffic restored to ${TARGET_SLOT} (${TARGET_IMAGE:-current})."
