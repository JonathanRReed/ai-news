import type { APIRoute } from "astro";
import { archivePartName } from "../../../lib/archive.js";
import { providerArchive } from "../../../lib/archiveParts.js";
import { jsonResponse } from "../../../lib/providerFeed.js";

export function getStaticPaths() {
  const { manifest, parts } = providerArchive();
  return manifest.parts.map((part) => ({ params: { part: archivePartName(part) }, props: { rows: parts.get(part.part) } }));
}

export const GET: APIRoute = ({ props }) => jsonResponse(props.rows);
