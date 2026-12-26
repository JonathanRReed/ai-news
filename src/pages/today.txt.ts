import type { APIRoute } from "astro";
import { dailyDigests, latestDailyDigest } from "../lib/dailyDigest.js";
import { buildTextEdition, TEXT_HEADERS } from "../lib/machineFeeds.js";

export const GET: APIRoute = () => new Response(
  buildTextEdition(latestDailyDigest(dailyDigests())),
  { headers: TEXT_HEADERS },
);
