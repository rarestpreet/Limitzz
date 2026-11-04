#!/bin/sh
# Bounded connectivity probe for a single dependency, run inside a postgres:17-alpine container.
#
#   probe-deps.sh postgres   uses DB_URL, DB_USERNAME, DB_PASSWORD   (authenticates and runs SELECT 1)
#   probe-deps.sh redis      uses REDIS_URL                          (authenticates and expects PONG)
#
# Exits 0 when the dependency answers correctly within PROBE_ATTEMPTS tries, 1 otherwise. Never loops forever.

set -u

PROBE_ATTEMPTS="${PROBE_ATTEMPTS:-3}"
PROBE_TIMEOUT="${PROBE_TIMEOUT:-8}"
PROBE_BACKOFF="${PROBE_BACKOFF:-3}"

log() { echo "[probe] $*"; }

probe_postgres() {
  url="${DB_URL:-}"
  [ -n "$url" ] || { log "DB_URL is not set"; return 1; }
  url="${url#jdbc:}"; url="${url#postgresql://}"
  hostport="${url%%/*}"; rest="${url#*/}"; db="${rest%%\?*}"
  params=""; case "$rest" in *\?*) params="${rest#*\?}" ;; esac
  case "$hostport" in
    \[*\]:*) host="${hostport%%]:*}"; host="${host#[}"; port="${hostport##*]:}" ;;
    *:*)     host="${hostport%%:*}"; port="${hostport##*:}" ;;
    *)       host="$hostport"; port=5432 ;;
  esac
  user="${DB_USERNAME:-}"; pass="${DB_PASSWORD:-}"; sslmode=prefer
  old_ifs="$IFS"; IFS='&'
  for kv in $params; do
    case "$kv" in
      sslmode=*) sslmode="${kv#sslmode=}" ;;
      user=*) [ -n "$user" ] || user="${kv#user=}" ;;
      password=*) [ -n "$pass" ] || pass="${kv#password=}" ;;
    esac
  done
  IFS="$old_ifs"

  if ! getent hosts "$host" > /dev/null 2>&1; then
    log "postgres: cannot resolve $host"
    return 1
  fi
  log "postgres: $host:$port/$db resolves to $(getent hosts "$host" | awk '{print $1}' | head -1)"
  out="$(PGPASSWORD="$pass" PGCONNECT_TIMEOUT="$PROBE_TIMEOUT" \
    psql "host=$host port=$port dbname=$db user=$user sslmode=$sslmode" -X -q -t -A -c 'select 1' 2>&1)"
  if [ "$out" = "1" ]; then
    log "postgres: OK"
    return 0
  fi
  log "postgres: $(echo "$out" | head -2 | tr '\n' ' ')"
  return 1
}

probe_redis() {
  [ -n "${REDIS_URL:-}" ] || { log "REDIS_URL is not set"; return 1; }
  command -v redis-cli > /dev/null 2>&1 || apk add --no-cache redis > /dev/null 2>&1 || { log "redis: cannot install redis-cli"; return 1; }
  # redis://:password@host means "password only" to the backend's client (AUTH <password>, i.e. user
  # default), but redis-cli sends an empty username and fails with WRONGPASS. Make the user explicit.
  url="$REDIS_URL"
  case "$url" in
    *://:*) url="${url%%://:*}://default:${url#*://:}" ;;
  esac
  # redis-cli exits 0 even on authentication errors, so the reply itself must be PONG
  out="$(timeout "$PROBE_TIMEOUT" redis-cli -u "$url" --no-auth-warning ping 2>&1)"
  if [ "$(echo "$out" | tail -1)" = "PONG" ]; then
    log "redis: OK"
    return 0
  fi
  log "redis: ${out:-no reply within ${PROBE_TIMEOUT}s}" | tr '\n' ' '; echo
  return 1
}

target="${1:-}"
case "$target" in
  postgres|redis) ;;
  *) echo "usage: probe-deps.sh {postgres|redis}"; exit 2 ;;
esac

attempt=1
while [ "$attempt" -le "$PROBE_ATTEMPTS" ]; do
  if "probe_$target"; then exit 0; fi
  [ "$attempt" -lt "$PROBE_ATTEMPTS" ] && sleep "$PROBE_BACKOFF"
  attempt=$((attempt + 1))
done
log "$target: unreachable after $PROBE_ATTEMPTS attempts"
exit 1
