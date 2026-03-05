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
  inferSchemaFromCsv,
  validateCsv,
  repairCsv,
} from "@schema-auto-repair/core";

const server = new McpServer({
  name: "schema-auto-repair",
  version: "1.0.0",
});

// Accept arbitrary JSON for data/schema/samples/repairPlan; use Zod for structure only.
const jsonSchema = z.record(z.unknown());
const policySchema = z.enum(["strict", "pragmatic", "etl"]);

const csvOptionsSchema = z
  .object({
    delimiter: z.string().optional(),
    quote: z.string().optional(),
    escape: z.string().optional(),
    headers: z.union([z.literal(true), z.array(z.string())]).optional(),
    skipEmptyLines: z.boolean().optional(),
    trim: z.boolean().optional(),
    nullTokens: z.array(z.string()).optional(),
    rowLimit: z.number().optional(),
  })
  .optional();

server.tool(
  "infer_schema",
  "Infer a JSON Schema from an array of sample objects, or from CSV (format: 'csv' with csv string and optional csvOptions). CSV is parsed to { rows: [...] } and inferred schema wraps rows.",
  {
    format: z.enum(["json", "csv"]).optional().describe("Input format; default json"),
    samples: z.array(z.unknown()).optional().describe("Array of sample objects (when format is json)"),
    csv: z.string().optional().describe("CSV string (when format is csv)"),
    csvOptions: csvOptionsSchema.describe("CSV parse options (when format is csv)"),
    options: z
      .object({
        enumThreshold: z.number().optional(),
        enumMinFrequency: z.number().optional(),
        includeNullInUnion: z.boolean().optional(),
      })
      .optional(),
  },
  async (args, _extra) => {
    if (args.format === "csv") {
      if (args.csv == null) throw new Error("csv is required when format is csv");
      const result = inferSchemaFromCsv(args.csv, args.csvOptions, args.options);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    }
    const result = inferSchema({
      samples: args.samples ?? [],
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
  "Validate data against a JSON Schema. Use format 'csv' with csv string (and optional csvOptions) to validate CSV; paths are like /rows/0/field.",
  {
    format: z.enum(["json", "csv"]).optional().describe("Input format; default json"),
    data: z.unknown().optional().describe("Data to validate (when format is json)"),
    csv: z.string().optional().describe("CSV string (when format is csv)"),
    csvOptions: csvOptionsSchema.describe("CSV parse options (when format is csv)"),
    schema: jsonSchema.describe("JSON Schema (Draft-07 or 2020-12); for CSV use schema with top-level 'rows' array"),
  },
  async (args, _extra) => {
    if (args.format === "csv") {
      if (args.csv == null) throw new Error("csv is required when format is csv");
      const result = validateCsv(args.csv, args.schema as Record<string, unknown>, args.csvOptions);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    }
    const result = validate({ data: args.data, schema: args.schema as Record<string, unknown> });
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.tool(
  "repair",
  "Deterministically repair data to satisfy the schema. Use format 'csv' with csv string (and optional csvOptions) to repair CSV; result has { rows: [...] }.",
  {
    format: z.enum(["json", "csv"]).optional().describe("Input format; default json"),
    data: z.unknown().optional().describe("Data to repair (when format is json)"),
    csv: z.string().optional().describe("CSV string (when format is csv)"),
    csvOptions: csvOptionsSchema.describe("CSV parse options (when format is csv)"),
    schema: jsonSchema.describe("JSON Schema (for CSV use schema with top-level 'rows' array)"),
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
    if (args.format === "csv") {
      if (args.csv == null) throw new Error("csv is required when format is csv");
      const result = repairCsv(
        args.csv,
        args.schema as Record<string, unknown>,
        args.policy as "strict" | "pragmatic" | "etl",
        args.csvOptions,
        args.options
      );
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    }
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
