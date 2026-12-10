import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { configuredAccounts } from './lib/accounts.js';

/**
 * Limitzz fail modes (FAIL_OPEN / FAIL_CLOSED) when Redis is unavailable. k6 cannot stop Redis on a remote
 * box, so the driver is run-cloud-suite.sh with PHASE=failmode, which calls this script three times:
 *   STAGE=before   Redis up        both policies decide normally
 *   STAGE=during   Redis stopped   FAIL_OPEN allows with SERVICE_DEGRADED_FAIL_OPEN, FAIL_CLOSED refuses with
 *                                  SERVICE_UNAVAILABLE_FAIL_CLOSED, and no check ever returns a 5xx stack trace
 *   STAGE=after    Redis restarted both policies decide normally again
 * Setup data (key, policies) is created in STAGE=before and reused through FAILMODE_STATE (a JSON file path
 * that k6 prints as "FAILMODE_STATE {...}"), then cleaned in STAGE=after.
 */
if (!__ENV.BASE_URL) fail('BASE_URL is required');
const BASE = __ENV.BASE_URL.replace(/\/+$/, '');
const STAGE = __ENV.STAGE || 'before';
const J = { 'Content-Type': 'application/json' };
const state = __ENV.FAILMODE_STATE ? JSON.parse(open(__ENV.FAILMODE_STATE)) : null;
const post = (path, body, h) => http.post(`${BASE}${path}`, JSON.stringify(body), { headers: Object.assign({}, J, h || {}) });
const reasons = (r) => { try { return r.json('reasons') || []; } catch (e) { return []; } };

export const options = { scenarios: { s: { executor: 'shared-iterations', vus: 1, iterations: 1 } }, thresholds: { checks: ['rate==1'] } };

export function setup() {
  if (STAGE !== 'before') return state;
  const acct = configuredAccounts()[0];
  if (!acct) fail('needs ACCOUNTS_FILE or ACCOUNT1_*');
  const login = post('/auth/login', { email: acct.email, password: acct.password });
  if (login.status !== 200) fail(`login ${login.status}`);
  const auth = { Authorization: `Bearer ${login.json('token')}` };
  const stamp = Date.now();
  const proj = post('/projects', { name: `fm-${stamp}` }, auth);
  const cfg = { capacity: 1000, refillRate: 100, refillIntervalMs: 1000, ttlMs: 60000 };
  const mk = (n, fm) => post(`/projects/${proj.json('id')}/policies`, { name: n, endpoint: `/fm/${stamp}/${n}`, algorithmType: 'TOKEN_BUCKET', algorithmConfig: cfg, keyStrategy: { type: 'IP' }, failMode: fm }, auth);
  const o = mk('open', 'FAIL_OPEN'); const c = mk('closed', 'FAIL_CLOSED');
  const key = post('/api-keys', { name: `fm-key-${stamp}` }, auth);
  if (proj.status !== 201 || o.status !== 201 || c.status !== 201 || key.status !== 201) fail(`provisioning failed ${proj.status}/${o.status}/${c.status}/${key.status}`);
  const s = { token: login.json('token'), projectId: proj.json('id'), keyId: key.json('id'), apiKey: key.json('rawKey'), openEp: o.json('endpoint'), closedEp: c.json('endpoint'), policies: [o.json('id'), c.json('id')] };
  console.log(`FAILMODE_STATE ${JSON.stringify(s)}`);
  return s;
}

export default function (d) {
  const call = (ep, ip) => post('/v1/check', { endpoint: ep, projectId: d.projectId, clientIp: ip }, { 'X-API-Key': d.apiKey });
  const open = call(d.openEp, '198.51.100.21');
  const closed = call(d.closedEp, '198.51.100.22');
  if (STAGE === 'during') {
    check(open, { 'redis down, FAIL_OPEN: 200 allowed, SERVICE_DEGRADED_FAIL_OPEN': (r) => r.status === 200 && r.json('allowed') === true && reasons(r).includes('SERVICE_DEGRADED_FAIL_OPEN') });
    check(closed, { 'redis down, FAIL_CLOSED: refused, SERVICE_UNAVAILABLE_FAIL_CLOSED': (r) => r.status !== 200 && reasons(r).includes('SERVICE_UNAVAILABLE_FAIL_CLOSED') });
    check(http.get(`${BASE}/actuator/health`), { 'health reports the outage (not 200 UP)': (r) => r.status !== 200 || r.json('status') !== 'UP' });
  } else {
    // After a restart the circuit breaker and script cache need a moment: poll, and report how long it took
    let o = open; let c = closed; let waited = 0;
    const clean = (r) => r.status === 200 && reasons(r).length === 0;
    while (STAGE === 'after' && !(clean(o) && clean(c)) && waited < 60) {
      sleep(2); waited += 2;
      o = call(d.openEp, '198.51.100.21'); c = call(d.closedEp, '198.51.100.22');
    }
    if (STAGE === 'after') console.log(`recovery after Redis restart: ${waited} s`);
    if (!clean(o)) console.warn(`${STAGE} open: ${o.status} ${o.body}`);
    if (!clean(c)) console.warn(`${STAGE} closed: ${c.status} ${c.body}`);
    check(o, { [`${STAGE}: FAIL_OPEN policy decides normally`]: clean });
    check(c, { [`${STAGE}: FAIL_CLOSED policy decides normally`]: clean });
  }
}

export function teardown(d) {
  if (STAGE !== 'after' || !d) return;
  const a = { headers: Object.assign({ Authorization: `Bearer ${d.token}` }, J) };
  http.del(`${BASE}/api-keys/${d.keyId}`, null, a);
  d.policies.forEach((p) => http.del(`${BASE}/policies/${p}`, null, a));
  http.del(`${BASE}/projects/${d.projectId}`, null, a);
}
