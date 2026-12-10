import type { APIRoute } from "astro";
import { providerArchive } from "../../../lib/archiveParts.js";
import { jsonResponse } from "../../../lib/providerFeed.js";

export function getStaticPaths() {
  return [...providerArchive().parts].map(([part, rows]) => ({ params: { part: String(part) }, props: { rows } }));
}

export const GET: APIRoute = ({ props }) => jsonResponse(props.rows);
