// Demo runner for the Blockchain IQ Bankr skills package.
//
//   npm run demo          — dry run (default): validates everything EXCEPT
//                           the payments. Costs nothing. Run this first.
//   npm run demo -- --live
//                         — real paid calls: brief $0.01 + event-risk $0.05
//                           + dashboard-panel $0.03 = $0.09 USDC on Base.
//                           Needs AGENT_PRIVATE_KEY (a wallet holding USDC
//                           on Base). Prints the report and writes
//                           demo-proof.json.
//   npm run demo -- --skill morning-brief [--live]
//                         — run one skill only (briefing runs all three).
//
// The dry run:
//   1. fetches the free catalogue and confirms all three paid prices;
//   2. fetches the free sample and confirms the API answers (a 503 is the
//      API's documented "figures stale/missing" state — warning only);
//   3. makes UNPAID calls to all three paid resources and confirms each
//      returns HTTP 402 with a PAYMENT-REQUIRED header naming the exact
//      price in USDC on Base to Blockchain IQ's pay-to address;
//   4. if AGENT_PRIVATE_KEY is set, derives the wallet address and checks
//      its USDC balance on Base (read-only).
//
// Settlement is gasless for the payer (EIP-3009): the only cost of a live
// run is the listed prices themselves.

import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, formatUnits } from "viem";
import { base } from "viem/chains";
import { writeFileSync } from "node:fs";
import { createBankrSkills } from "../src/skills.js";
import {
  API_BASE,
  PAY_TO_BASE,
  USDC_BASE_ADDRESS,
} from "../src/resources.js";
import {
  decodePaymentRequiredHeader,
  firstAccept,
  atomicToUsd,
} from "../src/payment.js";

const USDC_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const PAID_SPECS = [
  {
    skill: "morning-brief",
    resource: "brief",
    path: "/brief",
    priceUsd: 0.01,
  },
  {
    skill: "event-risk-watch",
    resource: "event-risk",
    path: "/event-risk?days=7",
    priceUsd: 0.05,
  },
  {
    skill: "dashboard-digest",
    resource: "dashboard-panel",
    path: "/dashboards/bitcoin-network/active-addresses",
    priceUsd: 0.03,
  },
] as const;

type SkillName = (typeof PAID_SPECS)[number]["skill"] | "briefing";

interface Args {
  live: boolean;
  skill: SkillName | undefined;
  maxUsd: number;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { live: false, skill: undefined, maxUsd: 0.05 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--live") args.live = true;
    else if (argv[i] === "--dry-run") args.live = false;
    else if (argv[i] === "--skill") {
      const name = argv[++i];
      if (
        name !== "morning-brief" &&
        name !== "event-risk-watch" &&
        name !== "dashboard-digest" &&
        name !== "briefing"
      ) {
        fail(
          `--skill must be morning-brief, event-risk-watch, dashboard-digest or briefing (got "${name}").`,
        );
      }
      args.skill = name;
    } else if (argv[i] === "--max-usd") args.maxUsd = Number(argv[++i]);
  }
  return args;
}

function fail(message: string): never {
  console.error(`\n✗ FAIL: ${message}`);
  process.exit(1);
}

function selectedSpecs(skill: SkillName | undefined) {
  if (!skill || skill === "briefing") return [...PAID_SPECS];
  return PAID_SPECS.filter((spec) => spec.skill === skill);
}

async function checkCatalogue(
  specs: ReturnType<typeof selectedSpecs>,
): Promise<void> {
  console.log("[1/4] Fetching the free catalogue…");
  const catalogRes = await fetch(API_BASE);
  if (!catalogRes.ok) fail(`catalogue fetch failed: HTTP ${catalogRes.status}`);
  const catalog = (await catalogRes.json()) as {
    data?: Array<{ id?: string; path?: string; price?: string }>;
    paymentRails?: Array<{ networkName?: string; payTo?: string }>;
  };
  for (const spec of specs) {
    const entry = (catalog.data ?? []).find((r) => r.id === spec.resource);
    if (!entry) fail(`catalogue has no \`${spec.resource}\` resource.`);
    const expected = `$${spec.priceUsd.toFixed(2)}`;
    if (entry.price !== expected) {
      fail(
        `${spec.resource} price changed: expected ${expected}, catalogue says ${entry.price}.`,
      );
    }
    console.log(`      ${spec.resource}: path=${entry.path} price=${entry.price}`);
  }
  const baseRail = (catalog.paymentRails ?? []).find(
    (r) => r.networkName === "base",
  );
  if (baseRail?.payTo && baseRail.payTo.toLowerCase() !== PAY_TO_BASE.toLowerCase()) {
    fail(`Base pay-to address changed: catalogue says ${baseRail.payTo}.`);
  }
  console.log("      ✓ prices match the catalogue; pay-to matches.");
}

async function checkSample(): Promise<void> {
  console.log("[2/4] Fetching the free sample…");
  const sampleRes = await fetch(`${API_BASE}/sample`);
  if (sampleRes.status === 503) {
    console.log("      ⚠ sample returned HTTP 503 (figures stale/missing per");
    console.log("        the catalogue) — warning only, the paid calls are unaffected.");
    return;
  }
  if (!sampleRes.ok) fail(`sample fetch failed: HTTP ${sampleRes.status}`);
  const sample = (await sampleRes.json()) as { data?: { chain?: string } };
  if (!sample.data?.chain) fail("sample returned no data.");
  console.log(`      ✓ sample OK (chain=${sample.data.chain}).`);
}

async function checkUnpaid402(
  specs: ReturnType<typeof selectedSpecs>,
): Promise<void> {
  console.log("[3/4] Unpaid calls (expecting HTTP 402 for each paid resource)…");
  for (const spec of specs) {
    const url = `${API_BASE}${spec.path}`;
    const res = await fetch(url);
    if (res.status !== 402) {
      fail(`expected HTTP 402 for ${spec.resource}, got ${res.status}.`);
    }
    const header = res.headers.get("payment-required");
    if (!header) fail(`402 for ${spec.resource} has no PAYMENT-REQUIRED header.`);
    const requirements = decodePaymentRequiredHeader(header);
    const accept = firstAccept(requirements);
    if (!accept) fail(`402 for ${spec.resource} names no accepted payment.`);
    const amountAtomic =
      accept.amount ??
      accept.maxAmountRequired ??
      (accept as { maxAmount?: string }).maxAmount;
    if (!amountAtomic) fail(`402 for ${spec.resource} names no amount.`);
    const priceUsd = atomicToUsd(amountAtomic);
    if (priceUsd !== spec.priceUsd) {
      fail(`402 price for ${spec.resource} is $${priceUsd}, expected $${spec.priceUsd}.`);
    }
    if (accept.network !== "eip155:8453") {
      fail(`402 network for ${spec.resource} is ${accept.network}, expected eip155:8453 (Base).`);
    }
    if (
      accept.asset &&
      accept.asset.toLowerCase() !== USDC_BASE_ADDRESS.toLowerCase()
    ) {
      fail(`402 asset for ${spec.resource} is ${accept.asset}, expected Base USDC.`);
    }
    if (
      accept.payTo &&
      accept.payTo.toLowerCase() !== PAY_TO_BASE.toLowerCase()
    ) {
      fail(`402 payTo for ${spec.resource} is ${accept.payTo}, expected ${PAY_TO_BASE}.`);
    }
    console.log(
      `      ✓ ${spec.resource}: 402 names $${priceUsd.toFixed(2)} USDC on Base to Blockchain IQ.`,
    );
  }
}

async function checkWallet(
  specs: ReturnType<typeof selectedSpecs>,
): Promise<void> {
  console.log("[4/4] Wallet readiness (read-only)…");
  const needed = specs.reduce((sum, spec) => sum + spec.priceUsd, 0);
  const key = process.env.AGENT_PRIVATE_KEY;
  if (!key) {
    console.log("      AGENT_PRIVATE_KEY is not set — the live run needs it.");
    console.log(
      `      (Set it to a wallet holding >= $${needed.toFixed(2)} USDC on Base.)`,
    );
    return;
  }
  const account = privateKeyToAccount(key as `0x${string}`);
  console.log(`      wallet: ${account.address}`);
  const client = createPublicClient({ chain: base, transport: http() });
  const balance = (await client.readContract({
    address: USDC_BASE_ADDRESS as `0x${string}`,
    abi: USDC_ABI,
    functionName: "balanceOf",
    args: [account.address],
  })) as bigint;
  console.log(`      USDC balance on Base: $${formatUnits(balance, 6)}`);
  if (balance < BigInt(Math.round(needed * 1_000_000))) {
    fail(
      `wallet holds less than $${needed.toFixed(2)} USDC on Base — fund it before --live.`,
    );
  }
  console.log(`      ✓ wallet holds enough USDC for the $${needed.toFixed(2)} live run.`);
}

async function dryRun(args: Args): Promise<void> {
  const specs = selectedSpecs(args.skill);
  console.log("Blockchain IQ Bankr skills — DRY RUN (no payment, nothing spent)\n");
  await checkCatalogue(specs);
  await checkSample();
  await checkUnpaid402(specs);
  await checkWallet(specs);
  const total = specs.reduce((sum, spec) => sum + spec.priceUsd, 0);
  console.log("\n✓ DRY RUN PASSED — the paid calls are ready to go.");
  console.log(`  Live cost: $${total.toFixed(2)} USDC on Base (gasless).`);
  console.log("  Live command:");
  console.log(
    `    AGENT_PRIVATE_KEY=0x... npm run demo -- --live${args.skill ? ` --skill ${args.skill}` : ""}`,
  );
}

async function liveRun(args: Args): Promise<void> {
  const key = process.env.AGENT_PRIVATE_KEY;
  if (!key) {
    fail("AGENT_PRIVATE_KEY is not set. Refusing to run without a wallet.");
  }
  const specs = selectedSpecs(args.skill);
  const total = specs.reduce((sum, spec) => sum + spec.priceUsd, 0);
  if (args.maxUsd < 0.05) {
    fail("--max-usd must be at least 0.05 (the event-risk call costs $0.05).");
  }
  console.log(
    `Blockchain IQ Bankr skills — LIVE RUN ($${total.toFixed(2)} USDC on Base)\n`,
  );
  const skills = createBankrSkills({
    privateKey: key,
    maxUsdPerCall: args.maxUsd,
  });
  console.log(`  wallet:  ${skills.client.address}`);
  console.log(`  cap:     $${args.maxUsd.toFixed(2)} per call`);
  if (!args.skill || args.skill === "briefing") {
    console.log("  running: full morning briefing (3 skills)…\n");
    const briefing = await skills.briefing();
    console.log(briefing.report);
    const proof = {
      totalUsd: briefing.totalUsd,
      skills: [
        { skill: "morning-brief", resource: "brief", priceUsd: 0.01 },
        { skill: "event-risk-watch", resource: "event-risk", priceUsd: 0.05 },
        { skill: "dashboard-digest", resource: "dashboard-panel", priceUsd: 0.03 },
      ].map((spec, i) => ({
        ...spec,
        txHash: briefing.payments[i]?.txHash,
        payer: briefing.payments[i]?.payer,
        network: briefing.payments[i]?.network ?? "eip155:8453",
        basescanUrl: briefing.payments[i]?.txHash
          ? `https://basescan.org/tx/${briefing.payments[i]?.txHash}`
          : undefined,
      })),
      timestamp: new Date().toISOString(),
    };
    if (proof.skills.some((s) => !s.txHash)) {
      fail(
        "one or more paid calls returned no settlement transaction hash. Raw proof:\n" +
          JSON.stringify(proof, null, 2),
      );
    }
    writeFileSync("demo-proof.json", JSON.stringify(proof, null, 2) + "\n");
    console.log("\n✓ LIVE RUN SUCCEEDED — proof: demo-proof.json");
    return;
  }
  const runner =
    args.skill === "morning-brief"
      ? skills.brief
      : args.skill === "event-risk-watch"
        ? () => skills.eventRisk({ days: 7 })
        : () => skills.dashboard({});
  const result = await runner();
  if (!result.payment?.txHash) {
    fail("the call returned no settlement transaction hash.");
  }
  console.log(`\n✓ LIVE RUN SUCCEEDED`);
  console.log(`  skill:   ${result.skill}`);
  console.log(`  tx hash: ${result.payment.txHash}`);
  console.log(`  basescan: https://basescan.org/tx/${result.payment.txHash}`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.live) await liveRun(args);
  else await dryRun(args);
}

main().catch((error: unknown) => {
  console.error(
    `\n✗ ERROR: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});
