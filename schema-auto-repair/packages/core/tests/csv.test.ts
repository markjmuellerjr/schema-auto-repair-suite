/**
 * CSV ingestion and CSV→infer/validate/repair tests (V1.5).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import {
  parseCsv,
  inferSchemaFromCsv,
  validateCsv,
  repairCsv,
  validate,
  CSV_WRAPPED_ROOT,
} from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(__dirname, "fixtures", "csv");

function readFixture(name: string): string {
  return readFileSync(join(FIXTURES_DIR, name), "utf8");
}

describe("parseCsv", () => {
  it("1. basic header + 3 rows", () => {
    const csv = readFixture("01-basic.csv");
    const out = parseCsv(csv);
    expect(out.meta.rowCount).toBe(3);
    expect(out.meta.headers).toEqual(["name", "age", "email"]);
    expect(out.rows).toHaveLength(3);
    expect(out.rows[0]).toEqual({
      name: "Alice",
      age: "30",
      email: "alice@example.com",
    });
    expect(out.errors).toBeUndefined();
  });

  it("2. quoted commas", () => {
    const csv = readFixture("02-quoted-commas.csv");
    const out = parseCsv(csv);
    expect(out.meta.headers).toEqual(["name", "description", "count"]);
    expect(out.rows[0].description).toBe("Likes apples, oranges, and pears");
    expect(out.rows[0].count).toBe("3");
  });

  it("3. newlines inside quotes", () => {
    const csv = readFixture("03-newlines-in-quotes.csv");
    const out = parseCsv(csv);
    expect(out.rows).toHaveLength(2);
    expect(out.rows[0].note).toContain("Line one");
    expect(out.rows[0].note).toContain("Line two");
    expect(out.rows[0].note).toContain("Line three");
  });

  it("4. missing values → empty string then null only if nullTokens", () => {
    const csv = readFixture("04-missing-values.csv");
    const out = parseCsv(csv);
    expect(out.rows[0]).toEqual({ a: "1", b: "", c: "3" });
    const withNull = parseCsv(csv, { nullTokens: [""] });
    expect(withNull.rows[0]).toEqual({ a: "1", b: null, c: "3" });
  });

  it("5. extra column in some rows → errors and pad/truncate", () => {
    const csv = readFixture("05-extra-column.csv");
    const out = parseCsv(csv);
    expect(out.meta.headers).toEqual(["x", "y"]);
    expect(out.rows).toHaveLength(3);
    expect(out.rows[0]).toEqual({ x: "a", y: "b" });
    expect(out.rows[1]).toEqual({ x: "a", y: "b" });
    expect(out.rows[2]).toEqual({ x: "a", y: "b" });
    expect(out.errors).toBeDefined();
    expect(out.errors!.some((e) => e.message.includes("extra columns"))).toBe(true);
  });

  it("6. duplicate headers → deterministic rename (name, name__2, name__3)", () => {
    const csv = readFixture("06-duplicate-headers.csv");
    const out = parseCsv(csv);
    expect(out.meta.headers).toEqual(["name", "name__2", "age", "name__3"]);
    expect(out.rows[0]).toEqual({
      name: "Alice",
      name__2: "A",
      age: "30",
      name__3: "X",
    });
  });

  it("7. leading/trailing whitespace → trim by default", () => {
    const csv = readFixture("07-whitespace.csv");
    const out = parseCsv(csv);
    expect(out.meta.headers).toEqual(["col_a", "col_b", "col_c"]);
    expect(out.rows[0]).toEqual({ col_a: "foo", col_b: "bar", col_c: "baz" });
  });

  it("8. rowLimit safety", () => {
    const csv = readFixture("08-rowlimit.csv");
    const out = parseCsv(csv, { rowLimit: 2 });
    expect(out.meta.rowCount).toBe(2);
    expect(out.rows).toHaveLength(2);
    expect(out.rows[0].n).toBe("1");
    expect(out.rows[1].n).toBe("2");
  });
});

describe("CSV → infer → validate (E2E)", () => {
  it("CSV infer then validate original passes", () => {
    const csv = readFixture("01-basic.csv");
    const inferred = inferSchemaFromCsv(csv);
    expect(inferred.schema.type).toBe("object");
    expect(inferred.schema.properties).toHaveProperty(CSV_WRAPPED_ROOT);
    expect(inferred.schema.required).toContain(CSV_WRAPPED_ROOT);

    const validation = validateCsv(csv, inferred.schema);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
  });
});

describe("CSV with type issues → repair → passes schema (E2E)", () => {
  it("age and active as strings → repair coerces → validation passes", () => {
    const csv = "name,age,active\nAlice,30,true\nBob,25,false";
    const schemaWithTypes = {
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      properties: {
        rows: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              age: { type: "integer" },
              active: { type: "boolean" },
            },
            required: ["name", "age", "active"],
            additionalProperties: false,
          },
        },
      },
      required: ["rows"],
    };
    const repaired = repairCsv(csv, schemaWithTypes, "pragmatic");
    expect(repaired.postValidation.valid).toBe(true);

    const repairedData = repaired.repaired as { rows: unknown[] };
    expect(repairedData.rows).toHaveLength(2);
    expect(repairedData.rows[0]).toMatchObject({
      name: "Alice",
      age: 30,
      active: true,
    });
    expect(repairedData.rows[1]).toMatchObject({
      name: "Bob",
      age: 25,
      active: false,
    });
  });
});

describe("validateCsv / repairCsv with explicit schema", () => {
  const wrappedSchema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    properties: {
      rows: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            age: { type: "integer" },
          },
          required: ["name", "age"],
          additionalProperties: false,
        },
      },
    },
    required: ["rows"],
  };

  it("validateCsv rejects when CSV has wrong types (string age)", () => {
    const csv = "name,age\nAlice,thirty";
    const result = validateCsv(csv, wrappedSchema);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("repairCsv coerces string age to integer", () => {
    const csv = "name,age\nAlice,30";
    const result = repairCsv(csv, wrappedSchema, "pragmatic");
    expect(result.postValidation.valid).toBe(true);
    const data = result.repaired as { rows: { name: string; age: number }[] };
    expect(data.rows[0].age).toBe(30);
  });
});
