// Composed morning briefing runner.
//
//   npm run briefing       — dry run (default): validates the three paid
//                            resources (catalogue + unpaid 402s) and prints
//                            the plan. Costs nothing.
//   npm run briefing -- --live
//                          — runs all three skills and prints + saves the
//                            plain-language morning report to briefing.md.
//                            Costs $0.09 USDC on Base (gasless). Needs
//                            AGENT_PRIVATE_KEY.

import { writeFileSync } from "node:fs";
import { createBankrSkills } from "../src/skills.js";
import { API_BASE, PAY_TO_BASE, USDC_BASE_ADDRESS } from "../src/resources.js";
import {
  decodePaymentRequiredHeader,
  firstAccept,
  atomicToUsd,
} from "../src/payment.js";

const SPECS = [
  { resource: "brief", path: "/brief", priceUsd: 0.01 },
  { resource: "event-risk", path: "/event-risk?days=7", priceUsd: 0.05 },
  {
    resource: "dashboard-panel",
    path: "/dashboards/bitcoin-network/active-addresses",
    priceUsd: 0.03,
  },
] as const;

function fail(message: string): never {
  console.error(`\n✗ FAIL: ${message}`);
  process.exit(1);
}

async function dryRun(): Promise<void> {
  console.log("Morning briefing — DRY RUN (no payment, nothing spent)\n");
  console.log("[1/2] Fetching the free catalogue…");
  const catalogRes = await fetch(API_BASE);
  if (!catalogRes.ok) fail(`catalogue fetch failed: HTTP ${catalogRes.status}`);
  const catalog = (await catalogRes.json()) as {
    data?: Array<{ id?: string; price?: string }>;
    paymentRails?: Array<{ networkName?: string; payTo?: string }>;
  };
  for (const spec of SPECS) {
    const entry = (catalog.data ?? []).find((r) => r.id === spec.resource);
    if (!entry) fail(`catalogue has no \`${spec.resource}\` resource.`);
    if (entry.price !== `$${spec.priceUsd.toFixed(2)}`) {
      fail(
        `${spec.resource} price changed: expected $${spec.priceUsd.toFixed(2)}, catalogue says ${entry.price}.`,
      );
    }
  }
  const baseRail = (catalog.paymentRails ?? []).find(
    (r) => r.networkName === "base",
  );
  if (baseRail?.payTo && baseRail.payTo.toLowerCase() !== PAY_TO_BASE.toLowerCase()) {
    fail(`Base pay-to address changed: catalogue says ${baseRail.payTo}.`);
  }
  console.log("      ✓ all three prices match the catalogue; pay-to matches.");
  console.log("[2/2] Unpaid calls (expecting HTTP 402)…");
  for (const spec of SPECS) {
    const res = await fetch(`${API_BASE}${spec.path}`);
    if (res.status !== 402) {
      fail(`expected HTTP 402 for ${spec.resource}, got ${res.status}.`);
    }
    const header = res.headers.get("payment-required");
    if (!header) fail(`402 for ${spec.resource} has no PAYMENT-REQUIRED header.`);
    const accept = firstAccept(decodePaymentRequiredHeader(header));
    const amountAtomic =
      accept?.amount ??
      accept?.maxAmountRequired ??
      (accept as { maxAmount?: string } | undefined)?.maxAmount;
    if (!amountAtomic) fail(`402 for ${spec.resource} names no amount.`);
    if (atomicToUsd(amountAtomic) !== spec.priceUsd) {
      fail(`402 price for ${spec.resource} is wrong (expected $${spec.priceUsd}).`);
    }
    if (accept?.network !== "eip155:8453") {
      fail(`402 network for ${spec.resource} is not Base.`);
    }
    if (
      accept?.asset &&
      accept.asset.toLowerCase() !== USDC_BASE_ADDRESS.toLowerCase()
    ) {
      fail(`402 asset for ${spec.resource} is not Base USDC.`);
    }
    console.log(`      ✓ ${spec.resource}: 402 names $${spec.priceUsd.toFixed(2)}.`);
  }
  console.log("\n✓ DRY RUN PASSED — the briefing is ready to go.");
  console.log("  Plan: brief $0.01 + event-risk $0.05 + dashboard-panel $0.03");
  console.log("        = $0.09 USDC on Base, gasless (EIP-3009).");
  console.log("  Live command:");
  console.log("    AGENT_PRIVATE_KEY=0x... npm run briefing -- --live");
}

async function liveRun(maxUsd: number): Promise<void> {
  const key = process.env.AGENT_PRIVATE_KEY;
  if (!key) {
    fail("AGENT_PRIVATE_KEY is not set. Refusing to run without a wallet.");
  }
  if (maxUsd < 0.05) {
    fail("--max-usd must be at least 0.05 (the event-risk call costs $0.05).");
  }
  console.log("Morning briefing — LIVE RUN ($0.09 USDC on Base)\n");
  const skills = createBankrSkills({
    privateKey: key,
    maxUsdPerCall: maxUsd,
  });
  console.log(`  wallet:  ${skills.client.address}`);
  console.log(`  cap:     $${maxUsd.toFixed(2)} per call\n`);
  const briefing = await skills.briefing();
  if (briefing.payments.some((p) => !p.txHash)) {
    fail("one or more paid calls returned no settlement transaction hash.");
  }
  writeFileSync("briefing.md", briefing.report);
  console.log(briefing.report);
  console.log("\n✓ BRIEFING SUCCEEDED — saved to briefing.md");
  for (const payment of briefing.payments) {
    console.log(`  tx: https://basescan.org/tx/${payment.txHash}`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const live = argv.includes("--live");
  let maxUsd = 0.05;
  const maxIdx = argv.indexOf("--max-usd");
  if (maxIdx >= 0) maxUsd = Number(argv[maxIdx + 1]);
  if (live) await liveRun(maxUsd);
  else await dryRun();
}

main().catch((error: unknown) => {
  console.error(
    `\n✗ ERROR: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});
