# dashboard-digest — reference

## Resource

- **ID:** `dashboard-panel`
- **Endpoint:** `GET https://www.blockchainiq.co/api/x402/v1/dashboards/{slug}/{panel}`
- **Price:** $0.03 USDC on Base (price class P6), gasless EIP-3009 settlement
- **Pay-to:** `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`
- **Asset:** USDC on Base (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, 6 decimals)
- **Catalogue description:** "One chart from a blockchain network
  dashboard, with the analyst's read of it. The price panel is not sold
  (404, no payment asked)."
- **Default panel used by the demo:** `bitcoin-network` / `active-addresses`

## Parameters

- `slug` (default `"bitcoin-network"`): the dashboard slug.
- `panel` (default `"active-addresses"`): the panel slug inside that
  dashboard. The price panel is not sold — the API answers 404 for it and
  asks for no payment.

## Response shape

The payload carries a `panel` object (or is the panel itself). The panel
holds `data.series` — an array of series, each with `points` of `{ t, v }`
— and an `analyst_read` string. The renderer takes the last point of the
first series as the latest value and prints the analyst's read (up to 400
characters). Missing fields render as "unavailable"; the renderer never
throws.

## Payment flow (x402 v2)

Same as `morning-brief`: plain GET → HTTP 402 with `PAYMENT-REQUIRED`
naming $0.03 USDC on Base → signed retry → HTTP 200 + `PAYMENT-RESPONSE`
with the settlement proof.

## Runner

`runDashboardDigest(client, { slug, panel })` in `src/skills.ts`. Refuses
before any request when the client has no wallet, or when $0.03 is above
`maxUsdPerCall`. Returns `{ skill: "dashboard-digest", resource:
"dashboard-panel", priceUsd: 0.03, slug, panel, data, payment }`.
`renderDashboardDigest(result)` renders the digest.
