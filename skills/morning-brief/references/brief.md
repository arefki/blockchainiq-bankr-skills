# morning-brief — reference

## Resource

- **ID:** `brief`
- **Endpoint:** `GET https://www.blockchainiq.co/api/x402/v1/brief` (no parameters)
- **Price:** $0.01 USDC on Base (price class P3), gasless EIP-3009 settlement
- **Pay-to:** `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`
- **Asset:** USDC on Base (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, 6 decimals)
- **Refresh:** every minute
- **Catalogue description:** "Market brief in one parameter-free call: BTC,
  ETH, SOL and XRP prices with 24h, 7d and 30d moves and rank, scheduled
  macro and crypto events in the next 48 hours, and short risk flags."

## Payment flow (x402 v2)

1. Plain `GET /brief` → **HTTP 402** with a `PAYMENT-REQUIRED` header
   (base64 JSON) naming $0.01 USDC on Base to Blockchain IQ.
2. The x402 client signs the payment (EIP-3009, gasless for the payer) and
   retries with it.
3. **HTTP 200** with the JSON envelope `{ source, data }` plus a
   `PAYMENT-RESPONSE` header carrying the settlement proof (payer, network
   `eip155:8453`, transaction hash).

## Response shape

The payload is an object; field names vary, so the renderer searches
defensively:

- Coins: an object keyed by symbol (`btc`, `eth`, …) or an array of
  `{ symbol, price, change24h }` items. Price fields tried: `price`,
  `priceUsd`, `value`. 24h change fields tried: `change24h`, `change24H`,
  `pct24h`, `change_24h`, `24h`.
- Next-48h events: an array under `events`, `upcomingEvents`,
  `scheduledEvents` or `nextEvents`; each item's `title`/`name` is listed.
- Risk flags: an array of strings (or `{ text | title | message }` objects)
  under `riskFlags`, `flags`, `risks` or `risk_flags`.

Missing fields render as "unavailable"; the renderer never throws.

## Runner

`runMorningBrief(client)` in `src/skills.ts`. Refuses before any request
when the client has no wallet, or when $0.01 is above `maxUsdPerCall`.
Returns `{ skill: "morning-brief", resource: "brief", priceUsd: 0.01,
data, payment }`. `renderMorningBrief(result)` renders it.
