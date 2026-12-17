// NFR-2 load test: 100 bill payments per second, sustained for 60 seconds,
// against the mock billers (ElectroCo by default).
//
// Run:      scripts/load-test.sh            (uses the grafana/k6 Docker image)
// Options:  BASE_URL, RATE, DURATION, WALLETS, BILLER_CODE (environment variables)
//
// Uses many wallets (default 200) on purpose: every payment locks its wallet
// row, so 6,000 payments on one wallet would measure that single lock instead
// of the system.
import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter } from 'k6/metrics';

// Counts payment requests only, so a run that never reached them is reported as not measured.
const paymentsSent = new Counter('payments_sent');

// ---------------------------------------------------------------------------
// Endpoint shapes. Adjust these to the final DTOs of accounts-wallet (Member 1)
// and payment-processing (Member 2) if they differ.
// ---------------------------------------------------------------------------
const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const RATE = Number(__ENV.RATE || 100); // payments per second
const DURATION = __ENV.DURATION || '60s';
const WALLETS = Number(__ENV.WALLETS || 200);
const BILLER_CODE = __ENV.BILLER_CODE || 'electroco';
const TOP_UP_AMOUNT = '100000.00'; // enough for every payment of the run
const BILL_AMOUNT = '50.00';

const ENDPOINTS = {
  openApi: '/docs-json',
  createAccount: '/accounts',
  topUp: (accountId) => `/wallets/${accountId}/top-ups`,
  pay: '/payments',
};

// Email is unique in the accounts table, so every run uses a fresh prefix.
const RUN_ID = __ENV.RUN_ID || String(Date.now());

// Matches CreateAccountDto and TopUpWalletDto in src/app/accounts-wallet/dto/.
const createAccountBody = (i) => ({
  fullName: `Load Test ${i}`,
  email: `load-${RUN_ID}-${i}@example.com`,
  phone: `+20100${String(i).padStart(7, '0')}`,
  locale: 'en',
});

const topUpBody = () => ({ amount: TOP_UP_AMOUNT, method: 'SIMULATED_CARD' });

const paymentBody = (accountId) => ({
  accountId,
  billerCode: BILLER_CODE,
  input: { meterNumber: '123456789' },
  amount: BILL_AMOUNT,
});
// ---------------------------------------------------------------------------

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  setupTimeout: '180s',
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
    http_req_failed: ['rate<0.01'], // under 1% errors
    http_req_duration: ['p(95)<1000'], // 95% of payments under 1 s
    checks: ['rate>0.99'],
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

export function setup() {
  requireEndpoints();

  const accountIds = [];
  for (let i = 0; i < WALLETS; i++) {
    const account = http.post(
      `${BASE_URL}${ENDPOINTS.createAccount}`,
      JSON.stringify(createAccountBody(i)),
      { headers: JSON_HEADERS },
    );
    if (account.status !== 201) {
      fail(
        `Creating account ${i} failed: HTTP ${account.status} ${account.body}`,
      );
    }
    const id = account.json('id');
    const topUp = http.post(
      `${BASE_URL}${ENDPOINTS.topUp(id)}`,
      JSON.stringify(topUpBody()),
      { headers: { ...JSON_HEADERS, 'Idempotency-Key': crypto.randomUUID() } },
    );
    if (topUp.status >= 300) {
      fail(
        `Top-up for account ${id} failed: HTTP ${topUp.status} ${topUp.body}`,
      );
    }
    accountIds.push(id);
  }
  return { accountIds };
}

export default function (data) {
  const accountId =
    data.accountIds[Math.floor(Math.random() * data.accountIds.length)];
  const res = http.post(
    `${BASE_URL}${ENDPOINTS.pay}`,
    JSON.stringify(paymentBody(accountId)),
    {
      headers: { ...JSON_HEADERS, 'Idempotency-Key': crypto.randomUUID() },
      tags: { name: 'POST /payments' },
    },
  );
  paymentsSent.add(1);
  check(res, {
    'payment accepted (2xx)': (r) => r.status >= 200 && r.status < 300,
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
  };
  // No payment was sent: setup stopped (endpoints missing or stack down).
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
  const summary = {
    target,
    measured: true,
    result: {
      payments: value('payments_sent', 'count'),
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
