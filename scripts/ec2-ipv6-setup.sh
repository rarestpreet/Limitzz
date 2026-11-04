#!/usr/bin/env bash
# One-time EC2 host setup so containers can reach IPv6-only hosts (Supabase direct connections).
# Run with sudo on the instance:  sudo bash scripts/ec2-ipv6-setup.sh
#
# Docker 27+ already NATs IPv6 egress for networks with enable_ipv6 (ip6tables on by default).
# Older engines (e.g. Docker 25 on Amazon Linux 2023) need "ip6tables": true in /etc/docker/daemon.json.
# Restarting Docker restarts running containers (they come back via their restart policy).

set -euo pipefail

DAEMON_JSON=/etc/docker/daemon.json
log() { echo "[ipv6-setup] $*"; }

[ "$(id -u)" -eq 0 ] || { log "run as root (sudo)"; exit 1; }

log "host IPv6 addresses (global):"
ip -6 addr show scope global | awk '/inet6/{print "  " $2}' || true
if ! ip -6 route show default | grep -q default; then
  log "no IPv6 default route. In AWS: add an IPv6 CIDR to the VPC and subnet, assign an IPv6 address to the"
  log "instance, add a ::/0 route to the internet gateway, and allow ::/0 egress in the security group."
fi

major="$(docker version -f '{{.Server.Version}}' | cut -d '.' -f1)"
log "Docker Engine major version: $major"

if [ "$major" -ge 27 ] && ! grep -q '"ip6tables"[[:space:]]*:[[:space:]]*false' "$DAEMON_JSON" 2>/dev/null; then
  log "Docker $major handles IPv6 NAT by default; no daemon change needed"
else
  mkdir -p "$(dirname "$DAEMON_JSON")"
  [ -f "$DAEMON_JSON" ] && cp "$DAEMON_JSON" "$DAEMON_JSON.bak.$(date +%s)"
  python3 - "$DAEMON_JSON" "$major" <<'EOF'
import json, os, sys
path, major = sys.argv[1], int(sys.argv[2])
cfg = json.load(open(path)) if os.path.exists(path) and os.path.getsize(path) else {}
cfg["ip6tables"] = True
if major < 26:
    cfg["experimental"] = True  # ip6tables was experimental before Docker 26
json.dump(cfg, open(path, "w"), indent=2)
print(json.dumps(cfg, indent=2))
EOF
  log "restarting Docker"
  systemctl restart docker
fi

log "egress test from an IPv6-enabled container network:"
docker network create --ipv6 --subnet fd4c:7a12:9e00:ff::/64 limitzz-ipv6-check > /dev/null
if docker run --rm --network limitzz-ipv6-check alpine:3.20 sh -c 'nc -z -w 5 ipv6.google.com 443'; then
  log "OK: containers can reach IPv6-only hosts"
else
  log "FAILED: containers cannot reach IPv6-only hosts; check the host IPv6 route and security group egress"
fi
docker network rm limitzz-ipv6-check > /dev/null
