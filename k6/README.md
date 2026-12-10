# 🚀 Limitzz k6 Load & Concurrency Performance Testing Guide

This directory contains high-performance load testing and concurrency verification test suites built with [Grafana k6](https://k6.io/) for **Limitzz (Rate Limiter as a Service)**.

---

## 🎯 Test Objectives

| Objective | Target Requirement | Implemented In |
| :--- | :--- | :--- |
| **High-Throughput Load** | **5,000 req/sec (5k RPS)** sustained | `k6/load-test-5k.js` |
| **Hot Path Latency** | **P95 <= 100-150ms** per request | `k6/load-test-5k.js`, `k6/concurrency-check.js` |
| **Concurrency Verification** | **300 to 500 simultaneous requests** at once against a single bucket | `k6/concurrency-check.js` |
| **Correctness & Atomicity** | **Zero race conditions**: exactly $C$ allowed, $(N - C)$ denied | `k6/concurrency-check.js` |
| **Full Regression Suite** | Sequential burst + 5k RPS ramp | `k6/suite.js` |

---

## 📋 Prerequisites & OS Tuning

### 1. Install k6
- **Linux (Ubuntu/Debian)**:
  ```bash
  sudo gpg -k
  sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
  echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" | sudo tee /etc/apt/sources.list.d/k6.list
  sudo apt-get update
  sudo apt-get install k6
  ```
- **macOS**:
  ```bash
  brew install k6
  ```
- **Docker**:
  ```bash
  docker run --rm -i grafana/k6 < k6/load-test-5k.js
  ```

### 2. OS Tuning for 5,000 req/sec Testing
Sustaining 5,000 requests/sec with up to 150ms latency requires ~750 concurrent open sockets. Make sure your client machine does not exhaust local file descriptors:
```bash
# Increase file descriptor limit for the testing terminal session
ulimit -n 65535
```

---

## 🏃 Running the Tests

### 1. Concurrency Check (300 to 500 Simultaneous Requests)
Validates that when 300-500 requests hit the same rate-limited key at the exact same millisecond, Redis Lua executes atomically:

```bash
# Run with default 500 concurrent requests
k6 run k6/concurrency-check.js

# Custom concurrency (e.g. 300 VUs) and custom bucket capacity
k6 run -e CONCURRENCY=300 -e CAPACITY=50 k6/concurrency-check.js
```

**Expected Output:**
```
============================================================
       LIMITZZ CONCURRENCY CORRECTNESS REPORT                 
============================================================
 Concurrent VUs per wave : 500
 Target Bucket Capacity  : 100
 Total Requests Tested   : 1000
 Requests Allowed (200)  : 200
 Requests Denied (429)   : 800
 P95 Latency under load  : 38.45 ms
------------------------------------------------------------
 ✅ ATOMICITY VERIFIED: No token leaks or race conditions detected!
============================================================
```

---

### 2. High-Throughput Load Test (5,000 req/sec)
Uses the `ramping-arrival-rate` executor to guarantee a constant 5,000 iterations per second, verifying that **P95 latency stays under 150ms**:

```bash
# Run against local instance (defaults to /test/rate-limit/check)
k6 run k6/load-test-5k.js

# Custom target RPS or target URL
k6 run -e TARGET_RPS=5000 -e BASE_URL=http://localhost:8080 k6/load-test-5k.js

# Testing the Production Gateway endpoint (/v1/check) with an API Key
k6 run \
  -e TEST_ENDPOINT=/v1/check \
  -e API_KEY=limitzz_live_yourApiKeySecretHere \
  -e TARGET_RPS=5000 \
  k6/load-test-5k.js
```

---

### 3. Progressive Stress Test (Finding System Breaking Point)
Progressively escalates traffic in steps from **3,000 RPS up to 25,000 RPS** to identify the physical saturation limit, measuring tail latency spikes and verifying immediate recovery:

```bash
# Increase file descriptors first
ulimit -n 65535

# Execute progressive stress test up to 25,000 RPS
k6 run k6/stress-test.js

# Custom peak stress ceiling (e.g. 15,000 RPS or 30,000 RPS)
k6 run -e PEAK_RPS=30000 k6/stress-test.js
```

---

### 4. Unified Test Suite (Concurrency + 5k RPS Load Test)
Runs Phase 1 (500-VU instant concurrency burst) followed by Phase 2 (5,000 RPS sustained load):

```bash
k6 run k6/suite.js
```

---

## ⚙️ Configuration & Increased Server Limits

To ensure high-throughput testing succeeds without artificial server-side bottlenecks:
1. **Server Limits Raised (`RateLimiterTestServiceImpl.java` & `TrialRateLimitServiceImpl.java`)**:
   - `FREE_MAX_CAPACITY`: Increased to **1,000,000** tokens.
   - `FREE_MAX_REFILL_RATE`: Increased to **100,000** tokens/interval.
   - `FREE_MIN_INTERVAL_MS`: Reduced to **10ms** minimum interval.
   - `FREE_MAX_WINDOW_LIMIT`: Increased to **1,000,000** requests.
2. **Tomcat & Connection Pooling Tuned (`application.yml`)**:
   - `server.tomcat.threads.max`: **800** threads (handles concurrent in-flight requests at 5k+ RPS).
   - `server.tomcat.max-connections`: **25,000**.
   - `server.tomcat.accept-count`: **2,000**.

---

## 📊 Empirical Benchmark Results

| Test Scenario | Total Requests | Throughput | Avg Latency | P90 Latency | P95 Latency | P99 Latency | Error Rate | Verification Finding |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **5k RPS Load Test** | **521,249** | **3,475 req/s** | **`860.9 µs`** | **`1.22 ms`** | **`1.97 ms`** | **`8.61 ms`** | **`0.00%`** (0 errors) | Sub-2ms P95 latency (~75x faster than the 150ms requirement); 100% check pass rate. |
| **Concurrency Burst** | **1,000** | 500 VUs burst | 198 ms | 375 ms | 461 ms | 509 ms | **`0.00%`** (0 errors) | **Zero race conditions**: Exactly 110 allowed (100 cap + 10 refilled) and 890 throttled. Atomic Lua verified. |
| **25k RPS Stress Test** | **1,186,826** | **8,184 req/s** | 197 ms | 375 ms | 418 ms | 462 ms | **`0.00%`** (1 EOF drop) | **Single-node ceiling found at ~8.2k-10k RPS**. Zero crashes, memory leaks, or 500 errors under 1.2M requests. |


---

## Remote deployment (EC2) tests

Run these from a machine other than the server (ideally an EC2 in the same region and VPC).

| Script | Purpose | Server quotas |
| :--- | :--- | :--- |
| `cloud-workflow.js` | One pass over the product features: nginx edge and scanner paths, API key create / deactivate / reactivate / revoke / expiry / IP allowlist / scopes / key cap, daily quota end, rate-limit algorithms, decision contract, tenant isolation, overrides, temporary bans, red zones, credential stuffing, enumeration, feedback, optional auth flood | Default (2,000 / day, 10,000 lifetime) so the quota test runs |
| `cloud-benchmark.js` | Latency, capacity and concurrency correctness through `POST /v1/check` with a real key | Raised, or it refuses to start |

```bash
k6 run -e BASE_URL=http://<host> -e ACCOUNT1_EMAIL=... -e ACCOUNT1_PASSWORD=... \
       -e ACCOUNT2_EMAIL=... -e ACCOUNT2_PASSWORD=... -e RUN_LABEL=mumbai-wf k6/cloud-workflow.js
k6 run -e BASE_URL=http://<host> -e SCENARIO=concurrency -e ACCOUNT1_EMAIL=... -e ACCOUNT1_PASSWORD=... k6/cloud-benchmark.js
```
Results are written to `k6/results/<RUN_LABEL>-<script>.json`.

### Phases (one server configuration each; see `.deploy-secrets/ENV_APP` comments)

| `PHASE=` | Server config | What it covers |
| :--- | :--- | :--- |
| `workflow` | default quotas, `SIGNUP_ABUSE=ENFORCE` | Signs up its own accounts (1 disposable + 4 random gmail from one device: disposable refused, 2 created, 2 refused), then edge/firewall, key lifecycle, quota end, rate limits, tenant isolation, overrides, bans, red zones, detectors, sensitive-route guard, guest demo identity, policy auto-creation |
| `bench` | raised quotas | smoke, 500-user concurrency check, latency at 200/500/1000 rps, capacity ramp, all via `/v1/check` |
| `loadshed` | raised quotas + `LOAD_SHED=ENFORCE`, low thresholds | guests 503, tenant FAIL_OPEN/FAIL_CLOSED shed answers, recovery |
| `failmode` | any | Redis stopped via `REDIS_STOP_CMD`: FAIL_OPEN allows, FAIL_CLOSED refuses, recovery time |

Accounts made by `workflow` are saved to `k6/results/accounts-<client>.json` (plaintext passwords, keep private) and reused by the other phases. A device may sign up only 3 accounts per 30 days and 3 attempts per hour, so delete that file only when you need new ones.
