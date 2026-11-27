---
name: dashboard-digest
description: "Fetch one chart from a Blockchain IQ network dashboard plus the analyst's read ($0.03 per call, USDC on Base, no API key): the latest series value and the analyst's plain-language take on it — rendered as a short chart digest."
tags:
  - crypto
  - charts
  - analytics
  - blockchain-iq
  - x402
  - morning-briefing
version: 1
visibility: public
---

# dashboard-digest

One paid call to Blockchain IQ's `dashboard-panel` resource ($0.03 USDC on
Base, gasless EIP-3009 settlement — no API key, no subscription). It fetches
one chart from a blockchain network dashboard plus the analyst's read of
it, and renders a short digest: the chart's latest value and the analyst's
plain-language take.

## When to use it

When the question is "what do the charts say" — on-chain activity, fees,
stablecoin flows, or any dashboard panel. Pair it with `morning-brief`
(what the market is doing now) and `event-risk-watch` (what is coming) —
`npm run briefing -- --live` runs all three and composes one morning report
for $0.09.

## How to run it

```bash
# Free check first: validates the catalogue price and the unpaid 402.
npm run demo

# Live call ($0.03). Needs a wallet with >= $0.03 USDC on Base.
AGENT_PRIVATE_KEY=0x... npm run demo -- --live --skill dashboard-digest
```

Programmatic use:

```ts
import { createBankrSkills } from "blockchainiq-bankr-skills";

const skills = createBankrSkills({
  privateKey: process.env.AGENT_PRIVATE_KEY,
  maxUsdPerCall: 0.05, // default
});
const digest = await skills.dashboard({
  slug: "bitcoin-network",
  panel: "active-addresses",
});
console.log(digest.data); // raw payload
```

## Parameters

- `slug` (optional, default `"bitcoin-network"`): the dashboard slug.
- `panel` (optional, default `"active-addresses"`): the panel slug inside
  that dashboard. The price panel is not sold (the API answers 404 and
  asks for no payment) — pick any other panel.

## Cost and safety

- Price: **$0.03 per call**, paid in USDC on Base to Blockchain IQ
  (`0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`). Settlement is gasless
  for the payer (EIP-3009), so the call costs exactly $0.03 — no gas.
- Double spend cap: the skill refuses before calling when $0.03 is above
  `maxUsdPerCall` (default $0.05), and the x402 client refuses any payment
  above that cap even if the server asks for more.
- No secret is ever logged or written to disk. The private key comes from
  the `AGENT_PRIVATE_KEY` environment variable only; use a dedicated wallet
  with a small balance, never a main wallet.

## Output

`skills.dashboard(opts)` returns `{ skill, resource: "dashboard-panel",
priceUsd: 0.03, slug, panel, data, payment }`. `payment` is the settlement
proof (`txHash`, `payer`, `network: "eip155:8453"`). The renderer
`renderDashboardDigest(result)` prints the dashboard/panel, the latest
series value (last point of the first series), and the analyst's read (up
to 400 characters), and never throws on an unexpected data shape — missing
fields render as "unavailable".

## Errors

- No `AGENT_PRIVATE_KEY` → the skill refuses before any request.
- Price above the cap → refused before calling.
- A 404 for a panel that is not sold (e.g. the price panel) — no payment
  is asked for those.
- A 402 reaching the caller means the payment was refused or failed.
