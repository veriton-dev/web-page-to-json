/**
 * Offline tests. No network, no key, no payment. These prove the guards that
 * matter when someone else's money is moving.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectOption, assertPrice, parseChallenge, settleOnce } from './lib.mjs';

const GOOD = {
  scheme: 'exact',
  network: 'eip155:8453',
  payTo: '0xa75Cc8545B169F0BeF2f29c9CCF86bc686D039E8',
  asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  amount: '3000',
};

test('accepts a well-formed Base exact option', () => {
  const o = selectOption([GOOD]);
  assert.equal(o.payTo, GOOD.payTo);
  assert.equal(o.amount, '3000');
});

test('rejects wrong scheme, wrong chain, and malformed payTo', () => {
  assert.throws(() => selectOption([{ ...GOOD, scheme: 'upto' }]), /no payable/);
  assert.throws(() => selectOption([{ ...GOOD, network: 'eip155:1' }]), /no payable/);
  assert.throws(() => selectOption([{ ...GOOD, payTo: '0xdead' }]), /no payable/);
  assert.throws(() => selectOption([]), /no payable/);
  assert.throws(() => selectOption(null), /no payable/);
});

test('an option with no amount is not selectable', () => {
  const { amount, ...noAmount } = GOOD;
  assert.throws(() => selectOption([noAmount]), /no payable/);
});

test('picks the cheapest when several qualify, not the first listed', () => {
  const dear = { ...GOOD, amount: '999999' };
  const cheap = { ...GOOD, amount: '1000' };
  assert.equal(selectOption([dear, cheap]).amount, '1000');
});

test('refuses a price above the ceiling', () => {
  assert.throws(() => assertPrice({ ...GOOD, amount: '3001' }, '3000'), /exceeds ceiling/);
  assert.equal(assertPrice({ ...GOOD, amount: '3000' }, '3000'), 3000n);
});

test('refuses a zero price as ambiguous', () => {
  assert.throws(() => assertPrice({ ...GOOD, amount: '0' }, '3000'), /zero-price/);
});

test('parseChallenge requires accepts[]', () => {
  assert.throws(() => parseChallenge({ x402Version: 2 }), /no accepts/);
  assert.throws(() => parseChallenge('null'), /not an object/);
  const c = parseChallenge(JSON.stringify({ x402Version: 2, accepts: [GOOD] }));
  assert.equal(c.x402Version, 2);
});

test('settle runs exactly once — no retry loop', async () => {
  let calls = 0;
  await settleOnce(async () => { calls += 1; return 'ok'; });
  assert.equal(calls, 1);

  let attempts = 0;
  await assert.rejects(
    settleOnce(async () => { attempts += 1; throw new Error('timeout'); }),
    /timeout/,
  );
  assert.equal(attempts, 1, 'must not retry an ambiguous settle');
});
