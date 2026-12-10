import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter } from 'k6/metrics';
import { configuredAccounts } from './lib/accounts.js';

/**
 * Limitzz load shedding (A8) against a remote deployment.
 *
 * The server sheds by IN-FLIGHT requests on /v1/** and /test/rate-limit/**:
 *   level 1 (>= LIMITZZ_SHED_GUEST_IN_FLIGHT)             guests on the public demo get 503 + Retry-After
 *   level 2 (>= LIMITZZ_SHED_ANOMALOUS_TENANT_IN_FLIGHT)  tenants whose traffic is anomalous are shed
 *   level 3 (>= LIMITZZ_SHED_ALL_IN_FLIGHT)               every tenant check is answered from the policy's fail mode
 * and only when LIMITZZ_SIGNAL_LOAD_SHED=ENFORCE. The defaults (300/450/600 in flight) are far above what a
 * test can reach, so run this against a server configured for it (ENV_APP phase 3):
 *   LIMITZZ_SIGNAL_LOAD_SHED=ENFORCE  LIMITZZ_SHED_GUEST_IN_FLIGHT=10
 *   LIMITZZ_SHED_ANOMALOUS_TENANT_IN_FLIGHT=20  LIMITZZ_SHED_ALL_IN_FLIGHT=40
 * plus raised key quotas, because the pressure traffic is real /v1/check calls.
 *
 * Pressure needs requests to overlap on the server. From a client in the same region that is easy; from a far
 * away client (high RTT) few requests are in flight at once and only level 1 may be reached. So the tenant
 * assertions are required only with EXPECT_TENANT_SHED=1 (use it for the EC2-to-EC2 run).
 *
 *   k6 run -e BASE_URL=https://<host> -e ACCOUNTS_FILE=/abs/accounts.json [-e EXPECT_TENANT_SHED=1] k6/cloud-loadshed.js
 *   PRESSURE_VUS (default 300), PRESSURE_DURATION (default 30s)
 */
if (!__ENV.BASE_URL) fail('BASE_URL is required');
const BASE = __ENV.BASE_URL.replace(/\/+$/, '');
const VUS = parseInt(__ENV.PRESSURE_VUS || '300', 10);
const DUR = __ENV.PRESSURE_DURATION || '30s';
const DUR_S = parseInt(DUR, 10);
const EXPECT_TENANT = __ENV.EXPECT_TENANT_SHED === '1';
const RUN = __ENV.RUN_LABEL || new Date().toISOString().replace(/[:.]/g, '-');
const J = { 'Content-Type': 'application/json' };

const guestShed = new Counter('shed_guest_503');
const guestOk = new Counter('shed_guest_200');
const openShed = new Counter('shed_tenant_fail_open_answers');
const closedShed = new Counter('shed_tenant_fail_closed_refusals');
const pressureShed = new Counter('shed_pressure_answers_marked_LOAD_SHED');

export const options = {
  scenarios: {
    pressure: { executor: 'constant-vus', vus: VUS, duration: DUR, exec: 'pressure' },
    probe: { executor: 'constant-vus', vus: 1, duration: `${Math.max(5, DUR_S - 12)}s`, startTime: '8s', exec: 'probe' },
    recovery: { executor: 'shared-iterations', vus: 1, iterations: 1, startTime: `${DUR_S + 8}s`, exec: 'recovery' },
  },
  thresholds: Object.assign({ shed_guest_503: ['count>0'] }, EXPECT_TENANT ? { shed_tenant_fail_closed_refusals: ['count>0'], shed_tenant_fail_open_answers: ['count>0'] } : {}),
  summaryTrendStats: ['avg', 'med', 'p(95)', 'max'],
};

const post = (path, body, headers) => http.post(`${BASE}${path}`, JSON.stringify(body), { headers: Object.assign({}, J, headers || {}) });
const reasons = (r) => { try { const b = r.json(); return Array.isArray(b.reasons) ? b.reasons : []; } catch (e) { return []; } };

export function setup() {
  const acct = configuredAccounts()[0];
  if (!acct) fail('needs an account: pass ACCOUNTS_FILE (written by run-cloud-suite.sh PHASE=workflow) or ACCOUNT1_EMAIL/ACCOUNT1_PASSWORD');
  const login = post('/auth/login', { email: acct.email, password: acct.password });
  if (login.status !== 200) fail(`login failed: ${login.status} ${login.body}`);
  const auth = { Authorization: `Bearer ${login.json('token')}` };
  const stamp = Date.now();
  const lim = http.get(`${BASE}/limits`).json();
  if (lim.dailyChecksPerKey < 100000) fail(`dailyChecksPerKey is ${lim.dailyChecksPerKey}; the pressure traffic needs the raised quota (ENV_APP phase 2/3)`);
  const proj = post('/projects', { name: `shed-${stamp}` }, auth);
  if (proj.status !== 201) fail(`project: ${proj.status} ${proj.body}`);
  const big = { capacity: 100000000, refillRate: 100000000, refillIntervalMs: 1000, ttlMs: 60000 };
  const mk = (name, failMode) => post(`/projects/${proj.json('id')}/policies`, { name, endpoint: `/shed/${stamp}/${name}`, algorithmType: 'TOKEN_BUCKET', algorithmConfig: big, keyStrategy: { type: 'IP' }, failMode }, auth);
  const open = mk('open', 'FAIL_OPEN');
  const closed = mk('closed', 'FAIL_CLOSED');
  if (open.status !== 201 || closed.status !== 201) fail(`policies: ${open.status} ${closed.status} ${open.body}`);
  const key = post('/api-keys', { name: `shed-key-${stamp}` }, auth);
  if (key.status !== 201) fail(`key: ${key.status} ${key.body} (free a key slot)`);
  const data = { token: login.json('token'), projectId: proj.json('id'), keyId: key.json('id'), apiKey: key.json('rawKey'), openEp: open.json('endpoint'), closedEp: closed.json('endpoint'), policies: [open.json('id'), closed.json('id')] };
  const warm = post('/v1/check', { endpoint: data.openEp, projectId: data.projectId, clientIp: '198.51.100.1' }, { 'X-API-Key': data.apiKey });
  if (warm.status !== 200) fail(`probe check ${warm.status}: ${warm.body}`);
  return data;
}

export function pressure(d) {
  const r = post('/v1/check', { endpoint: d.openEp, projectId: d.projectId, clientIp: `10.${__VU % 250}.${__ITER % 250}.${(__VU + __ITER) % 250 + 1}` }, { 'X-API-Key': d.apiKey });
  if (reasons(r).includes('LOAD_SHED')) pressureShed.add(1);
}

export function probe(d) {
  const g = http.post(`${BASE}/test/rate-limit/check`, JSON.stringify({ endpoint: '/demo/anchored-window', userId: `shed-probe-${__ITER}` }), { headers: J });
  if (g.status === 503) {
    guestShed.add(1);
    check(g, { 'level 1: guest demo refused 503 with Retry-After': (r) => Number(r.headers['Retry-After']) > 0 });
  } else if (g.status === 200) guestOk.add(1);
  const o = post('/v1/check', { endpoint: d.openEp, projectId: d.projectId, clientIp: '203.0.113.5' }, { 'X-API-Key': d.apiKey });
  if (reasons(o).includes('LOAD_SHED')) {
    openShed.add(1);
    check(o, { 'level 3, FAIL_OPEN policy: allowed with reason LOAD_SHED': (r) => r.status === 200 });
  }
  const c = post('/v1/check', { endpoint: d.closedEp, projectId: d.projectId, clientIp: '203.0.113.6' }, { 'X-API-Key': d.apiKey });
  if (reasons(c).includes('LOAD_SHED')) {
    closedShed.add(1);
    check(c, { 'level 3, FAIL_CLOSED policy: refused with reason LOAD_SHED': (r) => r.status !== 200 });
  }
  http.get(`${BASE}/limits`, { tags: { probe: 'pace' } });
}

export function recovery(d) {
  check(http.post(`${BASE}/test/rate-limit/check`, JSON.stringify({ endpoint: '/demo/anchored-window', userId: 'shed-recovery' }), { headers: J }), { 'recovery: guest demo served again after the pressure ends': (r) => r.status === 200 });
  const c = post('/v1/check', { endpoint: d.closedEp, projectId: d.projectId, clientIp: '203.0.113.7' }, { 'X-API-Key': d.apiKey });
  check(c, { 'recovery: FAIL_CLOSED tenant checks decided normally again': (r) => r.status === 200 && !reasons(r).includes('LOAD_SHED') });
}

export function teardown(d) {
  const a = { headers: Object.assign({ Authorization: `Bearer ${d.token}` }, J) };
  http.del(`${BASE}/api-keys/${d.keyId}`, null, a);
  d.policies.forEach((p) => http.del(`${BASE}/policies/${p}`, null, a));
  http.del(`${BASE}/projects/${d.projectId}`, null, a);
}

export function handleSummary(data) {
  const n = (m) => (data.metrics[m] ? data.metrics[m].values.count : 0);
  const text = `\nload shedding against ${BASE}\n` +
    `  pressure: ${VUS} VUs for ${DUR}; answers marked LOAD_SHED during pressure: ${n('shed_pressure_answers_marked_LOAD_SHED')}\n` +
    `  level 1 (guests): ${n('shed_guest_503')} refused 503, ${n('shed_guest_200')} served\n` +
    `  level 3 (tenants): FAIL_OPEN answers marked LOAD_SHED ${n('shed_tenant_fail_open_answers')}, FAIL_CLOSED refusals ${n('shed_tenant_fail_closed_refusals')}${EXPECT_TENANT ? '' : ' (not required: EXPECT_TENANT_SHED is off)'}\n`;
  return { stdout: text, [`k6/results/${RUN}-cloud-loadshed.json`]: JSON.stringify({ meta: { base_url: BASE, pressure_vus: VUS, finished_at_utc: new Date().toISOString(), client_label: __ENV.CLIENT_LABEL || 'unspecified', target_label: __ENV.TARGET_LABEL || 'unspecified' }, summary: data }, null, 2) };
}
