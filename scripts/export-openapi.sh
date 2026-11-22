#!/usr/bin/env bash
# Writes the OpenAPI spec of a running backend to docs/openapi.yaml (roadmap OA3).
# Usage: scripts/export-openapi.sh [base-url]   (default http://localhost:8081; must reach /v3/api-docs.yaml)
# CI runs the same export and fails when the committed file differs (.github/workflows/openapi-drift.yml).
set -euo pipefail
BASE_URL="${1:-http://localhost:8081}"
OUT="$(dirname "$0")/../docs/openapi.yaml"
curl -fsS "${BASE_URL}/v3/api-docs.yaml" -o "${OUT}.tmp"
mv "${OUT}.tmp" "${OUT}"
echo "Wrote ${OUT}"
