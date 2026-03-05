/**
 * Smoke tests: server starts; tools respond with correct shapes.
 * Uses core directly to assert the same inputs/outputs the MCP tools use.
 */

import { describe, it, expect } from "vitest";
import {
  inferSchema,
  validate,
  repair,
  createReceipt,
} from "@schema-auto-repair/core";

const sampleSchema = {
  type: "object" as const,
  properties: {
    name: { type: "string" },
    age: { type: "integer" },
  },
  required: ["name", "age"],
};

describe("MCP tool response shapes (via core)", () => {
  it("infer_schema returns schema, fieldStats, confidenceByPath, examples", () => {
    const result = inferSchema({
      samples: [{ id: 1, label: "a" }, { id: 2, label: "b" }],
    });
    expect(result).toHaveProperty("schema");
    expect(result).toHaveProperty("fieldStats");
    expect(result).toHaveProperty("confidenceByPath");
    expect(result).toHaveProperty("examples");
    expect(typeof result.schema).toBe("object");
    expect(Array.isArray(result.fieldStats)).toBe(true);
    expect(typeof result.confidenceByPath).toBe("object");
    expect(Array.isArray(result.examples)).toBe(true);
  });

  it("validate returns valid and errors", () => {
    const result = validate({
      data: { name: "Alice", age: 30 },
      schema: sampleSchema,
    });
    expect(result).toHaveProperty("valid");
    expect(result).toHaveProperty("errors");
    expect(typeof result.valid).toBe("boolean");
    expect(Array.isArray(result.errors)).toBe(true);
  });

  it("repair returns repaired, repairPlan, diffSummary, postValidation", () => {
    const result = repair({
      data: { name: 123, age: "30" },
      schema: sampleSchema,
      policy: "pragmatic",
    });
    expect(result).toHaveProperty("repaired");
    expect(result).toHaveProperty("repairPlan");
    expect(result).toHaveProperty("diffSummary");
    expect(result).toHaveProperty("postValidation");
    expect(Array.isArray(result.repairPlan)).toBe(true);
    expect(result.diffSummary).toHaveProperty("changedPaths");
    expect(result.diffSummary).toHaveProperty("addedPaths");
    expect(result.diffSummary).toHaveProperty("removedPaths");
    expect(result.postValidation).toHaveProperty("valid");
    expect(result.postValidation).toHaveProperty("errors");
  });

  it("repair_receipt returns receiptId, hashBefore, hashAfter, ops, createdAt", () => {
    const result = createReceipt({
      original: { a: 1 },
      repaired: { a: 1 },
      repairPlan: [],
      policy: "strict",
    });
    expect(result).toHaveProperty("receiptId");
    expect(result).toHaveProperty("policy");
    expect(result).toHaveProperty("hashBefore");
    expect(result).toHaveProperty("hashAfter");
    expect(result).toHaveProperty("canonicalization", "stable-json");
    expect(result).toHaveProperty("ops");
    expect(result).toHaveProperty("createdAt");
    expect(typeof result.receiptId).toBe("string");
    expect(typeof result.hashBefore).toBe("string");
    expect(typeof result.hashAfter).toBe("string");
    expect(Array.isArray(result.ops)).toBe(true);
  });
});

describe("server starts", () => {
  it("server process starts and stays alive until killed", async () => {
    const { spawn } = await import("node:child_process");
    const { fileURLToPath } = await import("node:url");
    const { join, dirname } = await import("node:path");
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const serverPath = join(currentDir, "..", "dist", "index.js");
    const child = spawn(process.execPath, [serverPath], {
      stdio: ["pipe", "pipe", "pipe"],
      cwd: join(currentDir, ".."),
    });
    let resolved = false;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          child.kill("SIGTERM");
          resolve();
        }
      }, 1200);
      child.on("error", (err) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(t);
          reject(err);
        }
      });
      child.on("exit", (code, signal) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(t);
          if (signal === "SIGTERM") resolve();
          else reject(new Error(`Server exited with code ${code} signal ${signal}`));
        }
      });
    });
    expect(child.exitCode === null || child.killed).toBe(true);
  }, 5000);
});
