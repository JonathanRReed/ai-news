import { expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { onRequest } from "../functions/mcp.js";
import { buildMcpIndex } from "../src/lib/mcpIndex.js";

const url = new URL("https://ai-news.helloworldfirm.com/mcp");
const index = buildMcpIndex([{
  id: "news", company: "OpenAI", title: "Introducing GPT-6",
  url: "https://openai.com/index/gpt-6/", published_at: "2026-12-09T01:45:00Z",
  source_key: "openai-news", item_type: "model_release",
}]);
let assetReads = 0;
const env = { ASSETS: { async fetch(input: URL) {
  expect(input.pathname).toBe("/data/mcp-index.json");
  assetReads++;
  return Response.json(index);
} } };

for (const mode of ["legacy", "auto"] as const) {
  test(`official SDK connects in ${mode} mode, lists and calls without a session`, async () => {
    const methods: string[] = [];
    const transport = new StreamableHTTPClientTransport(url, {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (request.method === "POST") methods.push((await request.clone().json()).method);
        const response = await onRequest({ request, env });
        expect(response.headers.get("Mcp-Session-Id")).toBeNull();
        return response;
      },
    });
    const client = new Client({ name: "ai-news-test", version: "1.0.0" }, {
      versionNegotiation: { mode },
    });
    try {
      const readsBeforeConnect = assetReads;
      await client.connect(transport);
      expect(client.getServerVersion()?.name).toBe("ai-news");
      const { tools } = await client.listTools();
      expect(tools.map(({ name }) => name).sort()).toEqual([
        "get_record", "latest_records", "list_publishers", "major_updates", "search_records",
      ]);
      expect(tools.every(({ annotations }) => annotations?.readOnlyHint)).toBe(true);
      if (mode === "legacy") await client.ping();
      expect(assetReads).toBe(readsBeforeConnect);
      const result = await client.callTool({ name: "get_record", arguments: { id: "news" } });
      expect(result.structuredContent).toMatchObject({ record: { id: "news", publisher: "OpenAI" } });
      expect(methods[0]).toBe(mode === "legacy" ? "initialize" : "server/discover");
      expect(methods).toContain("tools/list");
      expect(methods).toContain("tools/call");
      if (mode === "legacy") expect(methods).toContain("ping");
    } finally {
      await client.close();
    }
  });
}

test("MCP preflight, invalid requests and unsupported methods have appropriate responses", async () => {
  const headers = { Origin: "https://client.example", Accept: "application/json, text/event-stream", "Content-Type": "application/json" };
  const send = (init: RequestInit) => onRequest({ request: new Request(url, init), env });
  const preflight = await send({ method: "OPTIONS", headers: {
    Origin: headers.Origin, "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "content-type,mcp-protocol-version,mcp-method,mcp-name",
  } });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(preflight.headers.get("Access-Control-Allow-Headers")?.toLowerCase()).toContain("mcp-method");
  expect((await send({ method: "GET" })).status).toBe(405);
  expect((await send({ method: "POST", headers: { ...headers, Origin: "malformed" }, body: "{}" })).status).toBe(403);
  const malformed = await send({ method: "POST", headers, body: "{" });
  expect(malformed.status).toBe(400);
  expect(malformed.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(await malformed.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32700 } });
  expect((await send({ method: "POST", headers, body: " ".repeat(17_000) })).status).toBe(413);
  const rebinding = new Request("http://unexpected.example/mcp", { headers });
  expect((await onRequest({ request: rebinding, env })).status).toBe(403);
});
