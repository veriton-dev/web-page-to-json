# web-page-to-json

One command to turn a public web page into structured JSON — JSON-LD, OpenGraph and Twitter meta, title,
headings, resolved outbound links and forms — for **$0.003 USDC on Base**. No account, no API key, no signup.

```bash
git clone https://github.com/veriton-dev/web-page-to-json
cd web-page-to-json
npm install
PAYER_PRIVATE_KEY=0x… node bin.mjs https://example.com
```

Also listed on [PayAPI Market](https://payapi.market/api/web-page-to-json).

*Deliberately no badge here.* PayAPI's badge is labelled **"Settlement-verified"**, and that listing has not had
a paid call land yet. Showing it would claim a settlement record that does not exist — the same kind of false
traction signal as buying stars. When a real call settles, the badge will mean something.

## Try it before you pay

The free sample route returns a truncated extract with no payment:

```bash
curl 'https://veriton-pay402.vercel.app/api/sample?url=https://example.com'
```

The paid route adds full JSON-LD entities, up to 120 links, forms with their fields, counts and a payment receipt.

## Why this exists

x402 is a good idea with an awkward onboarding step: to call a paid endpoint you have to implement an EIP-3009
authorization by hand, get the EIP-712 domain right, and handle the settle. This repo is a ~150-line client that
does that one job, with **three guards that matter when someone else's money moves**:

1. **Terms come only from the live 402 challenge.** The `payTo` address is never read from a config file, a
   README, or memory — a fresh challenge each run, byte for byte. Address poisoning relies on you copying an
   address from somewhere stale.
2. **A ceiling is enforced before anything is signed.** `MAX_AMOUNT_ATOMIC` defaults to `3000` (0.003 USDC).
   A challenge asking for more is refused outright. A zero-price challenge is refused as ambiguous.
3. **A settle is never retried.** A timeout is *not* permission to pay twice, so there is no retry loop around
   the paid call. If it fails, it fails visibly.

These aren't aspirational: `npm test` runs 8 offline tests proving each one, including that `settleOnce` calls
its sender exactly once and does not retry a thrown timeout.

## Verified behaviour against the live service

```
$ PAYER_PRIVATE_KEY=0x1111… node bin.mjs https://example.com
paying 0.003 USDC to 0xa75Cc8…D039E8 on eip155:8453 (0x833589…A02913)
Payment path returned 402: {"error":"payment verification failed", …}

$ MAX_AMOUNT_ATOMIC=1 node bin.mjs https://example.com
Refusing to pay: price 3000 exceeds ceiling 1
```

That first run is the useful one: with a deliberately invalid key the client still read the real terms, built a
valid EIP-712 authorization and delivered it — and the facilitator rejected it on verification, exactly as it
should. The path is exercised end to end; only the signature was fake.

## What it does not claim

- It does **not** prove the endpoint you are calling is honest. It proves the terms match the challenge.
- 0.003 USDC is the operator's price at the time of writing and can change; the challenge is authoritative, and
  the ceiling protects you if it moves.
- EIP-3009 is payer-gasless on this route because the facilitator broadcasts. You still need USDC on Base.

## Use it as a library

`lib.mjs` has no I/O, so you can drop `selectOption`, `assertPrice`, `parseChallenge` and `settleOnce` into an
existing agent without taking the CLI.

## License

MIT.
