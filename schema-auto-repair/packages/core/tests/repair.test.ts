/**
 * Unit tests for repair ops and full repair loop.
 */

import { describe, it, expect } from "vitest";
import { repair, validate } from "../src/index.js";
import {
  coerceType,
  parseToISO8601,
  emptyStringToNull,
  sanitizeKey,
  normalizeKeysRecursive,
} from "../src/repair/ops.js";
import type { RepairRequest } from "../src/types.js";

const objectSchema = {
  $schema: "http://json-schema.org/draft-07/schema#",
  type: "object",
  properties: {
    name: { type: "string" },
    age: { type: "integer", minimum: 0, maximum: 150 },
    active: { type: "boolean" },
    score: { type: "number" },
    created: { type: "string", format: "date-time" },
    comment: { type: "string" },
  },
  required: ["name", "age"],
  additionalProperties: false,
} as const;

describe("repair ops (unit)", () => {
  describe("sanitizeKey / normalizeKeysRecursive", () => {
    it("trims and replaces illegal chars with _", () => {
      expect(sanitizeKey("  foo bar  ")).toBe("foo_bar");
      expect(sanitizeKey("a-b_c")).toBe("a-b_c");
      expect(sanitizeKey("illegal!key@")).toBe("illegal_key_");
    });

    it("normalizes keys recursively in place", () => {
      const data = { "  name  ": "a", nested: { " x ": 1 } };
      normalizeKeysRecursive(data);
      expect(data).toEqual({ name: "a", nested: { x: 1 } });
    });
  });

  describe("coerceType", () => {
    it("coerces string to integer", () => {
      const sub = { type: "integer" };
      expect(coerceType("123", sub, "pragmatic").value).toBe(123);
      expect(coerceType("123", sub, "pragmatic").ok).toBe(true);
    });

    it("coerces string to number", () => {
      const sub = { type: "number" };
      expect(coerceType("3.14", sub, "pragmatic").value).toBe(3.14);
    });

    it("rejects NaN for number", () => {
      const sub = { type: "number" };
      expect(coerceType("not a number", sub, "pragmatic").ok).toBe(false);
    });

    it("coerces string true/false to boolean", () => {
      const sub = { type: "boolean" };
      expect(coerceType("true", sub, "pragmatic").value).toBe(true);
      expect(coerceType("false", sub, "pragmatic").value).toBe(false);
    });

    it("coerces 0/1 to boolean under pragmatic/etl", () => {
      const sub = { type: "boolean" };
      expect(coerceType(1, sub, "pragmatic").value).toBe(true);
      expect(coerceType(0, sub, "pragmatic").value).toBe(false);
      expect(coerceType(1, sub, "strict").ok).toBe(false);
    });
  });

  describe("parseToISO8601", () => {
    it("parses common date strings to ISO-8601", () => {
      expect(parseToISO8601("2024-01-15")).toBe("2024-01-15T00:00:00.000Z");
      expect(parseToISO8601("January 15, 2024")).toBeDefined();
    });

    it("returns undefined for invalid date", () => {
      expect(parseToISO8601("not a date")).toBeUndefined();
      expect(parseToISO8601(42)).toBeUndefined();
    });
  });

  describe("emptyStringToNull", () => {
    it("returns true for empty string under pragmatic/etl", () => {
      expect(emptyStringToNull("", "pragmatic")).toBe(true);
      expect(emptyStringToNull("", "etl")).toBe(true);
    });

    it("returns false under strict", () => {
      expect(emptyStringToNull("", "strict")).toBe(false);
    });
  });
});

describe("repair (integration)", () => {
  it("coerce_type: string age -> integer and string active -> boolean", () => {
    const data = { name: "Alice", age: "30", active: "true" };
    const res = repair({
      data,
      schema: { ...objectSchema },
      policy: "pragmatic",
    });
    expect(res.postValidation.valid).toBe(true);
    expect((res.repaired as Record<string, unknown>).age).toBe(30);
    expect((res.repaired as Record<string, unknown>).active).toBe(true);
    expect(res.repairPlan.some((o) => o.op === "coerce_type")).toBe(true);
  });

  it("unknown_fields drop: extra key removed", () => {
    const data = { name: "Bob", age: 25, extra: "x" };
    const res = repair({
      data,
      schema: { ...objectSchema },
      policy: "strict",
      options: { unknownFieldPolicy: "drop" },
    });
    expect(res.postValidation.valid).toBe(true);
    expect((res.repaired as Record<string, unknown>).extra).toBeUndefined();
    expect(res.repairPlan.some((o) => o.op === "unknown_fields")).toBe(true);
  });

  it("unknown_fields extras: extra key moved to _extras", () => {
    const schemaWithExtras = {
      ...objectSchema,
      properties: {
        ...objectSchema.properties,
        _extras: { type: "object" },
      },
    };
    const data = { name: "Carol", age: 30, extra: "y" };
    const res = repair({
      data,
      schema: schemaWithExtras,
      policy: "etl",
      options: { unknownFieldPolicy: "extras", extrasKey: "_extras" },
    });
    expect(res.postValidation.valid).toBe(true);
    const rep = res.repaired as Record<string, unknown>;
    expect(rep.extra).toBeUndefined();
    expect((rep._extras as Record<string, unknown>)?.extra).toBe("y");
  });

  it("normalize_date: date string to ISO-8601", () => {
    const data = {
      name: "Dave",
      age: 22,
      created: "2024-06-01T12:00:00Z",
    };
    const res = repair({
      data,
      schema: { ...objectSchema },
      policy: "pragmatic",
    });
    expect(res.postValidation.valid).toBe(true);
    expect((res.repaired as Record<string, unknown>).created).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("normalize_nulls: empty string to null when schema expects string (pragmatic)", () => {
    const schemaWithComment = {
      ...objectSchema,
      properties: {
        ...objectSchema.properties,
        comment: { type: ["string", "null"] },
      },
    };
    const data = { name: "Eve", age: 28, comment: "" };
    const res = repair({
      data,
      schema: schemaWithComment,
      policy: "pragmatic",
    });
    expect(res.postValidation.valid).toBe(true);
    expect((res.repaired as Record<string, unknown>).comment).toBe(null);
  });

  it("full repair loop: broken payload becomes valid", () => {
    const data = {
      name: 123,
      age: "40",
      active: "true",
      " extra key ": "drop me",
    };
    const res = repair({
      data,
      schema: { ...objectSchema },
      policy: "pragmatic",
      options: { unknownFieldPolicy: "drop" },
    });
    expect(res.postValidation.valid).toBe(true);
    const rep = res.repaired as Record<string, unknown>;
    expect(rep.name).toBe("123");
    expect(rep.age).toBe(40);
    expect(rep.active).toBe(true);
    expect(rep[" extra key "]).toBeUndefined();
    expect(rep.extra_key).toBeUndefined();
    expect(res.repairPlan.length).toBeGreaterThan(0);
    expect(res.diffSummary.changedPaths.length + res.diffSummary.removedPaths.length).toBeGreaterThan(0);
  });

  it("valid payload returns immediately with empty plan", () => {
    const data = { name: "Valid", age: 10 };
    const res = repair({ data, schema: { ...objectSchema }, policy: "strict" });
    expect(res.postValidation.valid).toBe(true);
    expect(res.repairPlan).toHaveLength(0);
    expect(res.repaired).toEqual(data);
  });

  it("respects maxSteps", () => {
    const data = { name: "X", age: "not a number" };
    const res = repair({
      data,
      schema: { ...objectSchema },
      policy: "strict",
      options: { maxSteps: 1 },
    });
    expect(res.postValidation.valid).toBe(false);
    expect(res.repairPlan.length).toBeLessThanOrEqual(2);
  });
});
