import type { APIRoute } from "astro";
import { allArticles } from "../../lib/feeds.js";
import { buildMcpIndex, recentMcpIndex } from "../../lib/mcpIndex.js";

export const GET: APIRoute = () => Response.json(recentMcpIndex(buildMcpIndex(allArticles())));
