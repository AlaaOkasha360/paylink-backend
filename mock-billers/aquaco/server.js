'use strict';

const http = require('node:http');

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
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

function sendXml(res, statusCode, xml) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/xml; charset=utf-8',
    'Content-Length': Buffer.byteLength(xml),
  });
  res.end(xml);
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function extractTag(xml, tagName) {
  const regex = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, 'i');
  const match = regex.exec(xml);
  return match ? match[1].trim() : null;
}

function parseToPiasters(decimalStr) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(decimalStr).trim());
  if (!match) return null;
  const whole = BigInt(match[1]);
  const frac = BigInt((match[2] ?? '').padEnd(2, '0'));
  return whole * 100n + frac;
}

function soapFault(code, message) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <soap:Fault>
      <faultcode>${escapeXml(code)}</faultcode>
      <faultstring>${escapeXml(message)}</faultstring>
    </soap:Fault>
  </soap:Body>
</soap:Envelope>`;
}

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/**
 * AquaCo Mock Biller (Water — SOAP-style XML over HTTP, 2–4s delay by default,
 * rejects payments above the bill amount).
 */
function createAquaCoServer(options = {}) {
  const defaultDelayMs = Number(options.defaultDelayMs ?? process.env.DEFAULT_DELAY_MS ?? 2500);

  const state = {
    delayMs: defaultDelayMs,
    failAll: false,
    failNext: false,
    failNextPay: false,
    errorCode: 'AQUA_ERR_ACCOUNT_SUSPENDED',
    errorMessage: 'Water subscriber account is suspended',
    queryStatusOverride: null,
    bills: new Map([
      ['WTR-100', { subscriberNumber: 'WTR-100', amountDue: '180.00', customerName: 'Omar Hassan' }],
      ['WTR-200', { subscriberNumber: 'WTR-200', amountDue: '95.50', customerName: 'Mona Adel' }],
    ]),
    payments: new Map(),
    requests: [],
  };

  let receiptCounter = 5000;

  function resetState() {
    state.delayMs = defaultDelayMs;
    state.failAll = false;
    state.failNext = false;
    state.failNextPay = false;
    state.errorCode = 'AQUA_ERR_ACCOUNT_SUSPENDED';
    state.errorMessage = 'Water subscriber account is suspended';
    state.queryStatusOverride = null;
    state.bills = new Map([
      ['WTR-100', { subscriberNumber: 'WTR-100', amountDue: '180.00', customerName: 'Omar Hassan' }],
      ['WTR-200', { subscriberNumber: 'WTR-200', amountDue: '95.50', customerName: 'Mona Adel' }],
    ]);
    state.payments.clear();
    state.requests.length = 0;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const method = req.method || 'GET';

    if (method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { status: 'ok', biller: 'aquaco', protocol: 'soap-xml' });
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
          const body = JSON.parse((await readRawBody(req)) || '{}');
          if (typeof body.delayMs === 'number') state.delayMs = body.delayMs;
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
          const body = JSON.parse((await readRawBody(req)) || '{}');
          if (!body.subscriberNumber || !body.amountDue) {
            sendJson(res, 400, { error: 'subscriberNumber and amountDue are required' });
            return;
          }
          state.bills.set(String(body.subscriberNumber), {
            subscriberNumber: String(body.subscriberNumber),
            amountDue: String(body.amountDue),
            customerName: String(body.customerName ?? 'AquaCo Customer'),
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

    if (method !== 'POST' || url.pathname !== '/soap/water') {
      sendXml(res, 404, soapFault('AQUA_ERR_ROUTE', 'Endpoint not found'));
      return;
    }

    const xml = await readRawBody(req);
    state.requests.push({ method, path: url.pathname, xml, at: new Date().toISOString() });

    if (state.delayMs > 0) {
      await delay(state.delayMs);
    }

    // 1. Inquiry
    if (xml.includes('<InquireWaterBillRequest>')) {
      const subscriberNumber = extractTag(xml, 'SubscriberNumber');
      if (!subscriberNumber) {
        sendXml(res, 400, soapFault('AQUA_ERR_INVALID_REQUEST', 'Missing SubscriberNumber'));
        return;
      }
      // failNextPay is left alone here: it refuses the next payment, not the inquiry before it.
      if (state.failAll || state.failNext) {
        state.failNext = false;
        sendXml(res, 503, soapFault(state.errorCode, state.errorMessage));
        return;
      }
      if (subscriberNumber.startsWith('INVALID')) {
        sendXml(res, 404, soapFault('AQUA_ERR_SUBSCRIBER_NOT_FOUND', `Subscriber ${subscriberNumber} not found`));
        return;
      }
      const bill = state.bills.get(subscriberNumber) ?? {
        subscriberNumber,
        amountDue: '180.00',
        customerName: 'AquaCo Subscriber',
      };
      sendXml(
        res,
        200,
        `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <InquireWaterBillResponse>
      <SubscriberNumber>${escapeXml(bill.subscriberNumber)}</SubscriberNumber>
      <AmountDue>${escapeXml(bill.amountDue)}</AmountDue>
      <Currency>EGP</Currency>
      <CustomerName>${escapeXml(bill.customerName)}</CustomerName>
    </InquireWaterBillResponse>
  </soap:Body>
</soap:Envelope>`,
      );
      return;
    }

    // 2. Payment
    if (xml.includes('<PayWaterBillRequest>')) {
      const ref = extractTag(xml, 'TransactionRef');
      const subscriberNumber = extractTag(xml, 'SubscriberNumber');
      const paymentAmountStr = extractTag(xml, 'PaymentAmount');

      if (!ref || !subscriberNumber || !paymentAmountStr) {
        sendXml(res, 400, soapFault('AQUA_ERR_INVALID_REQUEST', 'Missing required XML payment fields'));
        return;
      }

      if (state.failAll || state.failNext || state.failNextPay) {
        state.failNext = false;
        state.failNextPay = false;
        state.payments.set(ref, {
          status: 'REJECTED',
          errorCode: state.errorCode,
          message: state.errorMessage,
        });
        sendXml(res, 400, soapFault(state.errorCode, state.errorMessage));
        return;
      }

      const bill = state.bills.get(subscriberNumber) ?? {
        subscriberNumber,
        amountDue: '180.00',
        customerName: 'AquaCo Subscriber',
      };

      const paidPiasters = parseToPiasters(paymentAmountStr);
      const duePiasters = parseToPiasters(bill.amountDue);
      if (paidPiasters === null || duePiasters === null) {
        sendXml(res, 400, soapFault('AQUA_ERR_INVALID_AMOUNT', 'Malformed decimal payment amount'));
        return;
      }

      // Brief 2.4: AquaCo rejects payments above the bill amount
      if (paidPiasters > duePiasters) {
        const message = `Payment amount ${paymentAmountStr} exceeds bill due ${bill.amountDue}`;
        state.payments.set(ref, {
          status: 'REJECTED',
          errorCode: 'AQUA_ERR_OVERPAYMENT',
          message,
        });
        sendXml(res, 400, soapFault('AQUA_ERR_OVERPAYMENT', message));
        return;
      }

      const existing = state.payments.get(ref);
      if (existing && existing.status === 'CONFIRMED') {
        sendXml(
          res,
          200,
          `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <PayWaterBillResponse>
      <ResultStatus>CONFIRMED</ResultStatus>
      <TransactionRef>${escapeXml(ref)}</TransactionRef>
      <ReceiptNumber>${escapeXml(existing.receiptNumber)}</ReceiptNumber>
    </PayWaterBillResponse>
  </soap:Body>
</soap:Envelope>`,
        );
        return;
      }

      receiptCounter += 1;
      const receiptNumber = `AQUA-TX-${receiptCounter}`;
      state.payments.set(ref, { status: 'CONFIRMED', receiptNumber });
      sendXml(
        res,
        200,
        `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <PayWaterBillResponse>
      <ResultStatus>CONFIRMED</ResultStatus>
      <TransactionRef>${escapeXml(ref)}</TransactionRef>
      <ReceiptNumber>${escapeXml(receiptNumber)}</ReceiptNumber>
    </PayWaterBillResponse>
  </soap:Body>
</soap:Envelope>`,
      );
      return;
    }

    // 3. Query Status
    if (xml.includes('<QueryWaterPaymentRequest>')) {
      const ref = extractTag(xml, 'TransactionRef');
      if (!ref) {
        sendXml(res, 400, soapFault('AQUA_ERR_INVALID_REQUEST', 'Missing TransactionRef'));
        return;
      }

      if (state.queryStatusOverride) {
        sendXml(
          res,
          200,
          `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <QueryWaterPaymentResponse>
      <ResultStatus>${escapeXml(state.queryStatusOverride)}</ResultStatus>
      <TransactionRef>${escapeXml(ref)}</TransactionRef>
      <ReceiptNumber>${state.queryStatusOverride === 'CONFIRMED' ? escapeXml(`AQUA-TX-${ref}`) : ''}</ReceiptNumber>
      <Reason>${state.queryStatusOverride === 'REJECTED' ? escapeXml(state.errorMessage) : ''}</Reason>
    </QueryWaterPaymentResponse>
  </soap:Body>
</soap:Envelope>`,
        );
        return;
      }

      const existing = state.payments.get(ref);
      const status = existing ? existing.status : 'NOT_FOUND';
      sendXml(
        res,
        200,
        `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <QueryWaterPaymentResponse>
      <ResultStatus>${escapeXml(status)}</ResultStatus>
      <TransactionRef>${escapeXml(ref)}</TransactionRef>
      <ReceiptNumber>${escapeXml(existing?.receiptNumber ?? '')}</ReceiptNumber>
      <Reason>${escapeXml(existing?.message ?? '')}</Reason>
    </QueryWaterPaymentResponse>
  </soap:Body>
</soap:Envelope>`,
      );
      return;
    }

    sendXml(res, 400, soapFault('AQUA_ERR_UNKNOWN_ACTION', 'Unsupported SOAP request'));
  });

  return { server, state, resetState };
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 4002);
  const { server } = createAquaCoServer();
  server.listen(port, () => {
    console.log(`AquaCo SOAP/XML mock server listening on port ${port}`);
  });
}

module.exports = { createAquaCoServer };
