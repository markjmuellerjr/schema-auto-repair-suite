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

All request/response types are exported (e.g. `ValidationRequest`, `ValidationResponse`, `RepairRequest`, `InferSchemaResponse`, `ReceiptResponse`, and the rest in `types`).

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

## Policy profiles

- **`strict`** — No guessing; reject or leave invalid when repair is not safe.
- **`pragmatic`** — Coerce types, normalize dates and empty strings to null where reasonable.
- **`etl`** — Like pragmatic; move unknown fields to `_extras` when using `unknownFieldPolicy: "extras"`.
