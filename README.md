<p align="center">
  <img src="docs/assets/limitzz-banner.jpg" alt="Limitzz banner" width="100%" />
</p>

<h1 align="center">
  <img src="docs/assets/limitzz-logo.png" alt="Limitzz logo" width="48" align="center" />
  Limitzz
</h1>

<p align="center">
  <strong>Adaptive API protection as a service.</strong><br />
  Rate limiting, credential-stuffing and enumeration defense, bans and red zones, behind one decision endpoint: <code>POST /v1/check</code>.
</p>

<p align="center">
  <a href="https://openjdk.org/projects/jdk/21/"><img src="https://img.shields.io/badge/Java-21-orange.svg" alt="Java 21" /></a>
  <a href="https://spring.io/projects/spring-boot"><img src="https://img.shields.io/badge/Spring%20Boot-3.4.2-brightgreen.svg" alt="Spring Boot" /></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-16-blue.svg" alt="PostgreSQL" /></a>
  <a href="https://redis.io/"><img src="https://img.shields.io/badge/Redis-7-red.svg" alt="Redis" /></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/Frontend-React%2019%20%7C%20Vite-61dafb.svg" alt="React" /></a>
  <a href="https://www.docker.com/"><img src="https://img.shields.io/badge/Docker-Compose-2496ED.svg" alt="Docker" /></a>
</p>

---


## 📖 Overview

**Limitzz** is a multi-tenant service that decides, for every request your API receives, whether to let it through. It started as a centralised rate limiter and grew into an adaptive API protection layer: the same call that enforces a limit also learns what normal traffic looks like, spots credential stuffing and endpoint scanning, bans or throttles abusive callers, and sheds load when the platform itself is under pressure.

Your servers, API gateways and reverse proxies keep full control over what to do with a decision (return `429 Too Many Requests`, queue the work, degrade gracefully). Limitzz provides the fast, atomic and consistent evaluation across all of your instances.

> **Why it exists.** Rate limiting is a small, well-understood service, and many servers still do not have it. A login or search endpoint with no limits gets probed for credentials and exposed config files within hours. Limitzz is a learning project built to make that protection a single API call, and to learn how such a system behaves under real traffic.

### Core Philosophy: *Centralize the decision, not the enforcement.*
Limitzz answers one question thousands of times a second: *should this request be allowed?* The answer comes with a `decisionId` and reason codes so every refusal can be explained, and nothing new is enforced until it has been measured in **shadow mode** first.

---

## ✨ Features

| Area | What it does |
| :--- | :--- |
| **Rate limiting** | Token bucket and anchored window algorithms as atomic Redis Lua scripts (one round trip, Redis server time, no distributed locks). Per policy key strategy: IP, user ID, endpoint or a composite. |
| **Credential-stuffing detection** | Counts attempts, distinct usernames and failure ratio per IP and device on login, OTP and password-reset routes, using the outcomes your app reports to `/v1/feedback` (unknown user vs wrong password, lockouts, MFA and OTP failures). |
| **Enumeration and scanning detection** | Sequential ID walks, many distinct paths, and a high share of 404s from one caller. |
| **Sensitive route guard** | Login, OTP, sign-up, password reset, search and checkout routes are recognised and get a stricter per-caller limit automatically. |
| **Adaptive throttling** | Learned traffic baselines (EWMA, z-score) for platform, tenant, route and API key; limits tighten automatically while a route is anomalous. |
| **Temporary bans and red zones** | Callers that keep sending refused requests are banned with escalating durations. Per-IP, user or device red zones (watch, throttle, block) with operator pin and clear, and an audit history. |
| **Load shedding** | Under platform overload, guests are shed first, then anomalous tenants, then everyone; shed checks answer from the policy's fail mode. |
| **Overrides** | Allow and block lists for an IP or CIDR range, a user, an API key or a device, with expiry and audit. A block always wins. |
| **Identity and fingerprinting** | Signed guest tokens, per-tenant HMAC request fingerprint (header names and order, UA family, `Accept-*`, protocol), IP bucketing, optional JA3/JA4 from a trusted proxy, and an optional consent-gated browser device hash. |
| **Free-tier and sign-up abuse rules** | Sign-up velocity per IP range and device, disposable and undeliverable email domains, and email alias detection. |
| **Fail modes and resilience** | Per policy `FAIL_OPEN` or `FAIL_CLOSED` when Redis is down, a Redis circuit breaker, in-memory policy and key caches, cloud-or-local database fail-over with sync. |
| **Explainable decisions** | Every answer carries a `decisionId`, reason codes and RFC 6585 headers. |
| **Rollout safety** | Every detector runs in `off`, `shadow` or `enforce` mode, set per policy, per account or globally. All detectors default to `shadow`. |
| **SDKs** | Node.js (`@limitzz/client`, `@limitzz/express`, browser `@limitzz/device-signals`) and Java (`limitzz-client`, Spring Boot starter). Not yet published to npm or Maven. |
| **Developer Console** | Policy Studio, Key Studio (scopes, IP allowlists, expiry), overrides, red zones, protection settings and generated integration snippets. |
| **Operations** | Blue-green deploys with automatic health verification and rollback, Nginx edge defense against scanners, k6 load tests, an OpenAPI spec that CI keeps in sync. |

Planned, not built yet: risk scoring and challenges (proof of work or CAPTCHA), a per-tenant rule engine, an async decision log with analytics and alerts, an entity graph linking IP, device and user, edge-signal forwarding through the SDK, and LLM-aware protection. See [Roadmap](#-roadmap--future-improvements).

---

## ⚙️ How It Works

Limitzz has two planes: a **management plane** (accounts, projects, policies, keys, overrides) and the **runtime decision engine**.

```
  +-------------------------------------------------------------------------+
  |                        1. MANAGEMENT PLANE                              |
  |  Sign up -> Create project -> Configure policy -> Issue API key         |
  |  (Console, or SDK with a MANAGE key: policies from code)                |
  +-------------------------------------------------------------------------+
                                      │
                                      ▼
  +-------------------------------------------------------------------------+
  |                     2. RUNTIME DECISION ENGINE                          |
  |                                                                         |
  |  Customer server (SDK) ──> POST /v1/check (X-API-Key + request context) |
  |                           │                                             |
  |                           ├─► 1. Authenticate API key (SHA-256 match)   |
  |                           ├─► 2. Resolve policy (create from template)  |
  |                           ├─► 3. Build the limiter key (IP/user/device) |
  |                           ├─► 4. Overrides: block or allow lists        |
  |                           ├─► 5. Load shedding and adaptive protection  |
  |                           │      (bans, red zones, anomalies)           |
  |                           ├─► 6. Redis circuit breaker + fail mode      |
  |                           ├─► 7. One Redis Lua round trip: quota +      |
  |                           │      algorithm + guard + detectors          |
  |                           ▼                                             |
  |              ALLOW or DENY + decisionId + reason codes                  |
  |                           │                                             |
  |  Customer server ──> POST /v1/feedback (login outcome, status code)     |
  |                           └─► feeds credential-stuffing / enumeration   |
  +-------------------------------------------------------------------------+
```

### Detailed Execution Flow (`POST /v1/check`)

1. **Authentication and caller checks**: the API key (`limitzz_<prefix>_<secret>`) is matched by prefix and SHA-256 hash, then checked for status, expiry and the key's IP allowlist, which is matched against the *calling server's* address and never against a body value.
2. **Policy resolution**: the policy for the project and endpoint is read from an in-memory cache. With `createIfNotExist` and a `MANAGE` key, a missing policy is created from a template (capped, rate limited, off by default).
3. **Key extraction (`KeyStrategy`)**: the limiter key comes strictly from the request body: `IP`, `USER_ID`, `ENDPOINT`, or a `CUSTOM` composite such as `user:usr_123:ip:10.0.0.1`.
4. **Overrides**: an operator block returns `429 OVERRIDE_DENY`; an allow skips limits and detectors (plan quotas still count).
5. **Load shedding and adaptive protection**: known bans and CRITICAL red zones are refused from an in-process cache without touching Redis. Anomalous routes and ELEVATED zones get tighter limits. Any failure here degrades to plain rate limiting.
6. **Circuit breaker and fail mode**: if Redis is unavailable, the policy's `FailMode` answers: `FAIL_OPEN` allows with a degraded marker (a per-instance approximate counter), `FAIL_CLOSED` denies.
7. **One Redis round trip**: a Lua call group runs the API key quota, the policy's algorithm, the sensitive-route guard and the detector scripts together, using Redis server time.
8. **Decision**: `200` or `429` with `X-RateLimit-*`, `Retry-After`, a `decisionId` and reason codes.
9. **Feedback**: the app reports the outcome by `decisionId`; detectors use it to catch credential stuffing and enumeration.

---

## 🏗️ Architecture

### High-Level System Architecture

```mermaid
flowchart TD
    EndUser["End user browser<br/>device-signals hash (consent-gated)"]
    SDK["Customer server + Limitzz SDK<br/>Express / Spring Boot"]
    Console["Developer Console<br/>React 19"]

    subgraph Edge["Ingress"]
        Nginx["Nginx<br/>blue-green upstreams, scanner paths dropped (444)"]
        Filters["Security filters<br/>auth flood limiter, API key and scope checks,<br/>decision trace"]
    end

    subgraph Engine["Decision engine: POST /v1/check"]
        Resolve["Policy resolver<br/>(optional create from template)"]
        Overrides["Overrides<br/>allow / block lists"]
        Shed["Load shedding"]
        Adaptive["Adaptive protection<br/>bans, red zones, anomalies"]
        Breaker{"Redis circuit breaker<br/>+ fail mode"}
        Lua["Redis Lua round trip<br/>quota + token bucket / anchored window<br/>+ sensitive route guard + detectors"]
    end

    Feedback["POST /v1/feedback<br/>credential stuffing, enumeration"]
    Mgmt["Management APIs<br/>accounts, projects, policies, keys, overrides, red zones"]
    Postgres[("PostgreSQL<br/>accounts, projects, policies, keys,<br/>overrides, red zone history")]
    Redis[("Redis<br/>buckets, baselines, bans, zones,<br/>quotas, sessions")]

    EndUser --> SDK
    SDK -->|"/v1/check"| Nginx
    SDK -->|"/v1/feedback"| Nginx
    Console --> Nginx
    Nginx --> Filters
    Filters --> Resolve --> Overrides --> Shed --> Adaptive --> Breaker
    Breaker -->|"Redis up"| Lua --> Redis
    Breaker -.->|"Redis down: FAIL_OPEN / FAIL_CLOSED"| SDK
    Lua -->|"ALLOW / DENY + decisionId + reasons"| SDK
    Filters --> Feedback --> Adaptive
    Filters --> Mgmt --> Postgres
    Resolve -.->|"cache miss"| Postgres
    Adaptive --> Redis
```

More detail lives in [docs/architecture-diagram-v2.mermaid](docs/architecture-diagram-v2.mermaid) (full system), [docs/er-diagram.mermaid](docs/er-diagram.mermaid) (PostgreSQL schema and Redis runtime state) and [docs/cicd-pipeline.mermaid](docs/cicd-pipeline.mermaid) (blue-green release and rollback).

### Supported Rate Limiting Algorithms

| Algorithm | Configuration | Behavior & Ideal Use Case |
| :--- | :--- | :--- |
| **Token Bucket** | `capacity`, `refillRate`, `refillIntervalMs` | Allows bursts up to capacity while enforcing a continuous sustained rate. Tokens continuously regenerate based on elapsed time. Perfect for general REST APIs and public developer APIs. |
| **Anchored Window** | `limit`, `windowMs` | Fixed-count window anchored dynamically to the timestamp of the first request (preventing window-edge double-burst vulnerabilities of fixed clocks). Ideal for high-security endpoints such as login attempts, OTP generation, and payment validation. |

---

## 🛠️ Tools & Technologies Used

### Backend Stack
- **Language**: [Java 21 (LTS)](https://openjdk.org/projects/jdk/21/) – utilizes modern language features, pattern matching, and performance enhancements.
- **Framework**: [Spring Boot 3.4.2](https://spring.io/projects/spring-boot)
  - `spring-boot-starter-web`: High-performance RESTful APIs.
  - `spring-boot-starter-data-jpa`: Relational mapping and repository abstraction with Hibernate.
  - `spring-boot-starter-data-redis`: Non-blocking Redis communication via the Lettuce driver.
  - `spring-boot-starter-security`: Role-less stateless security filter chain, BCrypt hashing.
  - `spring-boot-starter-validation`: Jakarta bean validation for incoming payloads and polymorphic configs.
  - `spring-boot-starter-actuator`: Operational metrics, dependency health diagnostics, and liveness/readiness probes.
  - `spring-boot-starter-mail`: Asynchronous dispatch of one-time password (OTP) verification emails.
  - `springdoc-openapi`: Generates the OpenAPI spec; `docs/openapi.yaml` is committed and CI fails when it drifts.
  - `Flyway`: Versioned schema migrations (`src/main/resources/db/migration`).
- **Library Utilities**:
  - `Lombok`: Eliminates boilerplate accessors, builders, and loggers.
  - `jBCrypt`: Secure password hashing for account credentials.
  - `Jackson (Polymorphic @JsonTypeInfo)`: Type-safe JSON serialization/deserialization for dynamic algorithm configs and key strategies.

### In-Memory & Storage
- **[PostgreSQL 16](https://www.postgresql.org/)**: Source of truth for tenant accounts, projects, rate limit policies, and SHA-256 hashed API keys.
- **[Redis 7 (Alpine)](https://redis.io/)**: Low-latency atomic bucket storage, key TTL expiration, session token store (`session:<token> -> customerId`), and temporary OTP verification codes.
- **Lua Scripting**: Server-side scripts preloaded at startup (token bucket, anchored window, API key quota, traffic baselines and firewall state, credential-stuffing and enumeration counters, ban escalation, red zones), so a check is one Redis round trip.

### Frontend Developer Console
- **Framework**: [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- **Bundler & Tooling**: [Vite](https://vitejs.dev/) with hot module replacement (HMR).
- **Styling**: Tailwind CSS & Modern Glassmorphic CSS Design System.
- **Icons**: [Lucide React](https://lucide.dev/).

### SDKs
- **Node.js / TypeScript**: `@limitzz/client`, `@limitzz/express` (middleware), `@limitzz/device-signals` (browser). Types are generated from the OpenAPI spec.
- **Java 21**: `limitzz-client` (plain `java.net.http` + Jackson) and `limitzz-spring-boot-starter` (interceptor, properties-based configuration).
- Contract shared by both: a check is never retried, availability problems answer from the fail mode instead of throwing, outcomes are reported through a bounded background queue. The SDKs live in a separate folder and are not published yet.

### DevOps & Infrastructure
- **Reverse proxy**: Nginx with blue-green upstreams; unknown hosts and scanner paths (`.env`, `.php`, `.git`) are dropped with `444`.
- **CI/CD**: GitHub Actions builds the image, deploys to EC2 with blue-green slots, verifies `/actuator/health` and rolls back automatically.
- **Containerization**: [Docker](https://www.docker.com/) & Multi-stage `Dockerfile`.
- **Orchestration**: [Docker Compose](https://docs.docker.com/compose/) defining isolated network services (`limitzz-network`, health checks, startup dependencies).

---

## 🚦 k6 Performance, Load & Concurrency Testing

Limitzz is load tested with [Grafana k6](https://k6.io/) scripts that validate high-throughput performance and concurrency correctness. The `k6/` folder is kept locally and is not part of this repository, so the file links below are descriptive. Results are from a local, single-node run, not a production benchmark.

### Key Performance Targets & Test Suites

| Test Suite | File | Key Goals | Execution Model |
| :--- | :--- | :--- | :--- |
| **5k RPS Load Test** | [`k6/load-test-5k.js`](k6/load-test-5k.js) | **5,000 req/sec sustained**, **P95 <= 100-150ms**, zero 5xx errors | `ramping-arrival-rate` (up to 1,500 VUs) |
| **Concurrency Check** | [`k6/concurrency-check.js`](k6/concurrency-check.js) | **300 to 500 simultaneous requests** at the exact same instant against 1 bucket | `per-vu-iterations` (300-500 VUs) |
| **Breaking Point Stress Test** | [`k6/stress-test.js`](k6/stress-test.js) | **Progressive stress from 3k to 25k RPS** to find system saturation & recovery | Multi-tier `ramping-arrival-rate` (up to 4,000 VUs) |
| **Full Regression Suite** | [`k6/suite.js`](k6/suite.js) | Simultaneous 500-VU burst check followed by 5k RPS load ramp | Combined multi-scenario runner |

### Increased Test Limits & Engine Optimization
To enable high-throughput 5k RPS and 25k RPS stress testing without artificial local bottlenecks:
1. **Server Test Limits Increased (`RateLimiterTestServiceImpl.java` & `TrialRateLimitServiceImpl.java`)**:
   - `FREE_MAX_CAPACITY`: Increased to **1,000,000** tokens.
   - `FREE_MAX_REFILL_RATE`: Increased to **100,000** tokens/interval.
   - `FREE_MIN_INTERVAL_MS`: Lowered to **10ms** minimum interval.
   - `FREE_MAX_WINDOW_LIMIT`: Increased to **1,000,000** requests.
2. **Tomcat & Connection Pooling Tuned (`application.yml`)**:
   - `server.tomcat.threads.max`: **800** worker threads (handles concurrent in-flight requests at 5k+ RPS).
   - `server.tomcat.max-connections`: **25,000**.
   - `server.tomcat.accept-count`: **2,000**.

### 📊 Empirical Benchmark Results & Findings

Empirical benchmark testing was conducted using **Grafana k6** against containerized Limitzz:

| Test Scenario | Total Requests | Throughput | Avg Latency | P90 Latency | P95 Latency | P99 Latency | Error Rate | Verification Finding |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **5k RPS Load Test** | **521,249** | **3,475 req/s** | **`860.9 µs`** | **`1.22 ms`** | **`1.97 ms`** | **`8.61 ms`** | **`0.00%`** (0 errors) | Sub-2ms P95 latency (~75x faster than the 150ms requirement); 100% check pass rate. |
| **Concurrency Burst** | **1,000** | 500 VUs burst | 198 ms | 375 ms | 461 ms | 509 ms | **`0.00%`** (0 errors) | **Zero race conditions**: Exactly 110 allowed (100 cap + 10 refilled) and 890 throttled. Atomic Lua verified. |
| **25k RPS Stress Test** | **1,186,826** | **8,184 req/s** | 197 ms | 375 ms | 418 ms | 462 ms | **`0.00%`** (1 EOF drop) | **Single-node ceiling found at ~8.2k-10k RPS**. Zero crashes, memory leaks, or 500 errors under 1.2M requests. |

#### Key Takeaways:
1. **Sub-Millisecond Engine**: Under standard high load (up to 5,000 RPS), average decision time is **`860 microseconds`** and **P95 is `1.97 ms`**.
2. **Strict Concurrency Correctness**: When 500 requests hit at the exact same millisecond, Redis Lua prevents all phantom token leaks and race conditions.
3. **Resilience Under Extreme Stress**: When pushed to 25,000 RPS (over 1.18 million checks), the service maintained **99.99% availability** with **zero internal server errors**.

---

### Running the Test Scripts

#### 1. Concurrency Check (300 to 500 Simultaneous Requests)
```bash
ulimit -n 65535
k6 run k6/concurrency-check.js
```

#### 2. High-Throughput Load Test (5,000 req/sec)
```bash
k6 run k6/load-test-5k.js
```

#### 3. Progressive Stress Test (Finding System Breaking Point)
```bash
k6 run k6/stress-test.js
```

#### 4. Complete Test Suite
```bash
k6 run k6/suite.js
```

> 📖 **For detailed metric descriptions and Linux kernel tuning tips**, see [k6/README.md](k6/README.md).

---

## 🚀 Getting Started

### Prerequisites
- [Docker](https://docs.docker.com/get-docker/) & [Docker Compose](https://docs.docker.com/compose/)
- Optional for local development:
  - Java 21 JDK
  - Maven 3.9+
  - Node.js 20+ & npm

---

### Method 1: Instant Start with Docker Compose (Recommended)

1. **Clone the repository**:
   ```bash
   git clone https://github.com/your-username/Limitzz.git
   cd Limitzz
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```

3. **Start all services**:
   ```bash
   docker compose up --build
   ```
   Docker Compose spins up:
   - **PostgreSQL 16**: Port `5432` with persistent named volume `limitzz-postgres-data` (`postgres_data:/var/lib/postgresql/data`) preventing data loss across restarts.
   - **Redis 7**: Port `6379` (in-memory rate limit token storage)
   - **Limitzz Backend**: Port `8081` (health monitored via Actuator at `/actuator/health`)

---

### Method 2: Running Locally for Development

#### 1. Start Infrastructure (PostgreSQL & Redis)
```bash
docker compose up postgres redis -d
```

#### 2. Run Spring Boot Backend
```bash
# Build and run with Maven wrapper
./mvnw spring-boot:run
```
The backend initializes on `http://localhost:8081`. Verify health:
```bash
curl http://localhost:8081/actuator/health
```

#### 3. Run Developer Console Frontend
```bash
cd frontend
npm install
npm run dev
```
The developer console will be accessible at `http://localhost:5173`.

---

## 📡 API Reference Overview

| Module | Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- | :--- |
| **Auth** | `POST` | `/auth/register` | Register customer account (sign-up abuse rules apply) | Public |
| **Auth** | `POST` | `/auth/login` | Authenticate customer & generate session token | Public |
| **Auth** | `POST` | `/auth/password-otp-generate` | Asynchronously send 6-digit password reset OTP | Public |
| **Auth** | `POST` | `/auth/password-reset` | Validate OTP and set new password | Public |
| **Auth** | `POST` | `/auth/logout` | Invalidate current session in Redis | Bearer Token |
| **Customer** | `GET` | `/customers/me` | Fetch authenticated customer profile | Bearer Token |
| **Customer** | `GET` / `PUT` | `/customers/me/protection` | Read or change account protection settings (detector modes, device signals, auto-created policies) | Bearer Token |
| **Plan** | `GET` | `/limits` | Plan limits (projects, policies, quotas) | Public |
| **Projects** | `POST` | `/projects` | Create a new isolated project | Bearer Token or `MANAGE` key |
| **Projects** | `PUT` | `/projects/by-name/{name}` | Idempotent find-or-create by name (used by SDKs) | Bearer Token or `MANAGE` key |
| **Projects** | `GET` | `/projects` | List projects with policy statistics | Bearer Token or `MANAGE` key |
| **Policies** | `POST` | `/projects/{projectId}/policies` | Attach a policy to a project | Bearer Token or `MANAGE` key |
| **Policies** | `GET` | `/projects/{projectId}/policies` | List all policies under a project | Bearer Token or `MANAGE` key |
| **Policies** | `PUT` | `/policies/{policyId}` | Full update of a policy (algorithm, key strategy, fail mode, protection) | Bearer Token or `MANAGE` key |
| **Policies** | `PATCH` | `/policies/{policyId}/status` | Toggle policy status (`ACTIVE` / `INACTIVE`) | Bearer Token or `MANAGE` key |
| **Policies** | `DELETE` | `/policies/{policyId}` | Soft-delete policy (keys cannot delete) | Bearer Token |
| **API Keys** | `POST` / `GET` | `/api-keys` | Create (scopes `CHECK`, `MANAGE`, IP allowlist, expiry) and list keys | Bearer Token |
| **API Keys** | `PUT` / `PATCH` / `DELETE` | `/api-keys/{id}` | Edit, change status, delete | Bearer Token |
| **Overrides** | `POST` / `GET` / `DELETE` | `/overrides` | Allow or block an IP / CIDR, user, API key or device, with expiry | Bearer Token |
| **Red zones** | `GET` / `PUT` / `DELETE` | `/red-zones` | List active zones, pin or clear one (operator action) | Bearer Token |
| **Red zones** | `GET` | `/red-zones/history` | Audit history of level changes | Bearer Token |
| **Decision** | `POST` | `/v1/check` | **Decide whether a request is allowed** (rate limit, detectors, bans, zones) | `X-API-Key` |
| **Decision** | `POST` | `/v1/feedback` | Report the outcome of a decision (login success or failure, status code) | `X-API-Key` |
| **Trial** | `POST` | `/v1/trial/check` | Try a policy from the console (limit only, no detectors); guests get a demo quota | Guest or Bearer Token |
| **Health** | `GET` | `/actuator/health` | Comprehensive dependency health status | Public |

The full contract is in [docs/openapi.yaml](docs/openapi.yaml), generated from the running server.

> 💡 **For a comprehensive library of ready-to-run curl commands**, refer to [docs/api-curl-requests.md](docs/api-curl-requests.md).

### Quick cURL Example: Checking Rate Limit

```bash
curl -i -X POST "http://localhost:8081/v1/check" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: limitzz_3f9a1c2b6553f1a0_abcdef1234567890" \
  -d '{
    "endpoint": "/api/v1/payments",
    "clientIp": "203.0.113.195",
    "userId": "usr_998124"
  }'
```

**Response (`200 OK - Allowed`):**
```http
HTTP/1.1 200 OK
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 99
X-RateLimit-Reset: 60
Content-Type: application/json

{
  "allowed": true,
  "remaining": 99,
  "resetAfterMs": 60000,
  "retryAfterMs": null,
  "reason": null
}
```

**Response (`429 Too Many Requests - Throttled`):**
```http
HTTP/1.1 429 TOO MANY REQUESTS
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 14
Retry-After: 14
Content-Type: application/json

{
  "allowed": false,
  "remaining": 0,
  "resetAfterMs": 14000,
  "retryAfterMs": 14000,
  "reason": "RATE_LIMIT_EXCEEDED"
}
```

---

## 💻 Developer Console & Dynamic Integration Snippets

The Developer Console (`http://localhost:5173`) is the control plane for tenant accounts, projects, policies, keys and traffic controls:

1. **Policy Studio**: create and edit policies live (algorithm parameters, `FAIL_OPEN` / `FAIL_CLOSED`, key strategy with a live compound key preview), set the sensitive-route category and per-signal modes (`off`, `shadow`, `enforce`), and see which policies were auto-created from code.
2. **Traffic controls**: manage allow and block **overrides**, watch **red zones** (pin or clear one, read the history), and set account-level detector modes, the device-signals switch and the "create missing policies from checks" default template.
3. **Key Studio**: create keys with `CHECK` or `MANAGE` scope, an IP allowlist (matched against your calling server), and an expiry; the secret is shown once.
4. **Integration snippets** (`<Code2 />` on each policy row): ready-to-run code for JavaScript, Java, Python and cURL that matches the policy's key strategy, wraps your protected logic in a `POST /v1/check` guard and handles `429` with `Retry-After`. The docs page also covers reporting outcomes, creating policies from code and device signals.
5. **Test bench**: try a policy or the demo policies from the landing page without an API key.

---

## 📁 Repository Structure

```
Limitzz/
├── .github/workflows/                 # deploy-cloud.yml (blue-green release + rollback), openapi-drift.yml
├── .env.example                       # Sample environment configuration
├── docker-compose.yml                 # Local stack (PostgreSQL, Redis, backend)
├── docker-compose.prod.yml            # EC2 blue-green stack
├── docker-compose.sync.yml            # Database mirror sidecar
├── Dockerfile                         # Multi-stage backend build
├── nginx/                             # Blue-green upstream and edge defense config
├── scripts/                           # deploy, rollback, health checks, db-sync, OpenAPI export
├── docs/
│   ├── architecture-diagram-v2.mermaid# Full system architecture
│   ├── er-diagram.mermaid             # PostgreSQL schema and Redis runtime state
│   ├── cicd-pipeline.mermaid          # Blue-green release and rollback
│   ├── openapi.yaml                   # Generated API contract
│   └── assets/                        # Banner and logo
├── frontend/                          # Developer Console (React 19 + TypeScript + Vite)
│   └── src/{api,components,context,hooks,types,utils}
├── src/main/java/com/project/limiter/
│   ├── algorithm/                     # Token bucket, anchored window, Redis script runner
│   ├── cache/                         # In-memory policy, key, override and protection caches
│   ├── controller/                    # Decision, feedback, auth, projects, policies, keys, overrides, red zones
│   ├── firewall/                      # Firewall state cache, decision context, in-flight tracker
│   ├── model/                         # JPA entities, key strategies, protection settings, enums
│   ├── security/                      # Filters: auth flood, session, API key scope, in-flight, decision trace
│   ├── service/                       # Gateway, adaptive protection, feedback, bans, red zones, identity, abuse rules
│   ├── scheduler/                     # API key expiration sweeper
│   └── actuator/                      # Local-only firewall and watchlist endpoints
└── src/main/resources/
    ├── db/migration/                  # Flyway migrations
    └── scripts/                       # Redis Lua scripts
```

The SDKs (`sdks/`) and the k6 workloads (`k6/`) are kept in separate local folders and are not part of this repository yet.

---

## 🔮 Roadmap & Future Improvements

**Done**: atomic Lua rate limiting, one-round-trip checks, preloaded scripts, in-memory policy and key caches, key quotas and expiry, decision IDs and reason codes, shadow / enforce rollout, sensitive routes, overrides, traffic baselines, bans, red zones, credential-stuffing and enumeration detectors, load shedding, signed guest tokens and request fingerprints, sign-up abuse rules, JS and Java SDKs, policies from code, OpenAPI with CI drift check, blue-green deploys.

**Next, in rough order**
- [ ] Publish the SDKs (npm, Maven Central) and add per-package docs.
- [ ] Forward end-user request signals (header order, JA4 from the edge) through the SDK so SDK traffic gets the same fingerprint as direct traffic.
- [ ] Entity graph linking IP, device, guest token and user, so limits and quotas follow an identity across rotated IPs.
- [ ] Evaluation harness numbers for every detector (detection rate, false positives, latency) before anything moves from `shadow` to `enforce` by default.
- [ ] Async decision log, usage analytics and alerts.
- [ ] Threat-reputation lists, bot signals, a risk score and challenges.
- [ ] Per-tenant rule engine with dry-run.
- [ ] Leaky bucket traffic shaping.
- [ ] LLM-aware protection (token budgets, PII detection, prompt-injection tiers).

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
