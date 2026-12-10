import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { configuredAccounts } from './lib/accounts.js';

/**
 * Limitzz benchmark for a REMOTE deployment, through the real production path:
 *   POST /v1/check with an X-API-Key (auth, policy resolution, Lua round trip),
 * not the public demo controller (/test/rate-limit/check) that the older scripts use.
 *
 * It provisions its own account, project, policies and API key in setup(), so it needs
 * only a reachable server. Run it from a separate machine (ideally an EC2 in the same
 * region and VPC), never from the box under test.
 *
 *   k6 run -e BASE_URL=http://<host> -e SCENARIO=latency  -e RATE=500  k6/cloud-benchmark.js
 *   k6 run -e BASE_URL=http://<host> -e SCENARIO=capacity -e STEPS=500,1000,2000,3000,4000,6000 k6/cloud-benchmark.js
 *   k6 run -e BASE_URL=http://<host> -e SCENARIO=concurrency -e CONCURRENCY=500 k6/cloud-benchmark.js
 *   k6 run -e BASE_URL=http://<host> -e SCENARIO=smoke k6/cloud-benchmark.js
 *
 * Environment:
 *   BASE_URL      required, e.g. http://13.x.x.x (nginx) or https://api.example.com
 *   SCENARIO      smoke | latency | capacity | concurrency   (default smoke)
 *   RATE          latency: constant requests/s (default 500); DURATION default 3m
 *   STEPS         capacity: comma list of req/s steps; STEP_DURATION default 45s
 *   CONCURRENCY   concurrency: simultaneous VUs hitting ONE bucket (default 500)
 *   CAPACITY      concurrency: bucket capacity (default 100); refill is 1 token/min
 *   IP_POOL       distinct client IPs rotated in the body (default 20000 => many Redis keys)
 *   TARGET_LABEL, CLIENT_LABEL, RUN_LABEL   recorded in the result file
 *   ACCOUNTS_FILE (abs path) or ACCOUNT1_EMAIL + ACCOUNT1_PASSWORD   log in to this account instead of registering one (the key it creates is revoked at the end)
 *   API_KEY       skip provisioning and use an existing key/project (policies must exist:
 *                         /bench/open and a /bench/strict-* one, see setup())
 *
 * QUOTAS: a plan caps checks per key (defaults 2,000/day, 10,000 lifetime), so capacity/latency runs need those
 * raised on the server (LIMITZZ_LIMITS_DAILY_KEY_QUOTA / LIMITZZ_LIMITS_LIFETIME_KEY_QUOTA). The script checks /limits
 * and refuses to start otherwise. Run cloud-workflow.js with the DEFAULT quotas (it tests quota exhaustion).
 *
 * Without ACCOUNT1_* provisioning registers a new account. Limitzz limits sign-ups per device/IP (3 per 30 days),
 * so repeated runs from one client may be refused; reuse a key with API_KEY if so.
 */

if (!__ENV.BASE_URL) {
  fail('BASE_URL is required (no localhost default on purpose: this script is for remote targets)');
}
const BASE_URL = __ENV.BASE_URL.replace(/\/+$/, '');
const SCENARIO = __ENV.SCENARIO || 'smoke';
const RATE = parseInt(__ENV.RATE || '500', 10);
const DURATION = __ENV.DURATION || '3m';
const STEPS = (__ENV.STEPS || '500,1000,2000,3000,4000,6000').split(',').map((n) => parseInt(n, 10));
const STEP_DURATION = __ENV.STEP_DURATION || '45s';
const CONCURRENCY = parseInt(__ENV.CONCURRENCY || '500', 10);
const CAPACITY = parseInt(__ENV.CAPACITY || '100', 10);
const IP_POOL = parseInt(__ENV.IP_POOL || '20000', 10);
const RUN_LABEL = __ENV.RUN_LABEL || new Date().toISOString().replace(/[:.]/g, '-');

const allowed = new Counter('bench_allowed_200');
const denied = new Counter('bench_denied_429');
const quota403 = new Counter('bench_quota_403');
const serverErr = new Rate('bench_5xx_rate');
const unexpected = new Rate('bench_unexpected_status_rate');
const decisionMs = new Trend('bench_decision_ms', true);

function seconds(d) {
  const m = /^(\d+)(s|m|h)$/.exec(d);
  return parseInt(m[1], 10) * { s: 1, m: 60, h: 3600 }[m[2]];
}

function scenarios() {
  switch (SCENARIO) {
    case 'smoke':
      return { smoke: { executor: 'constant-arrival-rate', rate: 20, timeUnit: '1s', duration: '20s', preAllocatedVUs: 20, maxVUs: 50 } };
    case 'latency':
      return {
        latency: {
          executor: 'ramping-arrival-rate', startRate: 10, timeUnit: '1s',
          preAllocatedVUs: Math.max(50, Math.ceil(RATE / 10)), maxVUs: Math.max(200, RATE * 2),
          stages: [{ target: RATE, duration: '30s' }, { target: RATE, duration: DURATION }],
        },
      };
    case 'capacity':
      return {
        capacity: {
          executor: 'ramping-arrival-rate', startRate: 50, timeUnit: '1s',
          preAllocatedVUs: 500, maxVUs: 6000,
          stages: STEPS.flatMap((t) => [{ target: t, duration: '10s' }, { target: t, duration: STEP_DURATION }]),
        },
      };
    case 'concurrency':
      return { concurrency: { executor: 'per-vu-iterations', vus: CONCURRENCY, iterations: 1, maxDuration: '60s' } };
    default:
      fail(`unknown SCENARIO ${SCENARIO}`);
  }
}

// One tagged sub-metric per capacity step, so the summary shows latency by offered load.
const stepThresholds = {};
if (SCENARIO === 'capacity') {
  STEPS.forEach((_, i) => { stepThresholds[`http_req_duration{step:${i}}`] = ['p(95)<100000']; });
}

export const options = {
  scenarios: scenarios(),
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  setupTimeout: '120s',
  thresholds: Object.assign({
    bench_5xx_rate: ['rate<0.001'],
    bench_unexpected_status_rate: ['rate<0.01'],
  }, stepThresholds),
};

function post(path, body, headers) {
  return http.post(`${BASE_URL}${path}`, JSON.stringify(body), {
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
  });
}

function plannedRequests() {
  if (SCENARIO === 'latency') return RATE * (15 + seconds(DURATION));
  if (SCENARIO === 'capacity') return STEPS.reduce((sum, t) => sum + t * (5 + seconds(STEP_DURATION)), 0);
  return 1000; // smoke and concurrency are small
}

export function setup() {
  const stamp = Date.now();
  // Plan quotas cap checks per API key (defaults: 2,000 a day, 10,000 lifetime). A load run beyond that would
  // measure the cheap 403 quota path, not the decision path, so refuse to start.
  const lim = http.get(`${BASE_URL}/limits`);
  if (lim.status === 200) {
    const room = Math.min(lim.json('dailyChecksPerKey'), lim.json('lifetimeChecksPerKey'));
    const need = plannedRequests();
    if (need > room) {
      fail(`this run sends ~${need} checks but a key only allows ${room} (daily/lifetime). Raise LIMITZZ_LIMITS_DAILY_KEY_QUOTA and LIMITZZ_LIMITS_LIFETIME_KEY_QUOTA on the server for the benchmark phase, or lower RATE/STEPS.`);
    }
  }
  let apiKey = __ENV.API_KEY || '';
  let cleanup = null;
  const strictEndpoint = `/bench/strict-${stamp}`;

  if (!apiKey) {
    // Use an existing account when given (sign-ups are limited per device), otherwise register a throwaway one.
    const acct = configuredAccounts()[0];
    let email = acct && acct.email;
    let password = acct && acct.password;
    if (!email) {
      email = `bench_${stamp}@example.com`;
      password = 'Bench-P@ss-123!';
      const reg = post('/auth/register', { name: 'Bench Runner', email, password });
      if (reg.status < 200 || reg.status >= 300) fail(`register failed: ${reg.status} ${reg.body}`);
    }
    const login = post('/auth/login', { email, password });
    if (login.status !== 200) fail(`login failed: ${login.status} ${login.body}`);
    const auth = { Authorization: `Bearer ${login.json('token')}` };

    const proj = post('/projects', { name: `bench-${stamp}` }, auth);
    if (proj.status !== 201) fail(`project failed: ${proj.status} ${proj.body}`);
    const projectId = proj.json('id');

    const policies = [
      { name: 'bench-open', endpoint: '/bench/open', algorithmType: 'TOKEN_BUCKET',
        algorithmConfig: { capacity: 1000000, refillRate: 1000000, refillIntervalMs: 1000, ttlMs: 60000 },
        keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN' },
      { name: 'bench-strict', endpoint: strictEndpoint, algorithmType: 'TOKEN_BUCKET',
        algorithmConfig: { capacity: CAPACITY, refillRate: 1, refillIntervalMs: 3600000, ttlMs: 3600000 },
        keyStrategy: { type: 'ENDPOINT' }, failMode: 'FAIL_CLOSED' },
    ];
    for (const p of policies) {
      const r = post(`/projects/${projectId}/policies`, p, auth);
      if (r.status !== 201) fail(`policy ${p.name} failed: ${r.status} ${r.body} (plan limits may cap capacity; lower it)`);
    }
    const key = post('/api-keys', { name: `bench-key-${stamp}` }, auth);
    if (key.status !== 201) fail(`api key failed: ${key.status} ${key.body} (free a key slot on the account)`);
    apiKey = key.json('rawKey');
    cleanup = { keyId: key.json('id'), token: login.json('token') };
  }

  // Probe: the policy must answer 200 before the load starts.
  const probe = post('/v1/check', { endpoint: '/bench/open', clientIp: '198.51.100.1', userId: 'probe' }, { 'X-API-Key': apiKey });
  if (probe.status !== 200) fail(`probe /v1/check returned ${probe.status}: ${probe.body}`);
  return { apiKey, strictEndpoint, capacity: CAPACITY, cleanup };
}

export function teardown(data) {
  // Free the key slot this run used (a plan allows only a few active keys per account).
  if (data && data.cleanup) {
    http.del(`${BASE_URL}/api-keys/${data.cleanup.keyId}`, null, { headers: { Authorization: `Bearer ${data.cleanup.token}` } });
  }
}

function record(res) {
  decisionMs.add(res.timings.duration);
  const ok = res.status === 200;
  const throttled = res.status === 429;
  if (ok) allowed.add(1);
  if (throttled) denied.add(1);
  if (res.status === 403) quota403.add(1);
  serverErr.add(res.status >= 500);
  unexpected.add(!(ok || throttled));
}

export default function (data) {
  if (SCENARIO === 'concurrency') {
    // Every VU hits the SAME bucket once; at most `capacity` may be allowed.
    const res = post('/v1/check', { endpoint: data.strictEndpoint, clientIp: '203.0.113.10', userId: 'shared' }, { 'X-API-Key': data.apiKey });
    record(res);
    check(res, { 'status 200 or 429': (r) => r.status === 200 || r.status === 429 });
    return;
  }
  const n = exec.scenario.iterationInTest;
  const ip = `10.${(n % IP_POOL >> 8) & 255}.${(n % IP_POOL) & 255}.${(n % 250) + 1}`;
  const params = { 'X-API-Key': data.apiKey };
  const body = { endpoint: '/bench/open', clientIp: ip, userId: `user_${n % 5000}` };
  const tags = {};
  if (SCENARIO === 'capacity') {
    tags.step = String(Math.min(STEPS.length - 1, Math.floor(Math.max(0, exec.instance.currentTestRunDuration / 1000) / (seconds(STEP_DURATION) + 10))));
  }
  const res = http.post(`${BASE_URL}/v1/check`, JSON.stringify(body), {
    headers: Object.assign({ 'Content-Type': 'application/json' }, params),
    tags,
  });
  record(res);
  check(res, { 'status 200 or 429': (r) => r.status === 200 || r.status === 429 });
}

export function handleSummary(data) {
  const v = (m, k) => (data.metrics[m] && data.metrics[m].values[k] !== undefined ? data.metrics[m].values[k] : null);
  const a = v('bench_allowed_200', 'count') || 0;
  const meta = {
    scenario: SCENARIO,
    base_url: BASE_URL,
    target_is_local: /^https?:\/\/(localhost|127\.|\[::1\])/.test(BASE_URL),
    target_label: __ENV.TARGET_LABEL || 'unspecified',
    client_label: __ENV.CLIENT_LABEL || 'unspecified',
    endpoint_tested: '/v1/check (API key, full production path)',
    finished_at_utc: new Date().toISOString(),
    params: { RATE, DURATION, STEPS, STEP_DURATION, CONCURRENCY, CAPACITY, IP_POOL },
  };
  const verdict = SCENARIO === 'concurrency'
    ? { capacity: CAPACITY, allowed: a, denied: v('bench_denied_429', 'count') || 0,
        atomic: (v('http_reqs', 'count') || 0) >= CONCURRENCY && a >= CAPACITY && a <= CAPACITY + 1 } // refill is 1 token per hour, so exactly capacity
    : undefined;
  const line = `${SCENARIO}: ${v('http_reqs', 'count')} req, ${(v('http_reqs', 'rate') || 0).toFixed(0)} req/s, ` +
    `p50 ${(v('http_req_duration', 'med') || 0).toFixed(2)} ms, p95 ${(v('http_req_duration', 'p(95)') || 0).toFixed(2)} ms, ` +
    `p99 ${(v('http_req_duration', 'p(99)') || 0).toFixed(2)} ms, 5xx ${((v('bench_5xx_rate', 'rate') || 0) * 100).toFixed(3)}%, ` +
    `403 quota ${v('bench_quota_403', 'count') || 0}` + (verdict ? `, atomic=${verdict.atomic} (allowed ${a}/${CAPACITY})` : '');
  return {
    stdout: `\n${line}\n(target ${BASE_URL}, client ${meta.client_label})\n`,
    [`k6/results/${RUN_LABEL}-cloud-${SCENARIO}.json`]: JSON.stringify({ meta, verdict, summary: data }, null, 2),
  };
}
