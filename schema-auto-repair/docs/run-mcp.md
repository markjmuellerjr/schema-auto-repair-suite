# Running the Schema Auto-Repair MCP Server

The MCP server runs over **stdio**: it reads JSON-RPC messages from stdin and writes responses to stdout. Use it with any MCP client that can spawn a process and communicate over stdio.

## Build

From the repo root:

```bash
pnpm install
pnpm run build
```

## Run locally

```bash
node packages/mcp-server/dist/index.js
```

The server logs to stderr (e.g. "Schema Auto-Repair MCP server running on stdio") and waits for client messages on stdin. Do not use this interactively; a client (Cursor, Claude Desktop, or a custom script) should spawn this process and send MCP protocol messages.

## Cursor configuration

Add the server to your Cursor MCP settings (e.g. in `.cursor/mcp.json` or Cursor Settings → MCP). Example:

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

Use the path to your cloned repo. After restarting Cursor, the tools `infer_schema`, `validate`, `repair`, and `repair_receipt` will be available to the AI.

## Claude Desktop / other clients

Configure the client to run:

- **Command:** `node`
- **Args:** `["/path/to/schema-auto-repair/packages/mcp-server/dist/index.js"]`

Ensure `pnpm run build` has been run so `dist/index.js` exists.

## Tool argument shapes

See [examples/mcp-tool-calls.md](../examples/mcp-tool-calls.md) for full request/response examples for each tool.
