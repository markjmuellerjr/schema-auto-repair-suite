# Schema Auto-Repair Suite

Deterministic reliability layer for agent workflows: infer JSON Schema from samples, validate data, repair invalid payloads, and produce audit receipts. All behavior is rule-based (no LLM).

This repo includes an **MCP (Model Context Protocol) server** so AI assistants (Cursor, Claude Desktop, etc.) can use these capabilities as tools.

---

## What is the MCP server?

The MCP server exposes the Schema Auto-Repair core as **four tools** over the [Model Context Protocol](https://modelcontextprotocol.io/). Your MCP client (e.g. Cursor or Claude Desktop) spawns the server process and talks to it over **stdio**: the server reads JSON-RPC from stdin and writes responses to stdout. Once configured, the AI can call `infer_schema`, `validate`, `repair`, and `repair_receipt` directly.

| Tool | Description |
|------|-------------|
| **`infer_schema`** | Infer a JSON Schema from an array of sample objects, or from CSV (`format: "csv"`, `csv`, `csvOptions`). |
| **`validate`** | Validate data against a JSON Schema; or CSV with `format: "csv"`, `csv`, and optional `csvOptions`. Paths for CSV are like `/rows/0/field`. |
| **`repair`** | Deterministically repair data (or CSV via `format: "csv"`); result for CSV is `{ rows: [...] }`. |
| **`repair_receipt`** | Create an audit receipt (hashBefore, hashAfter, receiptId) for a repair run. |

Tool results include both `content` (JSON text) and `structuredContent` (parsed object) for client use.

---

## Prerequisites

- **Node.js** ≥ 20  
- **pnpm** (recommended) or npm  
- A built `dist` (see [Build](#build) below)

---

## Installation and build

1. **Clone the repo** (if you haven’t already) and go to the `schema-auto-repair` directory:

   ```bash
   cd /path/to/schema-auto-repair
   ```

2. **Install dependencies:**

   ```bash
   pnpm install
   ```

3. **Build all packages** (core + MCP server):

   ```bash
   pnpm run build
   ```

   This compiles TypeScript and produces `packages/mcp-server/dist/index.js`, which is the MCP server entrypoint.

---

## Running the MCP server

### Option 1: Run locally (stdio only)

The server is intended to be driven by an MCP client, not interactively. To run it manually (e.g. for debugging):

```bash
node packages/mcp-server/dist/index.js
```

It logs to stderr (e.g. “Schema Auto-Repair MCP server running on stdio”) and waits for JSON-RPC messages on stdin. Stop with Ctrl+C.

### Option 2: Cursor

1. Add the server to Cursor’s MCP config (e.g. **Cursor Settings → MCP** or `.cursor/mcp.json`):

   ```json
   {
     "mcpServers": {
       "schema-auto-repair": {
         "command": "node",
         "args": ["/absolute/path/to/schema-auto-repair/packages/mcp-server/dist/index.js"]
       }
     }
   }
   ```

   Replace `/absolute/path/to/schema-auto-repair` with your actual path (e.g. `/Users/me/repos/schema-auto-repair` or `C:\repos\schema-auto-repair`).

2. Restart Cursor so it picks up the config.

3. The tools `infer_schema`, `validate`, `repair`, and `repair_receipt` will be available to the AI in the chat.

### Option 3: Claude Desktop (or other MCP clients)

Configure the client to run:

- **Command:** `node`  
- **Args:** `["/path/to/schema-auto-repair/packages/mcp-server/dist/index.js"]`

Again, use the full path to your cloned repo and ensure `pnpm run build` has been run so `dist/index.js` exists.

---

## Tools in detail

### `infer_schema`

Infers a JSON Schema from an array of sample objects, or from CSV.

**Arguments:**

| Name | Type | Description |
|------|------|-------------|
| `format` | `"json"` \| `"csv"` (optional) | Input format; default `json`. |
| `samples` | `array` (optional) | Array of sample objects (when format is json). |
| `csv` | `string` (optional) | CSV string (when format is csv). |
| `csvOptions` | `object` (optional) | When format is csv: `delimiter`, `quote`, `escape`, `headers`, `skipEmptyLines`, `trim`, `nullTokens`, `rowLimit`. |
| `options` | `object` (optional) | `enumThreshold`, `enumMinFrequency`, `includeNullInUnion`. |

For CSV, the inferred schema describes `{ rows: array of row objects }`; paths are like `/rows/0/age`.

**Example:**

```json
{
  "samples": [
    { "id": 1, "label": "a" },
    { "id": 2, "label": "b" }
  ],
  "options": { "enumThreshold": 20, "includeNullInUnion": true }
}
```

**Response:** `{ schema, fieldStats, confidenceByPath, examples, anomalies? }`

---

### `validate`

Validates data against a JSON Schema. Returns a `valid` flag and an `errors` array with JSON Pointer paths and optional `suggestedFix`. CSV is supported via `format: "csv"`.

**Arguments:**

| Name | Type | Description |
|------|------|-------------|
| `format` | `"json"` \| `"csv"` (optional) | Input format; default `json`. |
| `data` | any (optional) | Data to validate (when format is json). |
| `csv` | `string` (optional) | CSV string (when format is csv). |
| `csvOptions` | `object` (optional) | CSV parse options when format is csv. |
| `schema` | object | JSON Schema (Draft-07 or 2020-12). For CSV use a schema with top-level `rows` array. |

**Response:** `{ valid: boolean, errors: Array<{ path, message, suggestedFix?, ... }> }`

---

### `repair`

Deterministically repairs data so it satisfies the schema: coerces types, normalizes dates and nulls, and applies the chosen policy for unknown fields. CSV is supported via `format: "csv"`; result is `{ rows: [...] }`.

**Arguments:**

| Name | Type | Description |
|------|------|-------------|
| `format` | `"json"` \| `"csv"` (optional) | Input format; default `json`. |
| `data` | any (optional) | Data to repair (when format is json). |
| `csv` | `string` (optional) | CSV string (when format is csv). |
| `csvOptions` | `object` (optional) | CSV parse options when format is csv. |
| `schema` | object | JSON Schema (for CSV use schema with top-level `rows` array). |
| `policy` | `"strict"` \| `"pragmatic"` \| `"etl"` | Repair policy (see [Repair policies](#repair-policies)). |
| `options` | object (optional) | `maxSteps`, `unknownFieldPolicy` (`"drop"` \| `"preserve"` \| `"extras"`), `extrasKey`. |

**Example:**

```json
{
  "data": { "name": 123, "age": "30", "active": "true" },
  "schema": {
    "type": "object",
    "properties": {
      "name": { "type": "string" },
      "age": { "type": "integer" },
      "active": { "type": "boolean" }
    },
    "required": ["name", "age"]
  },
  "policy": "pragmatic",
  "options": { "unknownFieldPolicy": "drop" }
}
```

**Response:** `{ repaired, repairPlan, diffSummary, postValidation }`

---

### `repair_receipt`

Creates an audit receipt for a repair run: hashes of original and repaired data, receipt ID, and metadata.

**Arguments:**

| Name | Type | Description |
|------|------|-------------|
| `original` | any | Original data before repair. |
| `repaired` | any | Repaired data. |
| `repairPlan` | array | List of repair ops (e.g. from `repair` tool). |
| `policy` | `"strict"` \| `"pragmatic"` \| `"etl"` | Policy used for the repair. |
| `options` | object (optional) | e.g. `hashSensitivePaths`. |

**Response:** `{ receiptId, policy, hashBefore, hashAfter, canonicalization, ops, createdAt }`

More examples and full request/response shapes: [examples/mcp-tool-calls.md](examples/mcp-tool-calls.md).

**CSV:** When using `format: "csv"` with `csv` (and optional `csvOptions`), the CSV is parsed to row objects with **string or null values only**. Type coercion (e.g. `"30"` → 30, `"true"` → true) is done by the repair engine according to the chosen policy, not by the parser. This keeps behavior consistent with [Repair policies](#repair-policies).

---

## Repair policies

Repair behavior is controlled by a **policy** (`strict`, `pragmatic`, or `etl`):

- **strict** — Only unambiguous, safe repairs (e.g. string↔number, `"true"`/`"false"`→boolean). No 0/1→boolean, no empty string→null.
- **pragmatic** — Like strict, plus 0/1→boolean and empty string→null for string/null fields. Good for API/UI input.
- **etl** — Same as pragmatic; use with `unknownFieldPolicy: "extras"` to collect unknown keys (e.g. in `_extras`).

Full comparison and options: [docs/policies.md](docs/policies.md).

---

## Project layout

```
schema-auto-repair/
├── packages/
│   ├── core/          # infer, validate, repair, receipt logic
│   └── mcp-server/    # MCP server (tools + stdio transport)
├── docs/
│   ├── run-mcp.md     # Short run/setup reference
│   └── policies.md    # Repair policy details
├── examples/
│   ├── mcp-tool-calls.md  # Tool request/response examples
│   └── ...
└── README.md          # This file
```

---

## Tests

From the repo root:

```bash
pnpm test
```

The MCP server has smoke tests that check the four tools’ response shapes and that the server process starts and stays alive.

---

## References

- [docs/run-mcp.md](docs/run-mcp.md) — Quick run and client setup.
- [examples/mcp-tool-calls.md](examples/mcp-tool-calls.md) — Tool argument and response examples.
- [docs/policies.md](docs/policies.md) — Repair policy profiles and options.
- [packages/mcp-server/README.md](packages/mcp-server/README.md) — Package-level overview and scripts.
