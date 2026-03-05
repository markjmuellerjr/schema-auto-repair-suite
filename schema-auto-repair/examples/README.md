# Examples

- **[schema.json](schema.json)** — Sample JSON Schema (object with `name`, `age`, `active`). Use with `validate` and `repair`.
- **[repair-broken-payload.json](repair-broken-payload.json)** — Payload with wrong types (`name`: number, `age`: string, `active`: string). Use with `repair` and `examples/schema.json` to see coercion.
- **[run-mcp.md](run-mcp.md)** — How to run the MCP server locally and connect a client.
- **[mcp-tool-calls.md](mcp-tool-calls.md)** — Tool argument and response shapes for `infer_schema`, `validate`, `repair`, `repair_receipt`.
