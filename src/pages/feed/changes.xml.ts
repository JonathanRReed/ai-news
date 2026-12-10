import type { APIRoute } from "astro";
import { RSS_HEADERS } from "../../lib/feeds.js";
import { buildChangesRss } from "../../lib/pageChanges.js";

export const GET: APIRoute = () => new Response(buildChangesRss(), { headers: RSS_HEADERS });
