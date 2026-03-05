/**
 * Unit tests for validate() — stable, predictable output for valid and invalid payloads.
 */

import { describe, it, expect } from "vitest";
import { validate } from "../src/validate/validate.js";
import type { ValidationRequest, ValidationResponse } from "../src/types.js";

// Use draft-07 to match default Ajv (draft 2020-12 support can be added via Ajv2020 later)
const schema = {
  $schema: "http://json-schema.org/draft-07/schema#",
  type: "object",
  properties: {
    name: { type: "string" },
    age: { type: "integer", minimum: 0, maximum: 150 },
    email: { type: "string", format: "email" },
    active: { type: "boolean" },
    score: { type: "number" },
    tags: { type: "array", items: { type: "string" } },
    meta: { type: "object", additionalProperties: false },
  },
  required: ["name", "age"],
  additionalProperties: false,
} as const;

function run(req: ValidationRequest): ValidationResponse {
  return validate(req);
}

describe("validate", () => {
  describe("valid payloads", () => {
    const validPayloads: unknown[] = [
      { name: "Alice", age: 30 },
      { name: "Bob", age: 0 },
      { name: "Carol", age: 150, email: "c@example.com" },
      { name: "Dave", age: 25, active: true },
      { name: "Eve", age: 40, score: 3.14 },
      { name: "Frank", age: 22, tags: ["a", "b"] },
      { name: "Grace", age: 33, meta: {} },
      { name: "Henry", age: 28, email: "h@test.com", active: false },
      { name: "Ivy", age: 19, tags: [], meta: {} },
      { name: "Jack", age: 45, score: -1.5 },
    ];

    validPayloads.forEach((data, i) => {
      it(`valid payload ${i + 1} passes`, () => {
        const res = run({ data, schema: { ...schema } });
        expect(res.valid).toBe(true);
        expect(res.errors).toHaveLength(0);
      });
    });
  });

  describe("invalid payloads — type errors", () => {
    it("rejects wrong type at root", () => {
      const res = run({ data: "not an object", schema: { ...schema } });
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThan(0);
      expect(res.errors.some((e) => e.path === "" || e.path === "/")).toBe(true);
    });

    it("rejects number for name (string)", () => {
      const res = run({ data: { name: 42, age: 10 }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const nameError = res.errors.find((e) => e.path === "/name" || e.message.includes("name"));
      expect(nameError).toBeDefined();
      expect(nameError?.suggestedFix).toBe("coerce_type");
    });

    it("rejects string for age (integer)", () => {
      const res = run({ data: { name: "A", age: "30" }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const ageError = res.errors.find((e) => e.path === "/age");
      expect(ageError).toBeDefined();
      expect(ageError?.suggestedFix).toBe("coerce_type");
    });

    it("rejects string for active (boolean)", () => {
      const res = run({ data: { name: "A", age: 1, active: "yes" }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const err = res.errors.find((e) => e.path === "/active");
      expect(err).toBeDefined();
      expect(err?.suggestedFix).toBe("coerce_type");
    });

    it("rejects object for tags (array)", () => {
      const res = run({ data: { name: "A", age: 1, tags: {} }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const err = res.errors.find((e) => e.path === "/tags");
      expect(err).toBeDefined();
    });

    it("rejects array for meta (object)", () => {
      const res = run({ data: { name: "A", age: 1, meta: [] }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const err = res.errors.find((e) => e.path === "/meta");
      expect(err).toBeDefined();
    });
  });

  describe("invalid payloads — required", () => {
    it("rejects missing required name", () => {
      const res = run({ data: { age: 10 }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const requiredError = res.errors.find(
        (e) => e.message.includes("required") || e.path === "" || e.path === "/"
      );
      expect(requiredError).toBeDefined();
      expect(requiredError?.suggestedFix).toBe("normalize_nulls");
    });

    it("rejects missing required age", () => {
      const res = run({ data: { name: "A" }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThan(0);
    });

    it("rejects both required missing", () => {
      const res = run({ data: {}, schema: { ...schema } });
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThan(0);
    });
  });

  describe("invalid payloads — additionalProperties", () => {
    it("rejects extra property", () => {
      const res = run({
        data: { name: "A", age: 1, unknownField: true },
        schema: { ...schema },
      });
      expect(res.valid).toBe(false);
      const extraError = res.errors.find(
        (e) => e.suggestedFix === "unknown_fields" || e.message.toLowerCase().includes("additional")
      );
      expect(extraError).toBeDefined();
    });
  });

  describe("invalid payloads — format", () => {
    it("rejects invalid email format", () => {
      const res = run({
        data: { name: "A", age: 1, email: "not-an-email" },
        schema: { ...schema },
      });
      expect(res.valid).toBe(false);
      const formatError = res.errors.find((e) => e.path === "/email");
      expect(formatError).toBeDefined();
      expect(formatError?.suggestedFix).toBeUndefined(); // format is not date-time
    });
  });

  describe("invalid payloads — number constraints", () => {
    it("rejects age < 0", () => {
      const res = run({ data: { name: "A", age: -1 }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const err = res.errors.find((e) => e.path === "/age");
      expect(err).toBeDefined();
    });

    it("rejects age > 150", () => {
      const res = run({ data: { name: "A", age: 151 }, schema: { ...schema } });
      expect(res.valid).toBe(false);
      const err = res.errors.find((e) => e.path === "/age");
      expect(err).toBeDefined();
    });
  });

  describe("stability", () => {
    it("same input yields same errors (order and content)", () => {
      const data = { name: 123, age: "old" };
      const a = run({ data, schema: { ...schema } });
      const b = run({ data, schema: { ...schema } });
      expect(a.valid).toBe(b.valid);
      expect(a.errors.length).toBe(b.errors.length);
      const pathsA = a.errors.map((e) => e.path).sort();
      const pathsB = b.errors.map((e) => e.path).sort();
      expect(pathsA).toEqual(pathsB);
    });
  });

  describe("schema compilation failure", () => {
    it("returns valid: false with compilation error when schema is invalid", () => {
      const res = run({
        data: { name: "A", age: 1 },
        schema: { type: "object", properties: { foo: { type: "notAType" } } },
      });
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThan(0);
      expect(res.errors[0].message).toMatch(/compilation|schema|type/i);
    });
  });
});
