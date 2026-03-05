/**
 * CSV ingestion for Schema Auto-Repair (V1.5).
 * Parses CSV to rows of string | null only; type coercion is done by repair, not here.
 */

import { parse } from "csv-parse/sync";
import type {
  CsvParseOptions,
  CsvParseResponse,
  CsvRow,
  CsvParseError,
  JSONSchema,
  InferSchemaOptions,
  InferSchemaResponse,
  ValidationResponse,
  RepairResponse,
  PolicyProfile,
  RepairOptions,
} from "../types.js";
import { inferSchema } from "../infer/infer.js";
import { validate } from "../validate/validate.js";
import { repair } from "../repair/repair.js";

const DEFAULT_DELIMITER = ",";
const DEFAULT_QUOTE = '"';

/**
 * Normalize header row: duplicate names → name__2, name__3; empty → column_1, column_2.
 * Deterministic and stable.
 */
function normalizeHeaders(rawHeaders: string[], trim: boolean): string[] {
  const trimmed = trim ? rawHeaders.map((h) => h.trim()) : rawHeaders;
  const seen = new Map<string, number>();
  return trimmed.map((h, i) => {
    const base = h === "" ? `column_${i + 1}` : h;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}__${count}`;
  });
}

/**
 * Apply nullTokens: if trimmed value is in list, treat as null. Optionally trim.
 */
function cellValue(
  raw: string,
  opts: { trim: boolean; nullTokens?: string[] }
): string | null {
  const value = opts.trim ? raw.trim() : raw;
  if (opts.nullTokens && opts.nullTokens.length > 0 && opts.nullTokens.includes(value)) {
    return null;
  }
  return value;
}

/**
 * Parse CSV input (string or bytes) into row objects. All values are string or null.
 * Edge cases: duplicate headers renamed (name__2, name__3); empty headers → column_1, column_2;
 * uneven columns → record error and pad missing with null.
 */
export function parseCsv(
  input: string | Buffer | Uint8Array,
  options: CsvParseOptions = {}
): CsvParseResponse {
  const delimiter = options.delimiter ?? DEFAULT_DELIMITER;
  const quote = options.quote ?? DEFAULT_QUOTE;
  const skipEmptyLines = options.skipEmptyLines !== false;
  const trim = options.trim !== false;
  const headersOption = options.headers;
  const nullTokens = options.nullTokens;
  const rowLimit = options.rowLimit;

  const buf =
    typeof input === "string"
      ? input
      : Buffer.isBuffer(input)
        ? input.toString("utf8")
        : new TextDecoder().decode(input);

  let rawRecords: string[][];
  try {
    rawRecords = parse(buf, {
      delimiter,
      quote: quote || undefined,
      escape: options.escape ?? (quote || undefined),
      skip_empty_lines: skipEmptyLines,
      relax_column_count: true,
      trim: false,
      bom: true,
    }) as string[][];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      rows: [],
      meta: { rowCount: 0, headers: [] },
      errors: [{ row: 0, message: `Parse failed: ${message}` }],
    };
  }

  if (rawRecords.length === 0) {
    return { rows: [], meta: { rowCount: 0, headers: [] } };
  }

  const useFirstRowAsHeaders = headersOption === true || headersOption === undefined;
  const headerRow: string[] =
    useFirstRowAsHeaders && rawRecords.length > 0
      ? rawRecords[0]
      : Array.isArray(headersOption)
        ? headersOption
        : [];
  const dataStartIndex = useFirstRowAsHeaders ? 1 : 0;

  const headers = normalizeHeaders(headerRow, trim);
  const headerCount = headers.length;
  const errors: CsvParseError[] = [];
  const dataRows = useFirstRowAsHeaders ? rawRecords.slice(1) : rawRecords;
  const limitedRows = rowLimit != null ? dataRows.slice(0, rowLimit) : dataRows;

  const rows: CsvRow[] = limitedRows.map((cells, idx) => {
    const rowIndex = dataStartIndex + idx + 1;
    if (cells.length < headerCount) {
      errors.push({
        row: rowIndex,
        message: `Row has ${cells.length} columns, expected ${headerCount}; missing cells padded with null`,
      });
    } else if (cells.length > headerCount) {
      errors.push({
        row: rowIndex,
        message: `Row has ${cells.length} columns, expected ${headerCount}; extra columns ignored`,
      });
    }
    const row: CsvRow = {};
    for (let c = 0; c < headerCount; c++) {
      const raw = cells[c] ?? "";
      const colName = headers[c];
      row[colName] = cellValue(raw, { trim, nullTokens });
    }
    return row;
  });

  return {
    rows,
    meta: { rowCount: rows.length, headers },
    errors: errors.length > 0 ? errors : undefined,
  };
}

/** Shape passed to infer/validate/repair: { rows: CsvRow[] }. Paths like /rows/0/age. */
export const CSV_WRAPPED_ROOT = "rows" as const;

function wrapRows(rows: CsvRow[]): { rows: CsvRow[] } {
  return { rows };
}

/** Wrap a row-level schema as { type: "object", properties: { rows: { type: "array", items } }, required: ["rows"] }. Uses draft-07 so default Ajv accepts it. */
function wrapSchema(rowSchema: JSONSchema): JSONSchema {
  const items = { ...rowSchema };
  delete (items as Record<string, unknown>).$schema;
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    properties: {
      [CSV_WRAPPED_ROOT]: {
        type: "array",
        items,
      },
    },
    required: [CSV_WRAPPED_ROOT],
  };
}

/**
 * Parse CSV and infer a JSON Schema from the rows. Returns a wrapped schema for { rows: [...] }.
 */
export function inferSchemaFromCsv(
  input: string | Buffer | Uint8Array,
  csvOptions?: CsvParseOptions,
  inferOptions?: InferSchemaOptions
): InferSchemaResponse {
  const parsed = parseCsv(input, csvOptions);
  if (parsed.rows.length === 0) {
    const emptySchema: JSONSchema = {
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      properties: { [CSV_WRAPPED_ROOT]: { type: "array", items: {} } },
      required: [CSV_WRAPPED_ROOT],
    };
    return {
      schema: emptySchema,
      fieldStats: [],
      confidenceByPath: {},
      examples: [],
    };
  }
  const result = inferSchema({ samples: parsed.rows, options: inferOptions });
  return {
    ...result,
    schema: wrapSchema(result.schema),
  };
}

/**
 * Parse CSV, wrap as { rows }, and validate against the given schema (must describe { rows: array }).
 */
export function validateCsv(
  input: string | Buffer | Uint8Array,
  schema: JSONSchema,
  csvOptions?: CsvParseOptions
): ValidationResponse {
  const parsed = parseCsv(input, csvOptions);
  const data = wrapRows(parsed.rows);
  return validate({ data, schema });
}

/**
 * Parse CSV, wrap as { rows }, repair with the given schema and policy, return repaired { rows }.
 */
export function repairCsv(
  input: string | Buffer | Uint8Array,
  schema: JSONSchema,
  policy: PolicyProfile,
  csvOptions?: CsvParseOptions,
  repairOptions?: RepairOptions
): RepairResponse {
  const parsed = parseCsv(input, csvOptions);
  const data = wrapRows(parsed.rows);
  return repair({ data, schema, policy, options: repairOptions });
}
