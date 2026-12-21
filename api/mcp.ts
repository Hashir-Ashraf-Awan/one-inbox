import "reflect-metadata";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Database } from "./database";
import { Lookups, lookupTools, type ToolName } from "./lookups";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for the One Inbox MCP server.");
  const database = new Database();
  const lookups = new Lookups(database);
  const server = new McpServer({ name: "one-inbox", version: "1.0.0" });
  for (const [key, tool] of Object.entries(lookupTools)) {
    const name = key as ToolName;
    server.registerTool(name, {
      description: tool.description, inputSchema: tool.schema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async (args: unknown) => {
      const data = await lookups.call(name, args);
      return { content: [{ type: "text" as const, text: JSON.stringify(data ?? { found: false }) }] };
    });
  }
  const transport = new StdioServerTransport();
  server.server.onclose = () => { void database.onApplicationShutdown(); };
  await server.connect(transport);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "MCP startup failed.");
  process.exitCode = 1;
});
