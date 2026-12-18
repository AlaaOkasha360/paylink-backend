'use strict';

const crypto = require('node:crypto');
const http = require('node:http');

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function parseBody(req) {
  const raw = await readRawBody(req);
  if (!raw) return { raw: '', json: {} };
  return { raw, json: JSON.parse(raw) };
}

function parseToPiasters(decimalStr) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(decimalStr).trim());
  if (!match) return 0;
  const whole = Number(match[1]);
  const frac = Number((match[2] ?? '').padEnd(2, '0'));
  return whole * 100 + frac;
}

function verifyV2Signature(secret, method, path, req, rawBody) {
  const timestamp = req.headers['x-electroco-timestamp'];
  const provided = req.headers['x-electroco-signature'];
  if (typeof timestamp !== 'string' || typeof provided !== 'string') {
    return false;
  }
  const canonical = `${method.toUpperCase()}\n${path}\n${timestamp}\n${rawBody}`;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(canonical, 'utf8')
    .digest('hex');

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/**
 * ElectroCo Mock Biller (Electricity — REST JSON, fast < 1s).
 * Supports v1 endpoints plus /__control/* switches for automated testing
 * (delay injection, forced failures, status overrides, request inspection).
 */
function createElectroCoServer(options = {}) {
  const defaultDelayMs = Number(options.defaultDelayMs ?? process.env.DEFAULT_DELAY_MS ?? 0);
  const signingSecret = String(
    options.signingSecret ?? process.env.ELECTROCO_SIGNING_SECRET ?? 'dev_electroco_secret',
  );

  const state = {
    delayMs: defaultDelayMs,
    payDelayMs: 0,
    failAll: false,
    failNext: false,
    failNextPay: false,
    errorCode: 'METER_DISCONNECTED',
    errorMessage: 'Electricity meter is disconnected',
    queryStatusOverride: null,
    bills: new Map([
      ['123456', { meterNumber: '123456', amount: '350.00', customerName: 'Sara Ahmed' }],
      ['654321', { meterNumber: '654321', amount: '125.50', customerName: 'Karim Nabil' }],
    ]),
    payments: new Map(),
    requests: [],
  };

  let txCounter = 1000;

  function resetState() {
    state.delayMs = defaultDelayMs;
    state.payDelayMs = 0;
    state.failAll = false;
    state.failNext = false;
    state.failNextPay = false;
    state.errorCode = 'METER_DISCONNECTED';
    state.errorMessage = 'Electricity meter is disconnected';
    state.queryStatusOverride = null;
    state.bills = new Map([
      ['123456', { meterNumber: '123456', amount: '350.00', customerName: 'Sara Ahmed' }],
      ['654321', { meterNumber: '654321', amount: '125.50', customerName: 'Karim Nabil' }],
    ]);
    state.payments.clear();
    state.requests.length = 0;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const method = req.method || 'GET';

    if (method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { status: 'ok', biller: 'electroco', apiVersions: ['v1', 'v2'] });
      return;
    }

    if (url.pathname.startsWith('/__control/')) {
      if (method === 'POST' && url.pathname === '/__control/reset') {
        resetState();
        sendJson(res, 200, { reset: true });
        return;
      }
      if (method === 'POST' && url.pathname === '/__control/behavior') {
        try {
          const { json: body } = await parseBody(req);
          if (typeof body.delayMs === 'number') state.delayMs = body.delayMs;
          if (typeof body.payDelayMs === 'number') state.payDelayMs = body.payDelayMs;
          if (typeof body.failAll === 'boolean') state.failAll = body.failAll;
          if (typeof body.failNext === 'boolean') state.failNext = body.failNext;
          if (typeof body.failNextPay === 'boolean') state.failNextPay = body.failNextPay;
          if (typeof body.errorCode === 'string') state.errorCode = body.errorCode;
          if (typeof body.errorMessage === 'string') state.errorMessage = body.errorMessage;
          if ('queryStatusOverride' in body) {
            state.queryStatusOverride = body.queryStatusOverride;
          }
          sendJson(res, 200, {
            delayMs: state.delayMs,
            payDelayMs: state.payDelayMs,
            failAll: state.failAll,
            failNext: state.failNext,
            failNextPay: state.failNextPay,
            errorCode: state.errorCode,
            queryStatusOverride: state.queryStatusOverride,
          });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON payload' });
        }
        return;
      }
      if (method === 'POST' && url.pathname === '/__control/bills') {
        try {
          const { json: body } = await parseBody(req);
          if (!body.meterNumber || !body.amount) {
            sendJson(res, 400, { error: 'meterNumber and amount are required' });
            return;
          }
          state.bills.set(String(body.meterNumber), {
            meterNumber: String(body.meterNumber),
            amount: String(body.amount),
            customerName: String(body.customerName ?? 'ElectroCo Customer'),
          });
          sendJson(res, 201, { saved: true });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON payload' });
        }
        return;
      }
      if (method === 'GET' && url.pathname === '/__control/requests') {
        sendJson(res, 200, { requests: state.requests });
        return;
      }
      sendJson(res, 404, { error: 'Unknown control endpoint' });
      return;
    }

    if (state.delayMs > 0) {
      await delay(state.delayMs);
    }

    // v1 Bill Inquiry: GET /v1/bills/:meterNumber
    const inquiryMatch = /^\/v1\/bills\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && inquiryMatch) {
      const meterNumber = decodeURIComponent(inquiryMatch[1]);
      state.requests.push({ method, path: url.pathname, meterNumber, at: new Date().toISOString() });

      if (state.failAll || state.failNext) {
        state.failNext = false;
        sendJson(res, 503, { errorCode: 'SERVICE_UNAVAILABLE', message: 'ElectroCo inquiry unavailable' });
        return;
      }

      if (meterNumber.startsWith('INVALID')) {
        sendJson(res, 404, { errorCode: 'METER_NOT_FOUND', message: `Meter ${meterNumber} not found` });
        return;
      }

      const bill = state.bills.get(meterNumber) ?? {
        meterNumber,
        amount: '350.00',
        customerName: 'ElectroCo Subscriber',
      };

      sendJson(res, 200, {
        meterNumber: bill.meterNumber,
        amount: bill.amount,
        currency: 'EGP',
        customerName: bill.customerName,
        billId: `ELEC-${bill.meterNumber}`,
      });
      return;
    }

    // v1 Pay Bill: POST /v1/payments
    if (method === 'POST' && url.pathname === '/v1/payments') {
      let body;
      try {
        body = (await parseBody(req)).json;
      } catch {
        sendJson(res, 400, { errorCode: 'INVALID_PAYLOAD', message: 'Malformed JSON body' });
        return;
      }

      state.requests.push({ method, path: url.pathname, body, at: new Date().toISOString() });

      if (state.payDelayMs > 0) {
        await delay(state.payDelayMs);
      }

      if (!body.reference || !body.meterNumber || !body.amount) {
        sendJson(res, 400, {
          status: 'FAILED',
          errorCode: 'MISSING_FIELDS',
          message: 'reference, meterNumber and amount are required',
        });
        return;
      }

      if (state.failAll || state.failNext || state.failNextPay) {
        state.failNext = false;
        state.failNextPay = false;
        const failed = {
          status: 'FAILED',
          reference: String(body.reference),
          errorCode: state.errorCode,
          message: state.errorMessage,
        };
        state.payments.set(String(body.reference), failed);
        sendJson(res, 422, failed);
        return;
      }

      const existing = state.payments.get(String(body.reference));
      if (existing) {
        sendJson(res, 200, existing);
        return;
      }

      txCounter += 1;
      const receipt = {
        status: 'PAID',
        reference: String(body.reference),
        billerReference: `ELECTRO-TX-${txCounter}`,
        meterNumber: String(body.meterNumber),
        amount: String(body.amount),
        currency: 'EGP',
      };
      state.payments.set(String(body.reference), receipt);
      sendJson(res, 200, receipt);
      return;
    }

    // v1 Query Status: GET /v1/payments/:reference
    const statusMatch = /^\/v1\/payments\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && statusMatch) {
      const reference = decodeURIComponent(statusMatch[1]);
      state.requests.push({ method, path: url.pathname, reference, at: new Date().toISOString() });

      if (state.queryStatusOverride) {
        sendJson(res, 200, {
          reference,
          status: state.queryStatusOverride,
          billerReference:
            state.queryStatusOverride === 'PAID' ? `ELECTRO-TX-${reference}` : undefined,
          message:
            state.queryStatusOverride === 'FAILED' ? state.errorMessage : undefined,
        });
        return;
      }

      const existing = state.payments.get(reference);
      if (!existing) {
        sendJson(res, 404, {
          reference,
          status: 'NOT_FOUND',
          message: 'Payment reference not found',
        });
        return;
      }

      sendJson(res, 200, existing);
      return;
    }

    // =========================================================================
    // ElectroCo API v2 (Change Request): new field names, piasters, HMAC-SHA256
    // =========================================================================

    // v2 Inquiry: GET /v2/accounts/:meterId/invoice
    const v2InquiryMatch = /^\/v2\/accounts\/([^/]+)\/invoice$/.exec(url.pathname);
    if (method === 'GET' && v2InquiryMatch) {
      if (!verifyV2Signature(signingSecret, method, url.pathname, req, '')) {
        sendJson(res, 401, {
          decline_code: 'INVALID_SIGNATURE',
          decline_message: 'HMAC signature verification failed',
        });
        return;
      }
      const meterId = decodeURIComponent(v2InquiryMatch[1]);
      state.requests.push({ method, path: url.pathname, meterId, version: 'v2', at: new Date().toISOString() });

      if (state.failAll || state.failNext) {
        state.failNext = false;
        sendJson(res, 503, { decline_code: 'SERVICE_UNAVAILABLE', decline_message: 'ElectroCo v2 unavailable' });
        return;
      }
      if (meterId.startsWith('INVALID')) {
        sendJson(res, 404, { decline_code: 'METER_NOT_FOUND', decline_message: `Meter ${meterId} not found` });
        return;
      }

      const bill = state.bills.get(meterId) ?? {
        meterNumber: meterId,
        amount: '350.00',
        customerName: 'ElectroCo Subscriber',
      };
      sendJson(res, 200, {
        meter_id: bill.meterNumber,
        amount_piasters: parseToPiasters(bill.amount),
        currency: 'EGP',
        subscriber_name: bill.customerName,
        invoice_ref: `ELEC-V2-${bill.meterNumber}`,
      });
      return;
    }

    // v2 Payment: POST /v2/settlements
    if (method === 'POST' && url.pathname === '/v2/settlements') {
      let raw;
      let body;
      try {
        const parsed = await parseBody(req);
        raw = parsed.raw;
        body = parsed.json;
      } catch {
        sendJson(res, 400, { decline_code: 'INVALID_PAYLOAD', decline_message: 'Malformed JSON body' });
        return;
      }

      if (!verifyV2Signature(signingSecret, method, url.pathname, req, raw)) {
        sendJson(res, 401, {
          settlement_state: 'DECLINED',
          decline_code: 'INVALID_SIGNATURE',
          decline_message: 'HMAC signature verification failed',
        });
        return;
      }

      state.requests.push({ method, path: url.pathname, body, version: 'v2', at: new Date().toISOString() });

      if (state.payDelayMs > 0) {
        await delay(state.payDelayMs);
      }

      if (!body.client_tx_id || !body.meter_id || !Number.isInteger(body.amount_piasters)) {
        sendJson(res, 400, {
          settlement_state: 'DECLINED',
          decline_code: 'INVALID_AMOUNT_PIASTERS',
          decline_message: 'client_tx_id, meter_id, and integer amount_piasters are required',
        });
        return;
      }

      if (state.failAll || state.failNext || state.failNextPay) {
        state.failNext = false;
        state.failNextPay = false;
        const declined = {
          settlement_state: 'DECLINED',
          client_tx_id: String(body.client_tx_id),
          decline_code: state.errorCode,
          decline_message: state.errorMessage,
        };
        state.payments.set(String(body.client_tx_id), declined);
        sendJson(res, 422, declined);
        return;
      }

      txCounter += 1;
      const settled = {
        settlement_state: 'SETTLED',
        client_tx_id: String(body.client_tx_id),
        provider_tx_id: `ELECTRO-V2-TX-${txCounter}`,
        meter_id: String(body.meter_id),
        amount_piasters: body.amount_piasters,
      };
      state.payments.set(String(body.client_tx_id), settled);
      sendJson(res, 200, settled);
      return;
    }

    // v2 Query Status: GET /v2/settlements/:clientTxId
    const v2StatusMatch = /^\/v2\/settlements\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && v2StatusMatch) {
      if (!verifyV2Signature(signingSecret, method, url.pathname, req, '')) {
        sendJson(res, 401, {
          decline_code: 'INVALID_SIGNATURE',
          decline_message: 'HMAC signature verification failed',
        });
        return;
      }
      const clientTxId = decodeURIComponent(v2StatusMatch[1]);
      const existing = state.payments.get(clientTxId);
      if (!existing) {
        sendJson(res, 404, { client_tx_id: clientTxId, settlement_state: 'NOT_FOUND' });
        return;
      }
      sendJson(res, 200, existing);
      return;
    }

    sendJson(res, 404, { errorCode: 'NOT_FOUND', message: 'Route not found' });
  });

  return { server, state, resetState };
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 4001);
  const { server } = createElectroCoServer();
  server.listen(port, () => {
    console.log(`ElectroCo mock server listening on port ${port}`);
  });
}

module.exports = { createElectroCoServer };
