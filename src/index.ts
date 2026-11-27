/**
 * blockchainiq-bankr-skills — Bankr skills package for the Blockchain IQ
 * x402 pay-per-call crypto data API (USDC on Base, no API key).
 *
 * Three skills (one plain-language morning briefing, composed):
 *  - morning-brief     ($0.01) — market brief: BTC/ETH/SOL/XRP + next-48h events + risk flags
 *  - event-risk-watch  ($0.05) — scheduled market-moving events, next 7 days
 *  - dashboard-digest  ($0.03) — one dashboard chart + the analyst's read
 */

export * from "./client.js";
export * from "./payment.js";
export * from "./resources.js";
export * from "./skills.js";
