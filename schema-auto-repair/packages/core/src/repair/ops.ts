/**
 * Deterministic repair ops: coerce_type, normalize_date, normalize_nulls, unknown_fields, normalize_keys.
 */

import type { RepairOp, PolicyProfile } from "../types.js";
import type { JSONSchema } from "../types.js";
import type { ValidationError } from "../types.js";
import { getValue, setValue, getSchemaAtPath } from "../utils/pointer.js";

const ILLEGAL_KEY_REGEX = /[^a-zA-Z0-9_-]/g;

/** Sanitize a key: trim, replace illegal chars with _. */
export function sanitizeKey(key: string): string {
  return key.trim().replace(ILLEGAL_KEY_REGEX, "_");
}

/** Recursively normalize all object keys in data (trim + sanitize). Mutates in place. */
export function normalizeKeysRecursive(data: unknown): void {
  if (data === null || typeof data !== "object") return;
  if (Array.isArray(data)) {
    data.forEach(normalizeKeysRecursive);
    return;
  }
  const obj = data as Record<string, unknown>;
  const keys = Object.keys(obj);
  for (const k of keys) {
    const v = obj[k];
    normalizeKeysRecursive(v);
    const next = sanitizeKey(k);
    if (next !== k) {
      delete obj[k];
      obj[next] = v;
    }
  }
}

/** Coerce value to target type from schema. Returns new value or undefined if cannot coerce. */
export function coerceType(
  value: unknown,
  subSchema: JSONSchema | undefined,
  policy: PolicyProfile
): { value: unknown; ok: boolean } {
  if (subSchema === undefined) return { value, ok: false };
  const type = subSchema.type;
  const targetType = Array.isArray(type) ? (type as string[]).find((t) => t !== "null") ?? type[0] : type;
  if (typeof targetType !== "string") return { value, ok: false };

  switch (targetType) {
    case "string":
      if (value === null || value === undefined) return { value: "", ok: true };
      return { value: String(value), ok: true };
    case "integer":
    case "number": {
      if (typeof value === "number" && !Number.isNaN(value)) {
        return { value: targetType === "integer" ? Math.floor(value) : value, ok: true };
      }
      if (typeof value === "string") {
        const n = Number(value);
        if (Number.isNaN(n)) return { value, ok: false };
        return { value: targetType === "integer" ? Math.floor(n) : n, ok: true };
      }
      return { value, ok: false };
    }
    case "boolean": {
      if (typeof value === "boolean") return { value, ok: true };
      if (typeof value === "string") {
        const lower = value.toLowerCase();
        if (lower === "true") return { value: true, ok: true };
        if (lower === "false") return { value: false, ok: true };
      }
      if (typeof value === "number" && (value === 0 || value === 1)) {
        if (policy === "strict") return { value, ok: false };
        return { value: value === 1, ok: true };
      }
      return { value, ok: false };
    }
    default:
      return { value, ok: false };
  }
}

/** Parse date string to ISO-8601 or return undefined. */
export function parseToISO8601(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const s = value.trim();
  if (!s) return undefined;
  const num = Date.parse(s);
  if (Number.isNaN(num)) return undefined;
  return new Date(num).toISOString();
}

/** Normalize empty string to null when policy allows. */
export function emptyStringToNull(value: unknown, policy: PolicyProfile): boolean {
  if (policy === "strict") return false;
  return value === "";
}

/** Return true if schema type allows string (and optionally null). */
function schemaAllowsString(schema: JSONSchema | undefined): boolean {
  if (!schema || typeof schema !== "object") return false;
  const t = (schema as Record<string, unknown>).type;
  if (t === "string") return true;
  if (Array.isArray(t)) return (t as string[]).includes("string");
  return false;
}

/**
 * Proactively set "" to null for string-typed fields when policy is pragmatic/etl.
 * Mutates data and appends to repairPlan/changedPaths.
 */
export function normalizeEmptyStringsRecursive(
  data: unknown,
  schema: JSONSchema,
  basePointer: string,
  policy: PolicyProfile,
  repairPlan: RepairOp[],
  changedPaths: Set<string>
): void {
  if (policy === "strict") return;
  if (data === null || typeof data !== "object") return;
  const s = getSchemaAtPath(schema, basePointer);
  if (!s || typeof s !== "object") return;
  const sch = s as Record<string, unknown>;
  if (sch.properties && typeof sch.properties === "object") {
    const props = sch.properties as Record<string, unknown>;
    for (const key of Object.keys(props)) {
      const path = basePointer ? `${basePointer}/${key}` : `/${key}`;
      const val = getValue(data, path);
      const subSchema = props[key] as JSONSchema;
      if (schemaAllowsString(subSchema) && val === "") {
        setValue(data, path, null);
        repairPlan.push({
          op: "normalize_nulls",
          path,
          before: "",
          after: null,
          reason: "empty string normalized to null",
        });
        changedPaths.add(path);
      } else if (val !== null && typeof val === "object" && !Array.isArray(val)) {
        normalizeEmptyStringsRecursive(val, schema, path, policy, repairPlan, changedPaths);
      } else if (Array.isArray(val)) {
        const itemsSchema = subSchema && typeof subSchema === "object" && (subSchema as Record<string, unknown>).items;
        if (itemsSchema && typeof itemsSchema === "object") {
          val.forEach((item, i) => {
            normalizeEmptyStringsRecursive(
              item,
              schema,
              `${path}/${i}`,
              policy,
              repairPlan,
              changedPaths
            );
          });
        }
      }
    }
  }
}

export interface ApplyOpContext {
  data: unknown;
  schema: JSONSchema;
  policy: PolicyProfile;
  options: { unknownFieldPolicy?: "drop" | "preserve" | "extras"; extrasKey?: string };
  repairPlan: RepairOp[];
  changedPaths: Set<string>;
  removedPaths: Set<string>;
}

/** Apply a single repair op; returns true if data was modified. */
export function applyOp(
  error: ValidationError,
  ctx: ApplyOpContext
): boolean {
  const { data, schema, policy, options, repairPlan, changedPaths, removedPaths } = ctx;
  const op = error.suggestedFix;
  if (!op) return false;
  const pointer = error.path === "" || error.path === "/" ? "" : error.path;
  const pathDisplay = pointer === "" ? "/" : pointer;
  const value = getValue(data, pointer);

  switch (op) {
    case "normalize_keys":
      // Handled at start of repair loop as preprocessing
      return false;

    case "unknown_fields": {
      const parentPointer = pointer;
      const obj = getValue(data, parentPointer);
      if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return false;
      const allowed = new Set<string>();
      const subSchema = getSchemaAtPath(schema, parentPointer || "");
      if (subSchema && typeof subSchema === "object" && (subSchema as Record<string, unknown>).properties) {
        const props = (subSchema as Record<string, unknown>).properties as Record<string, unknown>;
        Object.keys(props).forEach((k) => allowed.add(k));
      }
      const unknownKeys = Object.keys(obj as Record<string, unknown>).filter((k) => !allowed.has(k));
      if (unknownKeys.length === 0) return false;
      const policyField = options.unknownFieldPolicy ?? "drop";
      const extrasKey = options.extrasKey ?? "_extras";
      const pathPrefix = parentPointer ? `${parentPointer}/` : "/";

      if (policyField === "extras") {
        let extrasObj = (obj as Record<string, unknown>)[extrasKey];
        if (typeof extrasObj !== "object" || extrasObj === null || Array.isArray(extrasObj)) {
          extrasObj = {};
        }
        const extras = extrasObj as Record<string, unknown>;
        for (const key of unknownKeys) {
          const before = (obj as Record<string, unknown>)[key];
          extras[key] = before;
          delete (obj as Record<string, unknown>)[key];
          repairPlan.push({
            op: "unknown_fields",
            path: `${pathPrefix}${key}`,
            before,
            after: `moved to ${extrasKey}`,
            reason: "additional property moved to extras",
            details: { key, extrasKey, policy: policyField },
          });
        }
        (obj as Record<string, unknown>)[extrasKey] = extras;
        changedPaths.add(pathPrefix.slice(0, -1) || "/");
        return true;
      }

      if (policyField === "drop") {
        for (const key of unknownKeys) {
          const before = (obj as Record<string, unknown>)[key];
          delete (obj as Record<string, unknown>)[key];
          removedPaths.add(`${pathPrefix}${key}`);
          repairPlan.push({
            op: "unknown_fields",
            path: `${pathPrefix}${key}`,
            before,
            reason: "additional property not allowed; dropped",
            details: { key, policy: policyField },
          });
        }
        return true;
      }
      return false;
    }

    case "coerce_type": {
      const subSchema = getSchemaAtPath(schema, pointer || "");
      const result = coerceType(value, subSchema, policy);
      if (!result.ok) return false;
      setValue(data, pointer, result.value);
      repairPlan.push({
        op: "coerce_type",
        path: pathDisplay,
        before: value,
        after: result.value,
        reason: `coerced to ${subSchema?.type ?? "target type"}`,
        details: { expectedType: subSchema?.type },
      });
      changedPaths.add(pathDisplay);
      return true;
    }

    case "normalize_date": {
      const iso = parseToISO8601(value);
      if (iso === undefined) {
        if (policy === "strict") return false;
        if (policy === "etl") {
          // Move to extras or leave as-is per spec "move to extras under etl"
          return false;
        }
        return false;
      }
      setValue(data, pointer, iso);
      repairPlan.push({
        op: "normalize_date",
        path: pathDisplay,
        before: value,
        after: iso,
        reason: "normalized to ISO-8601",
      });
      changedPaths.add(pathDisplay);
      return true;
    }

    case "normalize_nulls": {
      // required missing: do NOT synthesize in V1
      const missingProp = error.details?.missingProperty as string | undefined;
      if (missingProp !== undefined) return false;
      // empty string -> null for pragmatic/etl
      if (!emptyStringToNull(value, policy)) return false;
      setValue(data, pointer, null);
      repairPlan.push({
        op: "normalize_nulls",
        path: pathDisplay,
        before: value,
        after: null,
        reason: "empty string normalized to null",
      });
      changedPaths.add(pathDisplay);
      return true;
    }

    default:
      return false;
  }
}
