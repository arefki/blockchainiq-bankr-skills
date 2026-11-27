---
name: morning-brief
description: "Get the latest crypto market brief from Blockchain IQ's x402 pay-per-call API ($0.01 per call, USDC on Base, no API key): BTC/ETH/SOL/XRP prices with 24h moves, scheduled macro and crypto events in the next 48 hours, and short risk flags — rendered as a plain-language market brief."
tags:
  - crypto
  - market-data
  - blockchain-iq
  - x402
  - morning-briefing
version: 1
visibility: public
---

# morning-brief

One parameter-free paid call to Blockchain IQ's `brief` resource ($0.01 USDC
on Base, gasless EIP-3009 settlement — no API key, no subscription). The
result is rendered as a plain-language market brief: the four majors'
prices and 24h moves, the events coming in the next 48 hours, and the short
risk flags.

## When to use it

At the start of a session, before any decision that depends on "what is the
market doing right now". Pair it with `event-risk-watch` (what is coming)
and `dashboard-digest` (what the charts say) — `npm run briefing -- --live`
runs all three and composes one morning report for $0.09.

## How to run it

```bash
# Free check first: validates the catalogue price and the unpaid 402.
npm run test:call:dry

# Live call ($0.01). Needs a wallet with >= $0.01 USDC on Base.
AGENT_PRIVATE_KEY=0x... npm run test:call -- --live

# Or the one-skill demo:
AGENT_PRIVATE_KEY=0x... npm run demo -- --live --skill morning-brief
```

Programmatic use:

```ts
import { createBankrSkills } from "blockchainiq-bankr-skills";

const skills = createBankrSkills({
  privateKey: process.env.AGENT_PRIVATE_KEY,
  maxUsdPerCall: 0.05, // default; refuses any pricier single call
});
const brief = await skills.brief();
console.log(brief.data); // raw payload
```

## Cost and safety

- Price: **$0.01 per call**, paid in USDC on Base to Blockchain IQ
  (`0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`). Settlement is gasless
  for the payer (EIP-3009), so the call costs exactly $0.01 — no gas.
- Double spend cap: the skill refuses before calling when the price is
  above `maxUsdPerCall` (default $0.05), and the x402 client refuses any
  payment above that cap even if the server asks for more.
- No secret is ever logged or written to disk. The private key comes from
  the `AGENT_PRIVATE_KEY` environment variable only; use a dedicated wallet
  with a small balance, never a main wallet.
- The dry run (`npm run test:call:dry`) costs nothing: it fetches the free
  catalogue, the free sample, and makes an unpaid call to prove the server
  answers HTTP 402 naming exactly $0.01 USDC on Base.

## Output

`skills.brief()` returns `{ skill, resource: "brief", priceUsd: 0.01,
data, payment }`. `payment` is the settlement proof (`txHash`, `payer`,
`network: "eip155:8453"`) when the call was paid. The renderer
`renderMorningBrief(result)` turns the payload into plain-language lines
and never throws on an unexpected data shape — missing fields render as
"unavailable".

## Errors

- No `AGENT_PRIVATE_KEY` → the skill refuses before any request
  ("needs a wallet"). Free resources still work without one.
- Price above the cap → refused before calling.
- A 402 reaching the caller means the payment was refused or failed — the
  x402 client retries internally, so a surfaced 402 is a real failure.
- Non-2xx / non-JSON responses throw with the status and the first 300
  characters of the body.
