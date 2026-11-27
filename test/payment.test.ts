import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decodePaymentRequiredHeader,
  firstAccept,
  atomicToUsd,
  extractPaymentProof,
} from "../src/payment.js";

const b64 = (value: unknown) =>
  Buffer.from(JSON.stringify(value), "utf-8").toString("base64");

describe("decodePaymentRequiredHeader", () => {
  it("decodes a base64 JSON requirements object", () => {
    const decoded = decodePaymentRequiredHeader(
      b64({
        x402Version: 2,
        accepts: [
          {
            scheme: "exact",
            network: "eip155:8453",
            amount: "10000",
            asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            payTo: "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e",
            maxTimeoutSeconds: 60,
          },
        ],
      }),
    );
    assert.equal(decoded.x402Version, 2);
    assert.equal(decoded.accepts?.[0].amount, "10000");
    assert.equal(decoded.accepts?.[0].network, "eip155:8453");
  });

  it("throws on an empty header", () => {
    assert.throws(
      () => decodePaymentRequiredHeader("  "),
      /Empty PAYMENT-REQUIRED header/,
    );
  });

  it("throws when the payload is not JSON", () => {
    assert.throws(
      () => decodePaymentRequiredHeader("!!!not-json!!!"),
      /not valid JSON/,
    );
  });

  it("throws when the payload is not an object", () => {
    assert.throws(
      () => decodePaymentRequiredHeader(b64(5)),
      /did not decode to an object/,
    );
  });
});

describe("firstAccept", () => {
  it("returns the first accepted payment option", () => {
    const accept = firstAccept({
      accepts: [{ amount: "10000" }, { amount: "20000" }],
    });
    assert.equal(accept?.amount, "10000");
  });

  it("returns undefined when no option is named", () => {
    assert.equal(firstAccept({ accepts: [] }), undefined);
    assert.equal(firstAccept({}), undefined);
  });
});

describe("atomicToUsd", () => {
  it("converts atomic USDC (6 decimals) to dollars", () => {
    assert.equal(atomicToUsd("10000"), 0.01);
    assert.equal(atomicToUsd("30000"), 0.03);
    assert.equal(atomicToUsd("50000"), 0.05);
    assert.equal(atomicToUsd("1000000"), 1);
    assert.equal(atomicToUsd("0"), 0);
  });
});

describe("extractPaymentProof", () => {
  it("reads transaction / payer / network", () => {
    const proof = extractPaymentProof({
      success: true,
      transaction: "0xabc",
      network: "eip155:8453",
      payer: "0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272",
    });
    assert.equal(proof.txHash, "0xabc");
    assert.equal(proof.network, "eip155:8453");
    assert.equal(
      proof.payer,
      "0x7f225583E3bCE24E0DEaA116EcFF1E552Cb74272",
    );
  });

  it("accepts the txHash and hash spellings too", () => {
    assert.equal(extractPaymentProof({ txHash: "0x1" }).txHash, "0x1");
    assert.equal(extractPaymentProof({ hash: "0x2" }).txHash, "0x2");
  });

  it("keeps a non-object payload as raw", () => {
    const proof = extractPaymentProof("weird");
    assert.equal(proof.txHash, undefined);
    assert.equal(proof.raw, "weird");
  });
});
