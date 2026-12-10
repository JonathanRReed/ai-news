import type { APIRoute } from "astro";
import { buildMcpIndex } from "../../lib/mcpIndex.js";

export const GET: APIRoute = () => Response.json(buildMcpIndex());
