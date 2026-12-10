import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { createMcpTools, mcpRecordBucket, mcpToolSchemas } from "../src/lib/mcpTools.js";

interface Context {
  request: Request;
  env: { ASSETS: { fetch(input: URL): Promise<Response> } };
}

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "MCP-Protocol-Version",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const toolDescriptions = {
  get_record: "Look up one published record by ID. Returns null if the ID is absent.",
  latest_records: "Get the latest AI News records, newest first. Leaves out pre-release and per-package builds unless type is builds. Defaults to 10 records.",
  list_publishers: "List active publishers and cached source coverage. Live source health is unknown.",
  major_updates: "Get updates selected by the published Major Updates rules, newest first. Defaults to 10 records.",
  search_records: "Search publisher titles and excerpts, newest first. Defaults to 10 records.",
};

const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const cachedTools = new Map<string, ReturnType<typeof createMcpTools>>();

async function loadTools({ env, request }: Context, path: string) {
  const cached = cachedTools.get(path);
  if (cached) return cached;
  const response = await env.ASSETS.fetch(new URL(path, request.url));
  if (!response.ok) throw new Error("The published AI News index is unavailable.");
  const data: Parameters<typeof createMcpTools>[0] = await response.json();
  // Cache the parsed data, never another request's I/O.
  const tools = cachedTools.get(path) ?? createMcpTools(data);
  cachedTools.set(path, tools);
  return tools;
}

function result<T extends object>(structuredContent: T) {
  return { structuredContent, content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }] };
}

function isAllowedOrigin(request: Request) {
  const host = new URL(request.url).hostname;
  const local = loopbackHosts.has(host);
  if (!local && host !== "ai-news.helloworldfirm.com" && host !== "ai-news-df6.pages.dev"
    && !host.endsWith(".ai-news-df6.pages.dev")) return false;

  const origin = request.headers.get("Origin");
  if (origin === null) return true;
  try {
    const url = new URL(origin);
    return url.origin === origin && (url.protocol === "https:" || url.protocol === "http:")
      && (!local || loopbackHosts.has(url.hostname));
  } catch {
    return false;
  }
}

export async function onRequest(context: Context) {
  const { request } = context;
  if (!isAllowedOrigin(request)) return new Response(null, { status: 403, headers: HEADERS });
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { ...HEADERS, "Access-Control-Max-Age": "600" } });
  }

  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "ai-news", title: "AI News", version: "1.0.0" });
    const config = { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } };
    server.registerTool("get_record", { ...config, description: toolDescriptions.get_record, inputSchema: mcpToolSchemas.get_record },
      async (args) => result((await loadTools(context, `/data/mcp-records/${mcpRecordBucket(args.id)}.json`)).get_record(args)));
    server.registerTool("latest_records", { ...config, description: toolDescriptions.latest_records, inputSchema: mcpToolSchemas.latest_records },
      async (args) => result((await loadTools(context, "/data/mcp-recent.json")).latest_records(args)));
    server.registerTool("list_publishers", { ...config, description: toolDescriptions.list_publishers, inputSchema: mcpToolSchemas.list_publishers },
      async (args) => result((await loadTools(context, "/data/mcp-recent.json")).list_publishers(args)));
    server.registerTool("major_updates", { ...config, description: toolDescriptions.major_updates, inputSchema: mcpToolSchemas.major_updates },
      async (args) => result((await loadTools(context, "/data/mcp-recent.json")).major_updates(args)));
    server.registerTool("search_records", { ...config, description: toolDescriptions.search_records, inputSchema: mcpToolSchemas.search_records },
      async (args) => result((await loadTools(context, "/data/mcp-index.json")).search_records(args)));
    return server;
  }, { maxRequestBodySize: 16_384 });

  const response = await handler.fetch(request);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(HEADERS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}
