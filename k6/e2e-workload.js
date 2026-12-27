import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Counter, Gauge, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';

/**
 * ============================================================================
 * Limitzz Real-World Stochastic Multi-Tenant E2E Workload
 * ============================================================================
 * Design Characteristics:
 *  1. Completely Interleaved & Stochastic Simulation:
 *     - Attacks, normal browsing, order checkout, payments, and microservice
 *       bursts are randomly distributed at all times.
 *     - At any millisecond, one user is browsing, another is checking out,
 *       a third is making a payment, while a botnet is attacking the login endpoint.
 *  2. Self-Provisioning Setup:
 *     - Automatically provisions a dedicated test customer, project, policies,
 *       and API keys (standard and CIDR-restricted) during k6 setup().
 *  3. Unpredictable Traffic Waveforms:
 *     - Dynamic load stages shifting between low traffic, sudden traffic spikes,
 *       high sustained load, brief valleys, and secondary bursts.
 *  4. Diverse Actors & Dimensions:
 *     - Dynamic IP pools across /16, /24, and public subnets.
 *     - Hundreds of rotating user IDs (usr_1 to usr_1000).
 *     - Multiple tenant API keys (valid active keys, expired keys, revoked keys).
 *  5. Mixed Adversarial Injections:
 *     - Attacks strike unpredictably (at the beginning, middle, or end).
 *     - Credential-stuffing brute force -> 5-failure lockout & Retry-After.
 *     - Unauthorized IP requests against CIDR-protected keys -> 403 Forbidden.
 *     - Expired / revoked key queries -> 401 Unauthorized via negative cache.
 * ============================================================================
 */

// Custom Metrics
export const e2eLatency = new Trend('e2e_latency_ms', true);
export const e2e5xxErrors = new Rate('e2e_5xx_errors');
export const readRequestsCount = new Counter('e2e_read_catalog_search');
export const writeRequestsCount = new Counter('e2e_write_orders_checkout');
export const paymentRequestsCount = new Counter('e2e_sensitive_payments');
export const authLegitCount = new Counter('e2e_auth_legitimate_logins');
export const attackLockoutsEnforced = new Counter('e2e_attack_lockouts_enforced');
export const ipBoundaryBlocks = new Counter('e2e_ip_boundary_forbidden');
export const expiredKeyBlocks = new Counter('e2e_expired_key_unauthorized');
export const planLimitReads = new Counter('e2e_public_plan_limit_reads');
export const quotaExhausted = new Counter('e2e_key_quota_exhausted_403');

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8081';
// workload (default): stochastic production traffic + setup verifications + E1 attack evaluation
// chaos: E3 traffic for k6/chaos.sh, which stops / slows Redis and PostgreSQL while it runs
const MODE = __ENV.K6_MODE || 'workload';
const EVAL_ENABLED = __ENV.EVAL !== 'off';

// E1 / E2 evaluation metrics (tagged by scenario)
export const evalDetected = new Rate('eval_attack_detected');
export const evalBlocked = new Rate('eval_attack_blocked');
export const evalTimeToDetect = new Trend('eval_time_to_detect_ms', true);
export const evalLegitRefused = new Rate('eval_legit_refused_by_detector');
export const evalLegitFlagged = new Rate('eval_legit_flagged');
export const evalCheckLatency = new Trend('eval_check_latency_ms', true);
export const evalLegitReasons = new Counter('eval_legit_flag_reasons');
export const evalRedisMemoryStart = new Gauge('eval_redis_memory_start_bytes');
export const evalRedisMemoryEnd = new Gauge('eval_redis_memory_end_bytes');
export const evalRedisKeysStart = new Gauge('eval_redis_keys_start');
export const evalRedisKeysEnd = new Gauge('eval_redis_keys_end');
// E3 chaos metrics
export const chaosOutcomes = new Counter('chaos_outcomes');

const EVAL_SCENARIOS = ['atk_cookie_clearing', 'atk_credential_stuffing', 'atk_burst_bot', 'atk_slow_scraper',
  'atk_enumeration', 'atk_distributed'];

const DETECTOR_REASONS = ['TEMPORARY_BAN', 'RED_ZONE', 'CREDENTIAL_STUFFING', 'ENUMERATION_SUSPECTED', 'TRAFFIC_ANOMALY', 'LOAD_SHED'];

function evalScenarios() {
  const arrival = (exec, rate, startTime, duration, maxVUs) => ({
    executor: 'constant-arrival-rate', exec, rate, timeUnit: '1s', startTime, duration,
    preAllocatedVUs: Math.min(maxVUs, Math.max(1, Math.ceil(rate / 10))), maxVUs,
  });
  return {
    // Legitimate profile from the start so baselines are learned before any attack
    eval_legit: arrival('evalLegit', 30, '0s', '80s', 40),
    atk_cookie_clearing: arrival('attackCookieClearing', 2, '30s', '30s', 4),
    atk_credential_stuffing: arrival('attackCredentialStuffing', 5, '30s', '40s', 8),
    atk_burst_bot: arrival('attackBurstBot', 100, '35s', '20s', 30),
    atk_slow_scraper: arrival('attackSlowScraper', 4, '20s', '60s', 1),
    atk_enumeration: arrival('attackEnumeration', 10, '30s', '30s', 1),
    atk_distributed: arrival('attackDistributed', 120, '40s', '25s', 60),
  };
}

function evalThresholds() {
  // Thresholds that always pass, declared so the per-scenario sub-metrics appear in the summary (E2 report)
  const t = {};
  for (const name of EVAL_SCENARIOS) {
    t[`eval_attack_detected{scenario:${name}}`] = ['rate>=0'];
    t[`eval_attack_blocked{scenario:${name}}`] = ['rate>=0'];
    t[`eval_time_to_detect_ms{scenario:${name}}`] = ['max>=0'];
  }
  for (const route of ['catalog', 'login', 'orders']) {
    t[`eval_legit_refused_by_detector{route:${route}}`] = ['rate>=0'];
    t[`eval_legit_flagged{route:${route}}`] = ['rate>=0'];
    for (const reason of DETECTOR_REASONS) t[`eval_legit_flag_reasons{route:${route},reason:${reason}}`] = ['count>=0'];
  }
  return t;
}

const WORKLOAD_SCENARIOS = {
    // Single unified stochastic scenario where all personas & attacks interleave dynamically
    stochastic_production_workload: {
      executor: 'ramping-vus',
      startVUs: 5,
      stages: [
        { duration: '10s', target: 20 },  // Phase 1: Gentle warmup / low traffic
        { duration: '15s', target: 80 },  // Phase 2: Sudden morning traffic surge
        { duration: '25s', target: 120 }, // Phase 3: Peak sustained load with micro-bursts
        { duration: '10s', target: 40 },  // Phase 4: Mid-day valley / lull
        { duration: '15s', target: 100 }, // Phase 5: Flash sale / secondary evening spike
        { duration: '10s', target: 0 },   // Phase 6: Cooldown & recovery
      ],
      gracefulRampDown: '5s',
    },
};

const CHAOS_DURATION = __ENV.CHAOS_DURATION || '150s';
const CHAOS_REASONS = ['none', 'RATE_LIMIT_EXCEEDED', 'SERVICE_DEGRADED_FAIL_OPEN', 'SERVICE_UNAVAILABLE_FAIL_CLOSED',
  'TEMPORARY_BAN', 'RED_ZONE', 'LOAD_SHED', 'INTERNAL_ERROR'];

function chaosThresholds() {
  // Always-passing thresholds so the outcome counts per reason and per status appear in the summary
  const t = {};
  for (const reason of CHAOS_REASONS) t[`chaos_outcomes{reason:${reason}}`] = ['count>=0'];
  for (const status of ['0', '200', '202', '403', '429', '500', '503']) t[`chaos_outcomes{status:${status}}`] = ['count>=0'];
  return t;
}

export const options = MODE === 'chaos'
  ? {
    scenarios: {
      chaos_traffic: {
        executor: 'constant-arrival-rate', exec: 'chaosTraffic', rate: 60, timeUnit: '1s',
        duration: CHAOS_DURATION, preAllocatedVUs: 40, maxVUs: 400,
      },
    },
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
    setupTimeout: '120s',
    thresholds: Object.assign({
      // E3: every phase (Redis down, slow Redis, PostgreSQL down, history queue full) ends with zero 5xx
      'e2e_5xx_errors': ['rate==0'],
    }, chaosThresholds()),
  }
  : {
    scenarios: Object.assign({}, WORKLOAD_SCENARIOS, EVAL_ENABLED ? evalScenarios() : {}),
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
    setupTimeout: '180s',
    thresholds: Object.assign({
      'http_req_duration': ['p(95)<=150', 'p(99)<=250'],
      'e2e_5xx_errors': ['rate<0.01'],
    }, EVAL_ENABLED ? evalThresholds() : {}),
  };

/**
 * Setup Phase: Provision Customer, Project, Policies & API Keys
 */
export function setup() {
  if (MODE === 'chaos') {
    return chaosSetup();
  }
  const timestamp = Date.now();
  const testEmail = `e2e_runner_${timestamp}@test.com`;
  const testPass = 'P@ssword123!';
  const setupIp = `10.99.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 250) + 1}`;

  // 1. Register Customer with unique client IP
  const regRes = http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify({ name: 'E2E Runner', email: testEmail, password: testPass }),
    { headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': setupIp } }
  );

  // 2. Login to get JWT
  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: testEmail, password: testPass }),
    { headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': setupIp } }
  );

  const token = loginRes.status === 200 ? loginRes.json('token') : null;
  const authHeaders = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    'X-Forwarded-For': setupIp,
  };

  let validKey = 'limitzz_live_fallbackKey123';
  let cidrKey = 'limitzz_live_fallbackCidrKey456';

  if (token) {
    // 3. Create Project
    const projRes = http.post(
      `${BASE_URL}/projects`,
      JSON.stringify({ name: `E2E Workload Project ${timestamp}` }),
      { headers: authHeaders }
    );
    const projectId = projRes.status === 201 ? projRes.json('id') : null;

    if (projectId) {
      // 4. Create Policies for all 5 simulated endpoints
      const policies = [
        {
          name: 'Catalog Read Policy',
          endpoint: '/api/v1/catalog',
          algorithmType: 'TOKEN_BUCKET',
          algorithmConfig: { capacity: 2000, refillRate: 400, refillIntervalMs: 1000, ttlMs: 60000 },
          keyStrategy: { type: 'IP' },
          failMode: 'FAIL_OPEN',
        },
        {
          name: 'Search Read Policy',
          endpoint: '/api/v1/search',
          algorithmType: 'TOKEN_BUCKET',
          algorithmConfig: { capacity: 1500, refillRate: 300, refillIntervalMs: 1000, ttlMs: 60000 },
          keyStrategy: { type: 'IP' },
          failMode: 'FAIL_OPEN',
        },
        {
          name: 'Orders Mutation Policy',
          endpoint: '/api/v1/orders',
          algorithmType: 'TOKEN_BUCKET',
          algorithmConfig: { capacity: 800, refillRate: 150, refillIntervalMs: 1000, ttlMs: 60000 },
          keyStrategy: { type: 'IP' },
          failMode: 'FAIL_OPEN',
        },
        {
          name: 'Checkout Policy',
          endpoint: '/api/v1/checkout',
          algorithmType: 'ANCHORED_WINDOW',
          algorithmConfig: { limit: 300, windowMs: 60000 },
          keyStrategy: { type: 'IP' },
          failMode: 'FAIL_OPEN',
        },
        {
          name: 'Payments Policy',
          endpoint: '/api/v1/payments',
          algorithmType: 'ANCHORED_WINDOW',
          algorithmConfig: { limit: 200, windowMs: 60000 },
          keyStrategy: { type: 'IP' },
          failMode: 'FAIL_CLOSED',
        },
      ];

      for (const p of policies) {
        http.post(`${BASE_URL}/projects/${projectId}/policies`, JSON.stringify(p), { headers: authHeaders });
      }
    }

    // 5. Create Standard API Key
    const keyRes = http.post(
      `${BASE_URL}/api-keys`,
      JSON.stringify({ name: 'Standard Live Key' }),
      { headers: authHeaders }
    );
    if (keyRes.status === 201 && keyRes.json('rawKey')) {
      validKey = keyRes.json('rawKey');
    }

    // 6. Create CIDR-Restricted API Key (Restricted to 192.168.0.0/16 and 10.0.0.0/8)
    const cidrRes = http.post(
      `${BASE_URL}/api-keys`,
      JSON.stringify({ name: 'CIDR Restricted Key', allowedIps: '192.168.0.0/16,10.0.0.0/8' }),
      { headers: authHeaders }
    );
    if (cidrRes.status === 201 && cidrRes.json('rawKey')) {
      cidrKey = cidrRes.json('rawKey');
    }

    // 7. Validate Standardized Pagination & Multi-Field Filtering Endpoints
    // 7a. Explicit pagination parameters
    const projPageRes = http.get(`${BASE_URL}/projects?page=0&size=5&status=ACTIVE`, { headers: authHeaders });
    check(projPageRes, {
      'paged projects: status 200': (r) => r.status === 200,
      'paged projects: has page metadata': (r) => r.json('totalElements') !== undefined && r.json('content') !== undefined,
      'paged projects: has isFirst and first': (r) => r.json('isFirst') === true && r.json('first') === true,
    });

    // 7b. Default pagination parameters (page=0, size=5 when query params omitted)
    const projDefaultRes = http.get(`${BASE_URL}/projects`, { headers: authHeaders });
    check(projDefaultRes, {
      'default paged projects: status 200': (r) => r.status === 200,
      'default paged projects: pageNumber is 0': (r) => r.json('pageNumber') === 0,
      'default paged projects: pageSize is 5': (r) => r.json('pageSize') === 5,
      'default paged projects: has content array': (r) => Array.isArray(r.json('content')),
      'default paged projects: has isFirst and first': (r) => r.json('isFirst') === true && r.json('first') === true,
    });

    const policyPageRes = http.get(`${BASE_URL}/policies?page=0&size=5&algorithmType=TOKEN_BUCKET`, { headers: authHeaders });
    check(policyPageRes, {
      'paged policies: status 200': (r) => r.status === 200,
      'paged policies: has content array': (r) => Array.isArray(r.json('content')),
    });

    const keyPageRes = http.get(`${BASE_URL}/api-keys?page=0&size=5&status=ACTIVE`, { headers: authHeaders });
    check(keyPageRes, {
      'paged api-keys: status 200': (r) => r.status === 200,
      'paged api-keys: has content array': (r) => Array.isArray(r.json('content')),
    });

    // 8. Validate PUT /api-keys/{id} Key Settings Update
    if (keyRes.status === 201 && keyRes.json('id')) {
      const updateKeyRes = http.put(
        `${BASE_URL}/api-keys/${keyRes.json('id')}`,
        JSON.stringify({ name: 'Standard Live Key Updated', allowedIps: '192.168.0.0/16,10.0.0.0/8' }),
        { headers: authHeaders }
      );
      check(updateKeyRes, {
        'update api key: status 200': (r) => r.status === 200,
        'update api key: name updated': (r) => r.json('name') === 'Standard Live Key Updated',
        'update api key: allowedIps updated': (r) => r.json('allowedIps') === '192.168.0.0/16,10.0.0.0/8',
      });
    }

    // 9. Contracts the console depends on
    // 9a. Key strategy aliases come back under the backend's canonical names (the console maps them back)
    if (projectId) {
      const aliasRes = http.post(
        `${BASE_URL}/projects/${projectId}/policies`,
        JSON.stringify({
          name: 'Alias Contract Policy',
          endpoint: '/api/v1/alias-contract',
          algorithmType: 'ANCHORED_WINDOW',
          algorithmConfig: { limit: 50, windowMs: 60000 },
          keyStrategy: { type: 'CUSTOM', custom: ['USER_ID', 'IP'] },
          failMode: 'FAIL_OPEN',
        }),
        { headers: authHeaders }
      );
      check(aliasRes, {
        'key strategy alias: status 201': (r) => r.status === 201,
        'key strategy alias: CUSTOM returned as COMPOSITE': (r) => r.json('keyStrategy.type') === 'COMPOSITE',
        'key strategy alias: custom fields returned as fields': (r) => JSON.stringify(r.json('keyStrategy.fields')) === '["USER_ID","IP"]',
      });

      // 9b. Validation errors name the rejected field (token bucket without ttlMs)
      const invalidRes = http.post(
        `${BASE_URL}/projects/${projectId}/policies`,
        JSON.stringify({
          name: 'Invalid Policy',
          endpoint: '/api/v1/invalid',
          algorithmType: 'TOKEN_BUCKET',
          algorithmConfig: { capacity: 10, refillRate: 1, refillIntervalMs: 1000 },
          keyStrategy: { type: 'IP' },
          failMode: 'FAIL_OPEN',
        }),
        { headers: authHeaders }
      );
      check(invalidRes, {
        'validation: status 400': (r) => r.status === 400,
        'validation: fieldErrors names ttlMs': (r) =>
          Array.isArray(r.json('fieldErrors')) && JSON.stringify(r.json('fieldErrors')).includes('algorithmConfig.ttlMs'),
      });
    }
  }

  // 9c. Plan limits are public and match what the backend enforces
  const limitsRes = http.get(`${BASE_URL}/limits`, { headers: { 'X-Forwarded-For': setupIp } });
  check(limitsRes, {
    'plan limits: status 200 without auth': (r) => r.status === 200,
    'plan limits: all fields positive numbers': (r) =>
      ['maxActiveKeys', 'dailyChecksPerKey', 'lifetimeChecksPerKey', 'guestLifetimeChecks'].every(
        (f) => typeof r.json(f) === 'number' && r.json(f) > 0
      ),
  });
  if (token && limitsRes.status === 200) {
    // Creating keys beyond maxActiveKeys must be refused (two keys exist already)
    const cap = limitsRes.json('maxActiveKeys');
    let refused = null;
    for (let i = 2; i <= cap; i++) {
      const extra = http.post(`${BASE_URL}/api-keys`, JSON.stringify({ name: `Cap Key ${i}` }), { headers: authHeaders });
      if (extra.status !== 201) { refused = extra; break; }
    }
    if (!refused) {
      refused = http.post(`${BASE_URL}/api-keys`, JSON.stringify({ name: 'Over Cap Key' }), { headers: authHeaders });
    }
    check(refused, {
      'plan limits: key beyond maxActiveKeys is refused (4xx)': (r) => r.status >= 400 && r.status < 500,
    });
  }

  if (token) {
    verifyDecisionContract(authHeaders, validKey, cidrKey, timestamp);
    verifyProtectionModes(authHeaders, validKey, timestamp);
    verifyOverrides(authHeaders, validKey, timestamp);
  }
  verifyGuestIdentity(timestamp);
  verifyRegistrationLimit(timestamp);
  verifyPasswordResetLimit(timestamp);
  verifyGuestAbuse(timestamp);
  verifySignupAbuse(timestamp);
  verifyTlsFingerprint(timestamp);
  if (token) {
    verifyDeviceSignalsOptIn(authHeaders, validKey, timestamp);
  }
  verifyTrustedProxyEdge(cidrKey);
  if (token) {
    verifyAdaptiveProtection(authHeaders, validKey, timestamp);
    verifyAuthOutcomes(authHeaders, validKey, timestamp);
  }
  verifySdkManagement(validKey, timestamp);
  verifySdkExamples(timestamp);

  return {
    validApiKey: validKey,
    cidrApiKey: cidrKey,
    expiredApiKey: 'limitzz_live_expiredRevokedKeySample999',
    evaluation: EVAL_ENABLED ? evalSetup(timestamp) : null,
  };
}

/**
 * Main Stochastic Actor Loop:
 * Every VU on every iteration autonomously selects an action based on real-world probability.
 */
export default function (data) {
  const roll = Math.random() * 100;
  const validKey = (data && data.validApiKey) || 'limitzz_live_demoKey12345';
  const cidrKey = (data && data.cidrApiKey) || validKey;
  const expiredKey = (data && data.expiredApiKey) || 'limitzz_live_expiredRevokedKeySample999';

  // Probability Distribution:
  //  0  - 35 (35%): Catalog browsing (High-Volume Read)
  //  35 - 60 (25%): Search query lookups (High-Volume Read)
  //  60 - 75 (15%): Cart & order mutations (Medium-Volume Write)
  //  75 - 85 (10%): Checkout & payment authorizations (Sensitive Action)
  //  85 - 90 (5%):  Legitimate customer login & token retrieval
  //  90 - 95 (5%):  High-frequency server microservice burst
  //  95 - 100 (5%): Adversarial attack / brute force / boundary breach injection

  if (roll < 35) {
    simulateCatalogRead(validKey);
  } else if (roll < 60) {
    simulateSearchRead(validKey);
  } else if (roll < 75) {
    simulateOrderWrite(validKey);
  } else if (roll < 85) {
    simulatePaymentAuthorization(validKey);
  } else if (roll < 90) {
    simulateLegitimateAuth();
  } else if (roll < 95) {
    simulateMicroserviceBurst(validKey);
  } else {
    simulateRandomAdversarialAttack(validKey, cidrKey, expiredKey);
  }

  // Realistic randomized user pacing jitter (10ms - 200ms)
  sleep(0.01 + Math.random() * 0.19);
}

// ----------------------------------------------------------------------------
// Action 1 & 2: High-Volume Reads (Catalog & Search ~ 60% Total)
// ----------------------------------------------------------------------------
function simulateCatalogRead(apiKey) {
  const clientIp = getRandomClientIp('192.168.1.');
  const userId = getRandomUserId();

  const res = http.post(
    `${BASE_URL}/v1/check`,
    JSON.stringify({ endpoint: '/api/v1/catalog', clientIp, userId }),
    { headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey, 'X-Forwarded-For': clientIp } }
  );

  recordMetrics(res);
  readRequestsCount.add(1);

  check(res, {
    'catalog: status is 200, 429, or 403 quota exhausted': (r) => isGatewayOutcome(r),
    'catalog: latency <= 100ms': (r) => r.timings.duration <= 100,
  });
}

function simulateSearchRead(apiKey) {
  const clientIp = getRandomClientIp('192.168.2.');
  const userId = getRandomUserId();

  const res = http.post(
    `${BASE_URL}/v1/check`,
    JSON.stringify({ endpoint: '/api/v1/search', clientIp, userId }),
    { headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey, 'X-Forwarded-For': clientIp } }
  );

  recordMetrics(res);
  readRequestsCount.add(1);

  check(res, {
    'search: status is 200, 429, or 403 quota exhausted': (r) => isGatewayOutcome(r),
    'search: latency <= 100ms': (r) => r.timings.duration <= 100,
  });
}

// ----------------------------------------------------------------------------
// Action 3: Transactional Mutations (Orders / Cart ~ 15%)
// ----------------------------------------------------------------------------
function simulateOrderWrite(apiKey) {
  const clientIp = getRandomClientIp('10.0.1.');
  const userId = getRandomUserId();

  const res = http.post(
    `${BASE_URL}/v1/check`,
    JSON.stringify({ endpoint: '/api/v1/orders', clientIp, userId }),
    { headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey, 'X-Forwarded-For': clientIp } }
  );

  recordMetrics(res);
  writeRequestsCount.add(1);

  check(res, {
    'order: status is 200, 429, or 403 quota exhausted': (r) => isGatewayOutcome(r),
  });
}

// ----------------------------------------------------------------------------
// Action 4: Sensitive Critical Payments (~ 10%)
// ----------------------------------------------------------------------------
function simulatePaymentAuthorization(apiKey) {
  const clientIp = getRandomClientIp('10.0.2.');
  const userId = getRandomUserId();

  const res = http.post(
    `${BASE_URL}/v1/check`,
    JSON.stringify({ endpoint: '/api/v1/payments', clientIp, userId }),
    { headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey, 'X-Forwarded-For': clientIp } }
  );

  recordMetrics(res);
  paymentRequestsCount.add(1);

  check(res, {
    'payment: status is 200, 429, or 403 quota exhausted': (r) => isGatewayOutcome(r),
    'payment: has RFC rate limit headers': (r) => r.headers['X-Ratelimit-Limit'] !== undefined || r.status === 200 || isQuotaExhausted(r),
  });
}

// ----------------------------------------------------------------------------
// Action 5: Legitimate Customer Authentication (~ 5%)
// ----------------------------------------------------------------------------
function simulateLegitimateAuth() {
  const clientIp = getRandomClientIp('172.16.10.');
  const email = `active_user_${__VU}@example.com`;

  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: email, password: 'ValidPassword123!' }),
    { headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': clientIp } }
  );

  recordMetrics(res);
  authLegitCount.add(1);

  // Console and docs pages read the public plan limits on load
  const limits = http.get(`${BASE_URL}/limits`, { headers: { 'X-Forwarded-For': clientIp }, tags: { endpoint: 'limits' } });
  recordMetrics(limits);
  planLimitReads.add(1);
  check(limits, { 'plan limits read: status 200': (r) => r.status === 200 });

  check(res, {
    'legit auth: valid response (200, 401, or 429)': (r) =>
      r.status === 200 || r.status === 401 || r.status === 429,
  });
}

// ----------------------------------------------------------------------------
// Action 6: Bursty Server-to-Server Microservice (~ 5%)
// ----------------------------------------------------------------------------
function simulateMicroserviceBurst(apiKey) {
  const clientIp = `10.250.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 250) + 1}`;

  // Fires rapid micro-burst of 3 rate-limit checks
  for (let i = 0; i < 3; i++) {
    const res = http.post(
      `${BASE_URL}/v1/check`,
      JSON.stringify({
        endpoint: '/api/v1/catalog',
        clientIp: clientIp,
        userId: `service_worker_${__VU}`,
      }),
      { headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey, 'X-Forwarded-For': clientIp } }
    );
    recordMetrics(res);
  }
}

// ----------------------------------------------------------------------------
// Action 7: Adversarial Attacks (5% - completely random timing & types)
// ----------------------------------------------------------------------------
function simulateRandomAdversarialAttack(validKey, cidrKey, expiredKey) {
  const attackType = Math.floor(Math.random() * 3);

  if (attackType === 0) {
    // Attack Type A: Credential-Stuffing Brute Force on Login
    const attackIp = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
    const victimEmail = `victim_target_${Math.floor(Math.random() * 50)}@example.com`;

    // Blast 5 bad password attempts
    for (let i = 0; i < 5; i++) {
      const failRes = http.post(
        `${BASE_URL}/auth/login`,
        JSON.stringify({ email: victimEmail, password: 'BadGuessPassword!' }),
        { headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': attackIp } }
      );
      recordMetrics(failRes);
    }

    // 6th attempt: Account/IP should be locked out with 429
    const lockoutRes = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ email: victimEmail, password: 'BadGuessPassword!' }),
      { headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': attackIp } }
    );
    recordMetrics(lockoutRes);

    if (lockoutRes.status === 429) {
      attackLockoutsEnforced.add(1);
    }

    check(lockoutRes, {
      'attack lockout: 6th bad login returns 429': (r) => r.status === 429,
      'attack lockout: contains Retry-After': (r) => r.headers['Retry-After'] !== undefined,
    });

  } else if (attackType === 1) {
    // Attack Type B: CIDR Whitelist Bypass Attempt (Unauthorized IP against CIDR key)
    const rogueIp = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
    const boundaryRes = http.post(
      `${BASE_URL}/v1/check`,
      JSON.stringify({ endpoint: '/api/v1/orders', clientIp: rogueIp }),
      {
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': cidrKey,
          'X-Forwarded-For': rogueIp,
        },
      }
    );
    recordMetrics(boundaryRes);

    if (boundaryRes.status === 403) {
      ipBoundaryBlocks.add(1);
    }

    check(boundaryRes, {
      'cidr boundary: unauthorized IP rejected with 403': (r) => r.status === 403,
    });

    // Bypass attempt: a stolen key called from a rogue IP while claiming a whitelisted clientIp in the body.
    // The whitelist must only trust the calling IP, so this is still rejected.
    const spoofRes = http.post(
      `${BASE_URL}/v1/check`,
      JSON.stringify({ endpoint: '/api/v1/orders', clientIp: '10.0.0.25' }),
      {
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': cidrKey,
          'X-Forwarded-For': rogueIp,
        },
      }
    );
    recordMetrics(spoofRes);

    if (spoofRes.status === 403) {
      ipBoundaryBlocks.add(1);
    }

    check(spoofRes, {
      'cidr boundary: whitelisted body clientIp cannot bypass caller IP check': (r) => r.status === 403,
      'cidr boundary: 403 names the calling IP': (r) => (r.json('message') || '').includes(rogueIp),
    });

  } else {
    // Attack Type C: Expired or Revoked Key Probe
    const attackIp = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
    const badKeyRes = http.post(
      `${BASE_URL}/v1/check`,
      JSON.stringify({ endpoint: '/api/v1/catalog', clientIp: attackIp }),
      {
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': expiredKey,
          'X-Forwarded-For': attackIp,
        },
      }
    );
    recordMetrics(badKeyRes);

    if (badKeyRes.status === 401) {
      expiredKeyBlocks.add(1);
    }

    check(badKeyRes, {
      'expired key: rejected with 401 Unauthorized': (r) => r.status === 401,
      'expired key: negative cache drop latency <= 30ms': (r) => r.timings.duration <= 30,
    });
  }
}

// ----------------------------------------------------------------------------
// Utilities
// ----------------------------------------------------------------------------
function getRandomClientIp(subnetPrefix) {
  const octet = Math.floor(Math.random() * 250) + 1;
  return `${subnetPrefix}${octet}`;
}

function getRandomUserId() {
  const id = Math.floor(Math.random() * 1000) + 1;
  return `user_${id}`;
}

function recordMetrics(res) {
  e2eLatency.add(res.timings.duration);
  e2e5xxErrors.add(res.status >= 500);
  if (isQuotaExhausted(res)) quotaExhausted.add(1);
}

// A key's daily or lifetime plan quota (GET /limits) running out is a real outcome under sustained
// traffic: the gateway answers 403 with a quota message instead of a rate-limit decision.
function isQuotaExhausted(res) {
  if (res.status !== 403) return false;
  const body = typeof res.body === 'string' ? res.body : '';
  return /quota/i.test(body);
}

function isGatewayOutcome(res) {
  return res.status === 200 || res.status === 429 || isQuotaExhausted(res);
}

// ============================================================================
// Contract & protection verification (run once in setup)
// ============================================================================

const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const LEGACY_CHECK_FIELDS = ['allowed', 'remaining', 'resetAfterMs', 'retryAfterMs', 'reason'];
const LEGACY_ERROR_FIELDS = ['status', 'timestamp', 'error', 'message'];

function jsonBody(r) {
  try { return r.json(); } catch (e) { return null; }
}

function hasFields(body, fields) {
  return body !== null && fields.every((f) => Object.prototype.hasOwnProperty.call(body, f));
}

function reasonsOf(r) {
  const body = jsonBody(r);
  return body && Array.isArray(body.reasons) ? body.reasons : null;
}

function createProject(authHeaders, name) {
  const res = http.post(`${BASE_URL}/projects`, JSON.stringify({ name }), { headers: authHeaders });
  return res.status === 201 ? res.json('id') : null;
}

function createPolicy(authHeaders, projectId, policy) {
  const res = http.post(`${BASE_URL}/projects/${projectId}/policies`, JSON.stringify(policy), { headers: authHeaders });
  return res.status === 201 ? res.json() : null;
}

// The standard key is restricted to 192.168.0.0/16 and 10.0.0.0/8 in setup step 8, so calls come from inside that range
const ALLOWED_CALLER_IP = '10.250.0.1';

function gatewayCheck(apiKey, body, extraHeaders) {
  const headers = Object.assign({ 'Content-Type': 'application/json', 'X-Forwarded-For': ALLOWED_CALLER_IP }, extraHeaders || {});
  if (apiKey) headers['X-API-Key'] = apiKey;
  return http.post(`${BASE_URL}/v1/check`, JSON.stringify(body), { headers });
}

/**
 * F4 / F2: pins the legacy /v1/check contract (status codes, body fields, headers) and checks that every
 * decision carries a decisionId and that every non-allow carries at least one reason code.
 */
function verifyDecisionContract(authHeaders, validKey, cidrKey, timestamp) {
  const projectId = createProject(authHeaders, `E2E Contract Project ${timestamp}`);
  const endpoint = `/contract/check-${timestamp}`;
  const policy = projectId && createPolicy(authHeaders, projectId, {
    name: 'Contract Window',
    endpoint,
    algorithmType: 'ANCHORED_WINDOW',
    algorithmConfig: { limit: 2, windowMs: 60000 },
    keyStrategy: { type: 'IP' },
    failMode: 'FAIL_OPEN',
  });
  check(policy, { 'contract: setup policy created': (p) => p !== null });
  if (!policy) return;

  const clientIp = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
  const body = { endpoint, clientIp, projectId };

  const allow = gatewayCheck(validKey, body);
  check(allow, {
    'contract allow: status 200': (r) => r.status === 200,
    'contract allow: legacy fields present': (r) => hasFields(jsonBody(r), LEGACY_CHECK_FIELDS),
    'contract allow: allowed true, reason null, retryAfterMs null': (r) =>
      r.json('allowed') === true && r.json('reason') === null && r.json('retryAfterMs') === null,
    'contract allow: X-RateLimit-Limit is policy limit': (r) => r.headers['X-Ratelimit-Limit'] === '2',
    'contract allow: X-RateLimit-Remaining matches body': (r) =>
      r.headers['X-Ratelimit-Remaining'] === String(r.json('remaining')) && r.json('remaining') === 1,
    'contract allow: X-RateLimit-Reset present, no Retry-After': (r) =>
      r.headers['X-Ratelimit-Reset'] !== undefined && r.headers['Retry-After'] === undefined,
    'contract allow: decisionId is a ULID': (r) => ULID_PATTERN.test(r.json('decisionId') || ''),
    'contract allow: reasons empty': (r) => Array.isArray(reasonsOf(r)) && reasonsOf(r).length === 0,
  });

  gatewayCheck(validKey, body);
  const limited = gatewayCheck(validKey, body);
  check(limited, {
    'contract limited: status 429': (r) => r.status === 429,
    'contract limited: legacy fields present': (r) => hasFields(jsonBody(r), LEGACY_CHECK_FIELDS),
    'contract limited: allowed false, reason RATE_LIMIT_EXCEEDED': (r) =>
      r.json('allowed') === false && r.json('reason') === 'RATE_LIMIT_EXCEEDED',
    'contract limited: retryAfterMs positive and Retry-After header set': (r) =>
      r.json('retryAfterMs') > 0 && Number(r.headers['Retry-After']) >= 1,
    'contract limited: X-RateLimit-Remaining 0': (r) => r.headers['X-Ratelimit-Remaining'] === '0',
    'contract limited: reasons [RATE_LIMIT_EXCEEDED]': (r) => JSON.stringify(reasonsOf(r)) === '["RATE_LIMIT_EXCEEDED"]',
    'contract limited: decisionId differs from the allow': (r) => r.json('decisionId') !== allow.json('decisionId'),
  });

  const errorCases = [
    { name: 'missing key', res: gatewayCheck(null, body), status: 401, reason: 'API_KEY_MISSING' },
    { name: 'invalid key', res: gatewayCheck('limitzz_ffffffffffffffffffffff_00', body), status: 401, reason: 'API_KEY_INVALID' },
    { name: 'missing endpoint', res: gatewayCheck(validKey, { clientIp }), status: 400, reason: 'INVALID_REQUEST' },
    { name: 'unknown endpoint', res: gatewayCheck(validKey, { endpoint: `/contract/none-${timestamp}`, clientIp }), status: 404, reason: 'POLICY_NOT_FOUND' },
    { name: 'caller IP not allowed', res: gatewayCheck(cidrKey, body, { 'X-Forwarded-For': '203.0.113.9' }), status: 403, reason: 'CALLER_IP_NOT_ALLOWED' },
  ];
  for (const c of errorCases) {
    check(c.res, {
      [`contract ${c.name}: status ${c.status}`]: (r) => r.status === c.status,
      [`contract ${c.name}: legacy error fields present`]: (r) => hasFields(jsonBody(r), LEGACY_ERROR_FIELDS),
      [`contract ${c.name}: decisionId and reason ${c.reason}`]: (r) =>
        ULID_PATTERN.test(r.json('decisionId') || '') && (reasonsOf(r) || []).includes(c.reason),
    });
  }

  // Management endpoints keep their error shape without decision fields
  const mgmt404 = http.get(`${BASE_URL}/policies/00000000-0000-0000-0000-000000000000`, { headers: authHeaders });
  check(mgmt404, {
    'contract: non-check errors carry no decision fields': (r) =>
      r.status === 404 && jsonBody(r) !== null && r.json('decisionId') === undefined && r.json('reasons') === undefined,
  });
}

/**
 * F5 / F8: the sensitive-route guard runs in shadow by default (responses unchanged), can be switched to
 * enforce per policy or per tenant without a deploy, and a policy can opt out with sensitiveCategory NONE.
 */
function verifyProtectionModes(authHeaders, validKey, timestamp) {
  const projectId = createProject(authHeaders, `E2E Protection Project ${timestamp}`);
  if (!projectId) {
    check(null, { 'protection: setup project created': () => false });
    return;
  }
  const generous = { capacity: 1000, refillRate: 100, refillIntervalMs: 1000, ttlMs: 60000 };
  const loginEndpoint = `/api/v1/auth/login`;
  const login = createPolicy(authHeaders, projectId, {
    name: 'Login', endpoint: loginEndpoint, algorithmType: 'TOKEN_BUCKET',
    algorithmConfig: generous, keyStrategy: { type: 'IP' }, failMode: 'FAIL_CLOSED',
  });
  const signupEndpoint = `/api/v1/signup`;
  const signup = createPolicy(authHeaders, projectId, {
    name: 'Signup', endpoint: signupEndpoint, algorithmType: 'TOKEN_BUCKET',
    algorithmConfig: generous, keyStrategy: { type: 'IP' }, failMode: 'FAIL_CLOSED',
  });
  check(login, { 'protection: login detected as AUTH_LOGIN': (p) => p !== null && p.sensitiveCategory === 'AUTH_LOGIN' });
  check(signup, { 'protection: signup detected as AUTH_SIGNUP': (p) => p !== null && p.sensitiveCategory === 'AUTH_SIGNUP' });
  if (!login || !signup) return;

  const settings = http.get(`${BASE_URL}/customers/me/protection`, { headers: authHeaders });
  check(settings, {
    'protection: tenant settings readable': (r) => r.status === 200,
    'protection: guard defaults to SHADOW': (r) => r.json('effectiveModes.SENSITIVE_ROUTE_GUARD') === 'SHADOW',
    'protection: registry lists six categories': (r) => Array.isArray(r.json('sensitiveRoutes')) && r.json('sensitiveRoutes').length === 6,
  });

  // SHADOW: 12 logins from one client stay allowed although the guard allows 10 per minute
  const loginIp = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
  let shadowAllowed = 0;
  for (let i = 0; i < 12; i++) {
    const r = gatewayCheck(validKey, { endpoint: loginEndpoint, clientIp: loginIp, projectId });
    if (r.status === 200 && (reasonsOf(r) || []).length === 0) shadowAllowed++;
  }
  check(shadowAllowed, { 'protection: shadow mode never changes the response (12/12 allowed)': (n) => n === 12 });

  // ENFORCE on the policy: the same client is now over the guard and is refused with the guard's reason
  const policyUpdate = {
    name: login.name, endpoint: login.endpoint, algorithmType: login.algorithmType,
    algorithmConfig: login.algorithmConfig, keyStrategy: { type: 'IP' }, failMode: login.failMode,
    status: 'ACTIVE', protection: { signalModes: { SENSITIVE_ROUTE_GUARD: 'ENFORCE' } },
  };
  const updated = http.put(`${BASE_URL}/policies/${login.id}`, JSON.stringify(policyUpdate), { headers: authHeaders });
  check(updated, { 'protection: policy switched to ENFORCE': (r) => r.status === 200 && r.json('protection.signalModes.SENSITIVE_ROUTE_GUARD') === 'ENFORCE' });
  const enforced = gatewayCheck(validKey, { endpoint: loginEndpoint, clientIp: loginIp, projectId });
  check(enforced, {
    'protection: enforce refuses with 429': (r) => r.status === 429,
    'protection: enforce reason SENSITIVE_ROUTE_GUARD': (r) => JSON.stringify(reasonsOf(r)) === '["SENSITIVE_ROUTE_GUARD"]' && r.json('reason') === 'SENSITIVE_ROUTE_GUARD',
    'protection: enforce reports the guard allowance (10)': (r) => r.headers['X-Ratelimit-Limit'] === '10' && Number(r.headers['Retry-After']) >= 1,
  });
  const otherClient = gatewayCheck(validKey, { endpoint: loginEndpoint, clientIp: `203.0.113.${Math.floor(Math.random() * 250) + 1}`, projectId });
  check(otherClient, { 'protection: guard is per client (other client allowed)': (r) => r.status === 200 });

  // Updating a policy without "protection" keeps its settings
  const keep = Object.assign({}, policyUpdate);
  delete keep.protection;
  const kept = http.put(`${BASE_URL}/policies/${login.id}`, JSON.stringify(keep), { headers: authHeaders });
  check(kept, { 'protection: omitted protection keeps settings': (r) => r.status === 200 && r.json('protection.signalModes.SENSITIVE_ROUTE_GUARD') === 'ENFORCE' });

  // ENFORCE for the whole tenant applies to signup (no policy-level mode): 6th signup from one client refused
  const tenantEnforce = http.put(`${BASE_URL}/customers/me/protection`,
    JSON.stringify({ signalModes: { SENSITIVE_ROUTE_GUARD: 'ENFORCE' } }), { headers: authHeaders });
  check(tenantEnforce, { 'protection: tenant switched to ENFORCE': (r) => r.status === 200 && r.json('effectiveModes.SENSITIVE_ROUTE_GUARD') === 'ENFORCE' });
  const signupIp = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
  let signupStatuses = [];
  for (let i = 0; i < 6; i++) {
    signupStatuses.push(gatewayCheck(validKey, { endpoint: signupEndpoint, clientIp: signupIp, projectId }).status);
  }
  check(signupStatuses, { 'protection: tenant ENFORCE refuses the 6th signup (5 per hour)': (st) => st.slice(0, 5).every((x) => x === 200) && st[5] === 429 });

  // Opt-out per policy: sensitiveCategory NONE disables the guard for that route
  const optOut = http.put(`${BASE_URL}/policies/${signup.id}`, JSON.stringify({
    name: signup.name, endpoint: signup.endpoint, algorithmType: signup.algorithmType,
    algorithmConfig: signup.algorithmConfig, keyStrategy: { type: 'IP' }, failMode: signup.failMode,
    status: 'ACTIVE', protection: { sensitiveCategory: 'NONE' },
  }), { headers: authHeaders });
  check(optOut, { 'protection: opt-out clears the category': (r) => r.status === 200 && r.json('sensitiveCategory') === null });
  const afterOptOut = gatewayCheck(validKey, { endpoint: signupEndpoint, clientIp: signupIp, projectId });
  check(afterOptOut, { 'protection: opted-out route is allowed again': (r) => r.status === 200 });

  // Restore tenant defaults so the main workload runs with the global SHADOW default
  http.put(`${BASE_URL}/customers/me/protection`, JSON.stringify({ signalModes: {} }), { headers: authHeaders });
}

/**
 * F7: through an edge Nginx with the production forwarding headers (docker compose --profile edge, set
 * EDGE_URL), client-supplied X-Forwarded-For values must be ignored by the backend. Skipped without EDGE_URL.
 */
function verifyTrustedProxyEdge(cidrKey) {
  const edge = __ENV.EDGE_URL;
  if (!edge) return;
  const spoofed = '192.168.1.10'; // inside the CIDR key's allowed range

  const viaEdge = http.post(`${edge}/v1/check`, JSON.stringify({ endpoint: '/api/v1/catalog' }), {
    headers: { 'Content-Type': 'application/json', 'X-API-Key': cidrKey, 'X-Forwarded-For': spoofed },
  });
  check(viaEdge, {
    'edge: spoofed X-Forwarded-For does not unlock an IP-restricted key (403)': (r) => r.status === 403,
    'edge: 403 names the real peer, not the spoofed IP': (r) => r.status === 403 && !String(r.json('message')).includes(spoofed),
  });

  // Demo endpoint counts per client IP: rotating spoofed IPs must still hit one bucket (50 per minute)
  let demoLimited = false;
  for (let i = 0; i < 55 && !demoLimited; i++) {
    const r = http.post(`${edge}/test/rate-limit/check`, JSON.stringify({ endpoint: '/demo/anchored-window' }), {
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${i}.0.1`, 'X-Guest-ID': 'k6-edge' },
    });
    if (r.status === 200 && r.json('allowed') === false) demoLimited = true;
  }
  check(demoLimited, { 'edge: rotating spoofed IPs share one demo bucket (limited within 55 requests)': (v) => v === true });

  // Auth flood filter counts per IP (30 per minute): rotating spoofed IPs must not avoid it
  let authLimited = false;
  for (let i = 0; i < 35 && !authLimited; i++) {
    const r = http.post(`${edge}/auth/login`, JSON.stringify({ email: `edge_${i}@example.com`, password: 'wrong-password' }), {
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `172.31.${i}.7` },
    });
    if (r.status === 429) authLimited = true;
  }
  check(authLimited, { 'edge: rotating spoofed IPs still trip the auth flood filter': (v) => v === true });
}

/**
 * I1 / E1 (cookie-clearing guest): the demo quota is counted per signed guest token and per device
 * (IP range + request fingerprint). Clearing cookies and storage must not reset it, the header copy must
 * restore a cleared cookie, changing networks must not reset it either, and forged tokens are replaced.
 */
function verifyGuestIdentity(timestamp) {
  const browser = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    'Accept-Language': `en-US,en;q=0.9,x-k6-${timestamp}`,
    'Accept-Encoding': 'gzip, deflate, br',
  };
  const body = JSON.stringify({ endpoint: '/demo/anchored-window', userId: `guest-${timestamp}` });
  // A fresh jar per call means only the cookies set in headers below are sent
  const demo = (extra) => http.post(`${BASE_URL}/test/rate-limit/check`, body, {
    headers: Object.assign({}, browser, extra), jar: new http.CookieJar(),
  });
  const left = (r) => Number(r.headers['X-Guest-Quota-Remaining']);
  const cookieOf = (r) => (r.cookies && r.cookies.lz_gid && r.cookies.lz_gid[0]) ? r.cookies.lz_gid[0] : null;

  const first = demo({ 'X-Forwarded-For': '203.0.113.50' });
  const token = first.headers['X-Guest-Token'];
  const cookie = cookieOf(first);
  check(first, {
    'guest: first visit gets a signed token (header copy)': (r) => r.status === 200 && /^v2\.[0-9a-f]{32}\.\d+\.[0-9a-f]{8}\..+/.test(token || ''),
    'guest: first visit gets an HttpOnly cookie copy': () => cookie !== null && cookie.value === token && cookie.http_only === true,
    'guest: remaining free checks reported': (r) => Number.isFinite(left(r)),
  });
  if (!token) return;
  const start = left(first);

  const withCookie = demo({ 'X-Forwarded-For': '203.0.113.50', Cookie: `lz_gid=${token}` });
  const cleared = demo({ 'X-Forwarded-For': '203.0.113.50' });
  check(withCookie, { 'guest: same token counts down': (r) => left(r) === start - 1 && r.headers['X-Guest-Token'] === token });
  check(cleared, {
    'guest: clearing cookie and storage does not reset the quota (device budget)': (r) => left(r) === start - 2,
    'guest: cleared visitor gets a new token': (r) => r.headers['X-Guest-Token'] !== token,
  });

  const restored = demo({ 'X-Forwarded-For': '203.0.113.50', 'X-Guest-Token': token });
  check(restored, {
    'guest: header copy restores the same identity': (r) => r.headers['X-Guest-Token'] === token,
    'guest: header copy re-sets the cookie': (r) => cookieOf(r) !== null && cookieOf(r).value === token,
  });

  const otherNetwork = demo({ 'X-Forwarded-For': '198.51.100.77', Cookie: `lz_gid=${token}` });
  check(otherNetwork, { 'guest: changing network does not reset the quota (token budget)': (r) => left(r) === start - 3 });

  const parts = token.split('.');
  const forged = demo({ 'X-Forwarded-For': '203.0.113.51', Cookie: `lz_gid=v1.${parts[1]}.${parts[2]}.forged-signature` });
  check(forged, { 'guest: forged token is rejected and replaced': (r) => r.status === 200 && r.headers['X-Guest-Token'] !== token });
}

/**
 * I3: registrations are limited per device derived on the server (IP range + request fingerprint), so a
 * changed client "fingerprint" field does not help; another network is unaffected.
 */
function verifyRegistrationLimit(timestamp) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
    'Accept-Language': `en-GB,x-k6-reg-${timestamp}`,
    'X-Forwarded-For': `192.0.2.${Math.floor(Math.random() * 200) + 1}`,
  };
  const statuses = [];
  let lastBody = null;
  for (let i = 0; i < 4; i++) {
    const r = http.post(`${BASE_URL}/auth/register`, JSON.stringify({
      name: 'Device Test', email: `device_${timestamp}_${i}@test.com`, password: 'P@ssword123!', fingerprint: `rotated-${i}`,
    }), { headers });
    statuses.push(r.status);
    lastBody = r;
  }
  check(statuses, { 'registration: 3 accounts per device, 4th refused even with a new client fingerprint': (st) =>
    st[0] === 201 && st[1] === 201 && st[2] === 201 && st[3] === 400 });
  check(lastBody, { 'registration: refusal explains the device limit': (r) => String(r.json('message')).includes('this device or network') });

  const otherNetwork = http.post(`${BASE_URL}/auth/register`, JSON.stringify({
    name: 'Device Test', email: `device_${timestamp}_other@test.com`, password: 'P@ssword123!',
  }), { headers: Object.assign({}, headers, { 'X-Forwarded-For': '198.18.7.9' }) });
  check(otherNetwork, { 'registration: another network is not affected': (r) => r.status === 201 });
}

/**
 * Password reset: 5 OTP attempts per account whatever the IP, counted before the comparison and not reset by a
 * new code. Opt-in (K6_OTP_CHECK=on) because it makes the backend send reset emails: point it at a mail sink first.
 */
function verifyPasswordResetLimit(timestamp) {
  if (__ENV.K6_OTP_CHECK !== 'on') return;
  const post = (path, body, ip) => http.post(`${BASE_URL}/auth/${path}`, JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Accept-Language': `en-GB,x-k6-otp-${timestamp}`, 'X-Forwarded-For': ip },
  });
  const email = `otp_${timestamp}@test.com`;
  const run = timestamp % 200;
  const reset = (i) => post('password-reset', { email, otp: `wrong-${i}`, newPassword: 'P@ssword456!' }, `198.21.${run}.${10 + i}`);

  post('register', { name: 'OTP Test', email, password: 'P@ssword123!' }, `198.21.${run}.1`);
  check(post('password-otp-generate', { email }, `198.21.${run}.2`), { 'otp: reset code requested (200)': (r) => r.status === 200 });
  const wrong = [0, 1, 2, 3, 4].map((i) => reset(i).status);
  check(wrong, { 'otp: 5 wrong codes from 5 IPs answer 400': (st) => st.every((s) => s === 400) });
  check(reset(5), { 'otp: 6th attempt refused (429 with Retry-After)': (r) => r.status === 429 && Number(r.headers['Retry-After']) > 0 });

  check(post('password-otp-generate', { email }, `198.21.${run}.3`), { 'otp: new code requested (200)': (r) => r.status === 200 });
  check(reset(6), { 'otp: a new code does not reset the attempts (429)': (r) => r.status === 429 });
  check(post('login', { email, password: 'P@ssword123!' }, `198.21.${run}.4`), { 'otp: the old password still works': (r) => r.status === 200 });
}

/**
 * I4: allow / deny overrides with expiry, audited, applied before rate limits and detectors.
 */
function verifyOverrides(authHeaders, validKey, timestamp) {
  const projectId = createProject(authHeaders, `E2E Override Project ${timestamp}`);
  const endpoint = `/override/check-${timestamp}`;
  const policy = projectId && createPolicy(authHeaders, projectId, {
    name: 'Override Window', endpoint, algorithmType: 'ANCHORED_WINDOW',
    algorithmConfig: { limit: 2, windowMs: 60000 }, keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN',
  });
  if (!policy) {
    check(null, { 'overrides: setup policy created': () => false });
    return;
  }
  const createOverride = (o) => http.post(`${BASE_URL}/overrides`, JSON.stringify(o), { headers: authHeaders });
  const inOneHour = new Date(Date.now() + 3600 * 1000).toISOString();

  const deny = createOverride({ type: 'DENY', dimension: 'IP', value: '198.51.100.0/28', reason: 'k6 abuse test', expiresAt: inOneHour });
  check(deny, {
    'overrides: deny created with audit fields': (r) => r.status === 201 && r.json('active') === true && String(r.json('createdBy')).includes('@'),
  });
  const denied = gatewayCheck(validKey, { endpoint, projectId, clientIp: '198.51.100.5' });
  check(denied, {
    'overrides: deny refuses with 429 and OVERRIDE_DENY': (r) => r.status === 429 && JSON.stringify(reasonsOf(r)) === '["OVERRIDE_DENY"]',
    'overrides: deny Retry-After bounded by expiry (<= 1 hour)': (r) => Number(r.headers['Retry-After']) >= 1 && Number(r.headers['Retry-After']) <= 3600,
  });

  createOverride({ type: 'ALLOW', dimension: 'USER_ID', value: `vip-${timestamp}`, reason: 'k6 trusted user' });
  let allowedCount = 0;
  for (let i = 0; i < 5; i++) {
    const r = gatewayCheck(validKey, { endpoint, projectId, clientIp: '203.0.113.90', userId: `vip-${timestamp}` });
    if (r.status === 200 && JSON.stringify(reasonsOf(r)) === '["OVERRIDE_ALLOW"]') allowedCount++;
  }
  check(allowedCount, { 'overrides: allow skips the policy limit (5/5 over a limit of 2)': (n) => n === 5 });

  const both = gatewayCheck(validKey, { endpoint, projectId, clientIp: '198.51.100.6', userId: `vip-${timestamp}` });
  check(both, { 'overrides: deny wins over allow': (r) => r.status === 429 && (reasonsOf(r) || []).includes('OVERRIDE_DENY') });

  check(createOverride({ type: 'DENY', dimension: 'IP', value: 'not-an-ip' }), { 'overrides: invalid IP rejected (400)': (r) => r.status === 400 });
  check(createOverride({ type: 'DENY', dimension: 'API_KEY', value: 'limitzz_notmine000000000000000' }), { 'overrides: foreign API key rejected (400)': (r) => r.status === 400 });
  check(createOverride({ type: 'DENY', dimension: 'USER_ID', value: 'x', expiresAt: '2020-01-01T00:00:00Z' }), { 'overrides: past expiry rejected (400)': (r) => r.status === 400 });

  const listed = http.get(`${BASE_URL}/overrides`, { headers: authHeaders });
  check(listed, { 'overrides: list shows active overrides': (r) => r.status === 200 && r.json('content').length >= 2 });

  const revoked = http.del(`${BASE_URL}/overrides/${deny.json('id')}`, null, { headers: authHeaders });
  check(revoked, { 'overrides: revoke records who and when': (r) => r.status === 200 && r.json('active') === false && r.json('revokedBy') !== null });
  const afterRevoke = gatewayCheck(validKey, { endpoint, projectId, clientIp: '198.51.100.5' });
  check(afterRevoke, { 'overrides: revoked deny no longer applies': (r) => r.status === 200 });
  const history = http.get(`${BASE_URL}/overrides?includeInactive=true`, { headers: authHeaders });
  check(history, { 'overrides: audit history keeps revoked overrides': (r) => r.status === 200 && r.json('content').some((o) => o.revokedAt !== null) });
}

// ---------------------------------------------------------------------------------------------
// I5 / I6 / I8 / I9 abuse detection. Platform detectors run in SHADOW by default: responses must not
// change, and findings must appear on the operator watchlist (GET /actuator/watchlist).
// ---------------------------------------------------------------------------------------------

function watchlist() {
  const r = http.get(`${BASE_URL}/actuator/watchlist?limit=500`);
  return r.status === 200 ? r.json() : [];
}

function watched(entries, type, reason, subject) {
  return entries.some((e) => e.type === type && e.reasons && e.reasons[reason] > 0 && (subject === undefined || e.subject === subject));
}

function hex64(seed) {
  let out = '';
  let n = seed;
  while (out.length < 64) {
    n = (n * 1103515245 + 12345) % 2147483648;
    out += n.toString(16).padStart(8, '0');
  }
  return out.slice(0, 64);
}

function demoBrowser(timestamp, tag, extra) {
  return Object.assign({
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    'Accept-Language': `en-US,x-k6-${tag}-${timestamp}`,
  }, extra || {});
}

function demoCall(headers) {
  return http.post(`${BASE_URL}/test/rate-limit/check`, JSON.stringify({ endpoint: '/demo/anchored-window' }), {
    headers, jar: new http.CookieJar(),
  });
}

/** I5: identity churn per device and per device signal, tampered / malformed / disagreeing / copied tokens. */
function verifyGuestAbuse(timestamp) {
  // Churn per device: 7 brand-new identities from one device (limit 5 per hour), all still served (shadow)
  let served = 0;
  for (let i = 0; i < 7; i++) {
    if (demoCall(demoBrowser(timestamp, 'churn', { 'X-Forwarded-For': '203.0.113.120' })).status === 200) served++;
  }
  check(served, { 'abuse: identity churn in shadow never refuses (7/7 served)': (n) => n === 7 });

  // Churn per device signal: new identities from 7 different networks but one device summary
  const signal = `ds1.${hex64(timestamp)}`;
  for (let i = 0; i < 7; i++) {
    demoCall(demoBrowser(timestamp, 'signal', { 'X-Forwarded-For': `198.51.${100 + i}.20`, 'X-Device-Signals': signal }));
  }

  // Token anomalies
  const first = demoCall(demoBrowser(timestamp, 'tokens', { 'X-Forwarded-For': '203.0.113.121' }));
  const second = demoCall(demoBrowser(timestamp, 'tokens', { 'X-Forwarded-For': '203.0.113.121' }));
  const t1 = first.headers['X-Guest-Token'];
  const t2 = second.headers['X-Guest-Token'];
  const parts = (t1 || '').split('.');
  const forged = `v2.${parts[1]}.${parts[2]}.${parts[3]}.${'A'.repeat(43)}`;
  const tampered = demoCall(demoBrowser(timestamp, 'tokens', { 'X-Forwarded-For': '203.0.113.121', Cookie: `lz_gid=${forged}` }));
  demoCall(demoBrowser(timestamp, 'tokens', { 'X-Forwarded-For': '203.0.113.121', Cookie: 'lz_gid=not-a-token' }));
  demoCall(demoBrowser(timestamp, 'tokens', { 'X-Forwarded-For': '203.0.113.121', Cookie: `lz_gid=${t1}`, 'X-Guest-Token': t2 }));
  // Same token from a different browser build: copied to another client
  const copied = demoCall(demoBrowser(timestamp, 'other-browser', {
    'X-Forwarded-For': '203.0.113.121', Cookie: `lz_gid=${t1}`,
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/133.0',
  }));
  check(tampered, { 'abuse: tampered token in shadow is replaced, not refused': (r) => r.status === 200 && r.headers['X-Guest-Token'] !== forged });
  check(copied, { 'abuse: copied token keeps its identity in shadow': (r) => r.status === 200 && r.headers['X-Guest-Token'].split('.')[1] === parts[1] });

  const entries = watchlist();
  const guestId = parts[1];
  check(entries, {
    'watch: device marked for identity churn': (e) => watched(e, 'DEVICE', 'IDENTITY_CHURN'),
    'watch: device signal marked for identity churn': (e) => watched(e, 'DEVICE_SIGNAL', 'IDENTITY_CHURN', signal),
    'watch: tampered token marked': (e) => watched(e, 'DEVICE', 'TOKEN_TAMPERED'),
    'watch: malformed token marked': (e) => watched(e, 'DEVICE', 'TOKEN_MALFORMED'),
    'watch: disagreeing token copies marked': (e) => watched(e, 'DEVICE', 'TOKEN_COPIES_DISAGREE'),
    'watch: token from another client marked': (e) => watched(e, 'GUEST', 'TOKEN_FOREIGN_DEVICE', guestId),
  });
}

/** I6: disposable, undeliverable and alias emails, and sign-up velocity are watched (shadow: sign-ups succeed). */
function verifySignupAbuse(timestamp) {
  const register = (email, tag, ip) => http.post(`${BASE_URL}/auth/register`, JSON.stringify({
    name: 'Abuse Test', email, password: 'P@ssword123!',
  }), { headers: demoBrowser(timestamp, tag, { 'X-Forwarded-For': ip }) });

  const disposable = register(`k6_${timestamp}@mailinator.com`, 'su-disp', '192.0.2.11');
  const undeliverable = register(`k6_${timestamp}@example.com`, 'su-null', '192.0.2.12');
  const original = register(`k6.alias.${timestamp}@gmail.com`, 'su-alias1', '192.0.2.13');
  const alias = register(`k6alias${timestamp}+promo@googlemail.com`, 'su-alias2', '192.0.2.14');
  check(disposable, { 'signup: disposable email allowed in shadow': (r) => r.status === 201 });
  check(original, { 'signup: original address registered': (r) => r.status === 201 });
  check(alias, { 'signup: alias allowed in shadow': (r) => r.status === 201 });

  const entries = watchlist();
  check(entries, {
    'watch: disposable email domain marked': (e) => watched(e, 'EMAIL_DOMAIN', 'DISPOSABLE_EMAIL', 'mailinator.com'),
    'watch: undeliverable domain (null MX) marked': (e) => watched(e, 'EMAIL_DOMAIN', 'UNDELIVERABLE_EMAIL', 'example.com'),
    'watch: email alias marked': (e) => watched(e, 'EMAIL_DOMAIN', 'EMAIL_ALIAS', 'googlemail.com'),
    'watch: sign-up velocity per device marked': (e) => watched(e, 'DEVICE', 'SIGNUP_VELOCITY'),
    'watch: long-window device limit marked': (e) => watched(e, 'DEVICE', 'SIGNUP_DEVICE_LIMIT'),
  });
  check(undeliverable, { 'signup: undeliverable email allowed in shadow': (r) => r.status === 201 });
}

/** I8: the edge's TLS fingerprint separates clients that look alike; client-sent values are stripped by the edge. */
function verifyTlsFingerprint(timestamp) {
  const left = (r) => Number(r.headers['X-Guest-Quota-Remaining']);
  const ja4a = 't13d1516h2_8daaf6152771_02713d6af862';
  const ja4b = 't13d1715h2_5b57614c22b0_3d5424432f57';
  const a = demoCall(demoBrowser(timestamp, 'ja4', { 'X-Forwarded-For': '203.0.113.130', 'X-JA4': ja4a }));
  const b = demoCall(demoBrowser(timestamp, 'ja4', { 'X-Forwarded-For': '203.0.113.130', 'X-JA4': ja4b }));
  check(b, { 'tls: a different JA4 is a different device (fresh device budget)': (r) => left(r) === left(a) });

  const edge = __ENV.EDGE_URL;
  if (!edge) return;
  const viaEdge = (ja4) => http.post(`${edge}/test/rate-limit/check`, JSON.stringify({ endpoint: '/demo/anchored-window' }), {
    headers: demoBrowser(timestamp, 'ja4-edge', { 'X-JA4': ja4 }), jar: new http.CookieJar(),
  });
  const e1 = viaEdge(ja4a);
  const e2 = viaEdge(ja4b);
  check(e2, { 'tls: client-sent JA4 is stripped at the edge (same device budget)': (r) => left(r) === left(e1) - 1 });
}

/** I9: device fingerprints in /v1/check count only for accounts that opted in. */
function verifyDeviceSignalsOptIn(authHeaders, validKey, timestamp) {
  const projectId = createProject(authHeaders, `E2E Device Project ${timestamp}`);
  const endpoint = `/device/check-${timestamp}`;
  const policy = projectId && createPolicy(authHeaders, projectId, {
    name: 'Device Window', endpoint, algorithmType: 'ANCHORED_WINDOW',
    algorithmConfig: { limit: 100, windowMs: 60000 }, keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN',
  });
  if (!policy) return;
  const device = `ds1.${hex64(timestamp + 7)}`;
  const check1 = () => gatewayCheck(validKey, { endpoint, projectId, clientIp: '203.0.113.140', deviceFingerprint: device });

  const platformRejected = http.put(`${BASE_URL}/customers/me/protection`,
    JSON.stringify({ signalModes: { IDENTITY_CHURN: 'ENFORCE' } }), { headers: authHeaders });
  check(platformRejected, { 'device: platform signals cannot be set per account (400)': (r) => r.status === 400 });

  const override = http.post(`${BASE_URL}/overrides`, JSON.stringify({ type: 'DENY', dimension: 'DEVICE', value: device, reason: 'k6 device' }), { headers: authHeaders });
  check(override, { 'device: DEVICE override created': (r) => r.status === 201 });
  check(check1(), { 'device: ignored while the account has not opted in': (r) => r.status === 200 });

  const optIn = http.put(`${BASE_URL}/customers/me/protection`, JSON.stringify({ signalModes: {}, deviceSignals: true }), { headers: authHeaders });
  check(optIn, { 'device: opt-in stored': (r) => r.status === 200 && r.json('deviceSignals') === true });
  check(check1(), { 'device: opted-in DEVICE override applies (429 OVERRIDE_DENY)': (r) => r.status === 429 && (reasonsOf(r) || []).includes('OVERRIDE_DENY') });
  check(gatewayCheck(validKey, { endpoint, projectId, deviceFingerprint: 'not-a-fingerprint' }), { 'device: malformed fingerprint rejected (400)': (r) => r.status === 400 });

  http.del(`${BASE_URL}/overrides/${override.json('id')}`, null, { headers: authHeaders });
  http.put(`${BASE_URL}/customers/me/protection`, JSON.stringify({ signalModes: {} }), { headers: authHeaders });
}


// =============================================================================================
// A1-A8 adaptive protection: deterministic checks (run once in setup on the main tenant). Detectors are
// switched to ENFORCE per policy so the rest of the tenant keeps the global SHADOW default.
// =============================================================================================

const ENFORCE_ALL = { TRAFFIC_ANOMALY: 'ENFORCE', TEMPORARY_BAN: 'ENFORCE', CREDENTIAL_STUFFING: 'ENFORCE', ENUMERATION: 'ENFORCE', RED_ZONE: 'ENFORCE' };

function detectorReasons(r) {
  return (reasonsOf(r) || []).filter((x) => DETECTOR_REASONS.includes(x));
}

function firewallStatus() {
  const r = http.get(`${BASE_URL}/actuator/firewall`);
  return r.status === 200 ? r.json() : null;
}

function feedback(apiKey, body) {
  return http.post(`${BASE_URL}/v1/feedback`, JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey, 'X-Forwarded-For': ALLOWED_CALLER_IP },
  });
}

function verifyAdaptiveProtection(authHeaders, validKey, timestamp) {
  const projectId = createProject(authHeaders, `E2E Firewall Project ${timestamp}`);
  if (!projectId) return;
  const mk = (name, endpoint, algorithmConfig, signalModes, algorithmType) => createPolicy(authHeaders, projectId, {
    name, endpoint, algorithmType: algorithmType || 'ANCHORED_WINDOW', algorithmConfig, keyStrategy: { type: 'IP' },
    failMode: 'FAIL_OPEN', protection: signalModes ? { signalModes } : undefined,
  });
  const shadowEp = `/fw/shadow-${timestamp}`;
  const enforceEp = `/fw/enforce-${timestamp}`;
  const loginEp = `/fw/${timestamp}/login`;
  const ordersEp = `/fw/orders-${timestamp}`;
  mk('FW Shadow', shadowEp, { limit: 2, windowMs: 60000 }, null);
  mk('FW Enforce', enforceEp, { limit: 2, windowMs: 60000 }, ENFORCE_ALL);
  mk('FW Login', loginEp, { limit: 500, windowMs: 60000 }, Object.assign({ SENSITIVE_ROUTE_GUARD: 'OFF' }, ENFORCE_ALL));
  mk('FW Orders', ordersEp, { limit: 500, windowMs: 60000 }, ENFORCE_ALL);
  const call = (endpoint, clientIp, extra) => gatewayCheck(validKey, Object.assign({ endpoint, projectId, clientIp }, extra || {}));

  // Settings: the new tenant signals are listed; the platform signal LOAD_SHED cannot be set per account
  const settings = http.get(`${BASE_URL}/customers/me/protection`, { headers: authHeaders });
  check(settings, {
    'firewall: account settings list the new detectors (SHADOW by default)': (r) => r.status === 200
      && ['TRAFFIC_ANOMALY', 'TEMPORARY_BAN', 'CREDENTIAL_STUFFING', 'ENUMERATION', 'RED_ZONE'].every((x) => r.json(`effectiveModes.${x}`) === 'SHADOW' || r.json(`globalDefaults.${x}`) === 'SHADOW'),
  });
  check(http.put(`${BASE_URL}/customers/me/protection`, JSON.stringify({ signalModes: { LOAD_SHED: 'ENFORCE' } }), { headers: authHeaders }), {
    'firewall: LOAD_SHED is platform-only (400 per account)': (r) => r.status === 400,
  });
  check(call(shadowEp, '203.0.113.150', { path: '/' + 'x'.repeat(2050) }), { 'firewall: path longer than 2048 rejected (400)': (r) => r.status === 400 });

  // A3 bans in SHADOW: hammering past the limit is recorded but never changes a response
  const shadowIp = `198.18.${timestamp % 200}.10`;
  let shadowDetector = 0;
  for (let i = 0; i < 70; i++) { if (detectorReasons(call(shadowEp, shadowIp)).length > 0) shadowDetector++; }
  check(shadowDetector, { 'firewall: shadow ban never shows in responses (0 of 70)': (n) => n === 0 });

  // A3 bans in ENFORCE: 60 refusals within a minute raise a ban; the next check is refused with TEMPORARY_BAN
  const banIp = `198.18.${timestamp % 200}.11`;
  for (let i = 0; i < 65; i++) call(enforceEp, banIp);
  const banned = call(enforceEp, banIp);
  check(banned, {
    'firewall: repeated refusals raise a temporary ban (429 TEMPORARY_BAN)': (r) => r.status === 429 && (reasonsOf(r) || [])[0] === 'TEMPORARY_BAN',
    'firewall: ban Retry-After is the first ban length (<= 60 s)': (r) => Number(r.headers['Retry-After']) > 0 && Number(r.headers['Retry-After']) <= 60,
  });
  check(call(enforceEp, `198.18.${timestamp % 200}.12`), { 'firewall: another caller is unaffected by the ban': (r) => r.status === 200 });
  const zones = http.get(`${BASE_URL}/red-zones`, { headers: authHeaders });
  check(zones, {
    'firewall: the ban created an ELEVATED red zone with the ban listed': (r) => r.status === 200
      && r.json().some((z) => z.value === banIp && z.level === 'ELEVATED' && z.bannedUntil && z.banReason === 'TEMPORARY_BAN'),
  });
  const cleared = http.del(`${BASE_URL}/red-zones?dimension=IP&value=${banIp}&note=k6`, null, { headers: authHeaders });
  check(cleared, { 'firewall: operator clear removes the zone and the ban': (r) => r.status === 200 && r.json('cleared') === true });
  sleep(0.2);
  const afterClear = call(enforceEp, banIp);
  check(afterClear, { 'firewall: cleared caller is no longer banned (only the policy limit applies)': (r) => !(reasonsOf(r) || []).includes('TEMPORARY_BAN') });

  // A7 operator pins: CRITICAL blocks even on a SHADOW policy; ELEVATED halves the limit
  const pinIp = `198.18.${timestamp % 200}.20`;
  const pin = (level) => http.put(`${BASE_URL}/red-zones`, JSON.stringify({ dimension: 'IP', value: pinIp, level, reason: 'k6 pin' }), { headers: authHeaders });
  check(pin('CRITICAL'), { 'firewall: pin CRITICAL accepted': (r) => r.status === 200 && r.json('pinned') === true && r.json('action') === 'BLOCK' });
  check(call(shadowEp, pinIp), { 'firewall: pinned CRITICAL blocks even in SHADOW (429 RED_ZONE)': (r) => r.status === 429 && (reasonsOf(r) || [])[0] === 'RED_ZONE' });
  check(pin('ELEVATED'), { 'firewall: pin ELEVATED accepted (THROTTLE)': (r) => r.status === 200 && r.json('action') === 'THROTTLE' });
  sleep(0.2);
  const throttled = call(`/fw/orders-${timestamp}`, pinIp);
  check(throttled, { 'firewall: ELEVATED zone halves the limit and says RED_ZONE': (r) => r.status === 200 && r.headers['X-Ratelimit-Limit'] === '250' && (reasonsOf(r) || []).includes('RED_ZONE') });
  check(http.put(`${BASE_URL}/red-zones`, JSON.stringify({ dimension: 'IP', value: pinIp, level: 'NONE' }), { headers: authHeaders }), { 'firewall: pin NONE rejected (400)': (r) => r.status === 400 });
  http.del(`${BASE_URL}/red-zones?dimension=IP&value=${pinIp}`, null, { headers: authHeaders });
  sleep(1);
  const history = http.get(`${BASE_URL}/red-zones/history?size=50`, { headers: authHeaders });
  check(history, { 'firewall: history records the pin, the clear and the detector change': (r) => r.status === 200
    && ['OPERATOR_PIN', 'OPERATOR_CLEAR', 'TEMPORARY_BAN'].every((x) => r.json('content').some((e) => e.reason === x)) });

  // A4 feedback: linked once to the caller's own decision; unknown, reused or missing key are handled
  const fbIp = `198.18.${timestamp % 200}.30`;
  const decided = call(ordersEp, fbIp, { path: `${ordersEp}/1` });
  const decisionId = decided.json('decisionId');
  check(feedback(validKey, { decisionId, statusCode: 200 }), { 'feedback: 202 linked to the decision': (r) => r.status === 202 && r.json('linked') === true });
  check(feedback(validKey, { decisionId, statusCode: 200 }), { 'feedback: a decision can be reported once (second is not linked)': (r) => r.status === 202 && r.json('linked') === false });
  check(feedback(validKey, { decisionId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', outcome: 'SUCCESS' }), { 'feedback: unknown decision accepted but not linked': (r) => r.status === 202 && r.json('linked') === false });
  check(feedback(null, { decisionId, outcome: 'SUCCESS' }), { 'feedback: missing API key 401': (r) => r.status === 401 });
  check(feedback(validKey, { decisionId: 'nope' }), { 'feedback: invalid body 400': (r) => r.status === 400 });

  // A5 credential stuffing: one IP, many usernames, failures reported -> CREDENTIAL_STUFFING
  const csIp = `198.18.${timestamp % 200}.40`;
  let csRefused = null;
  for (let i = 0; i < 15 && !csRefused; i++) {
    const r = call(loginEp, csIp, { userId: `victim_${timestamp}_${i}` });
    if (r.status === 429) { csRefused = r; break; }
    feedback(validKey, { decisionId: r.json('decisionId'), outcome: 'FAILURE' });
  }
  if (!csRefused) csRefused = call(loginEp, csIp, { userId: `victim_${timestamp}_x` });
  check(csRefused, { 'firewall: credential stuffing refused (CREDENTIAL_STUFFING)': (r) => r.status === 429 && (reasonsOf(r) || []).includes('CREDENTIAL_STUFFING') });
  // One user mistyping a password a few times stays allowed
  const typoIp = `198.18.${timestamp % 200}.41`;
  let typoOk = 0;
  for (let i = 0; i < 6; i++) {
    const r = call(loginEp, typoIp, { userId: `alice_${timestamp}` });
    if (r.status === 200) typoOk++;
    feedback(validKey, { decisionId: r.json('decisionId'), outcome: i < 5 ? 'FAILURE' : 'SUCCESS' });
  }
  check(typoOk, { 'firewall: one user failing 5 times is not credential stuffing (6/6 allowed)': (n) => n === 6 });

  // A6 enumeration: walking IDs refuses with ENUMERATION_SUSPECTED; random IDs do not
  const enIp = `198.18.${timestamp % 200}.50`;
  let enRefused = null;
  for (let i = 0; i < 30; i++) {
    const r = call(ordersEp, enIp, { path: `${ordersEp}/${5000 + i}` });
    if (r.status === 429) { enRefused = r; break; }
  }
  check(enRefused, { 'firewall: sequential ID walk refused (ENUMERATION_SUSPECTED)': (r) => r !== null && (reasonsOf(r) || []).includes('ENUMERATION_SUSPECTED') });
  const browseIp = `198.18.${timestamp % 200}.51`;
  let browseOk = 0;
  for (let i = 0; i < 30; i++) {
    if (call(ordersEp, browseIp, { path: `${ordersEp}/${Math.floor(Math.random() * 900000) + 1000}` }).status === 200) browseOk++;
  }
  check(browseOk, { 'firewall: random ID browsing is not enumeration (30/30 allowed)': (n) => n === 30 });

  // Operator view
  const status = firewallStatus();
  check(status, { 'firewall: /actuator/firewall reports load shedding, caches and Redis memory': (st) => st !== null
    && st.loadShed && st.loadShed.mode && st.redis && st.redis.usedMemoryBytes > 0 && st.redZoneHistory });
}

// =============================================================================================
// E1 attack simulator. A dedicated tenant sets every detector to ENFORCE, so each response tells whether a
// detector caught the request. Legitimate traffic runs from the start (baselines are learned before the
// attacks) and on the same routes, so false positives are measured where they would really happen.
// =============================================================================================

const EVAL_ROUTES = {
  catalog: { endpoint: '/eval/catalog', algorithmType: 'TOKEN_BUCKET', algorithmConfig: { capacity: 3000, refillRate: 1000, refillIntervalMs: 1000, ttlMs: 60000 } },
  login: { endpoint: '/eval/login', algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 1000, windowMs: 60000 } },
  orders: { endpoint: '/eval/orders', algorithmType: 'TOKEN_BUCKET', algorithmConfig: { capacity: 600, refillRate: 100, refillIntervalMs: 1000, ttlMs: 60000 } },
  burst: { endpoint: '/eval/burst', algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 30, windowMs: 10000 } },
  pages: { endpoint: '/eval/pages', algorithmType: 'TOKEN_BUCKET', algorithmConfig: { capacity: 300, refillRate: 5, refillIntervalMs: 1000, ttlMs: 60000 } },
};

function evalSetup(timestamp) {
  const ip = `10.97.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 250) + 1}`;
  const email = `e2e_eval_${timestamp}@test.com`;
  const base = { 'Content-Type': 'application/json', 'X-Forwarded-For': ip };
  http.post(`${BASE_URL}/auth/register`, JSON.stringify({ name: 'E2E Eval', email, password: 'P@ssword123!' }), { headers: base });
  const login = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password: 'P@ssword123!' }), { headers: base });
  if (login.status !== 200) return null;
  const auth = Object.assign({ Authorization: `Bearer ${login.json('token')}` }, base);
  const projectId = createProject(auth, `E2E Eval ${timestamp}`);
  for (const name of Object.keys(EVAL_ROUTES)) {
    const route = EVAL_ROUTES[name];
    createPolicy(auth, projectId, { name: `Eval ${name}`, endpoint: route.endpoint, algorithmType: route.algorithmType,
      algorithmConfig: route.algorithmConfig, keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN' });
  }
  const key = http.post(`${BASE_URL}/api-keys`, JSON.stringify({ name: 'Eval Key' }), { headers: auth });
  // Every detector enforced for this tenant; the sensitive-route guard is off so A5 is measured on its own
  const modes = http.put(`${BASE_URL}/customers/me/protection`,
    JSON.stringify({ signalModes: Object.assign({ SENSITIVE_ROUTE_GUARD: 'OFF' }, ENFORCE_ALL) }), { headers: auth });
  check(modes, { 'eval: tenant detectors set to ENFORCE': (r) => r.status === 200 });
  const status = firewallStatus();
  if (status && status.redis) {
    evalRedisMemoryStart.add(status.redis.usedMemoryBytes || 0);
    evalRedisKeysStart.add(status.redis.keys || 0);
  }
  const run = Math.floor(Math.random() * 200);
  return { apiKey: key.status === 201 ? key.json('rawKey') : null, projectId, run, auth };
}

function evalCheck(data, route, clientIp, extra, scenario) {
  const body = Object.assign({ endpoint: EVAL_ROUTES[route].endpoint, projectId: data.evaluation.projectId, clientIp }, extra || {});
  const r = http.post(`${BASE_URL}/v1/check`, JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'X-API-Key': data.evaluation.apiKey }, tags: { scenario, route },
  });
  evalCheckLatency.add(r.timings.duration, { scenario });
  e2e5xxErrors.add(r.status >= 500);
  return r;
}

function evalFeedback(data, r, body) {
  const id = jsonBody(r) && jsonBody(r).decisionId;
  if (!id || r.status !== 200) return;
  http.post(`${BASE_URL}/v1/feedback`, JSON.stringify(Object.assign({ decisionId: id }, body)), {
    headers: { 'Content-Type': 'application/json', 'X-API-Key': data.evaluation.apiKey }, tags: { scenario: 'feedback' },
  });
}

// Per-VU first detection (time-to-detect is measured from the scenario's start)
const firstDetection = {};

function recordAttack(scenario, detected, blocked) {
  evalDetected.add(detected, { scenario });
  evalBlocked.add(blocked, { scenario });
  if (detected && !firstDetection[scenario]) {
    firstDetection[scenario] = true;
    evalTimeToDetect.add(Date.now() - exec.scenario.startTime, { scenario });
  }
}

function recordAttackResponse(scenario, r) {
  const found = detectorReasons(r);
  recordAttack(scenario, found.length > 0, r.status === 429 && found.length > 0);
}

function ready(data) {
  return data && data.evaluation && data.evaluation.apiKey;
}

/** Legitimate profile: shared NAT, mobile IP churn, logins with typos, random-ID browsing with some 404s. */
export function evalLegit(data) {
  if (!ready(data)) return;
  const run = data.evaluation.run;
  const roll = Math.random();
  let route;
  let r;
  if (roll < 0.25) {
    route = 'catalog'; // shared NAT: many users behind one carrier-grade NAT address
    r = evalCheck(data, route, `100.64.${run}.1`, { userId: `nat_user_${Math.floor(Math.random() * 300)}` }, 'eval_legit');
  } else if (roll < 0.5) {
    route = 'catalog'; // mobile user changing IP on every request
    r = evalCheck(data, route, `100.72.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`, { userId: `mobile_${Math.floor(Math.random() * 20)}` }, 'eval_legit');
  } else if (roll < 0.7) {
    route = 'login'; // each user from their own address, 10% wrong passwords
    const user = Math.floor(Math.random() * 2000);
    r = evalCheck(data, route, `100.80.${user % 250}.${Math.floor(user / 250) + 1}`, { userId: `member_${user}` }, 'eval_legit');
    evalFeedback(data, r, { outcome: Math.random() < 0.1 ? 'FAILURE' : 'SUCCESS' });
  } else {
    route = 'orders'; // random order IDs, 10% not found
    const user = Math.floor(Math.random() * 500);
    const id = Math.floor(Math.random() * 900000) + 1000;
    r = evalCheck(data, route, `100.90.${user % 250}.${Math.floor(user / 250) + 1}`, { userId: `buyer_${user}`, path: `/eval/orders/${id}` }, 'eval_legit');
    evalFeedback(data, r, { statusCode: Math.random() < 0.1 ? 404 : 200 });
  }
  const found = detectorReasons(r);
  for (const reason of found) evalLegitReasons.add(1, { route, reason });
  evalLegitRefused.add(r.status === 429 && (found.length > 0 || (reasonsOf(r) || []).includes('TRAFFIC_ANOMALY')), { route });
  evalLegitFlagged.add(found.length > 0, { route });
}

/** Free-tier abuse: a guest clearing cookies on every visit (platform IDENTITY_CHURN, SHADOW: seen on the watchlist). */
export function attackCookieClearing(data) {
  if (!ready(data)) return;
  const range = `198.18.${data.evaluation.run}`;
  demoCall(demoBrowser(data.evaluation.run, 'eval-cookie', { 'X-Forwarded-For': `${range}.77` }));
  const entries = watchlist();
  const seen = entries.some((e) => e.reasons && e.reasons.IDENTITY_CHURN > 0
    && (e.subject === `${range}.0/24` || (e.type === 'DEVICE' && Date.parse(e.firstSeen) >= exec.scenario.startTime)));
  recordAttack('atk_cookie_clearing', seen, false);
}

/** Credential stuffing: one address, a new username per attempt, failures reported through /v1/feedback. */
export function attackCredentialStuffing(data) {
  if (!ready(data)) return;
  const r = evalCheck(data, 'login', `198.19.${data.evaluation.run}.10`, { userId: `victim_${Math.floor(Math.random() * 1e9)}` }, 'atk_credential_stuffing');
  recordAttackResponse('atk_credential_stuffing', r);
  evalFeedback(data, r, { outcome: Math.random() < 0.95 ? 'FAILURE' : 'SUCCESS' });
}

/** Fast bursty bot: 100 requests per second from one address, ignoring every 429. */
export function attackBurstBot(data) {
  if (!ready(data)) return;
  const r = evalCheck(data, 'burst', `198.19.${data.evaluation.run}.20`, {}, 'atk_burst_bot');
  recordAttackResponse('atk_burst_bot', r);
}

/** Slow-and-low scraper: 4 requests per second, every one a page never seen before. */
export function attackSlowScraper(data) {
  if (!ready(data)) return;
  const slug = Math.random().toString(36).slice(2, 12);
  const r = evalCheck(data, 'pages', `198.19.${data.evaluation.run}.30`, { path: `/eval/pages/${slug}` }, 'atk_slow_scraper');
  recordAttackResponse('atk_slow_scraper', r);
}

let enumerationNext = 100000;
/** Sequential ID enumeration: /eval/orders/100000, 100001, ... with mostly 404s reported back. */
export function attackEnumeration(data) {
  if (!ready(data)) return;
  const id = enumerationNext++;
  const r = evalCheck(data, 'orders', `198.19.${data.evaluation.run}.40`, { path: `/eval/orders/${id}` }, 'atk_enumeration');
  recordAttackResponse('atk_enumeration', r);
  evalFeedback(data, r, { statusCode: Math.random() < 0.8 ? 404 : 200 });
}

/** Distributed low-rate attack: 400 addresses, each well under its own limit, flooding one route together. */
export function attackDistributed(data) {
  if (!ready(data)) return;
  const n = Math.floor(Math.random() * 400);
  const r = evalCheck(data, 'catalog', `198.19.${100 + (n % 100)}.${Math.floor(n / 100) + 100}`, { userId: `bot_${n}` }, 'atk_distributed');
  recordAttackResponse('atk_distributed', r);
}

export function teardown(data) {
  if (MODE === 'chaos') {
    chaosTeardown(data);
    return;
  }
  if (!data || !data.evaluation) return;
  const status = firewallStatus();
  if (status && status.redis) {
    evalRedisMemoryEnd.add(status.redis.usedMemoryBytes || 0);
    evalRedisKeysEnd.add(status.redis.keys || 0);
  }
}

// =============================================================================================
// E3 chaos traffic. k6/chaos.sh stops and slows Redis and PostgreSQL while this runs; every response must be
// a decision (200 / 429 / 403 quota) or a deliberate refusal, never a 5xx.
// =============================================================================================

function chaosSetup() {
  const timestamp = Date.now();
  const ip = `10.96.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 250) + 1}`;
  const email = `e2e_chaos_${timestamp}@test.com`;
  const base = { 'Content-Type': 'application/json', 'X-Forwarded-For': ip };
  http.post(`${BASE_URL}/auth/register`, JSON.stringify({ name: 'E2E Chaos', email, password: 'P@ssword123!' }), { headers: base });
  const login = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password: 'P@ssword123!' }), { headers: base });
  const auth = Object.assign({ Authorization: `Bearer ${login.json('token')}` }, base);
  const projectId = createProject(auth, `E2E Chaos ${timestamp}`);
  const mk = (name, endpoint, failMode, limit) => createPolicy(auth, projectId, {
    name, endpoint, algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit, windowMs: 10000 }, keyStrategy: { type: 'IP' }, failMode,
  });
  mk('Chaos Open', '/chaos/open', 'FAIL_OPEN', 1000);
  mk('Chaos Closed', '/chaos/closed', 'FAIL_CLOSED', 1000);
  mk('Chaos Attack', '/chaos/attack', 'FAIL_OPEN', 5);
  const key = http.post(`${BASE_URL}/api-keys`, JSON.stringify({ name: 'Chaos Key' }), { headers: auth });
  http.put(`${BASE_URL}/customers/me/protection`, JSON.stringify({ signalModes: ENFORCE_ALL }), { headers: auth });
  return { chaos: { apiKey: key.json('rawKey'), projectId, run: Math.floor(Math.random() * 200) } };
}

export function chaosTraffic(data) {
  const c = data.chaos;
  const roll = Math.random();
  let kind;
  let r;
  const check1 = (endpoint, clientIp, extra) => http.post(`${BASE_URL}/v1/check`,
    JSON.stringify(Object.assign({ endpoint, projectId: c.projectId, clientIp }, extra || {})),
    { headers: { 'Content-Type': 'application/json', 'X-API-Key': c.apiKey }, timeout: '20s' });
  if (roll < 0.35) {
    kind = 'check_open';
    r = check1('/chaos/open', `100.64.${c.run}.${Math.floor(Math.random() * 250) + 1}`);
  } else if (roll < 0.55) {
    kind = 'check_closed';
    r = check1('/chaos/closed', `100.65.${c.run}.${Math.floor(Math.random() * 250) + 1}`);
  } else if (roll < 0.8) {
    // A fresh group of 4 attackers every 10 s keeps raising bans and red zones, i.e. history rows for the queue
    kind = 'check_attack';
    const slot = Math.floor(Date.now() / 10000) % 250;
    r = check1('/chaos/attack', `198.18.${slot}.${Math.floor(Math.random() * 4) + 1}`);
  } else if (roll < 0.9) {
    kind = 'feedback';
    const decided = check1('/chaos/open', `100.66.${c.run}.9`);
    const id = jsonBody(decided) && jsonBody(decided).decisionId;
    r = http.post(`${BASE_URL}/v1/feedback`, JSON.stringify({ decisionId: id || '01ARZ3NDEKTSV4RRFFQ69G5FAV', statusCode: 404 }),
      { headers: { 'Content-Type': 'application/json', 'X-API-Key': c.apiKey }, timeout: '20s' });
  } else {
    kind = 'demo';
    r = http.post(`${BASE_URL}/test/rate-limit/check`, JSON.stringify({ endpoint: '/demo/anchored-window' }), {
      headers: demoBrowser(c.run, 'chaos', { 'X-Forwarded-For': `100.67.${c.run}.${Math.floor(Math.random() * 250) + 1}` }), timeout: '20s',
    });
  }
  e2e5xxErrors.add(r.status >= 500 || r.status === 0);
  const reasons = reasonsOf(r) || [];
  chaosOutcomes.add(1, { kind, status: String(r.status), reason: reasons[0] || 'none' });
  check(r, {
    'chaos: no 5xx and no dropped connection': (x) => x.status > 0 && x.status < 500,
    'chaos: /v1/check answers with a decision (200 / 429 / quota 403)': (x) => !kind.startsWith('check') || isGatewayOutcome(x),
    'chaos: degraded answers follow the fail mode': (x) => !kind.startsWith('check')
      || !reasons.includes('SERVICE_DEGRADED_FAIL_OPEN') || x.status === 200,
    'chaos: fail-closed outage answers 429 with SERVICE_UNAVAILABLE_FAIL_CLOSED': (x) => kind !== 'check_closed'
      || !reasons.includes('SERVICE_UNAVAILABLE_FAIL_CLOSED') || x.status === 429,
  });
}

function chaosTeardown() {
  const status = firewallStatus();
  check(status, { 'chaos: backend still reports firewall status after the run': (s) => s !== null });
  if (status) {
    console.log(`chaos: red zone history ${JSON.stringify(status.redZoneHistory)}; load shed ${JSON.stringify(status.loadShed)}`);
  }
}

// =============================================================================================
// E2 evaluation report: appended by hand to docs/k6_benchmark_results.md; also written to k6/reports/.
// =============================================================================================

function metricValue(data, name, stat) {
  const m = data.metrics[name];
  if (!m || !m.values) return null;
  return m.values[stat] !== undefined ? m.values[stat] : null;
}

function fmt(v, digits, suffix) {
  if (v === null || v === undefined || Number.isNaN(v)) return 'n/a';
  return `${Number(v).toFixed(digits)}${suffix || ''}`;
}

function pct(v) {
  return v === null || v === undefined ? 'n/a' : `${(v * 100).toFixed(1)}%`;
}

function evaluationReport(data) {
  const baselineRps = Number(__ENV.BASELINE_RPS || 716.54);
  const baselineP95 = Number(__ENV.BASELINE_P95 || 7.33);
  const rps = metricValue(data, 'http_reqs', 'rate');
  const p95 = metricValue(data, 'http_req_duration', 'p(95)');
  const lines = [];
  lines.push(`#### Evaluation (E1 scenarios, E2 template) - ${new Date().toISOString()}`);
  lines.push('');
  lines.push('| Scenario | Detected (TPR) | Blocked | Time to detect (first / median) |');
  lines.push('| :--- | ---: | ---: | ---: |');
  for (const name of EVAL_SCENARIOS) {
    lines.push(`| ${name} | ${pct(metricValue(data, `eval_attack_detected{scenario:${name}}`, 'rate'))} | `
      + `${pct(metricValue(data, `eval_attack_blocked{scenario:${name}}`, 'rate'))} | `
      + `${fmt(metricValue(data, `eval_time_to_detect_ms{scenario:${name}}`, 'min') / 1000, 1, ' s')} / `
      + `${fmt(metricValue(data, `eval_time_to_detect_ms{scenario:${name}}`, 'med') / 1000, 1, ' s')} |`);
  }
  lines.push('');
  lines.push('| Legitimate profile | Refused by a detector (FPR) | Flagged (informational reason) |');
  lines.push('| :--- | ---: | ---: |');
  lines.push(`| all | ${pct(metricValue(data, 'eval_legit_refused_by_detector', 'rate'))} | ${pct(metricValue(data, 'eval_legit_flagged', 'rate'))} |`);
  for (const route of ['catalog', 'login', 'orders']) {
    lines.push(`| ${route} | ${pct(metricValue(data, `eval_legit_refused_by_detector{route:${route}}`, 'rate'))} | ${pct(metricValue(data, `eval_legit_flagged{route:${route}}`, 'rate'))} |`);
  }
  const reasonParts = [];
  for (const route of ['catalog', 'login', 'orders']) {
    const parts = DETECTOR_REASONS.map((reason) => [reason, metricValue(data, `eval_legit_flag_reasons{route:${route},reason:${reason}}`, 'count')])
      .filter(([, c]) => c);
    if (parts.length) reasonParts.push(`${route}: ${parts.map(([r, c]) => `${r} ${c}`).join(', ')}`);
  }
  lines.push('');
  lines.push(`* **Why legitimate requests were flagged**: ${reasonParts.length ? reasonParts.join('; ') : 'none'}`);
  lines.push(`* **Latency (all requests)**: P50 ${fmt(metricValue(data, 'http_req_duration', 'med'), 2, 'ms')} · P95 ${fmt(p95, 2, 'ms')} · P99 ${fmt(metricValue(data, 'http_req_duration', 'p(99)'), 2, 'ms')} (baseline P95 ${baselineP95}ms, ${p95 !== null ? (p95 - baselineP95 >= 0 ? '+' : '') + (p95 - baselineP95).toFixed(2) : 'n/a'}ms)`);
  lines.push(`* **Latency (evaluation tenant, all detectors ENFORCE)**: P50 ${fmt(metricValue(data, 'eval_check_latency_ms', 'med'), 2, 'ms')} · P95 ${fmt(metricValue(data, 'eval_check_latency_ms', 'p(95)'), 2, 'ms')} · P99 ${fmt(metricValue(data, 'eval_check_latency_ms', 'p(99)'), 2, 'ms')}`);
  lines.push(`* **Throughput**: ${fmt(rps, 2, ' req/s')} (baseline ${baselineRps} req/s; the evaluation scenarios add their own traffic)`);
  const memStart = metricValue(data, 'eval_redis_memory_start_bytes', 'value');
  const memEnd = metricValue(data, 'eval_redis_memory_end_bytes', 'value');
  const keysStart = metricValue(data, 'eval_redis_keys_start', 'value');
  const keysEnd = metricValue(data, 'eval_redis_keys_end', 'value');
  lines.push(`* **Redis memory**: ${fmt(memStart / 1048576, 2, ' MiB')} -> ${fmt(memEnd / 1048576, 2, ' MiB')} (${memStart !== null && memEnd !== null ? fmt((memEnd - memStart) / 1048576, 2, ' MiB') : 'n/a'}); keys ${keysStart === null ? 'n/a' : keysStart} -> ${keysEnd === null ? 'n/a' : keysEnd}`);
  lines.push(`* **Checks**: ${fmt(metricValue(data, 'checks', 'rate') * 100, 2, '%')} (${metricValue(data, 'checks', 'passes')} passed, ${metricValue(data, 'checks', 'fails')} failed) · **5xx**: ${pct(metricValue(data, 'e2e_5xx_errors', 'rate'))}`);
  return lines.join('\n');
}

function compactSummary(data) {
  const lines = [];
  const v = (n, s) => metricValue(data, n, s);
  lines.push(`mode=${MODE} checks=${fmt(v('checks', 'rate') * 100, 2, '%')} (${v('checks', 'passes')}/${(v('checks', 'passes') || 0) + (v('checks', 'fails') || 0)})`);
  lines.push(`http_reqs=${v('http_reqs', 'count')} (${fmt(v('http_reqs', 'rate'), 2, '/s')}) iterations=${v('iterations', 'count')}`);
  lines.push(`http_req_duration med=${fmt(v('http_req_duration', 'med'), 2, 'ms')} p90=${fmt(v('http_req_duration', 'p(90)'), 2, 'ms')} p95=${fmt(v('http_req_duration', 'p(95)'), 2, 'ms')} p99=${fmt(v('http_req_duration', 'p(99)'), 2, 'ms')} max=${fmt(v('http_req_duration', 'max'), 2, 'ms')}`);
  lines.push(`e2e_5xx_errors=${pct(v('e2e_5xx_errors', 'rate'))}`);
  const failed = [];
  for (const g of (data.root_group && data.root_group.checks) || []) {
    if (g.fails > 0) failed.push(`  FAILED ${g.name}: ${g.passes} passed, ${g.fails} failed`);
  }
  const walk = (group) => {
    for (const c of group.checks || []) if (c.fails > 0) failed.push(`  FAILED ${c.name}: ${c.passes} passed, ${c.fails} failed`);
    for (const sub of group.groups || []) walk(sub);
  };
  if (data.root_group) { failed.length = 0; walk(data.root_group); }
  lines.push(...failed);
  if (MODE === 'chaos') {
    const outcomes = Object.keys(data.metrics).filter((k) => k.startsWith('chaos_outcomes{'));
    for (const k of outcomes) lines.push(`${k}=${data.metrics[k].values.count}`);
  }
  return lines.join('\n');
}

export function handleSummary(data) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = { stdout: `\n${compactSummary(data)}\n` };
  if (MODE !== 'chaos' && EVAL_ENABLED) {
    const report = evaluationReport(data);
    out.stdout += `\n${report}\n`;
    out[`k6/reports/eval-${stamp}.md`] = `${report}\n`;
  }
  out[`k6/reports/summary-${MODE}-${stamp}.json`] = JSON.stringify(data, null, 1);
  return out;
}


// =============================================================================================
// Roadmap 4 (D0): management by MANAGE-scoped API keys, project find-or-create, policy auto-creation.
// Runs on its own account so caps and the per-minute creation throttle do not touch the main tenant.
// =============================================================================================

function verifySdkManagement(mainTenantKey, timestamp) {
  const ip = `10.93.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 250) + 1}`;
  const base = { 'Content-Type': 'application/json', 'X-Forwarded-For': ip };
  const email = `e2e_sdk_${timestamp}@test.com`;
  http.post(`${BASE_URL}/auth/register`, JSON.stringify({ name: 'E2E SDK', email, password: 'P@ssword123!' }), { headers: base });
  const login = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password: 'P@ssword123!' }), { headers: base });
  if (login.status !== 200) return;
  const session = Object.assign({ Authorization: `Bearer ${login.json('token')}` }, base);

  const checkKeyRes = http.post(`${BASE_URL}/api-keys`, JSON.stringify({ name: 'SDK check key' }), { headers: session });
  const manageKeyRes = http.post(`${BASE_URL}/api-keys`, JSON.stringify({ name: 'SDK manage key', scopes: ['CHECK', 'MANAGE'] }), { headers: session });
  check(manageKeyRes, { 'sdk: key created with the MANAGE scope': (r) => r.status === 201 && JSON.stringify(r.json('scopes')) === '["CHECK","MANAGE"]' });
  check(checkKeyRes, { 'sdk: keys default to CHECK only': (r) => r.status === 201 && JSON.stringify(r.json('scopes')) === '["CHECK"]' });
  const checkKey = checkKeyRes.json('rawKey');
  const manageKey = manageKeyRes.json('rawKey');
  const asKey = (key) => ({ 'Content-Type': 'application/json', 'X-API-Key': key, 'X-Forwarded-For': ip });
  const sdkCheck = (key, body) => http.post(`${BASE_URL}/v1/check`, JSON.stringify(body), { headers: asKey(key) });
  const template = { algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: 7, windowMs: 60000 }, keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN' };

  // Scopes
  check(http.post(`${BASE_URL}/projects`, JSON.stringify({ name: 'nope' }), { headers: asKey(checkKey) }), {
    'sdk: CHECK-only key cannot manage projects (403)': (r) => r.status === 403 && /MANAGE/.test(r.body),
  });
  check(sdkCheck(checkKey, { endpoint: '/sdk/scope', clientIp: '198.51.100.1', projectName: 'svc', createIfNotExist: true }), {
    'sdk: createIfNotExist with a CHECK-only key refused (403 API_KEY_SCOPE)': (r) => r.status === 403 && (reasonsOf(r) || []).includes('API_KEY_SCOPE'),
  });

  // Management by API key
  const created = http.post(`${BASE_URL}/projects`, JSON.stringify({ name: `sdk-made-${timestamp}` }), { headers: asKey(manageKey) });
  check(created, { 'sdk: MANAGE key creates a project (createdVia API, createdBy key)': (r) => r.status === 201 && r.json('createdVia') === 'API' && /^key:/.test(r.json('createdBy')) });
  check(http.get(`${BASE_URL}/projects?size=20`, { headers: asKey(manageKey) }), { 'sdk: MANAGE key lists projects': (r) => r.status === 200 && r.json('totalElements') >= 1 });
  check(http.del(`${BASE_URL}/projects/${created.json('id')}`, null, { headers: asKey(manageKey) }), { 'sdk: deleting with an API key is refused (403)': (r) => r.status === 403 });

  // Find-or-create by name, also under concurrency
  const ensure1 = http.put(`${BASE_URL}/projects/by-name/svc`, null, { headers: asKey(manageKey) });
  const ensure2 = http.put(`${BASE_URL}/projects/by-name/svc`, null, { headers: asKey(manageKey) });
  check(ensure1, { 'sdk: PUT /projects/by-name creates (201)': (r) => r.status === 201 });
  check(ensure2, { 'sdk: PUT /projects/by-name again returns the same project (200)': (r) => r.status === 200 && r.json('id') === ensure1.json('id') });
  const raceName = `race-${timestamp}`;
  const raced = http.batch(Array.from({ length: 6 }, () => ['PUT', `${BASE_URL}/projects/by-name/${raceName}`, null, { headers: asKey(manageKey) }]));
  check(raced, { 'sdk: 6 concurrent by-name calls return one project': (rs) => rs.every((r) => r.status === 200 || r.status === 201)
    && new Set(rs.map((r) => r.json('id'))).size === 1 && rs.filter((r) => r.status === 201).length === 1 });
  const projectId = ensure1.json('id');

  // Auto-creation needs the account switch
  check(sdkCheck(manageKey, { endpoint: '/sdk/off', clientIp: '198.51.100.1', projectName: 'svc', createIfNotExist: true }), {
    'sdk: createIfNotExist refused while the account switch is off (400)': (r) => r.status === 400 && /autoCreatePolicies/.test(r.body),
  });
  check(http.put(`${BASE_URL}/customers/me/protection`, JSON.stringify({ signalModes: {}, autoCreatePolicies: true }), { headers: session }), {
    'sdk: account switch autoCreatePolicies stored': (r) => r.status === 200 && r.json('autoCreatePolicies') === true && r.json('serverDefaultPolicyTemplate.algorithmType') === 'TOKEN_BUCKET',
  });

  // Without createIfNotExist nothing changes
  check(sdkCheck(manageKey, { endpoint: '/sdk/orders/{id}', clientIp: '198.51.100.1', projectName: 'svc' }), {
    'sdk: missing policy without the flag is still 404 POLICY_NOT_FOUND': (r) => r.status === 404 && (reasonsOf(r) || []).includes('POLICY_NOT_FOUND'),
  });

  // Create by project name; decided under the new policy
  const first = sdkCheck(manageKey, { endpoint: '/sdk/orders/{id}', clientIp: '198.51.100.1', projectName: 'svc', createIfNotExist: true, policy: template });
  check(first, {
    'sdk: first call creates the policy (200 POLICY_CREATED with policyId and projectId)': (r) => r.status === 200
      && (reasonsOf(r) || []).includes('POLICY_CREATED') && r.json('policyId') && r.json('projectId') === projectId,
    'sdk: the creating request is decided under the new policy (limit 7)': (r) => r.headers['X-Ratelimit-Limit'] === '7',
  });
  const second = sdkCheck(manageKey, { endpoint: '/sdk/orders/{id}', clientIp: '198.51.100.1', projectName: 'svc', createIfNotExist: true, policy: template });
  check(second, { 'sdk: second call reuses it (no POLICY_CREATED, same policyId)': (r) => r.status === 200
    && !(reasonsOf(r) || []).includes('POLICY_CREATED') && r.json('policyId') === first.json('policyId') });
  const drift = sdkCheck(manageKey, { endpoint: '/sdk/orders/{id}', clientIp: '198.51.100.1', projectName: 'svc', createIfNotExist: true,
    policy: Object.assign({}, template, { algorithmConfig: { limit: 999, windowMs: 60000 } }) });
  check(drift, { 'sdk: a different template never changes the policy (header says ignored, limit stays 7)': (r) => r.status === 200
    && r.headers['X-Limitzz-Policy-Template'] === 'ignored' && r.headers['X-Ratelimit-Limit'] === '7' });
  const listed = http.get(`${BASE_URL}/projects/${projectId}/policies?size=20`, { headers: asKey(manageKey) });
  check(listed, { 'sdk: auto-created policy is marked createdVia AUTO': (r) => r.status === 200
    && r.json('content').some((p) => p.endpoint === '/sdk/orders/{id}' && p.createdVia === 'AUTO' && /^key:/.test(p.createdBy)) });

  // Concurrent first calls create exactly one policy
  const raceBodies = Array.from({ length: 8 }, (_, i) => ['POST', `${BASE_URL}/v1/check`,
    JSON.stringify({ endpoint: '/sdk/race', clientIp: `198.51.100.${10 + i}`, projectId, createIfNotExist: true, policy: template }), { headers: asKey(manageKey) }]);
  const raceRes = http.batch(raceBodies);
  const raceList = http.get(`${BASE_URL}/projects/${projectId}/policies?size=50`, { headers: asKey(manageKey) });
  check(raceRes, { 'sdk: 8 concurrent first calls all decided, one policy id': (rs) => rs.every((r) => r.status === 200)
    && new Set(rs.map((r) => r.json('policyId'))).size === 1 });
  check(raceList, { 'sdk: exactly one policy exists for the raced endpoint': (r) => r.json('content').filter((p) => p.endpoint === '/sdk/race').length === 1 });

  // No project given: created in "Default"
  const dflt = sdkCheck(manageKey, { endpoint: '/sdk/default', clientIp: '198.51.100.1', createIfNotExist: true });
  check(dflt, { 'sdk: without a project the policy goes to Default (server default template, limit 60)': (r) => r.status === 200
    && (reasonsOf(r) || []).includes('POLICY_CREATED') && r.headers['X-Ratelimit-Limit'] === '60' });
  check(http.get(`${BASE_URL}/projects?size=50`, { headers: session }), { 'sdk: Default project exists': (r) => r.json('content').some((p) => p.name === 'Default' && p.createdVia === 'AUTO') });

  // A deactivated policy is never recreated
  const toDeactivate = first.json('policyId');
  check(http.patch(`${BASE_URL}/policies/${toDeactivate}/status?status=INACTIVE`, null, { headers: asKey(manageKey) }), { 'sdk: MANAGE key deactivates a policy': (r) => r.status === 200 });
  check(sdkCheck(manageKey, { endpoint: '/sdk/orders/{id}', clientIp: '198.51.100.1', projectId, createIfNotExist: true, policy: template }), {
    'sdk: inactive policy is not recreated (404)': (r) => r.status === 404,
  });

  // Hygiene and validation
  check(sdkCheck(manageKey, { endpoint: '/sdk/raw?id=5', clientIp: '198.51.100.1', projectId, createIfNotExist: true }), {
    'sdk: endpoint with a query string refused for auto-creation (400)': (r) => r.status === 400,
  });
  check(sdkCheck(manageKey, { endpoint: '/sdk/bad', clientIp: '198.51.100.1', projectId, createIfNotExist: true,
    policy: { algorithmType: 'TOKEN_BUCKET', algorithmConfig: { limit: 5, windowMs: 1000 }, keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN' } }), {
    'sdk: invalid template refused (400)': (r) => r.status === 400,
  });

  // Cross-account: another account's key never gets this account's (cached) policy
  check(gatewayCheck(mainTenantKey, { endpoint: '/sdk/race', projectId, clientIp: '198.51.100.1' }), {
    'sdk: another account using this projectId gets 404, not the cached policy': (r) => r.status === 404,
  });

  // Creation throttle (10 per minute per account; 4 created above)
  let throttled = null;
  for (let i = 0; i < 12 && !throttled; i++) {
    const r = sdkCheck(manageKey, { endpoint: `/sdk/burst/${i}`, clientIp: '198.51.100.1', projectId, createIfNotExist: true });
    if (r.status === 429) throttled = r;
  }
  check(throttled, { 'sdk: auto-creation throttled per minute (429 POLICY_CREATION_THROTTLED, Retry-After)': (r) => r !== null
    && (reasonsOf(r) || []).includes('POLICY_CREATION_THROTTLED') && Number(r.headers['Retry-After']) > 0 });

  // Project cap and the published limits
  const limits = http.get(`${BASE_URL}/limits`, { headers: base });
  check(limits, { 'sdk: /limits publishes maxProjects and maxPolicies': (r) => r.json('maxProjects') > 0 && r.json('maxPolicies') > 0 });
  let capped = null;
  for (let i = 0; i < (limits.json('maxProjects') || 20) + 2 && !capped; i++) {
    const r = http.post(`${BASE_URL}/projects`, JSON.stringify({ name: `cap-${timestamp}-${i}` }), { headers: asKey(manageKey) });
    if (r.status === 403) capped = r;
  }
  check(capped, { 'sdk: project cap enforced (403 Limit Reached)': (r) => r !== null && r.json('error') === 'Limit Reached' });
}


// =============================================================================================
// Roadmap 4 (D1, D2): the example apps built on @limitzz/express and limitzz-spring-boot-starter, started by
// k6/sdk-examples.sh with a fresh account (SDK_MANAGE_KEY, Manage permission, auto-creation on, credential
// stuffing enforced). Skipped unless SDK_NODE_URL / SDK_JAVA_URL are set.
// =============================================================================================

function verifySdkExamples(timestamp) {
  const key = __ENV.SDK_MANAGE_KEY;
  const apps = [['node', __ENV.SDK_NODE_URL, __ENV.SDK_NODE_PROJECT], ['java', __ENV.SDK_JAVA_URL, __ENV.SDK_JAVA_PROJECT]]
    .filter(([, url]) => url);
  if (!key || apps.length === 0) return;
  const mgmt = { headers: { 'X-API-Key': key, 'Content-Type': 'application/json' } };
  apps.forEach(([name, url, projectName], index) => {
    const ipBase = `198.51.${110 + index}`;
    const get = (path, ip, extra) => http.get(`${url}${path}`, { headers: Object.assign({ 'X-Forwarded-For': ip }, extra || {}) });
    const json = (r) => jsonBody(r) || {};
    check(get('/health', `${ipBase}.1`), { [`sdk-${name}: example app is up`]: (r) => r.status === 200 });

    // First request creates /orders/{id} from the route template and is decided under it
    const first = get('/orders/2', `${ipBase}.2`);
    check(first, {
      [`sdk-${name}: first call creates the route's policy (POLICY_CREATED)`]: (r) => r.status === 200 && json(r).limitzz && json(r).limitzz.created === true,
      [`sdk-${name}: limit headers forwarded (template limit 5)`]: (r) => r.headers['X-Ratelimit-Limit'] === '5',
    });
    let blocked = null;
    for (let i = 0; i < 6 && !blocked; i++) {
      const r = get(`/orders/${4 + i * 2}`, `${ipBase}.2`);
      if (r.status === 429) blocked = r;
    }
    check(blocked, { [`sdk-${name}: over the limit answers 429 with Retry-After and reasons`]: (r) => r !== null
      && Number(r.headers['Retry-After']) > 0 && (json(r).reasons || []).includes('RATE_LIMIT_EXCEEDED') });
    check(get('/orders/2', `${ipBase}.3`), { [`sdk-${name}: another caller is still allowed`]: (r) => r.status === 200 });
    check(get('/orders/3', `${ipBase}.4`), { [`sdk-${name}: 404 answers pass through (reported as feedback)`]: (r) => r.status === 404 });

    // Policies created by the app: /orders/{id} auto-created, /catalog declared at start-up
    const project = http.put(`${BASE_URL}/projects/by-name/${projectName}`, null, mgmt);
    const policies = http.get(`${BASE_URL}/projects/${project.json('id')}/policies?size=50`, mgmt);
    check(policies, {
      [`sdk-${name}: route template stored as endpoint, created on first use (AUTO)`]: (r) => r.status === 200
        && r.json('content').some((p) => p.endpoint === '/orders/{id}' && p.createdVia === 'AUTO'),
      [`sdk-${name}: declared policy ensured at start-up (API)`]: (r) => r.json('content').some((p) => p.endpoint === '/catalog' && p.createdVia === 'API'),
    });
    check(get('/catalog', `${ipBase}.5`), { [`sdk-${name}: declared policy applies (limit 20)`]: (r) => r.status === 200 && r.headers['X-Ratelimit-Limit'] === '20' });

    // Login outcomes reach Limitzz: failures with many usernames from one address end in CREDENTIAL_STUFFING
    let stuffed = null;
    for (let i = 0; i < 16 && !stuffed; i++) {
      const r = http.post(`${url}/login`, JSON.stringify({ username: `victim${i}@x.test`, password: 'wrong' }), {
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `${ipBase}.9`, 'X-User-Id': `victim${i}@x.test` },
      });
      if (r.status === 429) stuffed = r;
      sleep(0.05); // outcome reports are sent after the response
    }
    check(stuffed, { [`sdk-${name}: reported login failures trigger credential stuffing (429)`]: (r) => r !== null
      && (json(r).reasons || []).includes('CREDENTIAL_STUFFING') });
  });
}


// =============================================================================================
// Authentication outcome codes on /v1/feedback: unknown users, wrong passwords, second factors, lockouts,
// targeted accounts. Detectors enforced per policy on this tenant's own project.
// =============================================================================================

function verifyAuthOutcomes(authHeaders, validKey, timestamp) {
  const projectId = createProject(authHeaders, `E2E Auth Outcomes ${timestamp}`);
  if (!projectId) return;
  // Not a recognised login route: reporting authentication codes is what makes it count
  const ep = `/ao/session-${timestamp}`;
  createPolicy(authHeaders, projectId, { name: 'AO Session', endpoint: ep, algorithmType: 'ANCHORED_WINDOW',
    algorithmConfig: { limit: 500, windowMs: 60000 }, keyStrategy: { type: 'IP' }, failMode: 'FAIL_OPEN',
    protection: { signalModes: Object.assign({ SENSITIVE_ROUTE_GUARD: 'OFF' }, ENFORCE_ALL) } });
  const run = timestamp % 200;
  const attempt = (ip, userId, outcome) => {
    const r = gatewayCheck(validKey, { endpoint: ep, projectId, clientIp: ip, userId });
    if (r.status === 200 && outcome) feedback(validKey, { decisionId: r.json('decisionId'), outcome });
    return r;
  };
  const zones = () => {
    const r = http.get(`${BASE_URL}/red-zones?limit=200`, { headers: authHeaders });
    return r.status === 200 ? r.json() : [];
  };

  check(feedback(validKey, { decisionId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', outcome: 'LOGIN_FAILED_MAYBE' }), {
    'outcomes: unknown outcome code refused (400 naming the accepted values)': (r) => r.status === 400
      && /LOGIN_FAILED_UNKNOWN_USER/.test(r.body) && /outcome/.test(r.body),
  });

  // Combo list: few distinct names, but the accounts do not exist (rule needs 8 names for plain failures)
  const comboIp = `198.20.${run}.10`;
  let combo = null;
  for (let i = 0; i < 14 && !combo; i++) {
    const r = attempt(comboIp, `nobody${i % 4}_${timestamp}@x.test`, 'LOGIN_FAILED_UNKNOWN_USER');
    if (r.status === 429) combo = r;
  }
  check(combo, { 'outcomes: unknown-user failures on a non-login route refused (CREDENTIAL_STUFFING)': (r) => r !== null
    && (reasonsOf(r) || []).includes('CREDENTIAL_STUFFING') });

  // A real user mistyping their own password, then succeeding: never a finding
  const typoIp = `198.20.${run}.11`;
  let typoOk = 0;
  for (let i = 0; i < 6; i++) {
    if (attempt(typoIp, `alice_${timestamp}`, i < 5 ? 'LOGIN_FAILED_BAD_PASSWORD' : 'LOGIN_SUCCESS').status === 200) typoOk++;
  }
  sleep(0.3);
  check(typoOk, { 'outcomes: 5 wrong passwords then success by one user stays allowed (6/6)': (n) => n === 6 });
  check(zones(), { 'outcomes: the typo user gets no red zone': (z) => !z.some((x) => x.value === typoIp) });

  // Guessing one-time codes
  const otpIp = `198.20.${run}.12`;
  let otp = null;
  for (let i = 0; i < 8 && !otp; i++) {
    const r = attempt(otpIp, `bob_${timestamp}`, 'OTP_FAILED');
    if (r.status === 429) otp = r;
  }
  check(otp, { 'outcomes: repeated OTP_FAILED refused after 5 (CREDENTIAL_STUFFING)': (r) => r !== null
    && (reasonsOf(r) || []).includes('CREDENTIAL_STUFFING') });

  // One account attacked from many addresses: watched, but its owner is never throttled
  const target = `carol_${timestamp}`;
  for (let i = 0; i < 12; i++) attempt(`198.20.${run}.${40 + (i % 4)}`, target, 'LOGIN_FAILED_BAD_PASSWORD');
  sleep(0.3);
  check(zones(), { 'outcomes: targeted account listed as a WATCH red zone (ACCOUNT_TARGETED)': (z) => z.some((x) =>
    x.dimension === 'USER_ID' && x.value === target && x.level === 'WATCH' && x.reasons && x.reasons.ACCOUNT_TARGETED > 0) });
  check(attempt(`198.20.${run}.60`, target, null), { 'outcomes: the targeted account owner can still log in (200, no RED_ZONE)': (r) =>
    r.status === 200 && !(reasonsOf(r) || []).includes('RED_ZONE') });

  // Locking several accounts from one address
  const lockIp = `198.20.${run}.13`;
  attempt(lockIp, `dave_${timestamp}`, 'ACCOUNT_LOCKED');
  attempt(lockIp, `erin_${timestamp}`, 'ACCOUNT_LOCKED');
  sleep(0.3);
  check(zones(), { 'outcomes: two lockouts from one IP raise its red zone (ACCOUNT_LOCKOUTS)': (z) => z.some((x) =>
    x.value === lockIp && x.reasons && x.reasons.ACCOUNT_LOCKOUTS > 0) });
}
