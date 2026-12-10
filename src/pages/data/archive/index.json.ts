import type { APIRoute } from "astro";
import { providerArchive } from "../../../lib/archiveParts.js";
import { jsonResponse } from "../../../lib/providerFeed.js";

export const GET: APIRoute = () => jsonResponse(providerArchive().manifest);
