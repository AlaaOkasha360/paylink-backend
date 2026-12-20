#!/usr/bin/env node
/**
 * Minimal zero-dependency CLI client for the PayLink REST API (Brief §3.4).
 * Requires Node 18+ (tested on Node 24).
 *
 * Usage:
 *   BASE_URL=http://localhost:3000 node scripts/paylink-cli.mjs <command> [args...]
 *   node scripts/paylink-cli.mjs help
 */

import { randomUUID } from 'node:crypto';

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');

function printHelp() {
  console.log(`PayLink CLI Client (BASE_URL=${BASE_URL})

Commands:
  health                                         Check /health (app, DB, RabbitMQ)
  seed                                           Seed ElectroCo, AquaCo, TopUpNet, and NetCo billers
  billers                                        List active billers
  services <billerId>                            List services for a biller
  register <name> <email> <phone> [type]         Register CUSTOMER (default) or AGENT account
  verify <accountId>                             Upgrade account to VERIFIED
  balance <accountId>                            Show available and held wallet balance
  topup <accountId> <amount> [method]            Top up wallet (SIMULATED_CARD | AGENT_CASH)
  inquire <accountId> <biller> <type> <billId>   Run bill inquiry (shows amount, fee, total)
  pay <accountId> <biller> <type> <billId> <amt> [idemKey]
                                                 Pay a bill from wallet (auto Idempotency-Key)
  payment <accountId> <reference>                Inspect one payment
  support <reference>                            Support view of a payment and full history
  notifications <reference>                      View notifications for a payment
  netco-pending                                  List queued NetCo batch payments
  netco-upload                                   Upload queued NetCo payments as daily batch CSV
  netco-results <batchId>                        Fetch NetCo result CSV and apply outcomes
  fees                                           List active fee configurations
  limits                                         Show active payment and velocity limits
  demo                                           Run end-to-end sample flow (seed -> pay -> receipt)
`);
}

async function request(method, path, { body, headers = {} } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { ok: res.ok, status: res.status, data };
}

function show(result) {
  console.log(JSON.stringify({ status: result.status, body: result.data }, null, 2));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

function requireArgs(args, count, usage) {
  if (args.length < count) {
    console.error(`Usage: node scripts/paylink-cli.mjs ${usage}`);
    process.exit(1);
  }
}

const DEFAULT_BILLERS = [
  {
    name: 'ElectroCo',
    code: 'electroco',
    protocol: 'REST_JSON',
    timeoutSeconds: 10,
    services: [
      {
        serviceName: 'Residential Electricity Bill',
        serviceType: 'ELECTRICITY',
        minAmount: '5.00',
        maxAmount: '10000.00',
        requiredFields: ['meterNumber'],
      },
    ],
    actorId: 'cli-admin',
    reason: 'Seed default ElectroCo electricity biller',
  },
  {
    name: 'AquaCo',
    code: 'aquaco',
    protocol: 'SOAP_XML',
    timeoutSeconds: 10,
    services: [
      {
        serviceName: 'Water Utility Bill',
        serviceType: 'WATER',
        minAmount: '5.00',
        maxAmount: '10000.00',
        requiredFields: ['subscriberNumber'],
      },
    ],
    actorId: 'cli-admin',
    reason: 'Seed default AquaCo water biller',
  },
  {
    name: 'TopUpNet',
    code: 'topupnet',
    protocol: 'ASYNC_REST',
    timeoutSeconds: 10,
    services: [
      {
        serviceName: 'Mobile Prepaid Top-Up',
        serviceType: 'MOBILE',
        minAmount: '5.00',
        maxAmount: '10000.00',
        requiredFields: ['phoneNumber'],
      },
    ],
    actorId: 'cli-admin',
    reason: 'Seed default TopUpNet mobile top-up biller',
  },
  {
    name: 'NetCo',
    code: 'netco',
    protocol: 'BATCH_CSV',
    timeoutSeconds: 10,
    services: [
      {
        serviceName: 'Home Internet Subscription',
        serviceType: 'INTERNET',
        minAmount: '5.00',
        maxAmount: '10000.00',
        requiredFields: ['subscriberId'],
      },
    ],
    actorId: 'cli-admin',
    reason: 'Seed default NetCo internet batch biller',
  },
];

async function seedBillers() {
  const results = [];
  for (const biller of DEFAULT_BILLERS) {
    const res = await request('POST', '/admin/billers', { body: biller });
    if (res.status === 201) {
      results.push({ code: biller.code, outcome: 'created', id: res.data.id });
    } else if (res.status === 409) {
      results.push({ code: biller.code, outcome: 'already_exists' });
    } else {
      show(res);
      process.exit(1);
    }
  }
  return results;
}

async function runDemo() {
  console.log('1. Checking /health ...');
  const health = await request('GET', '/health');
  if (!health.ok) {
    show(health);
    return;
  }
  console.log('   OK:', JSON.stringify(health.data));

  console.log('2. Seeding default billers ...');
  console.log('  ', JSON.stringify(await seedBillers()));

  console.log('3. Registering Sara Ahmed ...');
  const suffix = Date.now();
  const reg = await request('POST', '/accounts', {
    body: {
      fullName: 'Sara Ahmed',
      email: `sara-${suffix}@example.com`,
      phone: `+2010${String(suffix).slice(-8)}`,
      locale: 'en',
      accountType: 'CUSTOMER',
    },
  });
  if (!reg.ok) return show(reg);
  const accountId = reg.data.id;
  console.log(`   accountId=${accountId}, verification=${reg.data.verificationLevel}`);

  console.log('4. Topping up wallet with 500.00 EGP ...');
  const topup = await request('POST', `/wallets/${accountId}/top-ups`, {
    headers: { 'Idempotency-Key': randomUUID() },
    body: { amount: '500.00', method: 'SIMULATED_CARD' },
  });
  if (!topup.ok) return show(topup);
  console.log('   balance:', JSON.stringify(topup.data.balances ?? topup.data));

  console.log('5. Inquiring ElectroCo meter 123456 ...');
  const inq = await request('POST', '/payments/inquire', {
    headers: { 'x-account-id': accountId },
    body: { billerCode: 'electroco', serviceType: 'ELECTRICITY', billIdentifier: '123456' },
  });
  if (!inq.ok) return show(inq);
  console.log('   inquiry:', JSON.stringify(inq.data));

  console.log('6. Paying bill with Idempotency-Key ...');
  const idemKey = `cli-demo-${randomUUID()}`;
  const pay = await request('POST', '/payments', {
    headers: { 'x-account-id': accountId, 'Idempotency-Key': idemKey },
    body: {
      billerCode: 'electroco',
      serviceType: 'ELECTRICITY',
      billIdentifier: '123456',
      amount: inq.data.billAmount,
    },
  });
  if (!pay.ok) return show(pay);
  console.log(`   paymentReference=${pay.data.paymentReference}, status=${pay.data.status}, total=${pay.data.totalAmount}`);

  console.log('7. Replaying exact same Idempotency-Key (Hard Case 1) ...');
  const replay = await request('POST', '/payments', {
    headers: { 'x-account-id': accountId, 'Idempotency-Key': idemKey },
    body: {
      billerCode: 'electroco',
      serviceType: 'ELECTRICITY',
      billIdentifier: '123456',
      amount: inq.data.billAmount,
    },
  });
  console.log(`   replayReference=${replay.data?.paymentReference}, same=${replay.data?.paymentReference === pay.data.paymentReference}`);

  console.log('8. Final wallet balance ...');
  const bal = await request('GET', `/wallets/${accountId}/balance`);
  console.log('  ', JSON.stringify(bal.data));

  console.log('9. Support view (full status history) ...');
  const sup = await request('GET', `/support/payments/${pay.data.paymentReference}`, {
    headers: { 'x-role': 'SUPPORT', 'x-actor-id': 'cli-support' },
  });
  console.log('   transitions:', sup.data?.history?.length ?? 0);
}

async function main() {
  const [command = 'help', ...args] = process.argv.slice(2);

  switch (command) {
    case 'help':
    case '--help':
    case '-h':
      printHelp();
      return;
    case 'health':
      show(await request('GET', '/health'));
      return;
    case 'seed':
      console.log(JSON.stringify(await seedBillers(), null, 2));
      return;
    case 'billers':
      show(await request('GET', '/billers'));
      return;
    case 'services':
      requireArgs(args, 1, 'services <billerId>');
      show(await request('GET', `/billers/${args[0]}/services`));
      return;
    case 'register':
      requireArgs(args, 3, 'register <name> <email> <phone> [CUSTOMER|AGENT]');
      show(
        await request('POST', '/accounts', {
          body: {
            fullName: args[0],
            email: args[1],
            phone: args[2],
            locale: 'en',
            accountType: (args[3] || 'CUSTOMER').toUpperCase(),
          },
        }),
      );
      return;
    case 'verify':
      requireArgs(args, 1, 'verify <accountId>');
      show(
        await request('PATCH', `/accounts/${args[0]}/verify`, {
          body: { approved: true, actorId: 'cli-admin', reason: 'Verified via CLI' },
        }),
      );
      return;
    case 'balance':
      requireArgs(args, 1, 'balance <accountId>');
      show(await request('GET', `/wallets/${args[0]}/balance`));
      return;
    case 'topup':
      requireArgs(args, 2, 'topup <accountId> <amount> [SIMULATED_CARD|AGENT_CASH]');
      show(
        await request('POST', `/wallets/${args[0]}/top-ups`, {
          headers: { 'Idempotency-Key': randomUUID() },
          body: { amount: args[1], method: (args[2] || 'SIMULATED_CARD').toUpperCase() },
        }),
      );
      return;
    case 'inquire':
      requireArgs(args, 4, 'inquire <accountId> <billerCode> <serviceType> <billIdentifier>');
      show(
        await request('POST', '/payments/inquire', {
          headers: { 'x-account-id': args[0] },
          body: {
            billerCode: args[1].toLowerCase(),
            serviceType: args[2].toUpperCase(),
            billIdentifier: args[3],
          },
        }),
      );
      return;
    case 'pay':
      requireArgs(args, 5, 'pay <accountId> <billerCode> <serviceType> <billIdentifier> <amount> [idempotencyKey]');
      show(
        await request('POST', '/payments', {
          headers: {
            'x-account-id': args[0],
            'Idempotency-Key': args[5] || randomUUID(),
          },
          body: {
            billerCode: args[1].toLowerCase(),
            serviceType: args[2].toUpperCase(),
            billIdentifier: args[3],
            amount: args[4],
          },
        }),
      );
      return;
    case 'payment':
      requireArgs(args, 2, 'payment <accountId> <reference>');
      show(
        await request('GET', `/payments/${args[1]}`, {
          headers: { 'x-account-id': args[0] },
        }),
      );
      return;
    case 'support':
      requireArgs(args, 1, 'support <reference>');
      show(
        await request('GET', `/support/payments/${args[0]}`, {
          headers: { 'x-role': 'SUPPORT', 'x-actor-id': 'cli-support' },
        }),
      );
      return;
    case 'notifications':
      requireArgs(args, 1, 'notifications <reference>');
      show(await request('GET', `/notifications/payment/${args[0]}`));
      return;
    case 'netco-pending':
      show(await request('GET', '/biller-batches/netco/pending'));
      return;
    case 'netco-upload':
      show(await request('POST', '/biller-batches/netco/upload'));
      return;
    case 'netco-results':
      requireArgs(args, 1, 'netco-results <batchId>');
      show(await request('POST', `/biller-batches/netco/${args[0]}/fetch-results`));
      return;
    case 'fees':
      show(await request('GET', '/admin/config/fees'));
      return;
    case 'limits':
      show(await request('GET', '/admin/config/limits'));
      return;
    case 'demo':
      await runDemo();
      return;
    default:
      console.error(`Unknown command: ${command}`);
      printHelp();
      process.exit(1);
  }
}

main().catch((err) => {
  console.error('CLI error:', err.message);
  process.exit(1);
});
