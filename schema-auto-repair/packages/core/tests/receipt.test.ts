/**
 * Tests for repair receipt: stable hashes, deterministic receiptId.
 */

import { describe, it, expect } from "vitest";
import { createReceipt } from "../src/receipt/receipt.js";
import type { ReceiptRequest, RepairOp } from "../src/types.js";

function receiptRequest(overrides: Partial<ReceiptRequest> = {}): ReceiptRequest {
  return {
    original: { name: "Alice", age: 30 },
    repaired: { name: "Alice", age: 30 },
    repairPlan: [],
    policy: "strict",
    ...overrides,
  };
}

describe("createReceipt", () => {
  it("returns correct shape: receiptId, policy, hashBefore, hashAfter, canonicalization, ops, createdAt", () => {
    const res = createReceipt(receiptRequest());
    expect(res).toHaveProperty("receiptId");
    expect(res).toHaveProperty("policy", "strict");
    expect(res).toHaveProperty("hashBefore");
    expect(res).toHaveProperty("hashAfter");
    expect(res).toHaveProperty("canonicalization", "stable-json");
    expect(res).toHaveProperty("ops");
    expect(res).toHaveProperty("createdAt");
    expect(typeof res.receiptId).toBe("string");
    expect(typeof res.hashBefore).toBe("string");
    expect(typeof res.hashAfter).toBe("string");
    expect(typeof res.createdAt).toBe("string");
    expect(Array.isArray(res.ops)).toBe(true);
  });

  it("receiptId is first 12 chars of hashBefore + first 12 of hashAfter", () => {
    const res = createReceipt(receiptRequest());
    expect(res.receiptId).toHaveLength(24);
    expect(res.receiptId).toBe(res.hashBefore.slice(0, 12) + res.hashAfter.slice(0, 12));
  });

  it("hashes are SHA-256 hex (64 chars each)", () => {
    const res = createReceipt(receiptRequest());
    expect(res.hashBefore).toMatch(/^[a-f0-9]{64}$/);
    expect(res.hashAfter).toMatch(/^[a-f0-9]{64}$/);
  });

  it("createdAt is ISO timestamp", () => {
    const res = createReceipt(receiptRequest());
    expect(res.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(() => new Date(res.createdAt)).not.toThrow();
  });

  describe("stability", () => {
    it("same input yields same hashBefore and hashAfter across runs", () => {
      const req = receiptRequest({
        original: { a: 1, b: 2 },
        repaired: { a: 1, b: 2 },
      });
      const run1 = createReceipt(req);
      const run2 = createReceipt(req);
      expect(run1.hashBefore).toBe(run2.hashBefore);
      expect(run1.hashAfter).toBe(run2.hashAfter);
    });

    it("key order in object does not affect hash (canonical ordering)", () => {
      const req1 = receiptRequest({
        original: { z: 1, a: 2 },
        repaired: { z: 1, a: 2 },
      });
      const req2 = receiptRequest({
        original: { a: 2, z: 1 },
        repaired: { a: 2, z: 1 },
      });
      const res1 = createReceipt(req1);
      const res2 = createReceipt(req2);
      expect(res1.hashBefore).toBe(res2.hashBefore);
      expect(res1.hashAfter).toBe(res2.hashAfter);
    });

    it("different content yields different hashes", () => {
      const res1 = createReceipt(receiptRequest({ original: { x: 1 }, repaired: { x: 1 } }));
      const res2 = createReceipt(receiptRequest({ original: { x: 2 }, repaired: { x: 2 } }));
      expect(res1.hashBefore).not.toBe(res2.hashBefore);
      expect(res1.hashAfter).not.toBe(res2.hashAfter);
    });
  });

  describe("deterministic receiptId", () => {
    it("same original + repaired yields same receiptId", () => {
      const req = receiptRequest({
        original: { id: 1, name: "Test" },
        repaired: { id: 1, name: "Test" },
      });
      const a = createReceipt(req);
      const b = createReceipt(req);
      expect(a.receiptId).toBe(b.receiptId);
    });

    it("different original or repaired yields different receiptId", () => {
      const base = receiptRequest({
        original: { k: 1 },
        repaired: { k: 1 },
      });
      const same = createReceipt(base);
      const diffOriginal = createReceipt(receiptRequest({ ...base, original: { k: 2 } }));
      const diffRepaired = createReceipt(receiptRequest({ ...base, repaired: { k: 2 } }));
      expect(same.receiptId).not.toBe(diffOriginal.receiptId);
      expect(same.receiptId).not.toBe(diffRepaired.receiptId);
    });
  });

  describe("repairPlan and options", () => {
    it("includes repair plan ops in response", () => {
      const ops: RepairOp[] = [
        { op: "coerce_type", path: "/age", before: "30", after: 30, reason: "coerced" },
      ];
      const res = createReceipt(receiptRequest({ repairPlan: ops }));
      expect(res.ops).toHaveLength(1);
      expect(res.ops[0].op).toBe("coerce_type");
      expect(res.ops[0].path).toBe("/age");
    });

    it("hashSensitivePaths stub: redacted paths produce stable hash", () => {
      const req = receiptRequest({
        original: { name: "Alice", ssn: "123-45-6789" },
        repaired: { name: "Alice", ssn: "123-45-6789" },
        options: { hashSensitivePaths: ["/ssn"] },
      });
      const a = createReceipt(req);
      const b = createReceipt({
        ...req,
        original: { name: "Alice", ssn: "999-99-9999" },
        repaired: { name: "Alice", ssn: "999-99-9999" },
      });
      expect(a.hashBefore).toBe(b.hashBefore);
      expect(a.hashAfter).toBe(b.hashAfter);
      expect(a.receiptId).toBe(b.receiptId);
    });
  });
});
