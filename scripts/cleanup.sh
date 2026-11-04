#!/usr/bin/env bash
# =============================================================================
# Limitzz Docker Resource Cleanup Script
# Scoped image and resource garbage collection with zero risk to persistent data.
#
# Preserves:
#   - Current active release image
#   - Previous known-good release image (for rollback)
#   - Any image currently running in active containers
#   - PostgreSQL volumes, Redis data, and shared networks
# =============================================================================

set -euo pipefail

IMAGE_NAME="${IMAGE_NAME:-ghcr.io/rarestpreet/limitzz}"
DEPLOY_DIR="${DEPLOY_DIR:-$([ -d /opt/limitzz ] && echo /opt/limitzz || echo "$PWD")}"
STATE_DIR="${STATE_DIR:-${DEPLOY_DIR}/deploy-state}"

log_info() { echo "[INFO] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [cleanup] $*"; }
log_warn() { echo "[WARN] $(date -u +'%Y-%m-%dT%H:%M:%SZ') [cleanup] $*"; }

log_info "Initiating safe Docker resource cleanup for ${IMAGE_NAME}..."

CURRENT_IMAGE=""
PREVIOUS_IMAGE=""

if [ -f "${STATE_DIR}/current-image" ]; then
  CURRENT_IMAGE="$(cat "${STATE_DIR}/current-image" 2>/dev/null | tr -d '[:space:]' || true)"
fi

if [ -f "${STATE_DIR}/previous-image" ]; then
  PREVIOUS_IMAGE="$(cat "${STATE_DIR}/previous-image" 2>/dev/null | tr -d '[:space:]' || true)"
fi

log_info "Preservation list:"
log_info "  - Active image:   ${CURRENT_IMAGE:-none}"
log_info "  - Rollback image: ${PREVIOUS_IMAGE:-none}"

# Collect images used by currently running containers
RUNNING_IMAGES="$(docker ps --format '{{.Image}}' 2>/dev/null || true)"

# Discover all local tags for the limitzz image repository
ALL_LIMITZZ_IMAGES="$(docker images "${IMAGE_NAME}" --format '{{.Repository}}:{{.Tag}}' 2>/dev/null | grep -v '<none>' || true)"

REMOVED_COUNT=0
PRESERVED_COUNT=0

for img in $ALL_LIMITZZ_IMAGES; do
  # Check if img matches current, previous, or running images
  IS_PROTECTED=false

  if [ -n "$CURRENT_IMAGE" ] && [ "$img" = "$CURRENT_IMAGE" ]; then
    IS_PROTECTED=true
  fi

  if [ -n "$PREVIOUS_IMAGE" ] && [ "$img" = "$PREVIOUS_IMAGE" ]; then
    IS_PROTECTED=true
  fi

  # Check against running container images
  for run_img in $RUNNING_IMAGES; do
    if [ "$img" = "$run_img" ]; then
      IS_PROTECTED=true
      break
    fi
  done

  if [ "$IS_PROTECTED" = true ]; then
    PRESERVED_COUNT=$((PRESERVED_COUNT + 1))
    log_info "Preserving referenced image: ${img}"
  else
    log_info "Removing obsolete image: ${img}"
    docker rmi "$img" 2>/dev/null || log_warn "Could not remove ${img}; may be in use."
    REMOVED_COUNT=$((REMOVED_COUNT + 1))
  fi
done

# Clean dangling images and builder cache safely without touching persistent volumes
log_info "Pruning dangling images and builder cache..."
docker image prune -f >/dev/null 2>&1 || true
docker builder prune -f >/dev/null 2>&1 || true

log_info "Cleanup finished: ${PRESERVED_COUNT} image(s) preserved, ${REMOVED_COUNT} obsolete image(s) processed."
