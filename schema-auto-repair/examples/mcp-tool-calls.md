# MCP Tool Call Examples

The Schema Auto-Repair MCP server exposes four tools. Use these with any MCP client (e.g. Cursor, Claude Desktop) that connects to the server via stdio.

## Running the server

From the repo root:

```bash
pnpm run build
node packages/mcp-server/dist/index.js
```

Or add the server to your MCP client config (e.g. Cursor) with command:

```bash
node /path/to/schema-auto-repair/packages/mcp-server/dist/index.js
```

## Tool: `infer_schema`

Infers a JSON Schema from an array of sample objects.

**Arguments:**

```json
{
  "samples": [
    { "id": 1, "label": "a" },
    { "id": 2, "label": "b" }
  ],
  "options": {
    "enumThreshold": 20,
    "includeNullInUnion": true
  }
}
```

**Response shape:** `{ schema, fieldStats, confidenceByPath, examples, anomalies? }`

---

## Tool: `validate`

Validates data against a JSON Schema. Returns `valid` and `errors` (with JSON Pointer paths and `suggestedFix`).

**Arguments:**

```json
{
  "data": { "name": "Alice", "age": 30 },
  "schema": {
    "type": "object",
    "properties": { "name": { "type": "string" }, "age": { "type": "integer" } },
    "required": ["name", "age"]
  }
}
```

**Response shape:** `{ valid: boolean, errors: Array<{ path, message, suggestedFix?, ... }> }`

---

## Tool: `repair`

Deterministically repairs data (coerce types, normalize dates/null, drop or move unknown fields).

**Arguments:**

```json
{
  "data": { "name": 123, "age": "30", "active": "true" },
  "schema": { "type": "object", "properties": { "name": { "type": "string" }, "age": { "type": "integer" }, "active": { "type": "boolean" } }, "required": ["name", "age"] },
  "policy": "pragmatic",
  "options": { "unknownFieldPolicy": "drop" }
}
```

**Response shape:** `{ repaired, repairPlan, diffSummary, postValidation }`

---

## Tool: `repair_receipt`

Creates an audit receipt (hashBefore, hashAfter, receiptId) for a repair run.

**Arguments:**

```json
{
  "original": { "name": 123, "age": "30" },
  "repaired": { "name": "123", "age": 30 },
  "repairPlan": [
    { "op": "coerce_type", "path": "/name", "before": 123, "after": "123", "reason": "coerced to string" },
    { "op": "coerce_type", "path": "/age", "before": "30", "after": 30, "reason": "coerced to integer" }
  ],
  "policy": "pragmatic",
  "options": { "hashSensitivePaths": [] }
}
```

**Response shape:** `{ receiptId, policy, hashBefore, hashAfter, canonicalization, ops, createdAt }`
