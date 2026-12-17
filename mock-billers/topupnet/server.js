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
 * TopUpNet Mock Biller (Mobile top-up — REST JSON, asynchronous).
 * Immediately replies "accepted" (202), then asynchronously POSTs the final
 * outcome ("success" or "failed") to the provided callbackUrl.
 * Supports duplicate callback injection (hard case 6) and dropped callbacks.
 */
function createTopUpNetServer(options = {}) {
  const defaultCallbackDelayMs = Number(
    options.defaultCallbackDelayMs ?? process.env.DEFAULT_CALLBACK_DELAY_MS ?? 1000,
  );
  const defaultCallbackUrl =
    options.defaultCallbackUrl ?? process.env.PAYLINK_CALLBACK_URL ?? 'http://app:3000/callbacks/topupnet';

  const state = {
    delayMs: 0,
    callbackDelayMs: defaultCallbackDelayMs,
    callbackOutcome: 'success',
    callbackReason: undefined,
    duplicateCallbacks: 1,
    dropCallback: false,
    failSync: false,
    queryStatusOverride: null,
    payments: new Map(),
    requests: [],
    callbackDeliveries: [],
    pendingTimers: new Set(),
  };

  let txCounter = 8000;

  function clearPendingTimers() {
    for (const timer of state.pendingTimers) {
      clearTimeout(timer);
    }
    state.pendingTimers.clear();
  }

  function resetState() {
    clearPendingTimers();
    state.delayMs = 0;
    state.callbackDelayMs = defaultCallbackDelayMs;
    state.callbackOutcome = 'success';
    state.callbackReason = undefined;
    state.duplicateCallbacks = 1;
    state.dropCallback = false;
    state.failSync = false;
    state.queryStatusOverride = null;
    state.payments.clear();
    state.requests.length = 0;
    state.callbackDeliveries.length = 0;
  }

  async function deliverCallback(callbackUrl, payload, times) {
    for (let i = 0; i < times; i += 1) {
      try {
        const res = await fetch(callbackUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        state.callbackDeliveries.push({
          attempt: i + 1,
          callbackUrl,
          payload,
          httpStatus: res.status,
          at: new Date().toISOString(),
        });
      } catch (error) {
        state.callbackDeliveries.push({
          attempt: i + 1,
          callbackUrl,
          payload,
          error: error instanceof Error ? error.message : String(error),
          at: new Date().toISOString(),
        });
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const method = req.method || 'GET';

    if (method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { status: 'ok', biller: 'topupnet', mode: 'async-callback' });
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
          if (typeof body.callbackDelayMs === 'number') state.callbackDelayMs = body.callbackDelayMs;
          if (body.callbackOutcome === 'success' || body.callbackOutcome === 'failed') {
            state.callbackOutcome = body.callbackOutcome;
          }
          if ('callbackReason' in body) state.callbackReason = body.callbackReason;
          if (typeof body.duplicateCallbacks === 'number' && body.duplicateCallbacks >= 1) {
            state.duplicateCallbacks = body.duplicateCallbacks;
          }
          if (typeof body.dropCallback === 'boolean') state.dropCallback = body.dropCallback;
          if (typeof body.failSync === 'boolean') state.failSync = body.failSync;
          if ('queryStatusOverride' in body) state.queryStatusOverride = body.queryStatusOverride;
          sendJson(res, 200, {
            delayMs: state.delayMs,
            callbackDelayMs: state.callbackDelayMs,
            callbackOutcome: state.callbackOutcome,
            duplicateCallbacks: state.duplicateCallbacks,
            dropCallback: state.dropCallback,
            failSync: state.failSync,
          });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON payload' });
        }
        return;
      }
      if (method === 'POST' && url.pathname === '/__control/trigger-callback') {
        try {
          const body = await parseBody(req);
          const reference = String(body.reference ?? '');
          const record = state.payments.get(reference);
          const targetUrl = String(body.callbackUrl ?? record?.callbackUrl ?? defaultCallbackUrl);
          const outcome = body.status === 'failed' ? 'failed' : 'success';
          const times = Number(body.times ?? state.duplicateCallbacks ?? 1);
          const payload = {
            eventId: String(body.eventId ?? `EVT-${reference}`),
            reference,
            billerReference: String(body.billerReference ?? record?.transactionId ?? `TOPUP-${reference}`),
            status: outcome,
            reason: body.reason ?? (outcome === 'failed' ? 'Operator rejected top-up' : undefined),
          };
          if (record) {
            record.status = outcome;
          }
          await deliverCallback(targetUrl, payload, times);
          sendJson(res, 200, { delivered: times, payload });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON payload' });
        }
        return;
      }
      if (method === 'GET' && url.pathname === '/__control/requests') {
        sendJson(res, 200, {
          requests: state.requests,
          callbackDeliveries: state.callbackDeliveries,
        });
        return;
      }
      sendJson(res, 404, { error: 'Unknown control endpoint' });
      return;
    }

    if (state.delayMs > 0) {
      await delay(state.delayMs);
    }

    // Inquiry: GET /api/inquiry/:phoneNumber
    const inquiryMatch = /^\/api\/inquiry\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && inquiryMatch) {
      const phoneNumber = decodeURIComponent(inquiryMatch[1]);
      state.requests.push({ method, path: url.pathname, phoneNumber, at: new Date().toISOString() });

      if (state.failSync) {
        sendJson(res, 503, { errorCode: 'TOPUP_UNAVAILABLE', message: 'TopUpNet service unavailable' });
        return;
      }
      if (phoneNumber.startsWith('INVALID')) {
        sendJson(res, 404, { errorCode: 'INVALID_MSISDN', message: `Phone ${phoneNumber} not found` });
        return;
      }

      sendJson(res, 200, {
        phoneNumber,
        amount: '100.00',
        currency: 'EGP',
        operator: 'TopUpNet',
      });
      return;
    }

    // Async top-up: POST /api/topup
    if (method === 'POST' && url.pathname === '/api/topup') {
      let body;
      try {
        body = await parseBody(req);
      } catch {
        sendJson(res, 400, { errorCode: 'INVALID_JSON', message: 'Malformed JSON body' });
        return;
      }

      state.requests.push({ method, path: url.pathname, body, at: new Date().toISOString() });

      if (!body.reference || !body.phoneNumber || !body.amount) {
        sendJson(res, 400, {
          status: 'failed',
          errorCode: 'MISSING_FIELDS',
          message: 'reference, phoneNumber, and amount are required',
        });
        return;
      }

      if (state.failSync) {
        sendJson(res, 422, {
          status: 'failed',
          errorCode: 'TOPUP_REJECTED',
          message: 'Mobile operator rejected top-up request',
        });
        return;
      }

      txCounter += 1;
      const transactionId = `TOPUP-TX-${txCounter}`;
      const callbackUrl = String(body.callbackUrl ?? defaultCallbackUrl);
      const record = {
        reference: String(body.reference),
        transactionId,
        phoneNumber: String(body.phoneNumber),
        amount: String(body.amount),
        callbackUrl,
        status: 'accepted',
      };
      state.payments.set(record.reference, record);

      if (!state.dropCallback) {
        const outcome = state.callbackOutcome;
        const reason = state.callbackReason;
        const times = state.duplicateCallbacks;
        const payload = {
          eventId: `EVT-${record.reference}`,
          reference: record.reference,
          billerReference: transactionId,
          status: outcome,
          reason: outcome === 'failed' ? reason ?? 'Operator failed top-up' : undefined,
        };
        const timer = setTimeout(() => {
          state.pendingTimers.delete(timer);
          record.status = outcome;
          void deliverCallback(callbackUrl, payload, times);
        }, state.callbackDelayMs);
        timer.unref?.();
        state.pendingTimers.add(timer);
      }

      sendJson(res, 202, {
        status: 'accepted',
        reference: record.reference,
        transactionId,
      });
      return;
    }

    // Query Status: GET /api/topup/:reference
    const statusMatch = /^\/api\/topup\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && statusMatch) {
      const reference = decodeURIComponent(statusMatch[1]);
      state.requests.push({ method, path: url.pathname, reference, at: new Date().toISOString() });

      if (state.queryStatusOverride) {
        sendJson(res, 200, {
          reference,
          status: state.queryStatusOverride,
          transactionId: `TOPUP-TX-${reference}`,
          reason: state.queryStatusOverride === 'failed' ? state.callbackReason ?? 'Failed at operator' : undefined,
        });
        return;
      }

      const existing = state.payments.get(reference);
      if (!existing) {
        sendJson(res, 404, { reference, status: 'not_found' });
        return;
      }
      sendJson(res, 200, existing);
      return;
    }

    sendJson(res, 404, { errorCode: 'NOT_FOUND', message: 'Route not found' });
  });

  server.on('close', () => {
    clearPendingTimers();
  });

  return { server, state, resetState, clearPendingTimers };
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 4003);
  const { server } = createTopUpNetServer();
  server.listen(port, () => {
    console.log(`TopUpNet async mock server listening on port ${port}`);
  });
}

module.exports = { createTopUpNetServer };
