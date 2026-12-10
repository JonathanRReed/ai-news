import type { APIRoute } from "astro";
import { dailyDigests } from "../lib/dailyDigest.js";
import { buildTextEdition, TEXT_HEADERS } from "../lib/machineFeeds.js";

export const GET: APIRoute = () => new Response(
  buildTextEdition(dailyDigests().find(({ count }) => count > 0)),
  { headers: TEXT_HEADERS },
);
