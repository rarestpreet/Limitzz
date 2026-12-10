#!/usr/bin/env bash
# Runs the k6 workload against the SDK example apps (roadmap D1 / D2) on the local stack:
#  1. creates an account, a key with the Manage permission, switches policy auto-creation on and credential
#     stuffing to ENFORCE;
#  2. starts sdks/js/examples/express-app (port 3100) and sdks/java/examples/spring-app (port 3200) with that key;
#  3. runs k6/e2e-workload.js with SDK_* variables (the rest of the workload runs as usual);
#  4. stops the apps.
# Build first: (cd sdks/js && pnpm -r run build) and (cd sdks/java && mvn -q package).
set -euo pipefail
cd "$(dirname "$0")/.."
BASE_URL="${BASE_URL:-http://localhost:8081}"
STAMP="$(date +%s)"
IP="10.92.$((RANDOM % 200)).$((RANDOM % 250 + 1))"
EMAIL="e2e_sdkapps_${STAMP}@test.com"
H=(-H "Content-Type: application/json" -H "X-Forwarded-For: ${IP}")

curl -fsS -X POST "${H[@]}" "$BASE_URL/auth/register" -d "{\"name\":\"SDK apps\",\"email\":\"$EMAIL\",\"password\":\"P@ssword123!\"}" > /dev/null
TOKEN=$(curl -fsS -X POST "${H[@]}" "$BASE_URL/auth/login" -d "{\"email\":\"$EMAIL\",\"password\":\"P@ssword123!\"}" | sed -E 's/.*"token":"([^"]+)".*/\1/')
A=(-H "Authorization: Bearer $TOKEN")
KEY=$(curl -fsS -X POST "${H[@]}" "${A[@]}" "$BASE_URL/api-keys" -d '{"name":"sdk example apps","scopes":["CHECK","MANAGE"]}' | sed -E 's/.*"rawKey":"([^"]+)".*/\1/')
curl -fsS -X PUT "${H[@]}" "${A[@]}" "$BASE_URL/customers/me/protection" \
  -d '{"signalModes":{"CREDENTIAL_STUFFING":"ENFORCE","SENSITIVE_ROUTE_GUARD":"OFF"},"autoCreatePolicies":true}' > /dev/null

NODE_PROJECT="example-node-$STAMP"
JAVA_PROJECT="example-java-$STAMP"
mkdir -p k6/reports
LIMITZZ_API_KEY="$KEY" LIMITZZ_BASE_URL="$BASE_URL" LIMITZZ_PROJECT="$NODE_PROJECT" PORT=3100 \
  node sdks/js/examples/express-app/dist/server.js > k6/reports/sdk-node.log 2>&1 &
NODE_PID=$!
LIMITZZ_API_KEY="$KEY" LIMITZZ_BASE_URL="$BASE_URL" LIMITZZ_PROJECT="$JAVA_PROJECT" PORT=3200 \
  java -jar sdks/java/examples/spring-app/target/limitzz-example-spring-0.1.0.jar > k6/reports/sdk-java.log 2>&1 &
JAVA_PID=$!
trap 'kill $NODE_PID $JAVA_PID 2>/dev/null || true' EXIT

for port in 3100 3200; do
  for _ in $(seq 1 60); do curl -fs "http://localhost:$port/health" > /dev/null 2>&1 && break; sleep 1; done
done

k6 run -e SDK_MANAGE_KEY="$KEY" -e SDK_NODE_URL=http://localhost:3100 -e SDK_JAVA_URL=http://localhost:3200 \
  -e SDK_NODE_PROJECT="$NODE_PROJECT" -e SDK_JAVA_PROJECT="$JAVA_PROJECT" "$@" k6/e2e-workload.js
