/**
 * Deterministic repair engine. No LLM. Applies ops in fixed order until valid or maxSteps.
 */

import type {
  RepairRequest,
  RepairResponse,
  RepairOp,
  DiffSummary,
} from "../types.js";
import { validate } from "../validate/validate.js";
import { normalizeKeysRecursive, normalizeEmptyStringsRecursive, applyOp as applyOpFn } from "./ops.js";

const OP_ORDER: Array<"normalize_keys" | "unknown_fields" | "coerce_type" | "normalize_date" | "normalize_nulls"> = [
  "normalize_keys",
  "unknown_fields",
  "coerce_type",
  "normalize_date",
  "normalize_nulls",
];

/**
 * Repair data against schema using the given policy. Deterministic; no LLM.
 */
export function repair(req: RepairRequest): RepairResponse {
  const { data, schema, policy, options = {} } = req;
  const maxSteps = options.maxSteps ?? 10;
  const repairPlan: RepairOp[] = [];
  const changedPaths = new Set<string>();
  const addedPaths = new Set<string>();
  const removedPaths = new Set<string>();

  let current = deepCopy(data);

  // Preprocessing: normalize keys once at the start
  normalizeKeysRecursive(current);
  // Proactively normalize "" to null for string fields when policy allows
  normalizeEmptyStringsRecursive(current, schema, "", policy, repairPlan, changedPaths);

  let steps = 0;
  while (steps < maxSteps) {
    const result = validate({ data: current, schema });
    if (result.valid) {
      const diffSummary: DiffSummary = {
        changedPaths: Array.from(changedPaths),
        addedPaths: Array.from(addedPaths),
        removedPaths: Array.from(removedPaths),
      };
      return {
        repaired: current,
        repairPlan,
        diffSummary,
        postValidation: result,
      };
    }

    const errorsWithFix = result.errors.filter((e) => e.suggestedFix);
    const sorted = [...errorsWithFix].sort(
      (a, b) => OP_ORDER.indexOf(a.suggestedFix!) - OP_ORDER.indexOf(b.suggestedFix!)
    );

    const ctx = {
      data: current,
      schema,
      policy,
      options,
      repairPlan,
      changedPaths,
      removedPaths,
    };

    let changed = false;
    for (const error of sorted) {
      const applied = applyOpFn(error, ctx);
      if (applied) changed = true;
    }

    if (!changed) break;
    steps += 1;
  }

  const finalValidation = validate({ data: current, schema });
  const diffSummary: DiffSummary = {
    changedPaths: Array.from(changedPaths),
    addedPaths: Array.from(addedPaths),
    removedPaths: Array.from(removedPaths),
  };
  return {
    repaired: current,
    repairPlan,
    diffSummary,
    postValidation: finalValidation,
  };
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
