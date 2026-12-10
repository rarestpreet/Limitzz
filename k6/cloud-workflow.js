import http from 'k6/http';
import { check, group, sleep, fail } from 'k6';
import { Trend } from 'k6/metrics';
import { configuredAccounts } from './lib/accounts.js';

/**
 * Limitzz end-to-end FEATURE workflow against a remote deployment (nginx in front, EC2).
 * One virtual user, one pass, ~60-90 s of traffic. It checks behaviour, it is not a load test.
 *
 * Accounts: with none supplied, setup() signs up its own from this client (one disposable address and four
 * random gmail addresses from the same device, which exercises the sign-up abuse rules) and prints the ones
 * that were created as an "ACCOUNTS_JSON" line. The device allows 3 sign-ups per 30 days, so re-runs from
 * the same client must reuse them: ACCOUNTS_FILE=/abs/path.json, or ACCOUNT1_EMAIL, ACCOUNT1_PASSWORD, ACCOUNT2_EMAIL, ACCOUNT2_PASSWORD variables.
 *   k6 run -e BASE_URL=https://<host> k6/cloud-workflow.js
 *   SIGNUP_MODE=enforce|shadow   what LIMITZZ_SIGNAL_SIGNUP_ABUSE is on the server (default enforce)
 *
 * Optional:
 *   EDGE=direct     the target has no nginx in front (skips the scanner-path and actuator checks)
 *   SKIP=quota,detectors,overrides,edge,keys,ratelimit,redzone,sensitive,guest,autocreate   skip sections (comma list)
 *   FLOOD=1         also run the auth flood check. It deliberately trips the login lockout, which then blocks
 *                   logins from this client IP for about 15 minutes (measured locally: ~11 min left after a
 *                   run). Run it last, and never from an IP you also use for the console.
 *   QUOTA_MAX=50000 skip the quota section when the daily key quota is larger than this
 *   CLIENT_CIDR=    a CIDR that contains this client as the server sees it, to test an allowlist hit
 *
 * Account prerequisites: a plan allows 2 active keys per account, so the account should have at most
 * 1 active key already (the script needs 2 free slots at once for some steps; it frees what it makes).
 * Detector tests (bans, red zones, credential stuffing) assume the platform defaults.
 *
 * Why the client IP is never spoofed: nginx overwrites X-Forwarded-For with the real peer address, so
 * all per-caller tests use the body field `clientIp`, which is what the limiter keys on.
 */

if (!__ENV.BASE_URL) fail('BASE_URL is required');
const BASE = __ENV.BASE_URL.replace(/\/+$/, '');
const EDGE = (__ENV.EDGE || 'nginx') === 'nginx';
const SKIP = (__ENV.SKIP || '').split(',').filter(Boolean);
const QUOTA_MAX = parseInt(__ENV.QUOTA_MAX || '50000', 10);
const RUN = __ENV.RUN_LABEL || new Date().toISOString().replace(/[:.]/g, '-');
const TS = Date.now();
const JSON_H = { 'Content-Type': 'application/json' };
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

const keyOffMs = new Trend('key_deactivation_to_401_ms', true);
const keyOnMs = new Trend('key_reactivation_to_200_ms', true);
const revokeMs = new Trend('key_revoke_to_401_ms', true);

export const options = {
  scenarios: { workflow: { executor: 'shared-iterations', vus: 1, iterations: 1, maxDuration: '20m' } },
  thresholds: { checks: ['rate==1'] },
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'max'],
};

// ---------------------------------------------------------------- helpers
const on = (name) => !SKIP.includes(name);
const bearer = (t) => ({ headers: Object.assign({ Authorization: `Bearer ${t}` }, JSON_H) });
const jb = (r) => { try { return r.json(); } catch (e) { return null; } };
const reasons = (r) => { const b = jb(r); return b && Array.isArray(b.reasons) ? b.reasons : []; };
const has = (r, code) => reasons(r).includes(code);
const post = (path, body, params) => http.post(`${BASE}${path}`, JSON.stringify(body), params || { headers: JSON_H });

function checkCall(key, body) {
  const headers = Object.assign({}, JSON_H);
  if (key) headers['X-API-Key'] = key;
  return http.post(`${BASE}/v1/check`, JSON.stringify(body), { headers });
}
function feedback(key, body) {
  return http.post(`${BASE}/v1/feedback`, JSON.stringify(body), { headers: Object.assign({ 'X-API-Key': key }, JSON_H) });
}
function login(email, password) {
  const r = post('/auth/login', { email, password });
  return r.status === 200 ? r.json('token') : null;
}
function mkProject(auth, name) {
  const r = post('/projects', { name }, auth);
  return r.status === 201 ? r.json('id') : null;
}
function mkPolicy(auth, projectId, p) {
  const r = post(`/projects/${projectId}/policies`, Object.assign({ keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN' }, p), auth);
  if (r.status !== 201) console.error(`policy ${p.name} failed: ${r.status} ${r.body}`);
  return r.status === 201 ? r.json() : null;
}
function mkKey(auth, body) {
  const r = post('/api-keys', body, auth);
  return r.status === 201 ? { id: r.json('id'), key: r.json('rawKey') } : { res: r };
}
function setKeyStatus(auth, id, status) { return http.patch(`${BASE}/api-keys/${id}/status?status=${status}`, null, auth); }
function revokeKey(auth, id) { return http.del(`${BASE}/api-keys/${id}`, null, auth); }

// Polls /v1/check until `done(r)` is true (cache TTLs make key changes eventually visible). Returns ms taken or -1.
function pollUntil(key, body, done, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (done(checkCall(key, body))) return Date.now() - start;
    sleep(0.25);
  }
  return -1;
}


// ---------------------------------------------------------------- sign-up and abuse rules (setup)
const SIGNUP_MODE = (__ENV.SIGNUP_MODE || 'enforce').toLowerCase();
const rnd = () => Math.random().toString(16).slice(2, 12) + Date.now().toString(16).slice(-4);
const newPassword = () => `K6-${rnd()}-Aa1!`;
const register = (email, password, name) => post('/auth/register', { name: name === undefined ? 'K6 Workflow' : name, email, password });
const msg = (r) => { const b = jb(r); return (b && b.message) || ''; };

// One disposable address, then four random gmail addresses, all from this client (= one device).
//  enforce: disposable 400; gmail 1 and 2 created; gmail 3 and 4 refused 429 (3 sign-ups per hour per device,
//           and the refused disposable attempt counted too)
//  shadow : disposable created (only watchlisted); gmail 1 and 2 created; 3 and 4 refused by the 30-day
//           device limit (3 accounts)
function signUpFlow() {
  const made = [];
  const track = (email, password, r) => { if (r.status === 201) made.push({ email, password }); };

  check(register('not-an-email', newPassword()), { 'sign-up: malformed email -> 400': (r) => r.status === 400 });
  check(post('/auth/register', { name: '', email: `k6-${rnd()}@gmail.com`, password: '' }), { 'sign-up: missing name and password -> 400': (r) => r.status === 400 });

  const dEmail = `k6-${rnd()}@10minutemail.com`;
  const dPass = newPassword();
  const d = register(dEmail, dPass);
  track(dEmail, dPass, d);
  if (SIGNUP_MODE === 'enforce') {
    check(d, { 'sign-up: disposable address refused (400 DISPOSABLE_EMAIL)': (r) => r.status === 400 && /Disposable/i.test(msg(r)) });
  } else {
    check(d, { 'sign-up: disposable address only watchlisted in shadow mode (201)': (r) => r.status === 201 });
  }

  const gm = [];
  for (let i = 0; i < 4; i++) {
    const email = `limitzz.k6.${rnd()}@gmail.com`;
    const password = newPassword();
    const r = register(email, password);
    track(email, password, r);
    gm.push({ email, password, r });
  }
  check(gm[0].r, { 'sign-up: gmail #1 created, no email verification step (201)': (r) => r.status === 201 && !('password' in (jb(r) || {})) });
  check(gm[1].r, { 'sign-up: gmail #2 created (201)': (r) => r.status === 201 });
  if (SIGNUP_MODE === 'enforce') {
    check(gm[2].r, { 'sign-up: gmail #3 refused 429 (device velocity, 3 per hour)': (r) => r.status === 429 && /Too many sign-ups/i.test(msg(r)) && Number(r.headers['Retry-After']) > 0 });
    check(gm[3].r, { 'sign-up: gmail #4 refused 429 (same device)': (r) => r.status === 429 });
  } else {
    check(gm[2].r, { 'sign-up: gmail #3 refused by the 3-accounts-per-device limit': (r) => r.status >= 400 && r.status < 500 });
    check(gm[3].r, { 'sign-up: gmail #4 refused by the 3-accounts-per-device limit': (r) => r.status >= 400 && r.status < 500 });
  }
  check(register(gm[0].email, newPassword()), { 'sign-up: same email twice refused': (r) => r.status === 409 || r.status === 400 });
  const [local, domain] = gm[0].email.split('@');
  check(register(`${local}+alias@${domain}`, newPassword()), { 'sign-up: plus-alias of an existing gmail refused': (r) => r.status >= 400 && r.status < 500 });

  // No verification step: a fresh account can log in immediately
  made.forEach((a, i) => check(post('/auth/login', { email: a.email, password: a.password }), { [`sign-up: account ${i + 1} logs in immediately`]: (r) => r.status === 200 }));
  if (made.length < 2) fail(`only ${made.length} account(s) could be created from this device (needs 2). It allows 3 sign-ups per 30 days and 3 per hour: reuse accounts with ACCOUNTS_FILE, or run from another network.`);
  return made;
}

export function setup() {
  let accounts = configuredAccounts();
  if (accounts.length >= 2) return { accounts, signedUp: false };
  group('0 sign-up and abuse rules', () => { accounts = signUpFlow(); });
  console.log(`ACCOUNTS_JSON ${JSON.stringify({ created_at_utc: new Date().toISOString(), base_url: BASE, accounts })}`);
  return { accounts, signedUp: true };
}

// ---------------------------------------------------------------- the workflow
export default function (data) {
  const A1 = data.accounts[0];
  const A2 = data.accounts[1];
  const created = { keys: [], policies: [], projects: [] };
  let auth1 = null;
  let auth2 = null;
  try {
    // ============================================================ 1. edge / firewall (nginx)
    if (on('edge')) group('1 edge and firewall', () => {
      const health = http.get(`${BASE}/actuator/health`);
      check(health, { 'health 200 and UP': (r) => r.status === 200 && r.json('status') === 'UP' });
      const lim = http.get(`${BASE}/limits`);
      check(lim, { 'public plan limits readable': (r) => r.status === 200 && r.json('dailyChecksPerKey') > 0 });
      if (EDGE) {
        for (const path of ['/.env', '/.git/config', '/wp-login.php', '/backup.sql', '/service-account.json']) {
          const r = http.get(`${BASE}${path}`, { timeout: '10s' });
          check(r, { [`nginx drops scanner path ${path} (444, no response)`]: (x) => x.status === 0 || x.status === 444 });
        }
        check(http.get(`${BASE}/actuator/firewall`), { 'operator endpoint /actuator/firewall not public': (r) => r.status === 403 || r.status === 404 });
        check(http.get(`${BASE}/actuator/watchlist`), { 'operator endpoint /actuator/watchlist not public': (r) => r.status === 403 || r.status === 404 });
        check(http.get(`${BASE}/swagger-ui/index.html`), { 'swagger UI not public': (r) => r.status === 403 || r.status === 404 });
      }
      check(checkCall(null, { endpoint: '/x', clientIp: '198.51.100.1' }), { 'no API key -> 401 API_KEY_MISSING': (r) => r.status === 401 && has(r, 'API_KEY_MISSING') });
      check(checkCall('limitzz_nope_notarealkey000000000000', { endpoint: '/x', clientIp: '198.51.100.1' }), { 'garbage key -> 401 API_KEY_INVALID': (r) => r.status === 401 && has(r, 'API_KEY_INVALID') });
    });

    // ============================================================ 2. accounts and sessions
    const t1 = login(A1.email, A1.password);
    const t2 = login(A2.email, A2.password);
    group('2 accounts and sessions', () => {
      check(t1, { 'account 1 logs in': (t) => !!t });
      check(t2, { 'account 2 logs in': (t) => !!t });
      if (!t1 || !t2) fail('cannot continue without both accounts');
      auth1 = bearer(t1);
      auth2 = bearer(t2);
      check(http.get(`${BASE}/customers/me`, auth1), { 'GET /customers/me with token': (r) => r.status === 200 && r.json('email') === A1.email });
      check(http.get(`${BASE}/customers/me`), { 'GET /customers/me without token refused': (r) => r.status === 401 || r.status === 403 });
      check(http.get(`${BASE}/customers/me`, bearer('not.a.token')), { 'garbage token refused': (r) => r.status === 401 || r.status === 403 });
      check(post('/auth/login', { email: A1.email, password: 'definitely-wrong-password' }), { 'wrong password refused': (r) => r.status >= 400 && r.status < 500 });
    });

    // ============================================================ 3. project, policies, main key
    const proj = mkProject(auth1, `wf-${TS}`);
    if (!proj) fail('project creation failed');
    created.projects.push(proj);
    const EP = {
      window: `/wf/${TS}/window`, bucket: `/wf/${TS}/bucket`, open: `/wf/${TS}/open`,
      ov: `/wf/${TS}/override`, ban: `/wf/${TS}/ban`, shadow: `/wf/${TS}/shadow`, zone: `/wf/${TS}/zone`,
      login: `/wf/${TS}/login`, orders: `/wf/${TS}/orders`,
    };
    const ENFORCE = { TRAFFIC_ANOMALY: 'ENFORCE', TEMPORARY_BAN: 'ENFORCE', CREDENTIAL_STUFFING: 'ENFORCE', ENUMERATION: 'ENFORCE', RED_ZONE: 'ENFORCE' };
    const pol = {};
    group('3 project, policies and main key', () => {
      pol.window = mkPolicy(auth1, proj, { name: 'window', endpoint: EP.window, algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 3, windowMs: 60000 } });
      pol.bucket = mkPolicy(auth1, proj, { name: 'bucket', endpoint: EP.bucket, algorithmType: 'TOKEN_BUCKET', algorithmConfig: { capacity: 3, refillRate: 1, refillIntervalMs: 3000, ttlMs: 60000 } });
      pol.open = mkPolicy(auth1, proj, { name: 'open', endpoint: EP.open, algorithmType: 'TOKEN_BUCKET', algorithmConfig: { capacity: 100000, refillRate: 100000, refillIntervalMs: 1000, ttlMs: 60000 } });
      pol.ov = mkPolicy(auth1, proj, { name: 'override', endpoint: EP.ov, algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 2, windowMs: 60000 } });
      pol.ban = mkPolicy(auth1, proj, { name: 'ban enforce', endpoint: EP.ban, algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 2, windowMs: 60000 }, protection: { signalModes: ENFORCE } });
      pol.shadow = mkPolicy(auth1, proj, { name: 'ban shadow', endpoint: EP.shadow, algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 2, windowMs: 60000 } });
      pol.zone = mkPolicy(auth1, proj, { name: 'zone', endpoint: EP.zone, algorithmType: 'TOKEN_BUCKET', algorithmConfig: { capacity: 500, refillRate: 100, refillIntervalMs: 1000, ttlMs: 60000 }, protection: { signalModes: ENFORCE } });
      pol.login = mkPolicy(auth1, proj, { name: 'login', endpoint: EP.login, algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 1000, windowMs: 60000 }, protection: { signalModes: ENFORCE } });
      pol.orders = mkPolicy(auth1, proj, { name: 'orders', endpoint: EP.orders, algorithmType: 'TOKEN_BUCKET', algorithmConfig: { capacity: 600, refillRate: 100, refillIntervalMs: 1000, ttlMs: 60000 }, protection: { signalModes: ENFORCE } });
      check(Object.values(pol), { 'all 9 workflow policies created': (a) => a.length === 9 && a.every((p) => p !== null) });
      Object.values(pol).forEach((p) => p && created.policies.push(p.id));
    });
    const mainKey = mkKey(auth1, { name: `wf-main-${TS}` });
    check(mainKey, { 'main API key created (secret returned once)': (k) => !!k.key && !!k.id });
    if (!mainKey.key) fail(`cannot create the main key: ${mainKey.res && mainKey.res.status} ${mainKey.res && mainKey.res.body} (free a key slot on account 1)`);
    created.keys.push(mainKey.id);
    const K = mainKey.key;
    const call = (endpoint, clientIp, extra) => checkCall(K, Object.assign({ endpoint, projectId: proj, clientIp }, extra || {}));
    const ip = (n) => `198.18.${TS % 200}.${n}`;

    // ============================================================ 4. rate limiting and the decision contract
    if (on('ratelimit')) group('4 rate limiting and decision contract', () => {
      const a = [call(EP.window, ip(1)), call(EP.window, ip(1)), call(EP.window, ip(1))];
      check(a[0], {
        'allow: 200, allowed true': (r) => r.status === 200 && r.json('allowed') === true,
        'allow: decisionId is a ULID': (r) => ULID.test(r.json('decisionId')),
        'allow: RFC rate-limit headers (limit 3)': (r) => r.headers['X-Ratelimit-Limit'] === '3' && r.headers['X-Ratelimit-Remaining'] === '2',
      });
      check(a, { 'anchored window: 3 of 3 allowed': (x) => x.every((r) => r.status === 200) });
      const denied = call(EP.window, ip(1));
      check(denied, {
        'anchored window: 4th is 429 RATE_LIMIT_EXCEEDED': (r) => r.status === 429 && has(r, 'RATE_LIMIT_EXCEEDED'),
        'deny: Retry-After and decisionId present': (r) => Number(r.headers['Retry-After']) > 0 && ULID.test(r.json('decisionId')),
        'deny: body allowed=false remaining=0': (r) => r.json('allowed') === false && r.json('remaining') === 0,
      });
      check(call(EP.window, ip(2)), { 'key strategy IP: another caller is unaffected': (r) => r.status === 200 });

      const tb = [call(EP.bucket, ip(3)), call(EP.bucket, ip(3)), call(EP.bucket, ip(3))];
      check(tb, { 'token bucket: burst up to capacity (3/3)': (x) => x.every((r) => r.status === 200) });
      check(call(EP.bucket, ip(3)), { 'token bucket: empty -> 429': (r) => r.status === 429 });
      sleep(3.6);
      check(call(EP.bucket, ip(3)), { 'token bucket: refills over time (allowed after 3.6 s)': (r) => r.status === 200 });

      check(checkCall(K, { endpoint: EP.window }), { 'missing clientIp/user -> 400 INVALID_REQUEST or default key': (r) => r.status === 400 || r.status === 200 || r.status === 429 });
      check(call(`/wf/${TS}/does-not-exist`, ip(4)), { 'unknown endpoint -> POLICY_NOT_FOUND': (r) => r.status >= 400 && r.status < 500 && has(r, 'POLICY_NOT_FOUND') });
      check(call(EP.window, ip(5), { path: 'x'.repeat(2050) }), { 'path longer than 2048 -> 400': (r) => r.status === 400 });

      // policy deactivation and reactivation
      check(http.patch(`${BASE}/policies/${pol.open.id}/status?status=INACTIVE`, null, auth1), { 'policy set INACTIVE': (r) => r.status === 200 });
      const gone = pollUntil(K, { endpoint: EP.open, projectId: proj, clientIp: ip(6) }, (r) => has(r, 'POLICY_NOT_FOUND'), 15000);
      check(gone, { 'inactive policy stops matching (within 15 s)': (ms) => ms >= 0 });
      check(http.patch(`${BASE}/policies/${pol.open.id}/status?status=ACTIVE`, null, auth1), { 'policy set ACTIVE again': (r) => r.status === 200 });
      const back = pollUntil(K, { endpoint: EP.open, projectId: proj, clientIp: ip(6) }, (r) => r.status === 200, 15000);
      check(back, { 'reactivated policy answers again (within 15 s)': (ms) => ms >= 0 });

      // tenant isolation: account 2's key cannot use or manage account 1's resources
      const other = mkKey(auth2, { name: `wf-iso-${TS}` });
      check(other, { 'account 2 can create its own key': (k) => !!k.key });
      if (other.key) {
        created.keys.push({ owner: 2, id: other.id });
        check(checkCall(other.key, { endpoint: EP.window, clientIp: ip(7) }), { 'isolation: account 2 key cannot see account 1 policy': (r) => r.status >= 400 && r.status < 500 && has(r, 'POLICY_NOT_FOUND') });
        check(http.del(`${BASE}/api-keys/${mainKey.id}`, null, auth2), { 'isolation: account 2 cannot revoke account 1 key': (r) => r.status === 403 || r.status === 404 });
        check(http.get(`${BASE}/policies/${pol.window.id}`, auth2), { 'isolation: account 2 cannot read account 1 policy': (r) => r.status === 403 || r.status === 404 });
        revokeKey(auth2, other.id);
        created.keys.pop();
      }
    });

    // ============================================================ 5. API key lifecycle
    if (on('keys')) group('5 API key lifecycle', () => {
      const probe = { endpoint: EP.open, projectId: proj, clientIp: ip(10) };
      // deactivate / reactivate
      const k1 = mkKey(auth1, { name: `wf-life-${TS}` });
      check(k1, { 'create second key': (k) => !!k.key });
      if (!k1.key) return;
      created.keys.push(k1.id);
      check(checkCall(k1.key, probe), { 'new key works': (r) => r.status === 200 });
      check(setKeyStatus(auth1, k1.id, 'INACTIVE'), { 'deactivate -> 200': (r) => r.status === 200 });
      const off = pollUntil(k1.key, probe, (r) => r.status === 401 && has(r, 'API_KEY_INVALID'), 20000);
      if (off >= 0) keyOffMs.add(off);
      check(off, { 'inactive key refused 401 API_KEY_INVALID (within 20 s)': (ms) => ms >= 0 });
      check(setKeyStatus(auth1, k1.id, 'ACTIVE'), { 'reactivate -> 200': (r) => r.status === 200 });
      const onMs = pollUntil(k1.key, probe, (r) => r.status === 200, 20000);
      if (onMs >= 0) keyOnMs.add(onMs);
      check(onMs, { 'reactivated key works again (within 20 s)': (ms) => ms >= 0 });
      // cap: fill the account to its plan limit, then one more must be refused
      const cap = jb(http.get(`${BASE}/limits`)).maxActiveKeys;
      const fillers = [];
      if (cap <= 10) {
        const active = () => http.get(`${BASE}/api-keys?status=ACTIVE&size=50`, auth1).json('totalElements');
        for (let n = active(); n < cap; n++) { const f = mkKey(auth1, { name: `wf-fill-${TS}-${n}` }); if (f.key) { fillers.push(f.id); created.keys.push(f.id); } }
        const over = mkKey(auth1, { name: `wf-over-${TS}` });
        check(over, { [`key cap: key number ${cap + 1} refused (plan allows ${cap} active)`]: (k) => !k.key && k.res && k.res.status >= 400 && k.res.status < 500 });
        if (over.key) { created.keys.push(over.id); revokeKey(auth1, over.id); }
        fillers.forEach((id) => { revokeKey(auth1, id); created.keys = created.keys.filter((x) => x !== id); });
      }
      // revoke
      check(revokeKey(auth1, k1.id), { 'revoke (DELETE) -> 204/200': (r) => r.status === 204 || r.status === 200 });
      const rv = pollUntil(k1.key, probe, (r) => r.status === 401, 20000);
      if (rv >= 0) revokeMs.add(rv);
      check(rv, { 'revoked key refused 401 (within 20 s)': (ms) => ms >= 0 });
      created.keys = created.keys.filter((x) => x !== k1.id);

      // expiry
      const ex = mkKey(auth1, { name: `wf-exp-${TS}`, expiresAt: new Date(Date.now() + 8000).toISOString() });
      check(ex, { 'create key expiring in 8 s': (k) => !!k.key });
      if (ex.key) {
        created.keys.push(ex.id);
        check(checkCall(ex.key, probe), { 'expiring key works before expiry': (r) => r.status === 200 });
        sleep(9);
        const e = pollUntil(ex.key, probe, (r) => r.status === 401, 20000);
        check(e, { 'expired key refused 401 (within 20 s)': (ms) => ms >= 0 });
        revokeKey(auth1, ex.id);
        created.keys = created.keys.filter((x) => x !== ex.id);
      }
      // server allowlist and scopes
      const al = mkKey(auth1, { name: `wf-ip-${TS}`, allowedIps: '203.0.113.0/24' });
      check(al, { 'create key restricted to 203.0.113.0/24': (k) => !!k.key });
      if (al.key) {
        created.keys.push(al.id);
        check(checkCall(al.key, probe), { 'allowlist: caller outside range -> 403 CALLER_IP_NOT_ALLOWED': (r) => r.status === 403 && has(r, 'CALLER_IP_NOT_ALLOWED') });
        if (__ENV.CLIENT_CIDR) {
          check(http.put(`${BASE}/api-keys/${al.id}`, JSON.stringify({ name: `wf-ip-${TS}`, allowedIps: __ENV.CLIENT_CIDR }), auth1), { 'allowlist updated to CLIENT_CIDR': (r) => r.status === 200 });
          const hit = pollUntil(al.key, probe, (r) => r.status === 200, 20000);
          check(hit, { 'allowlist: caller inside range allowed': (ms) => ms >= 0 });
        }
        revokeKey(auth1, al.id);
        created.keys = created.keys.filter((x) => x !== al.id);
      }
      check(checkCall(K, { endpoint: `/wf/${TS}/auto`, projectId: proj, clientIp: ip(11), createIfNotExist: true }), { 'scope: CHECK key cannot createIfNotExist (403 API_KEY_SCOPE)': (r) => r.status === 403 && has(r, 'API_KEY_SCOPE') });
      check(http.get(`${BASE}/projects`, { headers: { 'X-API-Key': K } }), { 'scope: CHECK key cannot use management API': (r) => r.status === 401 || r.status === 403 });
      const mg = mkKey(auth1, { name: `wf-manage-${TS}`, scopes: ['CHECK', 'MANAGE'] });
      check(mg, { 'create MANAGE key': (k) => !!k.key });
      if (mg.key) {
        created.keys.push(mg.id);
        const pr = http.put(`${BASE}/projects/by-name/wf-sdk-${TS}`, JSON.stringify({}), { headers: Object.assign({ 'X-API-Key': mg.key }, JSON_H) });
        check(pr, { 'MANAGE key can find-or-create a project': (r) => r.status === 200 || r.status === 201 });
        if (pr.status === 200 || pr.status === 201) created.projects.push(pr.json('id'));
        revokeKey(auth1, mg.id);
        created.keys = created.keys.filter((x) => x !== mg.id);
      }
    });

    // ============================================================ 6. quota end
    if (on('quota')) group('6 daily key quota', () => {
      const daily = jb(http.get(`${BASE}/limits`)).dailyChecksPerKey;
      if (daily > QUOTA_MAX) { console.warn(`quota section skipped: dailyChecksPerKey ${daily} > QUOTA_MAX ${QUOTA_MAX}`); return; }
      const q = mkKey(auth1, { name: `wf-quota-${TS}` });
      check(q, { 'create key for quota test': (k) => !!k.key });
      if (!q.key) return;
      created.keys.push(q.id);
      let ok = 0;
      let firstBlock = null;
      const req = (i) => ['POST', `${BASE}/v1/check`, JSON.stringify({ endpoint: EP.open, projectId: proj, clientIp: `10.77.${(i >> 8) & 255}.${i & 255}` }), { headers: Object.assign({ 'X-API-Key': q.key }, JSON_H) }];
      for (let i = 0; i < daily + 300 && !firstBlock; i += 50) {
        const batch = []; for (let j = 0; j < 50; j++) batch.push(req(i + j));
        for (const r of http.batch(batch)) { if (r.status === 200) ok++; else if (r.status === 403 && !firstBlock) firstBlock = r; }
      }
      check(firstBlock, { 'quota ends with 403 QUOTA_DAILY_EXCEEDED': (r) => r !== null && has(r, 'QUOTA_DAILY_EXCEEDED') });
      check(ok, { [`exactly the daily quota (${daily}) was allowed`]: (n) => n === daily });
      check(checkCall(q.key, { endpoint: EP.open, projectId: proj, clientIp: ip(20) }), { 'quota stays exhausted': (r) => r.status === 403 && has(r, 'QUOTA_DAILY_EXCEEDED') });
      check(call(EP.open, ip(21)), { 'other keys are unaffected by an exhausted key': (r) => r.status === 200 });
      revokeKey(auth1, q.id);
      created.keys = created.keys.filter((x) => x !== q.id);
    });

    // ============================================================ 7. overrides
    if (on('overrides')) group('7 overrides', () => {
      const mkOv = (o) => post('/overrides', o, auth1);
      const inHour = new Date(Date.now() + 3600 * 1000).toISOString();
      const cidr = `192.0.2.${(TS % 16) * 16}/28`;
      const blockedIp = `192.0.2.${(TS % 16) * 16 + 1}`;
      const deny = mkOv({ type: 'DENY', dimension: 'IP', value: cidr, reason: 'workflow', expiresAt: inHour });
      check(deny, { 'DENY override on a CIDR created with audit fields': (r) => r.status === 201 && r.json('active') === true });
      check(call(EP.ov, blockedIp), { 'deny: caller inside CIDR -> 429 OVERRIDE_DENY': (r) => r.status === 429 && has(r, 'OVERRIDE_DENY') });
      check(call(EP.ov, '203.0.113.200'), { 'deny: caller outside CIDR unaffected': (r) => r.status === 200 });
      const allowIp = '203.0.113.201';
      const allow = mkOv({ type: 'ALLOW', dimension: 'IP', value: allowIp, reason: 'workflow', expiresAt: inHour });
      check(allow, { 'ALLOW override created': (r) => r.status === 201 });
      let okCount = 0; for (let i = 0; i < 5; i++) if (call(EP.ov, allowIp).status === 200) okCount++;
      check(okCount, { 'allow skips the policy limit (5 of 5 over a limit of 2)': (n) => n === 5 });
      const both = mkOv({ type: 'ALLOW', dimension: 'IP', value: blockedIp, reason: 'workflow' });
      check(call(EP.ov, blockedIp), { 'deny wins over allow': (r) => r.status === 429 && has(r, 'OVERRIDE_DENY') });
      const user = mkOv({ type: 'DENY', dimension: 'USER_ID', value: `wf-user-${TS}`, reason: 'workflow' });
      check(call(EP.ov, '203.0.113.202', { userId: `wf-user-${TS}` }), { 'USER_ID deny applies': (r) => r.status === 429 && has(r, 'OVERRIDE_DENY') });
      check(mkOv({ type: 'DENY', dimension: 'IP', value: 'not-an-ip' }), { 'invalid IP rejected 400': (r) => r.status === 400 });
      check(mkOv({ type: 'DENY', dimension: 'USER_ID', value: 'x', expiresAt: '2020-01-01T00:00:00Z' }), { 'past expiry rejected 400': (r) => r.status === 400 });
      check(http.get(`${BASE}/overrides`, auth1), { 'list shows active overrides': (r) => r.status === 200 && r.json('content').length >= 3 });
      [deny, allow, both, user].forEach((o) => { if (o.status === 201) http.del(`${BASE}/overrides/${o.json('id')}`, null, auth1); });
      check(call(EP.ov, blockedIp), { 'revoked deny no longer applies': (r) => r.status === 200 || (r.status === 429 && !has(r, 'OVERRIDE_DENY')) });
      check(http.get(`${BASE}/overrides?includeInactive=true`, auth1), { 'revoked overrides kept in history with revokedBy': (r) => r.status === 200 && r.json('content').some((o) => o.revokedBy) });
    });

    // ============================================================ 8. bans, red zones, detectors
    if (on('detectors') || on('redzone')) group('8 bans, red zones and detectors', () => {
      // shadow mode: detectors run but never change the answer
      let shadowHits = 0;
      for (let i = 0; i < 70; i++) { const r = call(EP.shadow, ip(30)); if (reasons(r).some((c) => ['TEMPORARY_BAN', 'RED_ZONE'].includes(c))) shadowHits++; }
      check(shadowHits, { 'shadow mode: ban never shows in responses (0 of 70)': (n) => n === 0 });
      // enforce: repeated refusals -> temporary ban
      const banIp = ip(31);
      for (let i = 0; i < 65; i++) call(EP.ban, banIp);
      check(call(EP.ban, banIp), {
        'enforce: repeated refusals -> 429 TEMPORARY_BAN': (r) => r.status === 429 && reasons(r)[0] === 'TEMPORARY_BAN',
        'ban Retry-After is the first ban length (<= 60 s)': (r) => Number(r.headers['Retry-After']) > 0 && Number(r.headers['Retry-After']) <= 60,
      });
      check(call(EP.ban, ip(32)), { 'ban: another caller unaffected': (r) => r.status === 200 });
      check(http.get(`${BASE}/red-zones`, auth1), { 'ban created an ELEVATED red zone listing the ban': (r) => r.status === 200 && r.json().some((z) => z.value === banIp && z.level === 'ELEVATED' && z.bannedUntil) });
      check(http.del(`${BASE}/red-zones?dimension=IP&value=${banIp}&note=workflow`, null, auth1), { 'operator clear removes zone and ban': (r) => r.status === 200 && r.json('cleared') === true });
      sleep(0.3);
      check(call(EP.ban, banIp), { 'cleared caller no longer banned': (r) => !has(r, 'TEMPORARY_BAN') });
      // operator pins
      const pinIp = ip(33);
      const pin = (level) => http.put(`${BASE}/red-zones`, JSON.stringify({ dimension: 'IP', value: pinIp, level, reason: 'workflow pin' }), auth1);
      check(pin('CRITICAL'), { 'pin CRITICAL accepted (BLOCK)': (r) => r.status === 200 && r.json('action') === 'BLOCK' });
      check(call(EP.shadow, pinIp), { 'CRITICAL zone blocks even on a shadow policy (RED_ZONE)': (r) => r.status === 429 && reasons(r)[0] === 'RED_ZONE' });
      check(pin('ELEVATED'), { 'pin ELEVATED accepted (THROTTLE)': (r) => r.status === 200 && r.json('action') === 'THROTTLE' });
      sleep(0.3);
      check(call(EP.zone, pinIp), { 'ELEVATED zone halves the limit (500 -> 250) and reports RED_ZONE': (r) => r.status === 200 && r.headers['X-Ratelimit-Limit'] === '250' && has(r, 'RED_ZONE') });
      check(pin('NONE'), { 'pin NONE rejected 400': (r) => r.status === 400 });
      http.del(`${BASE}/red-zones?dimension=IP&value=${pinIp}`, null, auth1);
      sleep(1);
      check(http.get(`${BASE}/red-zones/history?size=50`, auth1), { 'red zone history records pin, clear and ban': (r) => r.status === 200 && ['OPERATOR_PIN', 'OPERATOR_CLEAR', 'TEMPORARY_BAN'].every((x) => r.json('content').some((e) => e.reason === x)) });

      // feedback contract
      const d = call(EP.orders, ip(40), { path: `${EP.orders}/1` });
      const id = d.json('decisionId');
      check(feedback(K, { decisionId: id, statusCode: 200 }), { 'feedback 202 linked to decision': (r) => r.status === 202 && r.json('linked') === true });
      check(feedback(K, { decisionId: id, statusCode: 200 }), { 'feedback reuse not linked': (r) => r.status === 202 && r.json('linked') === false });
      check(feedback(K, { decisionId: 'nope' }), { 'feedback invalid body 400': (r) => r.status === 400 });
      // credential stuffing: one IP, many usernames failing
      const csIp = ip(41);
      let cs = null;
      for (let i = 0; i < 15 && !cs; i++) {
        const r = call(EP.login, csIp, { userId: `victim_${TS}_${i}` });
        if (r.status === 429) { cs = r; break; }
        feedback(K, { decisionId: r.json('decisionId'), outcome: 'FAILURE' });
      }
      if (!cs) cs = call(EP.login, csIp, { userId: `victim_${TS}_x` });
      check(cs, { 'credential stuffing refused (CREDENTIAL_STUFFING)': (r) => r.status === 429 && has(r, 'CREDENTIAL_STUFFING') });
      let typoOk = 0;
      for (let i = 0; i < 6; i++) { const r = call(EP.login, ip(42), { userId: `alice_${TS}` }); if (r.status === 200) typoOk++; feedback(K, { decisionId: r.json('decisionId'), outcome: i < 5 ? 'FAILURE' : 'SUCCESS' }); }
      check(typoOk, { 'one user mistyping is not credential stuffing (6/6 allowed)': (n) => n === 6 });
      // enumeration
      let en = null;
      for (let i = 0; i < 30; i++) { const r = call(EP.orders, ip(50), { path: `${EP.orders}/${5000 + i}` }); if (r.status === 429) { en = r; break; } }
      check(en, { 'sequential ID walk refused (ENUMERATION_SUSPECTED)': (r) => r !== null && has(r, 'ENUMERATION_SUSPECTED') });
      let browse = 0;
      for (let i = 0; i < 30; i++) if (call(EP.orders, ip(51), { path: `${EP.orders}/${Math.floor(Math.random() * 900000) + 1000}` }).status === 200) browse++;
      check(browse, { 'random ID browsing is not enumeration (30/30)': (n) => n === 30 });
      // account protection settings
      check(http.get(`${BASE}/customers/me/protection`, auth1), { 'protection settings readable': (r) => r.status === 200 });
      check(http.put(`${BASE}/customers/me/protection`, JSON.stringify({ signalModes: { LOAD_SHED: 'ENFORCE' } }), auth1), { 'LOAD_SHED is platform-only (400 per account)': (r) => r.status === 400 });
    });


    // ============================================================ 9. sensitive route guard
    if (on('sensitive')) group('9 sensitive route guard and protection modes', () => {
      const generous = { capacity: 1000, refillRate: 100, refillIntervalMs: 1000, ttlMs: 60000 };
      const sp = mkProject(auth1, `wf-sens-${TS}`);
      if (!sp) { check(null, { 'sensitive: project created': () => false }); return; }
      created.projects.push(sp);
      const login = mkPolicy(auth1, sp, { name: 'Login', endpoint: `/wf${TS}/api/v1/auth/login`, algorithmType: 'TOKEN_BUCKET', algorithmConfig: generous, failMode: 'FAIL_CLOSED' });
      const signup = mkPolicy(auth1, sp, { name: 'Signup', endpoint: `/wf${TS}/api/v1/signup`, algorithmType: 'TOKEN_BUCKET', algorithmConfig: generous, failMode: 'FAIL_CLOSED' });
      check(login, { 'sensitive: login route detected as AUTH_LOGIN': (p) => p !== null && p.sensitiveCategory === 'AUTH_LOGIN' });
      check(signup, { 'sensitive: signup route detected as AUTH_SIGNUP': (p) => p !== null && p.sensitiveCategory === 'AUTH_SIGNUP' });
      if (!login || !signup) return;
      created.policies.push(login.id, signup.id);
      const st = http.get(`${BASE}/customers/me/protection`, auth1);
      check(st, { 'sensitive: guard defaults to SHADOW': (r) => r.status === 200 && r.json('effectiveModes.SENSITIVE_ROUTE_GUARD') === 'SHADOW', 'sensitive: six route categories listed': (r) => Array.isArray(r.json('sensitiveRoutes')) && r.json('sensitiveRoutes').length === 6 });
      const c = (ep, ipAddr) => checkCall(K, { endpoint: ep, clientIp: ipAddr, projectId: sp });
      let shadow = 0;
      for (let i = 0; i < 12; i++) { const r = c(login.endpoint, ip(60)); if (r.status === 200 && reasons(r).length === 0) shadow++; }
      check(shadow, { 'shadow guard never changes the answer (12/12 allowed, limit 10/min)': (n) => n === 12 });
      const upd = http.put(`${BASE}/policies/${login.id}`, JSON.stringify({ name: login.name, endpoint: login.endpoint, algorithmType: login.algorithmType, algorithmConfig: login.algorithmConfig, keyStrategy: { type: 'IP' }, failMode: login.failMode, status: 'ACTIVE', protection: { signalModes: { SENSITIVE_ROUTE_GUARD: 'ENFORCE' } } }), auth1);
      check(upd, { 'policy switched to ENFORCE': (r) => r.status === 200 });
      check(c(login.endpoint, ip(60)), {
        'enforce: over the guard -> 429 SENSITIVE_ROUTE_GUARD': (r) => r.status === 429 && has(r, 'SENSITIVE_ROUTE_GUARD'),
        'enforce: guard allowance 10 and Retry-After reported': (r) => r.headers['X-Ratelimit-Limit'] === '10' && Number(r.headers['Retry-After']) >= 1,
      });
      check(c(login.endpoint, ip(61)), { 'guard is per client (another client allowed)': (r) => r.status === 200 });
      check(http.put(`${BASE}/customers/me/protection`, JSON.stringify({ signalModes: { SENSITIVE_ROUTE_GUARD: 'ENFORCE' } }), auth1), { 'account-wide ENFORCE accepted': (r) => r.status === 200 });
      const codes = []; for (let i = 0; i < 6; i++) codes.push(c(signup.endpoint, ip(62)).status);
      check(codes, { 'account-wide ENFORCE: 6th signup refused (5 per hour)': (x) => x.slice(0, 5).every((v) => v === 200) && x[5] === 429 });
      const opt = http.put(`${BASE}/policies/${signup.id}`, JSON.stringify({ name: signup.name, endpoint: signup.endpoint, algorithmType: signup.algorithmType, algorithmConfig: signup.algorithmConfig, keyStrategy: { type: 'IP' }, failMode: signup.failMode, status: 'ACTIVE', protection: { sensitiveCategory: 'NONE' } }), auth1);
      check(opt, { 'opt-out clears the category': (r) => r.status === 200 && r.json('sensitiveCategory') === null });
      check(c(signup.endpoint, ip(62)), { 'opted-out route allowed again': (r) => r.status === 200 });
      http.put(`${BASE}/customers/me/protection`, JSON.stringify({ signalModes: {} }), auth1);
    });

    // ============================================================ 10. demo / guest identity (public trial endpoint)
    if (on('guest')) group('10 guest demo identity', () => {
      const browser = { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': `en-US,en;q=0.9,x-k6-${TS}`, 'Accept-Encoding': 'gzip, deflate, br' };
      const body = JSON.stringify({ endpoint: '/demo/anchored-window', userId: `guest-${TS}` });
      const demo = (extra) => http.post(`${BASE}/test/rate-limit/check`, body, { headers: Object.assign({}, browser, extra), jar: new http.CookieJar() });
      const left = (r) => Number(r.headers['X-Guest-Quota-Remaining']);
      const first = demo({});
      const token = first.headers['X-Guest-Token'];
      check(first, { 'guest: first visit gets a signed token': (r) => r.status === 200 && /^v2\.[0-9a-f]{32}\.\d+\.[0-9a-f]{8}\..+/.test(token || ''), 'guest: remaining free checks reported': (r) => Number.isFinite(left(r)) });
      if (!token) return;
      const start = left(first);
      const same = demo({ Cookie: `lz_gid=${token}` });
      const cleared = demo({});
      check(same, { 'guest: same token counts down': (r) => left(r) === start - 1 && r.headers['X-Guest-Token'] === token });
      check(cleared, { 'guest: clearing the cookie does not reset the quota (device budget)': (r) => left(r) === start - 2 && r.headers['X-Guest-Token'] !== token });
      check(demo({ 'X-Guest-Token': token }), { 'guest: header copy restores the identity': (r) => r.headers['X-Guest-Token'] === token });
      const parts = token.split('.');
      check(demo({ Cookie: `lz_gid=v1.${parts[1]}.${parts[2]}.forged-signature` }), { 'guest: forged token rejected and replaced': (r) => r.status === 200 && r.headers['X-Guest-Token'] !== token });
    });

    // ============================================================ 11. policy auto-creation from code (SDK flow)
    if (on('autocreate')) group('11 policy auto-creation (createIfNotExist)', () => {
      const mg = mkKey(auth1, { name: `wf-auto-${TS}`, scopes: ['CHECK', 'MANAGE'] });
      check(mg, { 'MANAGE key created': (k) => !!k.key });
      if (!mg.key) return;
      created.keys.push(mg.id);
      const asKey = { headers: Object.assign({ 'X-API-Key': mg.key }, JSON_H) };
      const mc = (b) => checkCall(mg.key, Object.assign({ clientIp: '198.51.100.9' }, b));
      const e1 = http.put(`${BASE}/projects/by-name/wf-svc-${TS}`, null, asKey);
      const e2 = http.put(`${BASE}/projects/by-name/wf-svc-${TS}`, null, asKey);
      check(e1, { 'by-name creates the project (201)': (r) => r.status === 201 });
      check(e2, { 'by-name again returns the same project (200)': (r) => r.status === 200 && r.json('id') === e1.json('id') });
      if (e1.status === 201) created.projects.push(e1.json('id'));
      const ep = `/wf/${TS}/sdk/orders/{id}`;
      const template = { algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 7, windowMs: 60000 }, keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN' };
      const body = { endpoint: ep, projectName: `wf-svc-${TS}`, createIfNotExist: true, policy: template };
      check(mc(body), { 'auto-create refused while the account switch is off (400)': (r) => r.status === 400 && /autoCreatePolicies/.test(r.body) });
      check(http.put(`${BASE}/customers/me/protection`, JSON.stringify({ signalModes: {}, autoCreatePolicies: true }), auth1), { 'account switch autoCreatePolicies on': (r) => r.status === 200 && r.json('autoCreatePolicies') === true });
      check(mc({ endpoint: ep, projectName: `wf-svc-${TS}` }), { 'without the flag a missing policy is still POLICY_NOT_FOUND': (r) => r.status === 404 && has(r, 'POLICY_NOT_FOUND') });
      const first = mc(body);
      check(first, { 'first call creates the policy (POLICY_CREATED) and decides under it (limit 7)': (r) => r.status === 200 && has(r, 'POLICY_CREATED') && r.headers['X-Ratelimit-Limit'] === '7' });
      const second = mc(body);
      check(second, { 'second call reuses it (same policyId, no POLICY_CREATED)': (r) => r.status === 200 && !has(r, 'POLICY_CREATED') && r.json('policyId') === first.json('policyId') });
      if (first.json('policyId')) created.policies.push(first.json('policyId'));
      check(http.put(`${BASE}/customers/me/protection`, JSON.stringify({ signalModes: {}, autoCreatePolicies: false }), auth1), { 'account switch restored to off': (r) => r.status === 200 });
    });

    // ============================================================ 12. auth flood (opt-in)
    if (__ENV.FLOOD === '1') group('12 auth flood defense', () => {
      let limited = null;
      for (let i = 0; i < 45 && !limited; i++) { const r = post('/auth/login', { email: `nobody${i}@example.com`, password: 'x' }); if (r.status === 429) limited = r; }
      check(limited, { 'auth flood: 429 with Retry-After after ~30 calls/min': (r) => r !== null && Number(r.headers['Retry-After']) > 0 });
    });
  } finally {
    // ---------------------------------------------------------------- cleanup
    if (auth1) {
      for (const k of created.keys) if (typeof k === 'string') revokeKey(auth1, k);
      for (const p of created.policies) http.del(`${BASE}/policies/${p}`, null, auth1);
      for (const p of created.projects) http.del(`${BASE}/projects/${p}`, null, auth1);
    }
  }
}

// ---------------------------------------------------------------- report
function walk(g, out, prefix) {
  const name = g.name ? (prefix ? `${prefix} / ${g.name}` : g.name) : prefix;
  const checks = g.checks || [];
  if (checks.length) out.push({ group: name || 'setup', passes: checks.reduce((a, c) => a + c.passes, 0), fails: checks.reduce((a, c) => a + c.fails, 0), failed: checks.filter((c) => c.fails > 0).map((c) => c.name) });
  (g.groups || []).forEach((x) => walk(x, out, name));
}

export function handleSummary(data) {
  const rows = [];
  walk(data.root_group, rows, '');
  let text = `\nLimitzz workflow against ${BASE}\n`;
  let p = 0; let f = 0;
  for (const r of rows) {
    p += r.passes; f += r.fails;
    text += `${r.fails ? 'FAIL' : ' ok '}  ${r.group}: ${r.passes}/${r.passes + r.fails}\n`;
    r.failed.forEach((n) => { text += `        x ${n}\n`; });
  }
  const m = (n, s) => (data.metrics[n] && data.metrics[n].values[s] !== undefined ? data.metrics[n].values[s].toFixed(0) : 'n/a');
  text += `\n${p} passed, ${f} failed.\n`;
  text += `key deactivation -> refused: ${m('key_deactivation_to_401_ms', 'avg')} ms, reactivation -> accepted: ${m('key_reactivation_to_200_ms', 'avg')} ms, revoke -> refused: ${m('key_revoke_to_401_ms', 'avg')} ms\n`;
  return {
    stdout: text,
    [`k6/results/${RUN}-cloud-workflow.json`]: JSON.stringify({ meta: { base_url: BASE, finished_at_utc: new Date().toISOString(), skipped: SKIP }, groups: rows, summary: data }, null, 2),
  };
}
