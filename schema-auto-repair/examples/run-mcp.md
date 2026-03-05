# How to run the MCP server locally

Run the Schema Auto-Repair MCP server so tools (`infer_schema`, `validate`, `repair`, `repair_receipt`) are available to your MCP client (e.g. Cursor, Claude Desktop).

## 1. Build

From the **repo root**:

```bash
pnpm install
pnpm run build
```

## 2. Run the server

```bash
node packages/mcp-server/dist/index.js
```

You should see on stderr:

```
Schema Auto-Repair MCP server running on stdio
```

The process then waits for JSON-RPC on **stdin**. It is not meant to be run in an interactive terminal; a client must spawn it and talk over stdio.

## 3. Point your MCP client at it

Use the **absolute path** to the built entrypoint so the client can spawn it.

**Example (Unix):**

- Command: `node`
- Args: `["/path/to/schema-auto-repair/packages/mcp-server/dist/index.js"]`

**Cursor:** In MCP settings (e.g. `.cursor/mcp.json` or Cursor Settings → MCP):

```json
{
  "mcpServers": {
    "schema-auto-repair": {
      "command": "node",
      "args": ["/path/to/schema-auto-repair/packages/mcp-server/dist/index.js"]
    }
  }
}
```

Replace `/path/to/schema-auto-repair` with your actual repo path. Restart Cursor; the four tools will show up for the AI.

**Claude Desktop / other clients:** Set the MCP server command to `node` and the single argument to the absolute path of `packages/mcp-server/dist/index.js`.

## 4. Try the examples

- **Schema:** `examples/schema.json`
- **Broken payload (for repair):** `examples/repair-broken-payload.json`
- **Tool argument shapes:** [examples/mcp-tool-calls.md](mcp-tool-calls.md)

Full run and client setup details: [docs/run-mcp.md](../docs/run-mcp.md).
