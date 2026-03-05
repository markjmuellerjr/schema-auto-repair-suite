# @schema-auto-repair/core

Core library for the **Schema Auto-Repair Suite**: infer schema, validate, repair, and audit data deterministically (no LLM). Uses JSON Schema (Draft-07 by default) and Ajv. All paths use JSON Pointer (RFC 6901).

## Install

```bash
pnpm add @schema-auto-repair/core
```

## API

| Export | Description |
|--------|-------------|
| `inferSchema` | Infer a JSON Schema from an array of sample objects. |
| `validate` | Validate data against a schema; returns `{ valid, errors }` with JSON Pointer paths and suggested repair ops. |
| `repair` | Deterministically repair data (coerce types, normalize dates/null, drop or move unknown fields, etc.). |
| `createReceipt` | Produce an audit receipt with stable hashes (`hashBefore`, `hashAfter`, `receiptId`). |
| `parseCsv` | Parse CSV (string or bytes) into `{ rows, meta, errors? }`; all cell values are string or null (no type inference at parse time). |
| `inferSchemaFromCsv` | Parse CSV and infer a schema for `{ rows: [...] }` (wrapped shape). |
| `validateCsv` | Parse CSV, wrap as `{ rows }`, validate against schema. |
| `repairCsv` | Parse CSV, wrap as `{ rows }`, repair with schema and policy; returns repaired `{ rows }`. |

All request/response types are exported (e.g. `ValidationRequest`, `ValidationResponse`, `RepairRequest`, `InferSchemaResponse`, `ReceiptResponse`, `CsvParseOptions`, `CsvParseResponse`, and the rest in `types`).

## Usage

### Validate

```ts
import { validate } from "@schema-auto-repair/core";

const schema = {
  type: "object",
  properties: { name: { type: "string" }, age: { type: "integer" } },
  required: ["name", "age"],
};

const result = validate({ data: { name: "Alice", age: 30 }, schema });
// { valid: true, errors: [] }

const invalid = validate({ data: { name: 123, age: "30" }, schema });
// { valid: false, errors: [{ path: "/name", suggestedFix: "coerce_type", ... }, ...] }
```

### Repair

```ts
import { repair } from "@schema-auto-repair/core";

const repaired = repair({
  data: { name: 123, age: "30" },
  schema,
  policy: "pragmatic",
  options: { unknownFieldPolicy: "drop" },
});
// repaired.repaired: { name: "123", age: 30 }
// repaired.repairPlan: list of ops applied
// repaired.postValidation.valid: true
```

### Infer schema

```ts
import { inferSchema } from "@schema-auto-repair/core";

const samples = [
  { id: 1, label: "a" },
  { id: 2, label: "b" },
];
const out = inferSchema({ samples });
// out.schema: Draft-style JSON Schema
// out.fieldStats: per-path stats and confidence
```

### Receipt (audit log)

```ts
import { createReceipt } from "@schema-auto-repair/core";

const receipt = createReceipt({
  original: input,
  repaired: repaired.repaired,
  repairPlan: repaired.repairPlan,
  policy: "pragmatic",
  options: { hashSensitivePaths: ["/ssn"] },
});
// receipt.receiptId, receipt.hashBefore, receipt.hashAfter, receipt.createdAt
```

## Types

Import types from the package:

```ts
import type {
  ValidationRequest,
  ValidationResponse,
  ValidationError,
  RepairRequest,
  RepairResponse,
  RepairOp,
  RepairOpType,
  InferSchemaRequest,
  InferSchemaResponse,
  ReceiptRequest,
  ReceiptResponse,
  PolicyProfile,
  JSONSchema,
} from "@schema-auto-repair/core";
```

See `src/types.ts` for the full set. Paths are JSON Pointers (e.g. `/user/age`, `/items/0/id`).

## CSV ingestion (V1.5)

CSV is parsed to **strings (or null) only**; type coercion is done by the repair engine, not the parser. This keeps behavior consistent with your repair policies (strict / pragmatic / etl).

- **`parseCsv(input, options?)`** — Parses CSV into `{ rows: Record<string, string \| null>[], meta: { rowCount, headers }, errors? }`. Options: `delimiter`, `quote`, `escape`, `headers`, `skipEmptyLines`, `trim`, `nullTokens`, `rowLimit`. Duplicate headers become `name__2`, `name__3`; empty header cells become `column_1`, `column_2`.
- **Data shape** — For validate/repair, CSV is wrapped as `{ rows: [...] }`. JSON Pointer paths are like `/rows/0/email`, `/rows/12/age`.
- **`inferSchemaFromCsv`** — Infers a schema for the row objects, then wraps it as `{ type: "object", properties: { rows: { type: "array", items: rowSchema } }, required: ["rows"] }`.
- **`validateCsv`** / **`repairCsv`** — Parse, wrap, then call the existing validate/repair pipeline.

Example:

```ts
import { parseCsv, inferSchemaFromCsv, repairCsv } from "@schema-auto-repair/core";

const csv = "name,age,active\nAlice,30,true\nBob,25,false";
const parsed = parseCsv(csv);
// parsed.rows[0] === { name: "Alice", age: "30", active: "true" } (all strings)

const inferred = inferSchemaFromCsv(csv);
// inferred.schema describes { rows: array of { name, age, active } }

const repaired = repairCsv(csv, inferred.schema, "pragmatic");
// repaired.repaired.rows[0].age === 30 (number), .active === true (boolean)
```

## Policy profiles

- **`strict`** — No guessing; reject or leave invalid when repair is not safe.
- **`pragmatic`** — Coerce types, normalize dates and empty strings to null where reasonable.
- **`etl`** — Like pragmatic; move unknown fields to `_extras` when using `unknownFieldPolicy: "extras"`.
