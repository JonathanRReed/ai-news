import type { APIRoute } from "astro";
import { dailyDigests, type DailyDigest } from "../../../lib/dailyDigest.js";
import { buildTextEdition, TEXT_HEADERS } from "../../../lib/machineFeeds.js";

export function getStaticPaths() {
  return dailyDigests().map((digest) => ({ params: { date: digest.day }, props: { digest } }));
}

export const GET: APIRoute = ({ props }) => new Response(
  buildTextEdition(props.digest as DailyDigest),
  { headers: TEXT_HEADERS },
);
