#!/usr/bin/env node
/**
 * web-page-to-json — one command, one page, structured JSON.
 *
 *   node bin.mjs https://example.com
 *
 * Pays $0.003 USDC on Base via x402 v2 (EIP-3009 transferWithAuthorization).
 * Requires PAYER_PRIVATE_KEY in the environment: a Base wallet holding
 * >= 0.003 USDC and a little ETH for nothing else — the transfer is
 * gasless for the payer on this route (spender-paid, EIP-3009).
 *
 * What it deliberately does NOT do:
 *  - send more than the quoted price (the 402 challenge is the ceiling)
 *  - retry a settle (a timeout is not permission to pay twice)
 *  - read a payTo from anything except the live 402 challenge
 */
import { privateKeyToAccount } from 'viem/accounts';
import { parseChallenge, selectOption, assertPrice, settleOnce } from './lib.mjs';

const ENDPOINT = process.env.ENDPOINT || 'https://veriton-pay402.vercel.app/api/report';
const url = process.argv[2];
if (!url) {
  console.error('usage: node bin.mjs <public-url>');
  process.exit(2);
}
const pk = process.env.PAYER_PRIVATE_KEY;
if (!pk) {
  console.error('Missing PAYER_PRIVATE_KEY (Base wallet with >=0.003 USDC).');
  process.exit(2);
}

const account = privateKeyToAccount(pk.startsWith('0x') ? pk : '0x' + pk);

function b64(s) { return Buffer.from(s, 'utf8').toString('base64'); }
function unb64(s) { return Buffer.from(s, 'base64').toString('utf8'); }

// 1. Ask unpaid. A 402 is the expected answer and carries the exact terms.
const probe = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url }),
});
if (probe.status !== 402) {
  const body = await probe.text();
  if (probe.ok) { console.log(body); process.exit(0); }
  console.error(`Expected 402, got ${probe.status}: ${body.slice(0, 300)}`);
  process.exit(1);
}

// 2. Read the terms from the challenge — a base64 PAYMENT-REQUIRED header
//    or a JSON body. Never from a cached or copied address.
const hdr = probe.headers.get('payment-required');
const challenge = parseChallenge(hdr ? unb64(hdr) : await probe.text());
const MAX = process.env.MAX_AMOUNT_ATOMIC || '3000'; // 0.003 USDC hard ceiling
let opt, amount;
try {
  opt = selectOption(challenge.accepts, { chainId: 8453 });
  amount = assertPrice(opt, MAX);
} catch (e) {
  console.error('Refusing to pay:', e.message);
  process.exit(1);
}
console.error(`paying ${Number(amount) / 1e6} USDC to ${opt.payTo} on ${opt.network} (${opt.asset})`);

// 3. Sign an EIP-3009 authorization. The exact EIP-712 shape comes from the
//    token contract's own name/version advertised in the challenge.
const extra = opt.extra || {};
const chainId = Number(String(opt.network).split(':')[1]);
const now = Math.floor(Date.now() / 1000);
const validAfter = 0;
const validBefore = now + Number(opt.maxTimeoutSeconds || 300);

const domain = {
  name: extra.name || 'USD Coin',
  version: extra.version || '2',
  chainId,
  verifyingContract: opt.asset,
};
const types = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
};
const nonce = '0x' + Buffer.from(
  crypto.getRandomValues(new Uint8Array(32))).toString('hex');

const message = {
  from: account.address,
  to: opt.payTo,
  value: amount,
  validAfter: BigInt(validAfter),
  validBefore: BigInt(validBefore),
  nonce,
};
const signature = await account.signTypedData({
  domain,
  types,
  primaryType: 'TransferWithAuthorization',
  message,
});

const paymentPayload = {
  x402Version: challenge.x402Version || 2,
  scheme: 'exact',
  network: opt.network,
  payload: {
    signature,
    authorization: {
      from: account.address,
      to: opt.payTo,
      value: amount.toString(),
      validAfter: String(validAfter),
      validBefore: String(validBefore),
      nonce,
    },
  },
};

// 4. Pay exactly once. No retry loop: a settle timeout is ambiguous and
//    re-sending could double-charge.
const paid = await settleOnce(() => fetch(ENDPOINT, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-PAYMENT': b64(JSON.stringify(paymentPayload)),
  },
  body: JSON.stringify({ url }),
}));
const text = await paid.text();
if (!paid.ok) {
  console.error(`Payment path returned ${paid.status}: ${text.slice(0, 400)}`);
  process.exit(1);
}
console.log(text);
