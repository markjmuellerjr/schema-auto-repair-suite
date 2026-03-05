/**
 * Schema Auto-Repair Suite — Type contracts (Draft 2020-12, JSON Pointer paths).
 * All paths use RFC 6901 JSON Pointer format (/user/age, /items/0/id).
 */

// --- JSON Schema (Draft 2020-12 compatible) ---
// Minimal type for our API; full schema is passed through to Ajv.
export type JSONSchema = Record<string, unknown>;

// --- Common ---
export type InputFormat = "json" | "ndjson" | "csv";
export type PolicyProfile = "strict" | "pragmatic" | "etl";
export type Severity = "blocking" | "warning";

// --- Validation ---
export interface ValidationRequest {
  data: unknown;
  schema: JSONSchema;
}

export interface ValidationError {
  path: string;
  message: string;
  expected?: string;
  received?: string;
  severity: Severity;
  suggestedFix?: RepairOpType;
  /** Ajv params (e.g. additionalProperty, missingProperty) for repair. */
  details?: Record<string, unknown>;
}

export interface ValidationResponse {
  valid: boolean;
  errors: ValidationError[];
}

// --- Inference ---
export interface InferSchemaOptions {
  /** Max distinct values to consider for enum candidate (default 20) */
  enumThreshold?: number;
  /** Min frequency ratio for enum candidate (default 0.5) */
  enumMinFrequency?: number;
  /** Include null in union when seen (default true) */
  includeNullInUnion?: boolean;
}

export interface InferSchemaRequest {
  samples: unknown[];
  options?: InferSchemaOptions;
}

export interface FieldStats {
  path: string;
  types: Record<string, number>;
  nullRate: number;
  distinctCount?: number;
  enumCandidates?: string[];
  requiredProbability: number;
  confidence: number;
}

export interface InferSchemaResponse {
  schema: JSONSchema;
  fieldStats: FieldStats[];
  confidenceByPath: Record<string, number>;
  examples: unknown[];
  anomalies?: { path: string; reason: string }[];
}

// --- Repair ---
export type RepairOpType =
  | "coerce_type"
  | "normalize_date"
  | "normalize_nulls"
  | "unknown_fields"
  | "normalize_keys";

export interface RepairOp {
  op: RepairOpType;
  path: string;
  before?: unknown;
  after?: unknown;
  reason: string;
  details?: Record<string, unknown>;
}

export interface DiffSummary {
  changedPaths: string[];
  addedPaths: string[];
  removedPaths: string[];
}

export type UnknownFieldPolicy = "drop" | "preserve" | "extras";

export interface RepairOptions {
  maxSteps?: number;
  unknownFieldPolicy?: UnknownFieldPolicy;
  extrasKey?: string;
}

export interface RepairRequest {
  data: unknown;
  schema: JSONSchema;
  policy: PolicyProfile;
  options?: RepairOptions;
}

export interface RepairResponse {
  repaired: unknown;
  repairPlan: RepairOp[];
  diffSummary: DiffSummary;
  postValidation: ValidationResponse;
}

// --- Receipt ---
export interface ReceiptOptions {
  hashSensitivePaths?: string[];
}

export interface ReceiptRequest {
  original: unknown;
  repaired: unknown;
  repairPlan: RepairOp[];
  policy: PolicyProfile;
  options?: ReceiptOptions;
}

export interface ReceiptResponse {
  receiptId: string;
  policy: PolicyProfile;
  hashBefore: string;
  hashAfter: string;
  canonicalization: "stable-json";
  ops: RepairOp[];
  createdAt: string;
}

// --- CSV ingestion (V1.5) ---
/** Parsed values are string or null only; type coercion is done by repair, not parser. */
export type CsvRow = Record<string, string | null>;

export interface CsvParseOptions {
  delimiter?: "," | "\t" | ";" | string;
  quote?: '"' | string;
  escape?: '"' | "\\" | string;
  /** true = use first row as headers (default); or explicit header names. */
  headers?: true | string[];
  skipEmptyLines?: boolean;
  trim?: boolean;
  /** Tokens to treat as null (e.g. ["", "NULL", "null", "N/A"]). Not auto-applied in strict policy. */
  nullTokens?: string[];
  rowLimit?: number;
}

export interface CsvParseError {
  row: number;
  column?: string;
  message: string;
}

export interface CsvParseResponse {
  rows: CsvRow[];
  meta: { rowCount: number; headers: string[] };
  errors?: CsvParseError[];
}
