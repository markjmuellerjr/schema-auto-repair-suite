/**
 * Repair receipt (audit log) with stable hashes. SHA-256 of canonical JSON.
 * Canonical form: stable key ordering (sorted) so same data produces same string.
 */

import { createHash } from "crypto";
import type { ReceiptRequest, ReceiptResponse } from "../types.js";
import { setValue } from "../utils/pointer.js";

const REDACTED_PLACEHOLDER = "[REDACTED]";

/**
 * Create a deterministic repair receipt with hashBefore, hashAfter, receiptId.
 * receiptId = first 12 chars of hashBefore + first 12 chars of hashAfter.
 */
export function createReceipt(req: ReceiptRequest): ReceiptResponse {
  const { original, repaired, repairPlan, policy, options = {} } = req;
  const canonicalOriginal = canonicalize(original, options.hashSensitivePaths);
  const canonicalRepaired = canonicalize(repaired, options.hashSensitivePaths);
  const hashBefore = sha256(canonicalOriginal);
  const hashAfter = sha256(canonicalRepaired);
  const receiptId = `${hashBefore.slice(0, 12)}${hashAfter.slice(0, 12)}`;
  return {
    receiptId,
    policy,
    hashBefore,
    hashAfter,
    canonicalization: "stable-json",
    ops: repairPlan,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Produce a stable JSON string: object keys sorted, recursive.
 * Optional: redact values at sensitive paths before hashing (stub for later extension).
 */
function canonicalize(value: unknown, sensitivePaths?: string[]): string {
  let input = value;
  if (sensitivePaths && sensitivePaths.length > 0) {
    input = redactPaths(deepCopy(value), sensitivePaths);
  }
  return JSON.stringify(stableSortKeys(input));
}

function deepCopy<T>(x: T): T {
  if (x === null || typeof x !== "object") return x;
  if (Array.isArray(x)) return x.map(deepCopy) as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    out[k] = deepCopy(v);
  }
  return out as T;
}

/** Stub: replace values at given JSON Pointer paths with a fixed placeholder for deterministic hashing. */
function redactPaths(data: unknown, paths: string[]): unknown {
  for (const pointer of paths) {
    setValue(data, pointer === "" || pointer === "/" ? "" : pointer, REDACTED_PLACEHOLDER);
  }
  return data;
}

function stableSortKeys(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stableSortKeys);
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    out[k] = stableSortKeys(obj[k]);
  }
  return out;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
