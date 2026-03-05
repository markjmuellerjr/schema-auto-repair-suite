# @schema-auto-repair/mcp-server

MCP server that exposes the Schema Auto-Repair core as tools for agents (Cursor, Claude Desktop, etc.).

## Tools

| Tool | Description |
|------|-------------|
| `infer_schema` | Infer a JSON Schema from sample objects or from CSV (`format: "csv"`, `csv`, `csvOptions`). |
| `validate` | Validate data or CSV (`format: "csv"`) against a schema; paths for CSV are like `/rows/0/field`. |
| `repair` | Repair data or CSV; for CSV the result is `{ rows: [...] }`. |
| `repair_receipt` | Create an audit receipt (hashBefore, hashAfter, receiptId) for a repair run. |

Inputs and outputs match the core library contracts. CSV is parsed to string/null only; type coercion is applied by the repair engine per policy. Tool results include both `content` (JSON text) and `structuredContent` (parsed object).

## Run

```bash
pnpm run build
node dist/index.js
```

Or from the monorepo root after `pnpm run build`:

```bash
node packages/mcp-server/dist/index.js
```

The server uses **stdio** transport. Configure your MCP client to run the above command; see `examples/mcp-tool-calls.md` for argument shapes and `docs/run-mcp.md` for client setup.

## Test

```bash
pnpm test
```

Smoke tests verify that the four tool responses have the correct shapes (via core) and that the server process starts and stays alive until killed.
