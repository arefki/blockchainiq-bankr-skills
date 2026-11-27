import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createBlockchainIQClient,
  DEFAULT_MAX_USD_PER_CALL,
} from "../src/client.js";

// Randomly generated test key (holds no funds; used only for offline
// EIP-3009 signing in tests). Address:
// 0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272
// Throwaway test key only — public test fixture, holds no funds.
// Tests use it to build a client for mocked flows; no live transaction is ever signed with it.
const TEST_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f3ff80";

describe("createBlockchainIQClient", () => {
  it("without a key: free-only client, no payment fetch", () => {
    const client = createBlockchainIQClient();
    assert.equal(client.payFetch, undefined);
    assert.equal(client.address, undefined);
    assert.equal(client.maxUsdPerCall, DEFAULT_MAX_USD_PER_CALL);
    assert.equal(DEFAULT_MAX_USD_PER_CALL, 0.05);
    assert.equal(typeof client.fetch, "function");
  });

  it("with a key: derives the wallet address and builds a payment fetch", () => {
    const client = createBlockchainIQClient({ privateKey: TEST_KEY });
    assert.equal(
      client.address,
      "0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272",
    );
    assert.equal(typeof client.payFetch, "function");
  });

  it("respects a custom per-call cap", () => {
    const client = createBlockchainIQClient({
      privateKey: TEST_KEY,
      maxUsdPerCall: 2,
    });
    assert.equal(client.maxUsdPerCall, 2);
  });
});
