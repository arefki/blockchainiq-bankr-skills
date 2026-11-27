---
name: event-risk-watch
description: "List scheduled market-moving events for the next N days from Blockchain IQ's x402 pay-per-call API ($0.05 per call, USDC on Base, no API key): US data releases, FOMC/ECB/BoJ decisions, Treasury auctions and dated crypto and regulatory milestones, each with importance 1-3 and an official source — rendered as a plain-language watch list."
tags:
  - crypto
  - macro
  - events
  - blockchain-iq
  - x402
  - morning-briefing
version: 1
visibility: public
---

# event-risk-watch

One paid call to Blockchain IQ's `event-risk` resource ($0.05 USDC on Base,
gasless EIP-3009 settlement — no API key, no subscription). It lists the
scheduled market-moving events for the next N days (default 7, up to 90):
US data releases, FOMC/ECB/BoJ decisions, Treasury auctions, and dated
crypto and regulatory milestones, each with importance 1–3 and an official
source. The result is rendered as a plain-language watch list.

## When to use it

Before a trading day, or whenever the question is "what is coming that
could move the market". Pair it with `morning-brief` (what the market is
doing now) and `dashboard-digest` (what the charts say) — `npm run
briefing -- --live` runs all three and composes one morning report for
$0.09.

## How to run it

```bash
# Free check first: validates the catalogue price and the unpaid 402.
npm run demo

# Live call ($0.05). Needs a wallet with >= $0.05 USDC on Base.
AGENT_PRIVATE_KEY=0x... npm run demo -- --live --skill event-risk-watch
```

Programmatic use:

```ts
import { createBankrSkills } from "blockchainiq-bankr-skills";

const skills = createBankrSkills({
  privateKey: process.env.AGENT_PRIVATE_KEY,
  maxUsdPerCall: 0.05, // default; $0.05 == $0.05 cap is allowed
});
const watch = await skills.eventRisk({ days: 7, minImportance: 2 });
console.log(watch.events); // filtered events, importance >= 2
```

## Parameters

- `days` (optional, integer 1–90, default 7): how far ahead to look. Sent
  to the API as `?days=N`. Out-of-range values are rejected.
- `minImportance` (optional, 1–3, default 1): minimum event importance.
  This filter is applied **client-side only** — the API receives no
  `minImportance` parameter, so the call always costs the flat $0.05
  whatever the filter. Events without a numeric importance are always kept.

## Cost and safety

- Price: **$0.05 per call**, paid in USDC on Base to Blockchain IQ
  (`0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`). Settlement is gasless
  for the payer (EIP-3009), so the call costs exactly $0.05 — no gas.
- Double spend cap: the skill refuses before calling when $0.05 is above
  `maxUsdPerCall`, and the x402 client refuses any payment above that cap
  even if the server asks for more. A cap of exactly $0.05 allows the call.
- No secret is ever logged or written to disk. The private key comes from
  the `AGENT_PRIVATE_KEY` environment variable only; use a dedicated wallet
  with a small balance, never a main wallet.

## Output

`skills.eventRisk(opts)` returns `{ skill, resource: "event-risk",
priceUsd: 0.05, days, events, data, payment }`. `events` is the filtered
array; `data` is the raw payload. `payment` is the settlement proof
(`txHash`, `payer`, `network: "eip155:8453"`). The renderer
`renderEventRiskWatch(result)` turns it into plain-language lines and never
throws on an unexpected data shape.

## Errors

- No `AGENT_PRIVATE_KEY` → the skill refuses before any request.
- `days` outside 1–90 or `minImportance` outside 1–3 → rejected before
  calling.
- Price above the cap → refused before calling.
- A 402 reaching the caller means the payment was refused or failed.
