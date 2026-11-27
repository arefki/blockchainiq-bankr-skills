# Submission email — Blockchain IQ Happy Holidays Build Contest (Bankr slot)

**Status: DRAFT — do NOT send yet. Needs the parent to create the GitHub
repo first (PAT cannot create repos), then fill in the repo link below.**

---

**To:** partnerships@blockchainiq.co
**Subject:** Happy Holidays Build Contest — Bankr skills package entry (blockchainiq-bankr-skills)

Hi Blockchain IQ team,

I'm submitting an entry for the Happy Holidays Build Contest, Bankr skills
package slot.

**Repo:** https://github.com/arefki/blockchainiq-bankr-skills
**Slot:** Bankr skills package (3 skills)
**Payout wallet:** 0x25f7b5812ff069c1D7b4682004a7A68964d8CD40

**What it is:** a Bankr skills package that turns your x402 pay-per-call
API into a plain-language morning briefing. Three skills, one report:

- `morning-brief` — `brief` ($0.01): BTC/ETH/SOL/XRP + next-48h events +
  risk flags, rendered as a plain-language market brief.
- `event-risk-watch` — `event-risk` ($0.05): scheduled market-moving
  events for the next 7 days, importance-filtered client-side, rendered as
  a watch list.
- `dashboard-digest` — `dashboard-panel` ($0.03): one dashboard chart +
  the analyst's read, rendered as a short digest.

`npm run briefing -- --live` runs all three and composes one morning
report for $0.09 USDC on Base (gasless EIP-3009). Every skill has a free
dry run first (`npm run demo`): it checks the catalogue prices, the free
sample, and an unpaid call to each paid resource (each must answer HTTP
402 naming its exact price). Spend control is double — a skill-side cap
check before calling plus the x402 client's own cap — and no secret is
ever logged or written to disk. 44 tests (mocked 402→sign→retry flow),
MIT license, README takes a judge from clean clone to a paid call in
minutes.

**Paid-call proof (tx hash):** 0x3a4b8e1b71a3df02fab9ba8149a0428d9add06b44995bbe1b6eee8fdc06e117c
(Basescan: https://basescan.org/tx/0x3a4b8e1b71a3df02fab9ba8149a0428d9add06b44995bbe1b6eee8fdc06e117c
— $0.01 USDC on Base, payer 0x25f7b5812ff069c1D7b4682004a7A68964d8CD40,
verified on-chain: receipt status 1, block 63092680, ERC20 Transfer of
exactly 10,000 atomic USDC to Blockchain IQ's pay-to address. Proof file
test-call-proof.json in the repo root.)

**Settlement proof file:** test-call-proof.json (in the repo root)

Thanks for the contest — happy holidays!

Rahmad Arefki (eqiverse)
https://github.com/arefki
