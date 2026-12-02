/**
 * Guard logic for paying an x402 v2 challenge, kept separate from I/O so it
 * can be tested without a network or a funded key.
 *
 * The three rules this library exists to enforce:
 *  1. Terms come only from the live 402 challenge, never from config or memory.
 *  2. A price above MAX_AMOUNT_ATOMIC is refused before anything is signed.
 *  3. A settle is never retried: a timeout is ambiguous, and re-sending can
 *     double-charge.
 */

/** Pick the one option we are willing to pay, or throw. */
export function selectOption(accepts, opts = {}) {
  const chainFragment = String(opts.chainId ?? 8453);
  const list = Array.isArray(accepts) ? accepts : [];
  const ok = list.filter(
    (a) =>
      a &&
      a.scheme === 'exact' &&
      String(a.network || '').includes(chainFragment) &&
      typeof a.payTo === 'string' &&
      /^0x[0-9a-fA-F]{40}$/.test(a.payTo) &&
      a.asset &&
      a.amount != null,
  );
  if (ok.length === 0) {
    throw new Error('no payable exact/Base option in challenge');
  }
  // If several qualify, take the cheapest — never let a malformed or padded
  // option win by being first.
  ok.sort((x, y) => (BigInt(x.amount) < BigInt(y.amount) ? -1 : 1));
  return ok[0];
}

/** Refuse a price above the caller's ceiling. Returns the BigInt amount. */
export function assertPrice(option, maxAtomic) {
  const amount = BigInt(option.amount);
  const max = BigInt(maxAtomic);
  if (amount <= 0n) throw new Error('refusing zero-price challenge as ambiguous');
  if (amount > max) {
    throw new Error(`price ${amount} exceeds ceiling ${max}`);
  }
  return amount;
}

/** Validate the shape of a 402 body/header before trusting any field. */
export function parseChallenge(raw) {
  const c = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!c || typeof c !== 'object') throw new Error('challenge is not an object');
  if (!Array.isArray(c.accepts)) throw new Error('challenge has no accepts[]');
  return c;
}

/**
 * A single-attempt settle. `send` is injected so tests can prove there is no
 * retry loop: it is called exactly once, and any failure propagates.
 */
export async function settleOnce(send) {
  return send();
}
