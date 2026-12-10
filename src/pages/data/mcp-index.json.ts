import type { APIRoute } from "astro";
import { allArticles } from "../../lib/feeds.js";
import { buildMcpIndex } from "../../lib/mcpIndex.js";

export const GET: APIRoute = () => {
  const { records, publishers } = buildMcpIndex(allArticles());
  return Response.json({ records, publishers });
};
