# Blockchain IQ — Bankr Skills Package

A Bankr skills package that turns Blockchain IQ's pay-per-call crypto data
API into a **plain-language morning briefing**. Three skills, one report,
$0.09 total — no API key, no subscription, just USDC on Base.

| Skill | Resource | Price | What it answers |
| --- | --- | --- | --- |
| `morning-brief` | `brief` | $0.01 | What is the market doing right now? (BTC/ETH/SOL/XRP + next-48h events + risk flags) |
| `event-risk-watch` | `event-risk` | $0.05 | What is coming that could move the market? (scheduled events, next 7 days) |
| `dashboard-digest` | `dashboard-panel` | $0.03 | What do the charts say? (one dashboard chart + the analyst's read) |

Run all three at once and the package composes one morning report:

```text
# Morning briefing (Blockchain IQ x402)

## 1. Market brief ($0.01)
BTC: $100,000.00 (24h +2.50%)
ETH: $3,000.00 (24h -1.20%)
...
## 2. Events to watch ($0.05)
Events ahead (next 7 days): 4 events
2026-12-01 — US CPI release (importance 3)
...
## 3. Chart digest ($0.03)
Dashboard: bitcoin-network / active-addresses
Latest value: 1,234,567 (as of 2026-11-27)
Analyst read: Network activity is rising...

Total paid: $0.09 USDC on Base (3 calls, each capped at $0.05).
Settlement: gasless EIP-3009; tx hashes: 0x..., 0x..., 0x....
```

Built for the **Blockchain IQ Happy Holidays Build Contest** (Bankr skills
package slot, minimum 3 skills).

## Quick start (judges: start here)

```bash
git clone https://github.com/arefki/blockchainiq-bankr-skills
cd blockchainiq-bankr-skills
npm install

# 1. Free dry run — costs nothing, proves the paid calls are ready.
npm run demo
#    (checks the catalogue prices, the free sample, and an unpaid call to
#     each paid resource: each must answer HTTP 402 naming its exact price
#     in USDC on Base to Blockchain IQ)

# 2. Live run — $0.09 USDC on Base, gasless. Needs a wallet.
cp .env.example .env   # set AGENT_PRIVATE_KEY (dedicated wallet, small balance)
npm run demo -- --live
#    (writes demo-proof.json with the three settlement transaction hashes)

# Or the composed briefing only:
npm run briefing -- --live   # prints + saves briefing.md ($0.09)

# Or the cheapest single proof ($0.01):
npm run test:call -- --live  # writes test-call-proof.json
```

Node >= 18. No other setup. Every live command refuses to run without a
wallet, and every paid call is refused when its price is above the
per-call cap (default $0.05).

## How payment works

Blockchain IQ's API is [x402](https://www.blockchainiq.co/agents) v2: you
call a paid resource, the server answers **HTTP 402** with a
`PAYMENT-REQUIRED` header naming the price in USDC on Base, the client
signs the payment (EIP-3009 — **gasless for the payer**) and retries, and
the server answers HTTP 200 with the data plus a `PAYMENT-RESPONSE`
header carrying the settlement transaction hash. A 404 or an error is
never charged.

**Spend control is double.** Each skill checks its catalogue price against
the configured per-call cap *before* calling (a price exactly equal to the
cap is allowed), and the x402 client refuses any payment above that cap
even if the server asks for more. The dearest Blockchain IQ resource
(`analyst-pack`, $2.00) is above the default $0.05 cap, so it can never be
bought by accident.

**No secrets in the repo.** The private key comes from the
`AGENT_PRIVATE_KEY` environment variable only — it is never logged, never
printed, and never written to disk. Use a dedicated wallet with a small
balance, never a main wallet. `.env` is gitignored; `.env.example` shows
the variable names.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run demo` | Dry run (default): catalogue + sample + unpaid 402s for all three paid resources + wallet balance check. Free. |
| `npm run demo -- --live [--skill <name>]` | Live run: all three skills ($0.09) or one skill. Writes `demo-proof.json`. |
| `npm run briefing` | Dry run for the composed briefing. Free. |
| `npm run briefing -- --live` | Live briefing: prints + saves `briefing.md` ($0.09). |
| `npm run test:call:dry` | Dry run for the $0.01 brief call. Free. |
| `npm run test:call -- --live` | Live $0.01 brief call. Writes `test-call-proof.json`. |
| `npm test` | Build + the full test suite (44 tests, mocked 402→pay→retry flow). |
| `npm run build` / `npm run typecheck` | TypeScript build / check (strict, ESM). |

`--max-usd <n>` overrides the per-call cap on any live command (must be
≥ 0.05 for the full demo — the event-risk call costs $0.05).

## Programmatic use

```ts
import { createBankrSkills } from "blockchainiq-bankr-skills";

const skills = createBankrSkills({
  privateKey: process.env.AGENT_PRIVATE_KEY, // omit for free calls only
  maxUsdPerCall: 0.05, // default
});

const briefing = await skills.briefing(); // $0.09, all three skills
console.log(briefing.report);

// Or one skill at a time:
const brief = await skills.brief(); // $0.01
const events = await skills.eventRisk({ days: 7, minImportance: 2 }); // $0.05
const digest = await skills.dashboard({}); // $0.03, bitcoin-network / active-addresses
```

## Tests

44 tests, all passing (`npm test`): the mocked 402→sign→retry flow for
every skill, the cap boundary ($0.05 == $0.05 cap is allowed, $0.04
refuses event-risk), the client-level refusal when the server asks above
the cap, parameter validation, and renderers that never throw on empty or
odd-shaped data. The mock signs real EIP-3009 payments offline with a
randomly generated test key that holds no funds.

## Layout

```text
blockchainiq-bankr-skills/
├── src/
│   ├── client.ts     # x402 client (payment fetch + free fetch + caps)
│   ├── payment.ts    # PAYMENT-REQUIRED / PAYMENT-RESPONSE header helpers
│   ├── resources.ts  # catalogue: endpoints, prices, pay-to, USDC address
│   ├── skills.ts     # the three skill runners + renderers + briefing
│   └── index.ts      # public exports
├── skills/
│   ├── morning-brief/       # SKILL.md + catalog.json + references/ + logo.svg
│   ├── event-risk-watch/    # SKILL.md + catalog.json + references/ + logo.svg
│   └── dashboard-digest/    # SKILL.md + catalog.json + references/ + logo.svg
├── scripts/
│   ├── demo.ts       # dry-run + live demo (all skills or one)
│   ├── briefing.ts   # the composed morning briefing runner
│   └── test-call.ts  # the $0.01 proof call (writes test-call-proof.json)
├── test/             # 44 tests (node:test, mocked x402 flow)
├── .env.example      # AGENT_PRIVATE_KEY + MAX_USD_PER_CALL
├── package.json
├── tsconfig.json
├── LICENSE           # MIT
└── test-call-proof.json  # settlement proof of the live $0.01 call
```

## The data source

[Blockchain IQ](https://www.blockchainiq.co) — crypto data over x402
v2 on Base (USDC, pay-to `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`).
Free resources: the catalogue and the sample. The cheapest paid class is
$0.01 (`brief`). This package uses only `brief` ($0.01), `event-risk`
($0.05) and `dashboard-panel` ($0.03).

## License

MIT — see [LICENSE](LICENSE).
