/**
 * Validation using Ajv (Draft 2020-12). Converts Ajv errors to ValidationError[].
 */

import AjvLib, { type ErrorObject } from "ajv";
import addFormatsLib from "ajv-formats";
import type {
  ValidationRequest,
  ValidationResponse,
  ValidationError,
  RepairOpType,
} from "../types.js";

/** Compiled validate function with errors populated after call. */
interface CompiledValidate {
  (data: unknown): boolean;
  errors?: ErrorObject[] | null;
}
/** Minimal type for Ajv instance (compile returns a function with .errors). */
interface AjvLike {
  compile(schema: unknown): CompiledValidate;
}

// ESM/NodeNext: default export may be under .default; use runtime + type assertion
function getAjvConstructor(): new (opts?: object) => AjvLike {
  const Ctor = typeof AjvLib === "function" ? AjvLib : (AjvLib as unknown as { default: typeof AjvLib }).default;
  return Ctor as unknown as new (opts?: object) => AjvLike;
}
function getAddFormats(): (ajv: AjvLike) => AjvLike {
  const fn = typeof addFormatsLib === "function" ? addFormatsLib : (addFormatsLib as unknown as { default: typeof addFormatsLib }).default;
  return fn as unknown as (ajv: AjvLike) => AjvLike;
}

const AJV_OPTIONS = {
  strict: true,
  allErrors: true,
  validateFormats: true,
} as const;

/** Map Ajv keyword to suggested repair op where applicable */
function suggestedFixFromKeyword(
  keyword: string,
  params: Record<string, unknown>
): RepairOpType | undefined {
  switch (keyword) {
    case "type":
      return "coerce_type";
    case "format":
      if (params.format === "date-time" || params.format === "date") {
        return "normalize_date";
      }
      return undefined;
    case "required":
      return "normalize_nulls";
    case "additionalProperties":
      return "unknown_fields";
    default:
      return undefined;
  }
}

/** Convert Ajv instancePath to JSON Pointer (e.g. /user/age). Ajv uses "" for root, "/prop" for props. */
function instancePathToPointer(instancePath: string): string {
  if (instancePath === "") return "";
  return instancePath.startsWith("/") ? instancePath : `/${instancePath}`;
}

/** Derive "expected" description from Ajv error */
function expectedFromError(err: ErrorObject): string | undefined {
  const { keyword, params } = err;
  switch (keyword) {
    case "type":
      return Array.isArray(params.type) ? params.type.join(" | ") : String(params.type);
    case "format":
      return `format: ${params.format}`;
    case "required":
      return `required: ${params.missingProperty}`;
    case "additionalProperties":
      return "no additional properties";
    case "enum":
      return `one of: ${(params.allowedValues as unknown[]).join(", ")}`;
    default:
      return undefined;
  }
}

/** Derive "received" from schema/keyword context (we don't have runtime value in error; Ajv gives instancePath) */
function receivedFromError(err: ErrorObject): string | undefined {
  const { keyword } = err;
  if (keyword === "type" && "params" in err && err.params && typeof err.params === "object") {
    const p = err.params as { type?: string };
    return p.type ? `(expected ${p.type})` : undefined;
  }
  return undefined;
}

/** Normalize Ajv errors into ValidationError[] */
function normalizeErrors(ajvErrors: ErrorObject[] | null | undefined): ValidationError[] {
  if (!ajvErrors || ajvErrors.length === 0) return [];

  return ajvErrors.map((err) => {
    const path = instancePathToPointer(err.instancePath);
    const params = (err.params || {}) as Record<string, unknown>;
    const suggestedFix = suggestedFixFromKeyword(err.keyword, params);
    return {
      path,
      message: err.message ?? "Validation failed",
      expected: expectedFromError(err),
      received: receivedFromError(err),
      severity: "blocking" as const,
      suggestedFix,
      details: params as Record<string, unknown>,
    };
  });
}

let ajvInstance: AjvLike | null = null;

function createAjv(): AjvLike {
  const Ajv = getAjvConstructor();
  const addFormats = getAddFormats();
  const ajv = new Ajv(AJV_OPTIONS);
  addFormats(ajv);
  return ajv;
}

function getAjv(): AjvLike {
  if (!ajvInstance) ajvInstance = createAjv();
  return ajvInstance;
}

/**
 * Validate data against a JSON Schema (Draft 2020-12).
 * Returns valid flag and normalized errors with JSON Pointer paths.
 */
export function validate(req: ValidationRequest): ValidationResponse {
  const { data, schema } = req;
  const ajv = getAjv();

  try {
    const validateFn = ajv.compile(schema);
    const valid = validateFn(data);
    const errors = valid ? [] : normalizeErrors(validateFn.errors ?? undefined);
    return { valid, errors };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      valid: false,
      errors: [
        {
          path: "",
          message: `Schema compilation failed: ${message}`,
          severity: "blocking",
        },
      ],
    };
  }
}
