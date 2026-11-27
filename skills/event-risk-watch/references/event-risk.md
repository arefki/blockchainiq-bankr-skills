# event-risk-watch — reference

## Resource

- **ID:** `event-risk`
- **Endpoint:** `GET https://www.blockchainiq.co/api/x402/v1/event-risk?days=N`
- **Price:** $0.05 USDC on Base (price class P5), gasless EIP-3009 settlement
- **Pay-to:** `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`
- **Asset:** USDC on Base (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, 6 decimals)
- **Catalogue description:** "Scheduled market-moving events for the next
  7 days by default (?days= up to 90): US data releases, FOMC/ECB/BoJ
  decisions, Treasury auctions and dated crypto and regulatory milestones,
  each with importance 1-3 and official source."

## Parameters

- `days` (integer 1–90, default 7): the only query parameter sent to the
  API. Out-of-range values are rejected before calling.
- `minImportance` (1–3, default 1): **client-side only**. The API receives
  no `minImportance` parameter, so the call always costs the flat $0.05
  whatever the filter. Events without a numeric importance are always kept.

## Response shape

The payload is either an array of events or an object with an `events`
array. Each event has (at least) `date` (or `time`/`timestamp`), `title`
(or `name`), and `importance` (1–3). The runner normalises both shapes
and filters by importance client-side.

## Payment flow (x402 v2)

Same as `morning-brief`: plain GET → HTTP 402 with `PAYMENT-REQUIRED`
naming $0.05 USDC on Base → signed retry → HTTP 200 + `PAYMENT-RESPONSE`
with the settlement proof.

## Runner

`runEventRiskWatch(client, { days, minImportance })` in `src/skills.ts`.
Refuses before any request when the client has no wallet, when the
parameters are out of range, or when $0.05 is above `maxUsdPerCall` (a cap
of exactly $0.05 allows the call). Returns `{ skill:
"event-risk-watch", resource: "event-risk", priceUsd: 0.05, days, events,
data, payment }`. `renderEventRiskWatch(result)` renders the list sorted by
date plus an importance count.
