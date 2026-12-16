'use strict';

const http = require('node:http');

function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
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

  const state = {
    delayMs: defaultDelayMs,
    failAll: false,
    failNext: false,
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
    state.failAll = false;
    state.failNext = false;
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
      sendJson(res, 200, { status: 'ok', biller: 'electroco', apiVersion: 'v1' });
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
          const body = await parseBody(req);
          if (typeof body.delayMs === 'number') state.delayMs = body.delayMs;
          if (typeof body.failAll === 'boolean') state.failAll = body.failAll;
          if (typeof body.failNext === 'boolean') state.failNext = body.failNext;
          if (typeof body.errorCode === 'string') state.errorCode = body.errorCode;
          if (typeof body.errorMessage === 'string') state.errorMessage = body.errorMessage;
          if ('queryStatusOverride' in body) {
            state.queryStatusOverride = body.queryStatusOverride;
          }
          sendJson(res, 200, {
            delayMs: state.delayMs,
            failAll: state.failAll,
            failNext: state.failNext,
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
          const body = await parseBody(req);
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
        body = await parseBody(req);
      } catch {
        sendJson(res, 400, { errorCode: 'INVALID_PAYLOAD', message: 'Malformed JSON body' });
        return;
      }

      state.requests.push({ method, path: url.pathname, body, at: new Date().toISOString() });

      if (!body.reference || !body.meterNumber || !body.amount) {
        sendJson(res, 400, {
          status: 'FAILED',
          errorCode: 'MISSING_FIELDS',
          message: 'reference, meterNumber and amount are required',
        });
        return;
      }

      if (state.failAll || state.failNext) {
        state.failNext = false;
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
