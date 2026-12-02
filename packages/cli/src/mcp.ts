// `advis0r mcp`: a stdio MCP server whose tools are the CLI subcommands.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { Advis0rClient } from "./api.js";
import { withDisclaimer } from "./format.js";
import { TOOLS, type ToolDef } from "./tools.js";
import { VERSION } from "./version.js";

export function createMcpServer(client: Advis0rClient): McpServer {
  const server = new McpServer(
    { name: "advis0r", version: VERSION },
    {
      instructions:
        "advis0r.com stock and crypto research. Start with lookup_ticker for a company name, get_stock_report for one ticker, list_reports for what is already covered. Every result is a research aid, not financial advice.",
    },
  );
  for (const t of TOOLS as readonly ToolDef[]) {
    server.registerTool(
      t.name,
      { description: t.description, inputSchema: t.input, annotations: { readOnlyHint: true, openWorldHint: true } },
      async (args: Record<string, unknown>) => {
        try {
          const data = await t.run(client, args as never);
          return { content: [{ type: "text" as const, text: JSON.stringify(withDisclaimer(data), null, 2) }] };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return { isError: true, content: [{ type: "text" as const, text: `${t.name} failed: ${message}` }] };
        }
      },
    );
  }
  return server;
}

export async function runStdioServer(client: Advis0rClient): Promise<void> {
  const server = createMcpServer(client);
  await server.connect(new StdioServerTransport());
}
