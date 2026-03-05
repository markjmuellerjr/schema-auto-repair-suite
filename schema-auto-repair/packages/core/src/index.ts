/**
 * Schema Auto-Repair Suite — Core API.
 * Deterministic schema inference, validation, repair, and audit receipt.
 */

export { inferSchema } from "./infer/infer.js";
export { validate } from "./validate/validate.js";
export { repair } from "./repair/repair.js";
export { createReceipt } from "./receipt/receipt.js";
export {
  parseCsv,
  inferSchemaFromCsv,
  validateCsv,
  repairCsv,
  CSV_WRAPPED_ROOT,
} from "./ingest/csv.js";

export type {
  JSONSchema,
  InputFormat,
  PolicyProfile,
  Severity,
  ValidationRequest,
  ValidationError,
  ValidationResponse,
  InferSchemaOptions,
  InferSchemaRequest,
  FieldStats,
  InferSchemaResponse,
  RepairOpType,
  RepairOp,
  DiffSummary,
  UnknownFieldPolicy,
  RepairOptions,
  RepairRequest,
  RepairResponse,
  ReceiptOptions,
  ReceiptRequest,
  ReceiptResponse,
  CsvRow,
  CsvParseOptions,
  CsvParseError,
  CsvParseResponse,
} from "./types.js";
