import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createBankrSkills } from "../src/skills.js";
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

interface RecordedCall {
  url: string;
  hadPaymentSignature: boolean;
}

/**
 * Mock fetch playing the server side of the x402 v2 flow, returning a
 * different payload per resource. `emptyData` makes every paid call return
 * an empty data object (renderer robustness check).
 */
function createX402MockFetch(emptyData = false) {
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
    const amount = url.includes("/event-risk")
      ? "50000"
      : url.includes("/dashboards/")
        ? "30000"
        : "10000";
    if (!hadPaymentSignature) {
      return new Response(JSON.stringify({ error: "payment required" }), {
        status: 402,
        headers: {
          "content-type": "application/json",
          "payment-required": b64({
            x402Version: 2,
            resource: { url, mimeType: "application/json" },
            accepts: [
              {
                scheme: "exact",
                network: "eip155:8453",
                amount,
                asset: USDC_BASE_ADDRESS,
                payTo: PAY_TO_BASE,
                maxTimeoutSeconds: 60,
                extra: { name: "USD Coin", version: "2" },
              },
            ],
          }),
        },
      });
    }
    const data = emptyData
      ? {}
      : url.includes("/event-risk")
        ? {
            events: [
              { date: "2026-12-01", title: "US CPI release", importance: 3 },
            ],
          }
        : url.includes("/dashboards/")
          ? {
              panel: {
                panelSlug: "active-addresses",
                data: {
                  series: [
                    {
                      name: "Active addresses",
                      points: [{ t: "2026-11-27", v: 1234567 }],
                    },
                  ],
                },
                analyst_read: "Activity is rising.",
              },
            }
          : {
              prices: [{ symbol: "BTC", price: 100000, change24h: 2.5 }],
              events: [{ title: "US CPI release" }],
              riskFlags: ["BTC funding elevated"],
            };
    return new Response(
      JSON.stringify({ source: "Blockchain IQ", data }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "payment-response": b64({
            success: true,
            transaction: "0xmocktxhash",
            network: "eip155:8453",
            payer: "0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272",
          }),
        },
      },
    );
  }) as typeof fetch;
  return { mockFetch, calls };
}

describe("composeMorningBriefing", () => {
  it("runs all three skills and composes the $0.09 report with tx hashes", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const briefing = await skills.briefing();
    assert.equal(briefing.totalUsd, 0.09);
    assert.equal(briefing.sections.length, 3);
    assert.equal(briefing.sections[0].title, "1. Market brief ($0.01)");
    assert.equal(briefing.sections[1].title, "2. Events to watch ($0.05)");
    assert.equal(briefing.sections[2].title, "3. Chart digest ($0.03)");
    assert.equal(briefing.payments.length, 3);
    assert.ok(briefing.payments.every((p) => p.txHash === "0xmocktxhash"));
    assert.match(briefing.report, /# Morning briefing \(Blockchain IQ x402\)/);
    assert.match(briefing.report, /## 1\. Market brief \(\$0\.01\)/);
    assert.match(briefing.report, /## 2\. Events to watch \(\$0\.05\)/);
    assert.match(briefing.report, /## 3\. Chart digest \(\$0\.03\)/);
    assert.match(briefing.report, /Total paid: \$0\.09 USDC on Base/);
    assert.match(briefing.report, /tx hashes: 0xmocktxhash, 0xmocktxhash, 0xmocktxhash/);
    assert.match(briefing.report, /BTC: \$100,000\.00 \(24h \+2\.50%\)/);
    // 3 skills x 2 requests (unpaid 402 probe + paid retry).
    assert.equal(calls.length, 6);
    assert.equal(calls.filter((c) => c.hadPaymentSignature).length, 3);
  });

  it("still composes a report when every payload is empty", async () => {
    const { mockFetch } = createX402MockFetch(true);
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      fetchImpl: mockFetch,
    });
    const briefing = await skills.briefing();
    assert.equal(briefing.totalUsd, 0.09);
    assert.match(briefing.report, /BTC: unavailable/);
    assert.match(briefing.report, /Chart data: unavailable/);
  });

  it("refuses without a wallet (no request is made)", async () => {
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({ fetchImpl: mockFetch });
    await assert.rejects(() => skills.briefing(), /needs a wallet/);
    assert.equal(calls.length, 0);
  });

  it("refuses mid-briefing when the cap blocks the second skill", async () => {
    // Brief ($0.01) passes the $0.04 cap; event-risk ($0.05) does not.
    const { mockFetch, calls } = createX402MockFetch();
    const skills = createBankrSkills({
      privateKey: TEST_KEY,
      maxUsdPerCall: 0.04,
      fetchImpl: mockFetch,
    });
    await assert.rejects(() => skills.briefing(), /above the configured cap/);
    // Only the brief's two requests went out; event-risk never called.
    assert.equal(calls.length, 2);
    assert.ok(calls.every((c) => c.url.endsWith("/brief")));
  });
});
