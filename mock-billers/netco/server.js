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

function sendCsv(res, statusCode, csv) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Length': Buffer.byteLength(csv),
  });
  res.end(csv);
}

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function parseCsvLine(line) {
  const cells = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseToPiasters(decimalStr) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(decimalStr ?? '').trim());
  if (!match) return null;
  const whole = BigInt(match[1]);
  const frac = BigInt((match[2] ?? '').padEnd(2, '0'));
  return whole * 100n + frac;
}

/**
 * NetCo Mock Biller (Internet bills — Daily batch CSV file, no live inquiry).
 *
 * Protocol (Brief §2.4):
 * - No live bill inquiry endpoint.
 * - PayLink uploads a daily CSV file of queued payments via POST /batch/upload
 *   (header: payment_reference,subscriber_id,amount).
 * - NetCo produces a result CSV file available via GET /batch/:batchId/results
 *   (header: payment_reference,subscriber_id,amount,status,biller_reference,failure_reason).
 * - Supports /__control/* switches for automated testing:
 *   reset, behavior (delayMs, failAll, failNext, autoProcess, failReferences,
 *   errorCode, errorMessage, queryStatusOverride), process (simulates next morning),
 *   requests, and batches.
 */
function createNetCoServer(options = {}) {
  const defaultDelayMs = Number(options.defaultDelayMs ?? process.env.DEFAULT_DELAY_MS ?? 0);
  const defaultAutoProcess =
    options.autoProcess ?? (process.env.NETCO_AUTO_PROCESS !== 'false');

  const state = {
    delayMs: defaultDelayMs,
    autoProcess: defaultAutoProcess,
    failAll: false,
    failNext: false,
    failReferences: new Set(),
    errorCode: 'NETCO_ACCOUNT_SUSPENDED',
    errorMessage: 'Internet subscriber line is suspended',
    queryStatusOverride: null,
    batches: new Map(),
    payments: new Map(),
    requests: [],
  };

  let batchCounter = 100;
  let txCounter = 9000;

  function resetState() {
    state.delayMs = defaultDelayMs;
    state.autoProcess = defaultAutoProcess;
    state.failAll = false;
    state.failNext = false;
    state.failReferences.clear();
    state.errorCode = 'NETCO_ACCOUNT_SUSPENDED';
    state.errorMessage = 'Internet subscriber line is suspended';
    state.queryStatusOverride = null;
    state.batches.clear();
    state.payments.clear();
    state.requests.length = 0;
  }

  function evaluateRow(row, batchId) {
    const existing = state.payments.get(row.paymentReference);
    if (existing && (existing.status === 'COMPLETED' || existing.status === 'FAILED')) {
      return existing;
    }

    const shouldFail =
      state.failAll ||
      state.failReferences.has(row.paymentReference) ||
      row.subscriberId.toUpperCase().startsWith('INVALID') ||
      row.subscriberId.toUpperCase().startsWith('SUSPENDED');

    if (shouldFail) {
      const failureReason = row.subscriberId.toUpperCase().startsWith('INVALID')
        ? `Internet subscriber ${row.subscriberId} not found`
        : state.errorMessage;
      const record = {
        paymentReference: row.paymentReference,
        subscriberId: row.subscriberId,
        amount: row.amount,
        batchId,
        status: 'FAILED',
        billerReference: '',
        failureReason,
      };
      state.payments.set(row.paymentReference, record);
      return record;
    }

    txCounter += 1;
    const record = {
      paymentReference: row.paymentReference,
      subscriberId: row.subscriberId,
      amount: row.amount,
      batchId,
      status: 'COMPLETED',
      billerReference: `NETCO-TX-${txCounter}`,
      failureReason: '',
    };
    state.payments.set(row.paymentReference, record);
    return record;
  }

  function buildResultCsv(batch) {
    const header =
      'payment_reference,subscriber_id,amount,status,biller_reference,failure_reason';
    const lines = batch.results.map((r) =>
      [
        r.paymentReference,
        r.subscriberId,
        r.amount,
        r.status,
        r.billerReference,
        r.failureReason,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    return `${header}\n${lines.join('\n')}${lines.length > 0 ? '\n' : ''}`;
  }

  function finalizeBatch(batch) {
    if (batch.status === 'READY') return;
    batch.results = batch.rows.map((row) => evaluateRow(row, batch.batchId));
    batch.status = 'READY';
    batch.processedAt = new Date().toISOString();
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const method = req.method || 'GET';

    if (method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { status: 'ok', biller: 'netco', protocol: 'batch-csv' });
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
          if (typeof body.autoProcess === 'boolean') state.autoProcess = body.autoProcess;
          if (typeof body.failAll === 'boolean') state.failAll = body.failAll;
          if (typeof body.failNext === 'boolean') state.failNext = body.failNext;
          if (Array.isArray(body.failReferences)) {
            state.failReferences = new Set(body.failReferences.map(String));
          }
          if (typeof body.errorCode === 'string') state.errorCode = body.errorCode;
          if (typeof body.errorMessage === 'string') state.errorMessage = body.errorMessage;
          if ('queryStatusOverride' in body) {
            state.queryStatusOverride = body.queryStatusOverride;
          }
          sendJson(res, 200, {
            delayMs: state.delayMs,
            autoProcess: state.autoProcess,
            failAll: state.failAll,
            failNext: state.failNext,
            failReferences: Array.from(state.failReferences),
            errorCode: state.errorCode,
            queryStatusOverride: state.queryStatusOverride,
          });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON payload' });
        }
        return;
      }

      if (method === 'POST' && url.pathname === '/__control/process') {
        let processedCount = 0;
        for (const batch of state.batches.values()) {
          if (batch.status !== 'READY') {
            finalizeBatch(batch);
            processedCount += 1;
          }
        }
        sendJson(res, 200, { processedBatches: processedCount });
        return;
      }

      if (method === 'GET' && url.pathname === '/__control/requests') {
        sendJson(res, 200, { requests: state.requests });
        return;
      }

      if (method === 'GET' && url.pathname === '/__control/batches') {
        const list = Array.from(state.batches.values()).map((b) => ({
          batchId: b.batchId,
          status: b.status,
          rowCount: b.rows.length,
          uploadedAt: b.uploadedAt,
          processedAt: b.processedAt ?? null,
        }));
        sendJson(res, 200, { batches: list });
        return;
      }

      sendJson(res, 404, { error: 'Unknown control endpoint' });
      return;
    }

    if (state.delayMs > 0) {
      await delay(state.delayMs);
    }

    // 1. Upload daily payment batch CSV: POST /batch/upload
    if (method === 'POST' && url.pathname === '/batch/upload') {
      const rawCsv = await readRawBody(req);
      state.requests.push({ method, path: url.pathname, bytes: Buffer.byteLength(rawCsv), at: new Date().toISOString() });

      if (state.failNext) {
        state.failNext = false;
        sendJson(res, 503, {
          errorCode: 'NETCO_BATCH_UNAVAILABLE',
          message: 'NetCo batch ingestion temporarily unavailable',
        });
        return;
      }

      const lines = rawCsv
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      if (lines.length < 2) {
        sendJson(res, 400, {
          errorCode: 'EMPTY_BATCH_CSV',
          message: 'CSV must contain a header and at least one payment row',
        });
        return;
      }

      const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const refIdx = header.indexOf('payment_reference');
      const subIdx = header.indexOf('subscriber_id');
      const amtIdx = header.indexOf('amount');

      if (refIdx === -1 || subIdx === -1 || amtIdx === -1) {
        sendJson(res, 400, {
          errorCode: 'INVALID_CSV_HEADER',
          message: 'CSV header must include payment_reference, subscriber_id, and amount',
        });
        return;
      }

      const rows = [];
      for (let i = 1; i < lines.length; i += 1) {
        const cols = parseCsvLine(lines[i]);
        const paymentReference = cols[refIdx] ?? '';
        const subscriberId = cols[subIdx] ?? '';
        const amount = cols[amtIdx] ?? '';
        const piasters = parseToPiasters(amount);

        if (!paymentReference || !subscriberId || piasters === null || piasters <= 0n) {
          sendJson(res, 400, {
            errorCode: 'INVALID_CSV_ROW',
            message: `Invalid CSV row at line ${i + 1}`,
          });
          return;
        }
        rows.push({ paymentReference, subscriberId, amount });
      }

      batchCounter += 1;
      const batchId = `NETCO-BATCH-${batchCounter}`;
      const batch = {
        batchId,
        status: 'PROCESSING',
        uploadedAt: new Date().toISOString(),
        processedAt: null,
        rows,
        results: [],
      };

      for (const row of rows) {
        if (!state.payments.has(row.paymentReference)) {
          state.payments.set(row.paymentReference, {
            paymentReference: row.paymentReference,
            subscriberId: row.subscriberId,
            amount: row.amount,
            batchId,
            status: 'PENDING',
            billerReference: '',
            failureReason: '',
          });
        }
      }

      state.batches.set(batchId, batch);
      if (state.autoProcess) {
        finalizeBatch(batch);
      }

      sendJson(res, 202, {
        batchId,
        status: batch.status,
        acceptedCount: rows.length,
        resultsUrl: `/batch/${batchId}/results`,
      });
      return;
    }

    // 2. Download batch result CSV: GET /batch/:batchId/results
    const resultMatch = /^\/batch\/([^/]+)\/results$/.exec(url.pathname);
    if (method === 'GET' && resultMatch) {
      const batchId = decodeURIComponent(resultMatch[1]);
      state.requests.push({ method, path: url.pathname, batchId, at: new Date().toISOString() });

      const batch = state.batches.get(batchId);
      if (!batch) {
        sendJson(res, 404, {
          errorCode: 'BATCH_NOT_FOUND',
          message: `Batch ${batchId} not found`,
        });
        return;
      }

      if (batch.status !== 'READY') {
        sendJson(res, 202, {
          batchId,
          status: 'PROCESSING',
          message: 'Result file will be ready after overnight batch processing',
        });
        return;
      }

      sendCsv(res, 200, buildResultCsv(batch));
      return;
    }

    // 3. Query single payment batch status: GET /batch/payments/:reference
    const statusMatch = /^\/batch\/payments\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && statusMatch) {
      const paymentReference = decodeURIComponent(statusMatch[1]);
      state.requests.push({ method, path: url.pathname, paymentReference, at: new Date().toISOString() });

      if (state.queryStatusOverride) {
        sendJson(res, 200, {
          paymentReference,
          status: state.queryStatusOverride,
        });
        return;
      }

      const record = state.payments.get(paymentReference);
      if (!record) {
        sendJson(res, 404, {
          errorCode: 'PAYMENT_NOT_FOUND',
          message: `Payment ${paymentReference} not found in any NetCo batch`,
        });
        return;
      }

      sendJson(res, 200, {
        paymentReference: record.paymentReference,
        batchId: record.batchId,
        status: record.status,
        billerReference: record.billerReference || undefined,
        failureReason: record.failureReason || undefined,
      });
      return;
    }

    sendJson(res, 404, { errorCode: 'NOT_FOUND', message: 'NetCo mock route not found' });
  });

  return { server, state, resetState };
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 4004);
  const { server } = createNetCoServer();
  server.listen(port, () => {
    console.log(`[netco-mock] listening on port ${port}`);
  });
}

module.exports = { createNetCoServer };
