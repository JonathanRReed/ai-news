import type { APIRoute } from "astro";
import { buildMcpIndex, mcpLookupIndexes } from "../../../lib/mcpIndex.js";

export function getStaticPaths() {
  return mcpLookupIndexes(buildMcpIndex()).map((index, bucket) => ({ params: { bucket: String(bucket) }, props: { index } }));
}

export const GET: APIRoute = ({ props }) => Response.json(props.index);
