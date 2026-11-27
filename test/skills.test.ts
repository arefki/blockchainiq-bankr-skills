import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createBankrSkills,
  renderMorningBrief,
  renderEventRiskWatch,
  renderDashboardDigest,
} from "../src/skills.js";
import { createBlockchainIQClient } from "../src/client.js";
import { PAY_TO_BASE, USDC_BASE_ADDRESS } from "../src/resources.js";

// Randomly generated test key (holds no funds; used only for offline
// EIP-3009 signing in tests). Address:
// 0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272
// Throwaway test key only — public test fixture, holds no funds.
// Tests use it to build a client for mocked flows; no live transaction is ever signed with it.
const TEST_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f3ff80";

const b64 = (value: unknown) =>
  Buffer.from(JSON.stringify(value), "utf-8").toString("base64");

const BRIEF_DATA = {
  prices: [
    { symbol: "BTC", price: 100000, change24h: 2.5 },
    { symbol: "ETH", price: 3000, change24h: -1.2 },
    { symbol: "SOL", price: 180, change24h: 0.5 },
    { symbol: "XRP", price: 2.1, change24h: 0 },
  ],
  events: [
    { title: "US CPI release", date: "2026-12-01" },
    { title: "FOMC minutes", date: "2026-12-02" },
  ],
  riskFlags: ["BTC funding elevated", "ETH gas spike"],
};

const EVENT_DATA = {
  events: [
    { date: "2026-12-01", title: "US CPI release", importance: 3 },
    { date: "2026-12-03", title: "ECB rate decision", importance: 2 },
    { date: "2026-12-05", title: "Minor token unlock", importance: 1 },
    { date: "2026-12-06", title: "Untitled milestone" },
  ],
};

const DASHBOARD_DATA = {
  panel: {
    panelSlug: "active-addresses",
    data: {
      series: [
        {
          name: "Active addresses",
          points: [
            { t: "2026-11-26", v: 1200000 },
            { t: "2026-11-27", v: 1234567 },
          ],
        },
      ],
    },
    analyst_read:
      "Network activity is rising: active addresses climbed to a new weekly high.",
  },
};

interface RecordedCall {
  url: string;
  hadPaymentSignature: boolean;
}

function paymentRequiredHeader(url: string, amountAtomic: string) {
  return b64({
    x402Version: 2,
    resource: {
      url,
      description: "Blockchain IQ paid resource",
      mimeType: "application/json",
    },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: amountAtomic,
        asset: USDC_BASE_ADDRESS,
        payTo: PAY_TO_BASE,
        maxTimeoutSeconds: 60,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
  });
}

function paymentResponseHeader(txHash: string) {
  return b64({
    success: true,
    transaction: txHash,
    network: "eip155:8453",
    payer: "0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272",
  });
}

/**
 * A mock fetch that plays the server side of the x402 v2 flow:
 * unpaid request -> 402 with PAYMENT-REQUIRED; request carrying a
 * PAYMENT-SIGNATURE -> 200 with data + PAYMENT-RESPONSE.
 */
function createX402MockFetch(amountOverrides: Record<string, string> = {}) {
  const calls: RecordedCall[] = [];
  const mockFetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = new Request(input, init);
    const url = request.url;
    const hadPaymentSignature =
      request.headers.has("PAYMENT-SIGNATURE") ||
      request.headers.has("X-PAYMENT");
    calls.push({ url, hadPaymentSignature });
    const amount =
      amountOverrides[url] ??
      (url.includes("/event-risk")
        ? "50000"
        : url.includes("/dashboards/")
          ? "30000"
          : "10000");
    if (!hadPaymentSignature) {
      return new Response(JSON.stringify({ error: "payment required" }), {
        status: 402,
        headers: {
          "content-type": "application/json",
          "payment-required": paymentRequiredHeader(url, amount),
        },
      });
    }
    const data = url.includes("/event-risk")
      ? EVENT_DATA
      : url.includes("/dashboards/")
        ? DASHBOARD_DATA
        : BRIEF_DATA;
    return new Response(
      JSON.stringify({ source: "Blockchain IQ", data }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "payment-response": paymentResponseHeader("0xmocktxhash"),
        },
      },
    );
  }) as typeof fetch;
  return { mockFetch, calls };
}

describe("morning-brief", () => {
  it("runs the full 402 -> pay -> retry flow and returns data + proof", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const out = await skills.brief();
    assert.equal(out.skill, "morning-brief");
    assert.equal(out.resource, "brief");
    assert.equal(out.priceUsd, 0.01);
    assert.deepEqual(out.data, BRIEF_DATA);
    assert.equal(out.payment?.txHash, "0xmocktxhash");
    assert.equal(out.payment?.network, "eip155:8453");
    // Two requests: the unpaid 402 probe, then the paid retry.
    assert.equal(calls.length, 2);
    assert.equal(calls[0].hadPaymentSignature, false);
    assert.equal(calls[1].hadPaymentSignature, true);
    assert.ok(calls[0].url.endsWith("/api/x402/v1/brief"));
  });

  it("refuses when the client cap is missing or not a number", async () => {
    // Defense in depth: a non-numeric cap is treated as 0.
    const { mockFetch, calls } = createX402MockFetch();
    const client = createBlockchainIQClient({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const broken = {
      ...client,
      maxUsdPerCall: undefined as never,
    };
    const { runMorningBrief } = await import("../src/skills.js");
    await assert.rejects(
      () => runMorningBrief(broken),
      /above the configured cap/,
    );
    assert.equal(calls.length, 0);
  });

  it("refuses without a wallet (no request is made)", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({ fetchImpl: mockFetch });
    await assert.rejects(() => skills.brief(), /needs a wallet/);
    assert.equal(calls.length, 0);
  });

  it("refuses when the price is above the configured cap", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      maxUsdPerCall: 0.005,
      fetchImpl: mockFetch,
    });
    await assert.rejects(() => skills.brief(), /above the configured cap/);
    assert.equal(calls.length, 0);
  });

  it("the x402 client itself refuses a 402 above the cap", async () => {
    // Server asks $1.00; the cap is $0.05. The skill's catalogue check
    // passes (brief is $0.01) but the client's spend control must stop it.
    const { mockFetch, calls } = createX402MockFetch({
      "https://www.blockchainiq.co/api/x402/v1/brief": "1000000",
    });
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      maxUsdPerCall: 0.05,
      fetchImpl: mockFetch,
    });
    await assert.rejects(() => skills.brief());
    // Only the unpaid probe went out; no paid retry was attempted.
    assert.equal(calls.length, 1);
    assert.equal(calls[0].hadPaymentSignature, false);
  });
});

describe("event-risk-watch", () => {
  it("sends ?days= only and pays $0.05", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const out = await skills.eventRisk({ days: 30, minImportance: 2 });
    assert.equal(out.skill, "event-risk-watch");
    assert.equal(out.resource, "event-risk");
    assert.equal(out.priceUsd, 0.05);
    assert.equal(out.days, 30);
    assert.ok(calls[0].url.includes("/api/x402/v1/event-risk"));
    assert.ok(calls[0].url.includes("days=30"));
    // Importance is filtered client-side, never sent to the API.
    assert.ok(!calls[0].url.includes("minImportance"));
  });

  it("filters by importance client-side and keeps events without one", async () => {
    const { mockFetch } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const out = await skills.eventRisk({ days: 7, minImportance: 2 });
    // 4 events in the fixture: importance 3, 2, 1, and none.
    assert.equal(out.events.length, 3);
    assert.ok(
      out.events.every((e) => {
        const imp = e.importance as number | undefined;
        return imp === undefined || imp >= 2;
      }),
    );
  });

  it("defaults to 7 days and keeps everything at importance 1", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const out = await skills.eventRisk();
    assert.equal(out.days, 7);
    assert.equal(out.events.length, 4);
    assert.ok(calls[0].url.includes("days=7"));
  });

  it("rejects out-of-range parameters", async () => {
    const { mockFetch } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    await assert.rejects(() => skills.eventRisk({ days: 0 }));
    await assert.rejects(() => skills.eventRisk({ days: 91 }));
    await assert.rejects(() =>
      skills.eventRisk({ minImportance: 4 as never }),
    );
  });

  it("a price exactly equal to the cap is ALLOWED", async () => {
    const { mockFetch } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      maxUsdPerCall: 0.05,
      fetchImpl: mockFetch,
    });
    const out = await skills.eventRisk();
    assert.equal(out.priceUsd, 0.05);
  });

  it("a cap one cent below the price refuses", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      maxUsdPerCall: 0.04,
      fetchImpl: mockFetch,
    });
    await assert.rejects(() => skills.eventRisk(), /above the configured cap/);
    assert.equal(calls.length, 0);
  });
});

describe("dashboard-digest", () => {
  it("calls the dashboards URL once, with no doubled /api/x402/v1 prefix", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const out = await skills.dashboard({});
    assert.equal(out.skill, "dashboard-digest");
    assert.equal(out.resource, "dashboard-panel");
    assert.equal(out.priceUsd, 0.03);
    assert.equal(out.slug, "bitcoin-network");
    assert.equal(out.panel, "active-addresses");
    assert.equal(
      calls[0].url,
      "https://www.blockchainiq.co/api/x402/v1/dashboards/bitcoin-network/active-addresses",
    );
    assert.ok(!calls[0].url.includes("/api/x402/v1/api/x402/v1"));
  });

  it("honours a custom slug and panel", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    await skills.dashboard({ slug: "ethereum-network", panel: "gas-used" });
    assert.ok(
      calls[0].url.endsWith("/dashboards/ethereum-network/gas-used"),
    );
  });
});

describe("renderers", () => {
  it("renderMorningBrief prints coins, events and risk flags", () => {
    const text = renderMorningBrief({
      skill: "morning-brief",
      resource: "brief",
      priceUsd: 0.01,
      data: BRIEF_DATA,
    });
    assert.match(text, /BTC: \$100,000\.00 \(24h \+2\.50%\)/);
    assert.match(text, /ETH: \$3,000\.00 \(24h -1\.20%\)/);
    assert.match(text, /SOL: \$180\.00/);
    assert.match(text, /XRP: \$2\.10/);
    assert.match(text, /Next 48h: US CPI release; FOMC minutes/);
    assert.match(text, /Risk flags: BTC funding elevated; ETH gas spike/);
  });

  it("renderMorningBrief never throws on empty or odd data", () => {
    for (const data of [{}, { prices: "nope" }, null, "text", 42]) {
      const text = renderMorningBrief({
        skill: "morning-brief",
        resource: "brief",
        priceUsd: 0.01,
        data,
      });
      assert.match(text, /BTC: unavailable/);
      assert.match(text, /Next 48h: none listed/);
      assert.match(text, /Risk flags: none listed/);
    }
  });

  it("renderEventRiskWatch lists events sorted by date with counts", () => {
    const text = renderEventRiskWatch({
      skill: "event-risk-watch",
      resource: "event-risk",
      priceUsd: 0.05,
      days: 7,
      events: EVENT_DATA.events as Array<Record<string, unknown>>,
      data: EVENT_DATA,
    });
    assert.match(text, /Events ahead \(next 7 days\): 4 events/);
    assert.match(text, /2026-12-01 — US CPI release \(importance 3\)/);
    assert.match(text, /2026-12-06 — Untitled milestone \(importance \?\)/);
    assert.match(text, /Importance count: 1=1, 2=1, 3=1/);
  });

  it("renderDashboardDigest prints the latest value and the analyst read", () => {
    const text = renderDashboardDigest({
      skill: "dashboard-digest",
      resource: "dashboard-panel",
      priceUsd: 0.03,
      slug: "bitcoin-network",
      panel: "active-addresses",
      data: DASHBOARD_DATA,
    });
    assert.match(text, /Dashboard: bitcoin-network \/ active-addresses/);
    assert.match(text, /Latest value: 1,234,567 \(as of 2026-11-27\)/);
    assert.match(text, /Analyst read: Network activity is rising/);
  });

  it("renderDashboardDigest never throws on empty data", () => {
    const text = renderDashboardDigest({
      skill: "dashboard-digest",
      resource: "dashboard-panel",
      priceUsd: 0.03,
      slug: "bitcoin-network",
      panel: "active-addresses",
      data: {},
    });
    assert.match(text, /Chart data: unavailable/);
  });
});

describe("createBankrSkills", () => {
  it("returns the three skills, the briefing runner and the client", () => {
    const skills = createBankrSkills({ privateKey: TEST_KEY });
    assert.equal(typeof skills.brief, "function");
    assert.equal(typeof skills.eventRisk, "function");
    assert.equal(typeof skills.dashboard, "function");
    assert.equal(typeof skills.briefing, "function");
    assert.equal(
      skills.client.address,
      "0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272",
    );
  });
});
