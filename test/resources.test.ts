import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  API_BASE,
  BASE_URL,
  NETWORK,
  PAY_TO_BASE,
  USDC_BASE_ADDRESS,
  RESOURCES,
  RESOURCE_BY_ID,
  buildPath,
  matchResource,
} from "../src/resources.js";

describe("catalogue constants", () => {
  it("points at the live x402 v1 API on Base", () => {
    assert.equal(API_BASE, "https://www.blockchainiq.co/api/x402/v1");
    assert.equal(BASE_URL, "https://www.blockchainiq.co");
    assert.equal(NETWORK, "eip155:8453");
  });

  it("names Blockchain IQ's pay-to address and Base USDC", () => {
    assert.equal(
      PAY_TO_BASE,
      "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e",
    );
    assert.equal(
      USDC_BASE_ADDRESS,
      "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    );
  });

  it("every resource has an id, a path, a non-negative price, a title and a description", () => {
    assert.ok(RESOURCES.length >= 10);
    const ids = new Set<string>();
    for (const resource of RESOURCES) {
      assert.ok(resource.id.length > 0);
      assert.ok(resource.path.startsWith("/api/x402/v1"));
      assert.equal(typeof resource.priceUsd, "number");
      assert.ok(resource.priceUsd >= 0);
      assert.ok(resource.title.length > 0);
      assert.ok(resource.description.length > 0);
      assert.ok(!ids.has(resource.id), `duplicate id ${resource.id}`);
      ids.add(resource.id);
    }
  });

  it("the three skills' resources cost $0.01 / $0.05 / $0.03", () => {
    assert.equal(RESOURCE_BY_ID.get("brief")?.priceUsd, 0.01);
    assert.equal(RESOURCE_BY_ID.get("event-risk")?.priceUsd, 0.05);
    assert.equal(RESOURCE_BY_ID.get("dashboard-panel")?.priceUsd, 0.03);
  });
});

describe("buildPath", () => {
  it("fills {slug} and {panel} and URL-encodes values", () => {
    const resource = RESOURCE_BY_ID.get("dashboard-panel");
    assert.ok(resource);
    assert.equal(
      buildPath(resource, { slug: "bitcoin-network", panel: "active-addresses" }),
      "/api/x402/v1/dashboards/bitcoin-network/active-addresses",
    );
    assert.equal(
      buildPath(resource, { slug: "a b", panel: "c/d" }),
      "/api/x402/v1/dashboards/a%20b/c%2Fd",
    );
  });

  it("throws on a missing path parameter", () => {
    const resource = RESOURCE_BY_ID.get("dashboard-panel");
    assert.ok(resource);
    assert.throws(
      () => buildPath(resource, { slug: "bitcoin-network" }),
      /needs path parameter "panel"/,
    );
  });
});

describe("matchResource", () => {
  it("matches a dashboard-panel URL to its resource", () => {
    const resource = matchResource(
      "/api/x402/v1/dashboards/bitcoin-network/active-addresses",
    );
    assert.equal(resource?.id, "dashboard-panel");
  });

  it("matches the brief URL and returns undefined for unknown paths", () => {
    assert.equal(matchResource("/api/x402/v1/brief")?.id, "brief");
    assert.equal(matchResource("/api/x402/v1/nope"), undefined);
  });
});
