import { expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { onRequest } from "../functions/mcp.js";
import { buildMcpIndex, mcpLookupIndexes, recentMcpIndex } from "../src/lib/mcpIndex.js";

const url = new URL("https://ai-news.helloworldfirm.com/mcp");
const index = buildMcpIndex([{
  id: "news", company: "OpenAI", title: "Introducing GPT-6",
  url: "https://openai.com/index/gpt-6/", published_at: "2026-12-09T01:45:00Z",
  source_key: "openai-news", item_type: "model_release",
}]);
const assets = new Map<string, unknown>([
  ["/data/mcp-index.json", { records: index.records, publishers: index.publishers }],
  ["/data/mcp-recent.json", recentMcpIndex(index)],
]);
for (const [bucket, records] of mcpLookupIndexes(index).entries()) {
  assets.set(`/data/mcp-records/${bucket}.json`, records);
}

function assetReader(assetReads: string[] = []) {
  return { ASSETS: { async fetch(input: URL) {
    assetReads.push(input.pathname);
    return assets.has(input.pathname) ? Response.json(assets.get(input.pathname)) : new Response(null, { status: 404 });
  } } };
}

for (const mode of ["legacy", "auto"] as const) {
  test(`official SDK connects in ${mode} mode, lists and calls without a session`, async () => {
    const { onRequest: serve } = await import(`../functions/mcp.js?protocol=${mode}`) as typeof import("../functions/mcp.js");
    const assetReads: string[] = [];
    const env = assetReader(assetReads);
    const methods: string[] = [];
    const transport = new StreamableHTTPClientTransport(url, {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (request.method === "POST") methods.push((await request.clone().json()).method);
        const response = await serve({ request, env });
        expect(response.headers.get("Mcp-Session-Id")).toBeNull();
        return response;
      },
    });
    const client = new Client({ name: "ai-news-test", version: "1.0.0" }, {
      versionNegotiation: { mode },
    });
    try {
      const readsBeforeConnect = assetReads.length;
      await client.connect(transport);
      expect(client.getServerVersion()?.name).toBe("ai-news");
      const { tools } = await client.listTools();
      expect(tools.map(({ name }) => name).sort()).toEqual([
        "get_record", "latest_records", "list_publishers", "major_updates", "search_records",
      ]);
      expect(tools.every(({ annotations }) => annotations?.readOnlyHint)).toBe(true);
      if (mode === "legacy") await client.ping();
      expect(assetReads).toHaveLength(readsBeforeConnect);
      const latest = await client.callTool({ name: "latest_records", arguments: {} });
      expect(latest.structuredContent).toMatchObject({ records: [{ id: "news" }] });
      const major = await client.callTool({ name: "major_updates", arguments: {} });
      expect(major.structuredContent).toMatchObject({ records: [{ id: "news" }] });
      const publishers = await client.callTool({ name: "list_publishers", arguments: {} });
      expect(publishers.structuredContent).toMatchObject({ publishers: expect.arrayContaining([expect.objectContaining({ slug: "openai" })]) });
      expect(assetReads).toEqual(["/data/mcp-recent.json"]);
      const result = await client.callTool({ name: "get_record", arguments: { id: "news" } });
      expect(result.structuredContent).toMatchObject({ record: { id: "news", publisher: "OpenAI" } });
      expect(assetReads).toEqual(["/data/mcp-recent.json", "/data/mcp-records/3.json"]);
      const search = await client.callTool({ name: "search_records", arguments: { query: "gpt" } });
      expect(search.structuredContent).toMatchObject({ records: [{ id: "news" }] });
      expect(assetReads).toEqual(["/data/mcp-recent.json", "/data/mcp-records/3.json", "/data/mcp-index.json"]);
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
  const env = assetReader();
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
