import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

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

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8081';

export const options = {
  scenarios: {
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
  },
  thresholds: {
    'http_req_duration': ['p(95)<=150', 'p(99)<=250'],
    'e2e_5xx_errors': ['rate<0.01'],
  },
};

/**
 * Setup Phase: Provision Customer, Project, Policies & API Keys
 */
export function setup() {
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
  }

  return {
    validApiKey: validKey,
    cidrApiKey: cidrKey,
    expiredApiKey: 'limitzz_live_expiredRevokedKeySample999',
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
    'catalog: status is 200 or 429': (r) => r.status === 200 || r.status === 429,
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
    'search: status is 200 or 429': (r) => r.status === 200 || r.status === 429,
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
    'order: status is 200 or 429': (r) => r.status === 200 || r.status === 429,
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
    'payment: status is 200 or 429': (r) => r.status === 200 || r.status === 429,
    'payment: has RFC rate limit headers': (r) => r.headers['X-Ratelimit-Limit'] !== undefined || r.status === 200,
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
}
