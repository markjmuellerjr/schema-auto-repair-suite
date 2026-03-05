#!/usr/bin/env node
/**
 * Schema Auto-Repair MCP Server — exposes infer_schema, validate, repair, repair_receipt as MCP tools.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  inferSchema,
  validate,
  repair,
  createReceipt,
} from "@schema-auto-repair/core";

const server = new McpServer({
  name: "schema-auto-repair",
  version: "1.0.0",
});

// Accept arbitrary JSON for data/schema/samples/repairPlan; use Zod for structure only.
const jsonSchema = z.record(z.unknown());
const policySchema = z.enum(["strict", "pragmatic", "etl"]);

server.tool(
  "infer_schema",
  "Infer a JSON Schema (Draft 2020-12 style) from an array of sample objects.",
  {
    samples: z.array(z.unknown()).describe("Array of sample objects to infer schema from"),
    options: z
      .object({
        enumThreshold: z.number().optional(),
        enumMinFrequency: z.number().optional(),
        includeNullInUnion: z.boolean().optional(),
      })
      .optional(),
  },
  async (args, _extra) => {
    const result = inferSchema({
      samples: args.samples,
      options: args.options,
    });
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.tool(
  "validate",
  "Validate data against a JSON Schema. Returns valid flag and errors with JSON Pointer paths.",
  {
    data: z.unknown().describe("Data to validate"),
    schema: jsonSchema.describe("JSON Schema (Draft-07 or 2020-12)"),
  },
  async (args, _extra) => {
    const result = validate({ data: args.data, schema: args.schema as Record<string, unknown> });
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.tool(
  "repair",
  "Deterministically repair data to satisfy the schema (coerce types, normalize dates/null, handle unknown fields).",
  {
    data: z.unknown().describe("Data to repair"),
    schema: jsonSchema.describe("JSON Schema"),
    policy: policySchema.describe("Repair policy: strict, pragmatic, or etl"),
    options: z
      .object({
        maxSteps: z.number().optional(),
        unknownFieldPolicy: z.enum(["drop", "preserve", "extras"]).optional(),
        extrasKey: z.string().optional(),
      })
      .optional(),
  },
  async (args, _extra) => {
    const result = repair({
      data: args.data,
      schema: args.schema as Record<string, unknown>,
      policy: args.policy as "strict" | "pragmatic" | "etl",
      options: args.options,
    });
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.tool(
  "repair_receipt",
  "Create an audit receipt for a repair run (hashBefore, hashAfter, receiptId).",
  {
    original: z.unknown().describe("Original data before repair"),
    repaired: z.unknown().describe("Repaired data"),
    repairPlan: z.array(
      z.object({
        op: z.string(),
        path: z.string(),
        before: z.unknown().optional(),
        after: z.unknown().optional(),
        reason: z.string(),
        details: z.record(z.unknown()).optional(),
      })
    ).describe("List of repair ops applied"),
    policy: policySchema,
    options: z
      .object({
        hashSensitivePaths: z.array(z.string()).optional(),
      })
      .optional(),
  },
  async (args, _extra) => {
    const result = createReceipt({
      original: args.original,
      repaired: args.repaired,
      repairPlan: args.repairPlan as Parameters<typeof createReceipt>[0]["repairPlan"],
      policy: args.policy as "strict" | "pragmatic" | "etl",
      options: args.options,
    });
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Schema Auto-Repair MCP server running on stdio");
}

main().catch((err) => {
  console.error("Server error:", err);
  process.exit(1);
});
