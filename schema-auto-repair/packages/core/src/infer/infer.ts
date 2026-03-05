/**
 * Schema inference from samples (V1). Outputs Draft 2020-12 compatible schema.
 */

import type {
  InferSchemaRequest,
  InferSchemaResponse,
  JSONSchema,
  FieldStats,
} from "../types.js";

/**
 * Infer a JSON Schema (Draft 2020-12) from an array of sample objects.
 * V1: object properties, primitives, unions with null, arrays, requiredProbability, enumCandidates, confidence.
 */
export function inferSchema(req: InferSchemaRequest): InferSchemaResponse {
  const { samples, options = {} } = req;
  const enumThreshold = options.enumThreshold ?? 20;
  const enumMinFrequency = options.enumMinFrequency ?? 0.5;
  const includeNullInUnion = options.includeNullInUnion !== false;

  const fieldStats = collectFieldStats(samples, enumThreshold, enumMinFrequency);
  const schema = buildSchemaFromStats(fieldStats, includeNullInUnion);
  const confidenceByPath: Record<string, number> = {};
  for (const fs of fieldStats) {
    confidenceByPath[fs.path] = fs.confidence;
  }
  const examples = samples.slice(0, 5);

  return {
    schema,
    fieldStats,
    confidenceByPath,
    examples,
  };
}

function collectFieldStats(
  samples: unknown[],
  enumThreshold: number,
  enumMinFrequency: number
): FieldStats[] {
  const pathStats = new Map<
    string,
    { types: Record<string, number>; total: number; values: Set<string> }
  >();

  function visit(value: unknown, path: string) {
    const key = path || "/";
    if (!pathStats.has(key)) {
      pathStats.set(key, { types: {}, total: 0, values: new Set() });
    }
    const stat = pathStats.get(key)!;
    stat.total += 1;

    if (value === null || value === undefined) {
      stat.types["null"] = (stat.types["null"] ?? 0) + 1;
    } else if (Array.isArray(value)) {
      stat.types["array"] = (stat.types["array"] ?? 0) + 1;
      value.forEach((item, i) => visit(item, `${path}/${i}`));
    } else if (typeof value === "object") {
      stat.types["object"] = (stat.types["object"] ?? 0) + 1;
      for (const [k, v] of Object.entries(value)) {
        visit(v, path ? `${path}/${k}` : `/${k}`);
      }
    } else {
      const t = typeof value as "string" | "number" | "boolean";
      stat.types[t] = (stat.types[t] ?? 0) + 1;
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        stat.values.add(String(value));
      }
    }
  }

  for (const sample of samples) {
    visit(sample, "");
  }

  const fieldStats: FieldStats[] = [];
  const totalSamples = samples.length;
  for (const [path, stat] of pathStats) {
    if (path === "/") continue;
    const nullCount = stat.types["null"] ?? 0;
    const nullRate = totalSamples > 0 ? nullCount / totalSamples : 0;
    const requiredProbability = 1 - nullRate;
    const distinctCount = stat.values.size;
    let enumCandidates: string[] | undefined;
    if (
      distinctCount > 0 &&
      distinctCount <= enumThreshold &&
      (stat.types["string"] ?? 0) / Math.max(1, stat.total) >= enumMinFrequency
    ) {
      enumCandidates = Array.from(stat.values);
    }
    const typeSum = Object.values(stat.types).reduce((a, b) => a + b, 0);
    const confidence = totalSamples > 0 ? Math.min(1, typeSum / totalSamples) : 0;
    fieldStats.push({
      path,
      types: { ...stat.types },
      nullRate,
      distinctCount,
      enumCandidates,
      requiredProbability,
      confidence,
    });
  }
  return fieldStats;
}

function buildSchemaFromStats(
  fieldStats: FieldStats[],
  includeNullInUnion: boolean
): JSONSchema {
  const rootStats = fieldStats.find((f) => f.path === "/" || f.path === "");
  if (rootStats && (rootStats.types["object"] ?? 0) > 0) {
    const properties: Record<string, JSONSchema> = {};
    const required: string[] = [];
    for (const fs of fieldStats) {
      if (fs.path === "/" || fs.path === "") continue;
      const parts = fs.path.replace(/^\//, "").split("/");
      if (parts.length !== 1) continue;
      const prop = parts[0];
      properties[prop] = fieldTypeToSchema(fs, includeNullInUnion);
      if (fs.requiredProbability >= 0.99) required.push(prop);
    }
    return {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties,
      required: required.length > 0 ? required : undefined,
    };
  }
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {},
  };
}

function fieldTypeToSchema(fs: FieldStats, includeNullInUnion: boolean): JSONSchema {
  const types = Object.entries(fs.types)
    .filter(([, count]) => count > 0)
    .map(([t]) => t);
  const hasNull = types.includes("null");
  const rest = types.filter((t) => t !== "null");
  if (rest.length === 0) return { type: "null" };
  if (rest.length === 1 && (!hasNull || !includeNullInUnion)) {
    const t = rest[0];
    if (t === "object") return { type: "object", properties: {} };
    if (t === "array") return { type: "array", items: {} };
    if (fs.enumCandidates && fs.enumCandidates.length > 0) {
      return { type: "string", enum: fs.enumCandidates };
    }
    return { type: t as "string" | "number" | "boolean" };
  }
  const schemaTypes = includeNullInUnion && hasNull ? ["null", ...rest] : rest;
  return {
    type: schemaTypes as ("null" | "string" | "number" | "boolean" | "object" | "array")[],
    ...(fs.enumCandidates && fs.enumCandidates.length > 0 && rest.includes("string")
      ? { enum: [...fs.enumCandidates, null] }
      : {}),
  };
}
