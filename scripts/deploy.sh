#!/usr/bin/env bash
# =============================================================================
# Limitzz Blue-Green Deployment with Automatic Rollback
#
# Principles:
#   1. Zero downtime: Never stop active application before candidate is verified.
#   2. Atomic Nginx upstream switching between Blue (8081) and Green (8082).
#   3. Automatic rollback on startup failure, health check timeout, or post-switch failure.
#   4. Persistent state management under deploy-state/ (current-image, previous-image, active-slot).
#   5. Preserves existing cloud/local database resilience and db-sync sidecar.
# =============================================================================

set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-$([ -d /opt/limitzz ] && echo /opt/limitzz || echo "$PWD")}"
STATE_DIR="${STATE_DIR:-${DEPLOY_DIR}/deploy-state}"
LOCAL_NGINX_DIR="${DEPLOY_DIR}/nginx"
NGINX_CONF_DIR="${NGINX_CONF_DIR:-/etc/nginx/conf.d}"
COMPOSE_PROJECT="limitzz"

export IMAGE_NAME="${IMAGE_NAME:-ghcr.io/rarestpreet/limitzz}"
export IMAGE_TAG="${IMAGE_TAG:-latest}"
export CANDIDATE_IMAGE="${IMAGE_NAME}:${IMAGE_TAG}"
export SYNC_HOST_DIR="${SYNC_HOST_DIR:-/var/lib/limitzz}"
export SYNC_PG_IMAGE="${SYNC_PG_IMAGE:-postgres:17-alpine}"
export COMPOSE_IGNORE_ORPHANS=True

PULL_IMAGES="${PULL_IMAGES:-true}"
HEALTH_INITIAL_WAIT="${HEALTH_INITIAL_WAIT:-5}"
HEALTH_RETRY_INTERVAL="${HEALTH_RETRY_INTERVAL:-5}"
HEALTH_MAX_WAIT="${HEALTH_MAX_WAIT:-120}"
HEALTH_CONSECUTIVE_SUCCESSES="${HEALTH_CONSECUTIVE_SUCCESSES:-2}"
DEP_WAIT_ATTEMPTS="${DEP_WAIT_ATTEMPTS:-30}"

BLUE_PORT="${BLUE_PORT:-8081}"
GREEN_PORT="${GREEN_PORT:-8082}"

log_info()    { echo "[INFO] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [deploy] $*"; }
log_warn()    { echo "[WARN] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [deploy] $*"; }
log_err()     { echo "[ERROR] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [deploy] $*"; }
log_success() { echo "[SUCCESS] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [deploy] $*"; }
log_failed()  { echo "[FAILED] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [deploy] $*"; }

run_priv() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    "$@"
  fi
}

env_val() { grep -E "^$2=" "$1" 2>/dev/null | head -1 | cut -d '=' -f2- || true; }
compose() { docker compose -p "$COMPOSE_PROJECT" -f "${DEPLOY_DIR}/docker-compose.prod.yml" "$@"; }
db_sync() { docker compose -p "$COMPOSE_PROJECT" -f "${DEPLOY_DIR}/docker-compose.sync.yml" run --rm --no-deps db-sync "$@"; }

DB_KEYS='^(DB_URL|DB_USERNAME|DB_PASSWORD|SPRING_JPA_HIBERNATE_DDL_AUTO)='
REDIS_KEYS='^(REDIS_URL|REDIS_HOST|REDIS_PORT|REDIS_PASSWORD)='

atomic_write() {
  local target_file="$1"
  local content="$2"
  local temp_file="${target_file}.tmp.$$"
  echo "$content" > "$temp_file"
  mv -f "$temp_file" "$target_file"
}

# ---------------------------------------------------------------------------------------------------
# Environment Preparation
# ---------------------------------------------------------------------------------------------------
prepare_env_files() {
  cd "$DEPLOY_DIR"
  if [ ! -f .env.app ] && [ -f .env.cloud ]; then
    log_info "Deriving split layout from legacy .env.cloud / .env.local"
    grep -v -E "$DB_KEYS|$REDIS_KEYS" .env.cloud > .env.app || true
    grep -E "$DB_KEYS" .env.cloud > .env.postgres.cloud || true
    grep -E "$REDIS_KEYS" .env.cloud > .env.redis.cloud || true
    if [ -f .env.local ]; then
      grep -E "$DB_KEYS" .env.local > .env.postgres.local || true
      grep -E "$REDIS_KEYS" .env.local > .env.redis.local || true
    fi
  fi
  [ -f .env.app ] || { log_err "Missing required .env.app"; exit 1; }

  [ -s .env.redis.local ] || echo "REDIS_URL=redis://redis:6379" > .env.redis.local
  if [ -f .env.postgres.local ] && [ -z "$(env_val .env.postgres.local DB_URL)" ]; then
    echo "DB_URL=jdbc:postgresql://postgres:5432/limitzz_db" >> .env.postgres.local
  fi
  chmod 600 .env.* 2>/dev/null || true
}

has_file() { [ -s "$1" ]; }

# ---------------------------------------------------------------------------------------------------
# Dependency Management & Probes
# ---------------------------------------------------------------------------------------------------
ipv6_preflight() {
  local major
  major="$(docker version -f '{{.Server.Version}}' 2>/dev/null | cut -d '.' -f1)"
  if [ "${major:-0}" -lt 27 ] && ! grep -q '"ip6tables"[[:space:]]*:[[:space:]]*true' /etc/docker/daemon.json 2>/dev/null; then
    log_warn "Docker ${major:-unknown} needs \"ip6tables\": true in /etc/docker/daemon.json for container IPv6 egress"
  fi
  if ip -6 route show default 2>/dev/null | grep -q default; then
    log_info "Host IPv6 default route present."
  else
    log_warn "Host has no IPv6 default route; IPv6-only cloud hosts may be unreachable."
  fi
}

ensure_network() {
  if docker network inspect limitzz-network > /dev/null 2>&1; then
    if [ "$(docker network inspect -f '{{.EnableIPv6}}' limitzz-network)" != "true" ]; then
      log_info "Recreating limitzz-network with IPv6 support."
      docker network rm limitzz-network > /dev/null 2>&1 || true
    fi
  fi
  docker network rm limitzz-cloud-network > /dev/null 2>&1 || true
}

probe() {
  docker run --rm --network limitzz-network --env-file "$2" \
    -v "${DEPLOY_DIR}/scripts/probe-deps.sh:/probe-deps.sh:ro" "$SYNC_PG_IMAGE" sh /probe-deps.sh "$1"
}

wait_healthy() {
  local i=0
  until [ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null)" = "healthy" ]; do
    i=$((i + 1))
    if [ "$i" -ge "$DEP_WAIT_ATTEMPTS" ]; then
      log_err "$1 did not become healthy within timeout."
      return 1
    fi
    sleep 2
  done
}

start_local_postgres() {
  has_file .env.postgres.local || { log_err "No .env.postgres.local; local Postgres unavailable."; return 1; }
  compose --env-file .env.postgres.local up -d postgres > /dev/null
  wait_healthy limitzz-postgres
}

start_local_redis() {
  compose up -d redis > /dev/null
  wait_healthy limitzz-redis
}

reconcile_into() {
  [ "$SYNC_ENABLED" = true ] || return 0
  db_sync reconcile "$1"
}

write_sync_env() {
  {
    echo "CLOUD_DB_URL='$(env_val .env.postgres.cloud DB_URL)'"
    echo "CLOUD_DB_USERNAME='$(env_val .env.postgres.cloud DB_USERNAME)'"
    echo "CLOUD_DB_PASSWORD='$(env_val .env.postgres.cloud DB_PASSWORD)'"
    echo "LOCAL_DB_HOST='limitzz-postgres'"
    echo "LOCAL_DB_NAME='limitzz_db'"
    local user; user="$(env_val .env.postgres.local DB_USERNAME)"
    echo "LOCAL_DB_USERNAME='${user:-postgres}'"
    echo "LOCAL_DB_PASSWORD='$(env_val .env.postgres.local DB_PASSWORD)'"
  } > sync.env
  chmod 600 sync.env
  docker run --rm -v "$SYNC_HOST_DIR:/data" -v "${DEPLOY_DIR}/scripts:/src:ro" "$SYNC_PG_IMAGE" \
    sh -c 'mkdir -p /data/bin && cp /src/db-sync.sh /data/bin/db-sync.sh'
}

cleanup_secrets() {
  log_info "Cleaning up temporary secret environment files..."
  rm -f "${DEPLOY_DIR}/.env.app" "${DEPLOY_DIR}/.env.postgres" "${DEPLOY_DIR}/.env.redis" \
        "${DEPLOY_DIR}/.env.postgres.cloud" "${DEPLOY_DIR}/.env.postgres.local" \
        "${DEPLOY_DIR}/.env.redis.cloud" "${DEPLOY_DIR}/.env.redis.local" \
        "${DEPLOY_DIR}/.env.cloud" "${DEPLOY_DIR}/.env.local" "${DEPLOY_DIR}/.env" "${DEPLOY_DIR}/sync.env"
}

# ---------------------------------------------------------------------------------------------------
# Nginx Upstream Switching & Validation
# ---------------------------------------------------------------------------------------------------
switch_nginx_traffic() {
  local target_slot="$1"
  local source_conf="${LOCAL_NGINX_DIR}/${target_slot}.conf"
  local local_active_conf="${LOCAL_NGINX_DIR}/upstream.conf"
  local nginx_upstream_conf="${NGINX_CONF_DIR}/limitzz-upstream.conf"

  log_info "Switching Nginx traffic to ${target_slot}..."

  if [ ! -f "$source_conf" ]; then
    log_err "Upstream template not found: ${source_conf}"
    return 1
  fi

  # 1. Update local canonical upstream.conf
  local tmp_local="${local_active_conf}.tmp.$$"
  cp "$source_conf" "$tmp_local"
  mv -f "$tmp_local" "$local_active_conf"

  # 2. Update system Nginx configuration atomically if Nginx is installed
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

    local tmp_nginx="/tmp/limitzz-upstream.conf.tmp.$$"
    cp "$source_conf" "$tmp_nginx"
    run_priv cp -f "$tmp_nginx" "$nginx_upstream_conf"
    run_priv chmod 644 "$nginx_upstream_conf"
    rm -f "$tmp_nginx"

    log_info "Validating candidate Nginx configuration (nginx -t)..."
    local nginx_test_output
    if ! nginx_test_output=$(run_priv nginx -t 2>&1); then
      log_err "Nginx configuration syntax test failed:"
      echo "$nginx_test_output" | sed 's/^/  [nginx-err] /'
      return 1
    fi

    log_info "Reloading Nginx service..."
    if command -v systemctl >/dev/null 2>&1 && run_priv systemctl is-active --quiet nginx; then
      run_priv systemctl reload nginx
    else
      run_priv nginx -s reload
    fi
    log_info "Nginx reloaded successfully. Traffic now directed to ${target_slot}."
  else
    log_warn "Nginx directory or executable not found on host; local upstream.conf updated."
  fi

  return 0
}

restore_previous_nginx() {
  local prev_slot="$1"
  log_warn "Restoring Nginx traffic to previous slot: ${prev_slot}..."
  switch_nginx_traffic "$prev_slot" || log_err "Failed to restore Nginx to ${prev_slot}!"
}

# ===================================================================================================
# Main Deployment Workflow
# ===================================================================================================
main() {
  log_info "Starting deployment: ${CANDIDATE_IMAGE}"

  prepare_env_files
  trap cleanup_secrets EXIT

  mkdir -p "$STATE_DIR" "$LOCAL_NGINX_DIR"

  # 1. Determine active slot and candidate slot
  ACTIVE_SLOT=""
  CURRENT_IMAGE=""
  PREVIOUS_IMAGE=""

  [ -f "${STATE_DIR}/active-slot" ] && ACTIVE_SLOT="$(cat "${STATE_DIR}/active-slot" | tr -d '[:space:]')"
  [ -f "${STATE_DIR}/current-image" ] && CURRENT_IMAGE="$(cat "${STATE_DIR}/current-image" | tr -d '[:space:]')"
  [ -f "${STATE_DIR}/previous-image" ] && PREVIOUS_IMAGE="$(cat "${STATE_DIR}/previous-image" | tr -d '[:space:]')"

  # Auto-detect if state file is missing
  if [ -z "$ACTIVE_SLOT" ]; then
    if [ "$(docker inspect -f '{{.State.Status}}' limitzz-backend-green 2>/dev/null)" = "running" ]; then
      ACTIVE_SLOT="green"
    elif [ "$(docker inspect -f '{{.State.Status}}' limitzz-backend-blue 2>/dev/null)" = "running" ]; then
      ACTIVE_SLOT="blue"
    elif [ "$(docker inspect -f '{{.State.Status}}' limitzz-backend 2>/dev/null)" = "running" ]; then
      # Transitioning from legacy single-container deployment: legacy runs on 8081, candidate deploys to green on 8082
      ACTIVE_SLOT="legacy"
    else
      ACTIVE_SLOT="none"
    fi
  fi

  if [ "$ACTIVE_SLOT" = "blue" ] || [ "$ACTIVE_SLOT" = "legacy" ]; then
    CANDIDATE_SLOT="green"
    CANDIDATE_PORT="$GREEN_PORT"
  else
    CANDIDATE_SLOT="blue"
    CANDIDATE_PORT="$BLUE_PORT"
  fi

  CANDIDATE_CONTAINER="limitzz-backend-${CANDIDATE_SLOT}"

  log_info "Active slot:    ${ACTIVE_SLOT} (serving traffic)"
  log_info "Candidate slot: ${CANDIDATE_SLOT} (port: ${CANDIDATE_PORT}, container: ${CANDIDATE_CONTAINER})"
  log_info "Candidate image: ${CANDIDATE_IMAGE}"

  atomic_write "${STATE_DIR}/deployment-status" "DEPLOYING"

  # 2. Pull images
  if [ "$PULL_IMAGES" = true ]; then
    log_info "Pulling candidate image ${CANDIDATE_IMAGE}..."
    docker pull -q "${CANDIDATE_IMAGE}" > /dev/null
    docker pull -q "$SYNC_PG_IMAGE" > /dev/null || true
  fi

  # 3. Network and Dependency setup
  ipv6_preflight
  ensure_network
  compose up --no-start postgres > /dev/null 2>&1 || true

  SYNC_ENABLED=false
  LOCAL_PG_OK=false
  if start_local_postgres; then
    LOCAL_PG_OK=true
    if has_file .env.postgres.cloud; then
      write_sync_env
      SYNC_ENABLED=true
    fi
  fi

  PG_TARGET=local
  REDIS_TARGET=local
  if has_file .env.postgres.cloud && probe postgres .env.postgres.cloud; then PG_TARGET=cloud; fi
  if has_file .env.redis.cloud && probe redis .env.redis.cloud; then REDIS_TARGET=cloud; fi
  log_info "Selected database backends: postgres=${PG_TARGET}, redis=${REDIS_TARGET}"

  if [ "$PG_TARGET" = local ] && [ "$LOCAL_PG_OK" != true ]; then
    log_err "Cloud Postgres unavailable and local Postgres failed to start."
    atomic_write "${STATE_DIR}/deployment-status" "FAILED"
    log_failed "Deployment aborted due to missing database dependencies."
    exit 1
  fi

  if [ "$REDIS_TARGET" = local ]; then
    start_local_redis || {
      log_err "Local Redis failed to start."
      atomic_write "${STATE_DIR}/deployment-status" "FAILED"
      log_failed "Deployment aborted."
      exit 1
    }
  fi

  cp ".env.postgres.${PG_TARGET}" .env.postgres
  cp ".env.redis.${REDIS_TARGET}" .env.redis

  # If no active backend is running (fresh installation), reconcile standby database
  if [ "$ACTIVE_SLOT" = "none" ]; then
    reconcile_into "$PG_TARGET" || true
  fi

  # 4. Start candidate container on inactive slot (ACTIVE APPLICATION IS NEVER STOPPED)
  log_info "Starting candidate container ${CANDIDATE_CONTAINER} on ${CANDIDATE_SLOT} slot..."
  docker rm -f "$CANDIDATE_CONTAINER" > /dev/null 2>&1 || true

  if [ "$CANDIDATE_SLOT" = "blue" ]; then
    BLUE_IMAGE="${CANDIDATE_IMAGE}" compose --env-file ".env.postgres" up -d --no-deps backend-blue > /dev/null
  else
    GREEN_IMAGE="${CANDIDATE_IMAGE}" compose --env-file ".env.postgres" up -d --no-deps backend-green > /dev/null
  fi

  # 5. Pre-switch Candidate Health Verification
  log_info "Verifying health of candidate container ${CANDIDATE_CONTAINER}..."
  if ! bash "${DEPLOY_DIR}/scripts/health-check.sh" "$CANDIDATE_SLOT" "$CANDIDATE_CONTAINER"; then
    log_err "Candidate health check failed."
    log_info "Preserving existing production traffic on ${ACTIVE_SLOT}."
    log_info "Removing failed candidate container ${CANDIDATE_CONTAINER}."
    docker logs --tail 40 "$CANDIDATE_CONTAINER" 2>&1 | sed 's/^/  [failure-log] /' || true
    docker rm -f "$CANDIDATE_CONTAINER" > /dev/null 2>&1 || true
    atomic_write "${STATE_DIR}/deployment-status" "FAILED"
    log_failed "Deployment aborted: candidate container did not become healthy."
    exit 1
  fi
  log_info "Candidate health check passed."

  # 6. Switch Nginx Traffic to Candidate Slot
  if ! switch_nginx_traffic "$CANDIDATE_SLOT"; then
    log_err "Nginx configuration switch failed."
    if [ "$ACTIVE_SLOT" != "none" ] && [ "$ACTIVE_SLOT" != "legacy" ]; then
      restore_previous_nginx "$ACTIVE_SLOT"
    fi
    docker rm -f "$CANDIDATE_CONTAINER" > /dev/null 2>&1 || true
    atomic_write "${STATE_DIR}/deployment-status" "FAILED"
    log_failed "Deployment aborted: Nginx switch failed."
    exit 1
  fi

  # 7. Post-switch Production Verification
  log_info "Verifying production endpoint through Nginx..."
  if command -v nginx >/dev/null 2>&1; then
    if ! HEALTH_INITIAL_WAIT=2 HEALTH_MAX_WAIT=20 bash "${DEPLOY_DIR}/scripts/health-check.sh" production; then
      log_err "Production endpoint verification failed after traffic switch! Initiating automatic rollback..."
      if [ "$ACTIVE_SLOT" != "none" ] && [ "$ACTIVE_SLOT" != "legacy" ]; then
        restore_previous_nginx "$ACTIVE_SLOT"
        bash "${DEPLOY_DIR}/scripts/health-check.sh" "$ACTIVE_SLOT" "limitzz-backend-${ACTIVE_SLOT}" || true
      fi
      docker rm -f "$CANDIDATE_CONTAINER" > /dev/null 2>&1 || true
      atomic_write "${STATE_DIR}/deployment-status" "ROLLED_BACK"
      log_failed "Deployment rolled back automatically: production verification failed."
      exit 1
    fi
    log_info "Production verification passed."
  fi

  # 8. Commit Deployment State
  log_info "Committing deployment state..."
  if [ -n "$CURRENT_IMAGE" ]; then
    atomic_write "${STATE_DIR}/previous-image" "$CURRENT_IMAGE"
  fi
  atomic_write "${STATE_DIR}/current-image" "$CANDIDATE_IMAGE"
  atomic_write "${STATE_DIR}/active-slot" "$CANDIDATE_SLOT"
  atomic_write "${STATE_DIR}/deployment-status" "DEPLOYED"

  # Retain previous container for fast rollback:
  # In warm standby mode (KEEP_PREVIOUS_RUNNING=true), keep it running for < 1s instant rollback.
  # Otherwise, gracefully stop it to release EC2 memory while keeping image & container ready.
  if [ "$ACTIVE_SLOT" = "blue" ] || [ "$ACTIVE_SLOT" = "green" ]; then
    PREV_CONTAINER="limitzz-backend-${ACTIVE_SLOT}"
    if [ "${KEEP_PREVIOUS_RUNNING:-false}" = "true" ]; then
      log_info "Warm standby enabled: keeping ${PREV_CONTAINER} running for instant (< 1s) rollback."
    else
      log_info "Cold standby mode: stopping ${PREV_CONTAINER} to release EC2 memory (container & image preserved)..."
      docker stop -t 10 "$PREV_CONTAINER" >/dev/null 2>&1 || true
    fi
    log_info "Previous ${ACTIVE_SLOT} version retained for rollback."
  elif [ "$ACTIVE_SLOT" = "legacy" ]; then
    log_info "Cleaning up legacy single-container limitzz-backend..."
    docker rm -f limitzz-backend >/dev/null 2>&1 || true
  fi

  # 9. Continuous database sync sidecar
  if [ "$SYNC_ENABLED" = true ]; then
    db_sync mark-active "$PG_TARGET"
    echo "SYNC_ACTIVE='$PG_TARGET'" >> sync.env
    docker compose -p "$COMPOSE_PROJECT" -f "${DEPLOY_DIR}/docker-compose.sync.yml" up -d db-sync > /dev/null
    log_info "db-sync running: active=${PG_TARGET}, snapshots in ${SYNC_HOST_DIR}/snapshots"
  fi

  # 10. Resource Cleanup
  if [ -f "${DEPLOY_DIR}/scripts/cleanup.sh" ]; then
    bash "${DEPLOY_DIR}/scripts/cleanup.sh" || log_warn "Non-critical cleanup encounter."
  fi

  log_success "Deployment completed successfully. ${CANDIDATE_SLOT} is now ACTIVE (${CANDIDATE_IMAGE})."
}

main "$@"
