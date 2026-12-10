import type { APIRoute } from "astro";
import { jsonResponse, providerFeedRows } from "../../lib/providerFeed.js";

export const GET: APIRoute = () => jsonResponse(providerFeedRows());
