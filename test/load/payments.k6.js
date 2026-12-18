// NFR-2 load test: 100 bill payments per second, sustained for 60 seconds,
// against the mock billers (ElectroCo by default).
//
// Run:      scripts/load-test.sh            (uses the grafana/k6 Docker image)
// Options:  BASE_URL, RATE, DURATION, WALLETS, BILLER_CODE, SERVICE_TYPE,
//           BILL_IDENTIFIER, BILL_AMOUNT, TOP_UP_AMOUNT
//
// Uses round-robin across enough wallets (default: ceil(RATE * duration / 5),
// i.e. 1,200 wallets for 100/s x 60s) so every wallet stays within the real
// business rules (5 payments per 60 s velocity rule and 5,000 EGP basic daily
// limit) and avoids single-wallet row-lock contention.
import http from 'k6/http';
import exec from 'k6/execution';
import { check, fail } from 'k6';
import { Counter } from 'k6/metrics';

const paymentsSent = new Counter('payments_sent');
const paymentsCompleted = new Counter('payments_completed');

function parseDurationSeconds(raw) {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(String(raw).trim());
  if (!match) return 60;
  const value = Number(match[1]);
  const unit = match[2] || 's';
  if (unit === 'ms') return Math.max(1, value / 1000);
  if (unit === 'm') return value * 60;
  if (unit === 'h') return value * 3600;
  return value;
}

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const RATE = Number(__ENV.RATE || 100);
const DURATION = __ENV.DURATION || '60s';
const DURATION_SECONDS = parseDurationSeconds(DURATION);
const VELOCITY_LIMIT = 5;
const DEFAULT_WALLETS = Math.max(
  200,
  Math.ceil((RATE * DURATION_SECONDS) / VELOCITY_LIMIT),
);
const WALLETS = Number(__ENV.WALLETS || DEFAULT_WALLETS);
const BILLER_CODE = (__ENV.BILLER_CODE || 'electroco').toLowerCase();
const SERVICE_TYPE = __ENV.SERVICE_TYPE || 'ELECTRICITY';
const BILL_IDENTIFIER = __ENV.BILL_IDENTIFIER || '123456';
const BILL_AMOUNT = __ENV.BILL_AMOUNT || '350.00';
const TOP_UP_AMOUNT = __ENV.TOP_UP_AMOUNT || '10000.00';
const SETUP_BATCH_SIZE = 50;

const ENDPOINTS = {
  openApi: '/docs-json',
  billers: '/billers',
  adminBillers: '/admin/billers',
  createAccount: '/accounts',
  topUp: (accountId) => `/wallets/${accountId}/top-ups`,
  pay: '/payments',
};

// Email is unique in the accounts table, so every run uses a fresh prefix.
const RUN_ID = __ENV.RUN_ID || String(Date.now());

const createAccountBody = (i) => ({
  fullName: `Load Test ${i}`,
  email: `load-${RUN_ID}-${i}@example.com`,
  phone: `+20100${String(i).padStart(7, '0')}`,
  locale: 'en',
});

const topUpBody = () => ({ amount: TOP_UP_AMOUNT, method: 'SIMULATED_CARD' });

// Matches PayDto in src/app/payment-processing/dto/payment.dto.ts.
const paymentBody = () => ({
  billerCode: BILLER_CODE,
  serviceType: SERVICE_TYPE,
  billIdentifier: BILL_IDENTIFIER,
  amount: BILL_AMOUNT,
});

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  setupTimeout: '300s',
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  scenarios: {
    payments: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 100,
      maxVUs: 400,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // under 1% HTTP errors
    http_req_duration: ['p(95)<1000'], // 95% of payments under 1 s
    checks: ['rate>0.99'], // >99% completed (not rejected by fraud/limit rules)
  },
};

function requireEndpoints() {
  const res = http.get(`${BASE_URL}${ENDPOINTS.openApi}`);
  if (res.status !== 200) {
    fail(
      `Cannot read the OpenAPI document at ${ENDPOINTS.openApi} (HTTP ${res.status}). Is the stack running?`,
    );
  }
  const paths = res.json('paths') || {};
  const missing = [];
  if (!paths[ENDPOINTS.createAccount]?.post)
    missing.push(`POST ${ENDPOINTS.createAccount}`);
  if (!paths['/wallets/{accountId}/top-ups']?.post)
    missing.push('POST /wallets/{accountId}/top-ups');
  if (!paths[ENDPOINTS.pay]?.post) missing.push(`POST ${ENDPOINTS.pay}`);
  if (missing.length > 0) {
    fail(
      `NFR-2 cannot be measured yet: missing endpoints ${missing.join(', ')}.`,
    );
  }
}

function ensureBillerSeeded() {
  const listRes = http.get(`${BASE_URL}${ENDPOINTS.billers}`);
  if (listRes.status === 200) {
    const billers = listRes.json();
    if (
      Array.isArray(billers) &&
      billers.some((b) => String(b.code).toLowerCase() === BILLER_CODE)
    ) {
      return;
    }
  }

  const catalogDefaults = {
    electroco: {
      name: 'ElectroCo',
      protocol: 'REST_JSON',
      serviceName: 'Residential Electricity Bill',
      serviceType: 'ELECTRICITY',
      requiredFields: ['meterNumber'],
    },
    aquaco: {
      name: 'AquaCo',
      protocol: 'SOAP_XML',
      serviceName: 'Water Utility Bill',
      serviceType: 'WATER',
      requiredFields: ['subscriberNumber'],
    },
    topupnet: {
      name: 'TopUpNet',
      protocol: 'ASYNC_REST',
      serviceName: 'Mobile Prepaid Top-Up',
      serviceType: 'MOBILE',
      requiredFields: ['phoneNumber'],
    },
  };
  const preset = catalogDefaults[BILLER_CODE] || {
    name: BILLER_CODE,
    protocol: 'REST_JSON',
    serviceName: `${BILLER_CODE} service`,
    serviceType: SERVICE_TYPE,
    requiredFields: ['billIdentifier'],
  };

  const seedRes = http.post(
    `${BASE_URL}${ENDPOINTS.adminBillers}`,
    JSON.stringify({
      name: preset.name,
      code: BILLER_CODE,
      protocol: preset.protocol,
      timeoutSeconds: 10,
      services: [
        {
          serviceName: preset.serviceName,
          serviceType: preset.serviceType,
          minAmount: '5.00',
          maxAmount: '10000.00',
          requiredFields: preset.requiredFields,
        },
      ],
      actorId: 'load-test',
      reason: 'Seed biller before NFR-2 k6 load test',
    }),
    { headers: JSON_HEADERS },
  );

  if (seedRes.status !== 201 && seedRes.status !== 409) {
    fail(
      `Seeding biller "${BILLER_CODE}" failed: HTTP ${seedRes.status} ${seedRes.body}`,
    );
  }
}

export function setup() {
  requireEndpoints();
  ensureBillerSeeded();

  const accountIds = [];
  for (let start = 0; start < WALLETS; start += SETUP_BATCH_SIZE) {
    const end = Math.min(WALLETS, start + SETUP_BATCH_SIZE);
    const createReqs = [];
    for (let i = start; i < end; i++) {
      createReqs.push([
        'POST',
        `${BASE_URL}${ENDPOINTS.createAccount}`,
        JSON.stringify(createAccountBody(i)),
        { headers: JSON_HEADERS, tags: { name: 'setup:createAccount' } },
      ]);
    }
    const createResponses = http.batch(createReqs);
    const batchIds = createResponses.map((res, idx) => {
      if (res.status !== 201) {
        fail(
          `Creating account ${start + idx} failed: HTTP ${res.status} ${res.body}`,
        );
      }
      return res.json('id');
    });

    const topUpReqs = batchIds.map((id) => [
      'POST',
      `${BASE_URL}${ENDPOINTS.topUp(id)}`,
      JSON.stringify(topUpBody()),
      {
        headers: { ...JSON_HEADERS, 'Idempotency-Key': crypto.randomUUID() },
        tags: { name: 'setup:topUp' },
      },
    ]);
    const topUpResponses = http.batch(topUpReqs);
    topUpResponses.forEach((res, idx) => {
      if (res.status >= 300) {
        fail(
          `Top-up for account ${batchIds[idx]} failed: HTTP ${res.status} ${res.body}`,
        );
      }
    });

    accountIds.push(...batchIds);
  }

  return { accountIds };
}

export default function (data) {
  const index = exec.scenario.iterationInTest % data.accountIds.length;
  const accountId = data.accountIds[index];
  const res = http.post(
    `${BASE_URL}${ENDPOINTS.pay}`,
    JSON.stringify(paymentBody()),
    {
      headers: {
        ...JSON_HEADERS,
        'x-account-id': accountId,
        'Idempotency-Key': crypto.randomUUID(),
      },
      tags: { name: 'POST /payments' },
    },
  );
  paymentsSent.add(1);
  let status = null;
  if (res.status >= 200 && res.status < 300) {
    try {
      status = res.json('status');
    } catch {
      status = null;
    }
  }
  if (status === 'COMPLETED') {
    paymentsCompleted.add(1);
  }
  check(res, {
    'payment accepted (2xx)': (r) => r.status >= 200 && r.status < 300,
    'payment completed': () => status === 'COMPLETED',
  });
}

export function handleSummary(data) {
  const m = data.metrics;
  const value = (name, key) =>
    m[name] && m[name].values[key] !== undefined ? m[name].values[key] : NaN;
  const target = {
    ratePerSecond: RATE,
    duration: DURATION,
    wallets: WALLETS,
    biller: BILLER_CODE,
    serviceType: SERVICE_TYPE,
    billAmount: BILL_AMOUNT,
  };
  if (!m.payments_sent || m.payments_sent.values.count === 0) {
    const notMeasured = {
      target,
      measured: false,
      reason: 'setup failed; see the k6 error above',
    };
    return {
      stdout: `\nNFR-2 NOT MEASURED:\n${JSON.stringify(notMeasured, null, 2)}\n`,
      '/results/summary.json': JSON.stringify(notMeasured, null, 2),
    };
  }
  const sent = value('payments_sent', 'count');
  const completed = m.payments_completed ? m.payments_completed.values.count : 0;
  const summary = {
    target,
    measured: true,
    result: {
      payments: sent,
      completedPayments: completed,
      achievedRatePerSecond: Number(value('payments_sent', 'rate').toFixed(1)),
      errorRate: value('http_req_failed', 'rate'),
      p95Ms: Number(value('http_req_duration', 'p(95)').toFixed(1)),
      p99Ms: Number(value('http_req_duration', 'p(99)').toFixed(1)),
      checksPassRate: value('checks', 'rate'),
      thresholdsPassed: Object.values(m).every((metric) =>
        Object.values(metric.thresholds || {}).every((t) => t.ok),
      ),
    },
  };
  return {
    stdout: `\nNFR-2 load test result:\n${JSON.stringify(summary, null, 2)}\n`,
    '/results/summary.json': JSON.stringify(summary, null, 2),
    '/results/k6-raw-summary.json': JSON.stringify(data, null, 2),
  };
}
