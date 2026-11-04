#!/bin/sh
# Keeps the cloud and local (EC2) PostgreSQL databases consistent across fail-overs.
#
# Model: only one database is written at a time (the one the backend runs on), so the database the
# backend was last active on is the source of truth. Data is carried over in two ways:
#   mirror-loop        continuously dumps the active database to a snapshot file on the EC2 host and,
#                      when it changed, restores it into the standby database
#   reconcile <side>   at deploy time, before the backend starts on <side>, copies the last active
#                      database (live if reachable, otherwise its latest snapshot) into <side>
#
# Only tables in the public schema are synchronised (persistent data). Redis is not synchronised.
#
# Environment:
#   CLOUD_DB_URL            jdbc:postgresql://host:port/db?sslmode=...   (cloud, e.g. Supabase direct)
#   CLOUD_DB_USERNAME / CLOUD_DB_PASSWORD
#   LOCAL_DB_HOST (limitzz-postgres)  LOCAL_DB_PORT (5432)  LOCAL_DB_NAME (limitzz_db)
#   LOCAL_DB_USERNAME (postgres)      LOCAL_DB_PASSWORD
#   SYNC_ACTIVE             cloud | local   (mirror-loop: which side the backend is running on)
#   SYNC_DIR                (/var/lib/limitzz)   snapshots/ and state/ live here
#   SYNC_INTERVAL_SECONDS   (60)
#   SYNC_KEEP               (48)  snapshot history files kept per side
#   SYNC_FORCE_EVERY        (60)  re-mirror even without changes every N cycles, to heal standby drift
#   SYNC_TABLE_PATTERN      (public.*)

set -eu
( set -o pipefail ) 2>/dev/null && set -o pipefail

SYNC_DIR="${SYNC_DIR:-/var/lib/limitzz}"
SNAP_DIR="$SYNC_DIR/snapshots"
STATE_FILE="$SYNC_DIR/state/active-db"
SYNC_INTERVAL_SECONDS="${SYNC_INTERVAL_SECONDS:-60}"
SYNC_KEEP="${SYNC_KEEP:-48}"
SYNC_FORCE_EVERY="${SYNC_FORCE_EVERY:-60}"
SYNC_TABLE_PATTERN="${SYNC_TABLE_PATTERN:-public.*}"

mkdir -p "$SNAP_DIR" "$SYNC_DIR/state"

log() { echo "[db-sync] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }
other() { [ "$1" = cloud ] && echo local || echo cloud; }

# Exports libpq variables (PGHOST, PGPORT, ...) for the given side.
use_side() {
  case "$1" in
    cloud)
      [ -n "${CLOUD_DB_URL:-}" ] || { log "CLOUD_DB_URL is not set"; return 1; }
      url="${CLOUD_DB_URL#jdbc:}"
      url="${url#postgresql://}"
      hostport="${url%%/*}"
      rest="${url#*/}"
      PGDATABASE="${rest%%\?*}"
      params=""
      case "$rest" in *\?*) params="${rest#*\?}" ;; esac
      case "$hostport" in
        \[*\]:*) PGHOST="${hostport%%]:*}"; PGHOST="${PGHOST#[}"; PGPORT="${hostport##*]:}" ;;
        \[*\])   PGHOST="${hostport#[}"; PGHOST="${PGHOST%]}"; PGPORT=5432 ;;
        *:*)     PGHOST="${hostport%%:*}"; PGPORT="${hostport##*:}" ;;
        *)       PGHOST="$hostport"; PGPORT=5432 ;;
      esac
      PGSSLMODE="prefer"
      PGUSER="${CLOUD_DB_USERNAME:-}"
      PGPASSWORD="${CLOUD_DB_PASSWORD:-}"
      old_ifs="$IFS"; IFS='&'
      for kv in $params; do
        case "$kv" in
          sslmode=*)  PGSSLMODE="${kv#sslmode=}" ;;
          user=*)     [ -n "$PGUSER" ] || PGUSER="${kv#user=}" ;;
          password=*) [ -n "$PGPASSWORD" ] || PGPASSWORD="${kv#password=}" ;;
        esac
      done
      IFS="$old_ifs"
      ;;
    local)
      PGHOST="${LOCAL_DB_HOST:-limitzz-postgres}"
      PGPORT="${LOCAL_DB_PORT:-5432}"
      PGDATABASE="${LOCAL_DB_NAME:-limitzz_db}"
      PGUSER="${LOCAL_DB_USERNAME:-postgres}"
      PGPASSWORD="${LOCAL_DB_PASSWORD:-}"
      PGSSLMODE="disable"
      ;;
    *) log "unknown side '$1'"; return 1 ;;
  esac
  export PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD PGSSLMODE
  export PGCONNECT_TIMEOUT=10
}

is_reachable() {
  ( use_side "$1" && psql -X -q -t -A -c 'select 1' >/dev/null 2>&1 )
}

# Number of customers on a side (0 if the table does not exist yet). Used as an emptiness guard.
customer_count() {
  ( use_side "$1" && psql -X -q -t -A -c "select case when to_regclass('public.customers') is null then 0 else (select count(*) from public.customers) end" 2>/dev/null ) || echo 0
}

# Number of tables in the public schema. A database the backend has never started on has none yet.
table_count() {
  ( use_side "$1" && psql -X -q -t -A -c "select count(*) from pg_tables where schemaname = 'public'" 2>/dev/null ) || echo 0
}

# Writes a full logical dump (schema + data, with DROP IF EXISTS) of the synchronised tables to $2.
# The schema itself is never dropped, so provider-managed grants on 'public' stay intact.
dump_side() {
  side="$1"; out="$2"
  ( use_side "$side" &&
    pg_dump --no-owner --no-privileges --clean --if-exists --table="$SYNC_TABLE_PATTERN" |
      sed -e '/^SET transaction_timeout/d' |
      gzip -c > "$out.tmp" ) && mv "$out.tmp" "$out"
}

# Restores dump $2 into side $1 in a single transaction: either the whole copy lands or nothing changes.
restore_side() {
  side="$1"; file="$2"
  ( use_side "$side" && gunzip -c "$file" | psql -X -q --single-transaction -v ON_ERROR_STOP=1 >/dev/null )
}

# Content checksum of a dump. pg_dump 17.6+ adds \restrict / \unrestrict lines with a random key on every
# run, so they are excluded to keep identical data from looking changed.
checksum() { gunzip -c "$1" | grep -v -E '^\\(un)?restrict ' | sha256sum | cut -d ' ' -f1; }

# Saves dump $2 (taken from side $1) as that side's latest snapshot plus a timestamped history copy.
publish_snapshot() {
  side="$1"; file="$2"; rows="$3"
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  cp "$file" "$SNAP_DIR/$side-$ts.sql.gz"
  mv "$file" "$SNAP_DIR/$side-latest.sql.gz"
  {
    echo "side=$side"
    echo "taken_at=$ts"
    echo "customers=$rows"
    echo "sha256=$(checksum "$SNAP_DIR/$side-latest.sql.gz")"
  } > "$SNAP_DIR/$side-latest.meta"
  ls -1t "$SNAP_DIR/$side-"2*.sql.gz 2>/dev/null | tail -n +"$((SYNC_KEEP + 1))" | xargs -r rm -f
}

meta_value() { sed -n "s/^$2=//p" "$SNAP_DIR/$1-latest.meta" 2>/dev/null; }

# One mirror cycle: snapshot the active side; if the data changed (or the standby drifted, or a periodic
# refresh is due via force=1), restore it into the standby side.
mirror_once() {
  active="$1"; standby="$(other "$active")"; force="${2:-0}"
  tmp="$SNAP_DIR/.cycle-$active.sql.gz"

  if is_reachable "$active" && [ "$(table_count "$active")" -eq 0 ]; then
    return 0  # no schema yet (backend has not started on it); nothing to mirror
  fi
  if ! dump_side "$active" "$tmp"; then
    log "active database '$active' is not reachable; keeping the last snapshot"
    rm -f "$tmp" "$tmp.tmp"
    return 0
  fi

  sum="$(checksum "$tmp")"
  rows="$(customer_count "$active")"
  if [ "$force" != 1 ] &&
     [ "$sum" = "$(meta_value "$active" sha256)" ] &&
     [ "$(cat "$SNAP_DIR/.mirrored-$standby" 2>/dev/null)" = "$sum" ] &&
     [ "$(customer_count "$standby")" = "$rows" ]; then
    rm -f "$tmp"
    return 0
  fi

  if [ "$sum" != "$(meta_value "$active" sha256)" ]; then
    publish_snapshot "$active" "$tmp" "$rows"
    log "snapshot of '$active' saved ($rows customers)"
  else
    rm -f "$tmp"
  fi

  if ! is_reachable "$standby"; then
    log "standby database '$standby' is not reachable; will retry next cycle"
    return 0
  fi
  if [ "$rows" -eq 0 ] && [ "$(customer_count "$standby")" -gt 0 ]; then
    log "refusing to mirror an empty '$active' over a non-empty '$standby'"
    return 0
  fi
  if restore_side "$standby" "$SNAP_DIR/$active-latest.sql.gz"; then
    echo "$sum" > "$SNAP_DIR/.mirrored-$standby"
    log "mirrored '$active' -> '$standby'"
  else
    log "mirror into '$standby' failed; standby left unchanged"
  fi
}

mirror_loop() {
  active="${SYNC_ACTIVE:?SYNC_ACTIVE must be cloud or local}"
  log "mirroring active '$active' -> standby '$(other "$active")' every ${SYNC_INTERVAL_SECONDS}s"
  cycle=0
  while true; do
    cycle=$((cycle + 1))
    force=0
    [ $((cycle % SYNC_FORCE_EVERY)) -eq 0 ] && force=1
    mirror_once "$active" "$force" || log "mirror cycle failed; continuing"
    sleep "$SYNC_INTERVAL_SECONDS"
  done
}

# Deploy-time hand-over: make <target> current before the backend starts on it.
reconcile() {
  target="$1"; source="$(other "$target")"
  prev="$(cat "$STATE_FILE" 2>/dev/null || echo unknown)"

  is_reachable "$target" || { log "target '$target' is not reachable"; return 1; }
  target_rows="$(customer_count "$target")"

  if [ "$prev" = "$target" ]; then
    log "'$target' was the last active database; it is already the source of truth"
    return 0
  fi
  if [ "$prev" = unknown ] && [ "$target_rows" -gt 0 ]; then
    log "no previous active database recorded and '$target' already has data; keeping it"
    return 0
  fi

  work="$SNAP_DIR/.reconcile-$source.sql.gz"
  if is_reachable "$source" && [ "$(table_count "$source")" -eq 0 ]; then
    log "'$source' has no tables yet; nothing to carry over"
    return 0
  elif is_reachable "$source"; then
    dump_side "$source" "$work" || { log "live dump of '$source' failed"; return 1; }
    src_rows="$(customer_count "$source")"
    publish_snapshot "$source" "$work" "$src_rows"
    log "took a live dump of '$source' ($src_rows customers)"
  elif [ -f "$SNAP_DIR/$source-latest.sql.gz" ]; then
    src_rows="$(meta_value "$source" customers)"; src_rows="${src_rows:-0}"
    log "'$source' is unreachable; using its latest snapshot from $(meta_value "$source" taken_at) ($src_rows customers)"
  else
    log "'$source' is unreachable and has no snapshot; nothing to carry over"
    return 0
  fi

  if [ "$src_rows" -eq 0 ] && [ "$target_rows" -gt 0 ]; then
    log "refusing to overwrite '$target' ($target_rows customers) with an empty '$source'"
    return 0
  fi

  if [ "$target_rows" -gt 0 ]; then
    backup="$SNAP_DIR/pre-reconcile-$target-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
    dump_side "$target" "$backup" && log "backed up '$target' to $(basename "$backup")"
  fi

  restore_side "$target" "$SNAP_DIR/$source-latest.sql.gz" || { log "restore into '$target' failed; '$target' unchanged"; return 1; }
  log "reconciled '$source' -> '$target' ($(customer_count "$target") customers now on '$target')"
}

mark_active() {
  echo "$1" > "$STATE_FILE"
  log "recorded '$1' as the active database"
}

status() {
  echo "active-db: $(cat "$STATE_FILE" 2>/dev/null || echo unknown)"
  for s in cloud local; do
    if is_reachable "$s"; then r="reachable, $(customer_count "$s") customers"; else r="unreachable"; fi
    echo "$s: $r; latest snapshot: $(meta_value "$s" taken_at)"
  done
}

cmd="${1:-}"
case "$cmd" in
  mirror-loop) mirror_loop ;;
  mirror-once) mirror_once "${2:?side}" "${3:-0}" ;;
  reconcile)   reconcile "${2:?target side}" ;;
  mark-active) mark_active "${2:?side}" ;;
  status)      status ;;
  *) echo "usage: db-sync.sh {mirror-loop|mirror-once <side> [force]|reconcile <side>|mark-active <side>|status}"; exit 2 ;;
esac
