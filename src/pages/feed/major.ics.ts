import type { APIRoute } from "astro";
import { allArticles } from "../../lib/feeds.js";
import { buildCalendar, CALENDAR_HEADERS } from "../../lib/machineFeeds.js";
import { majorUpdates } from "../../lib/majorUpdates.js";

export const GET: APIRoute = () => new Response(
  buildCalendar("AI News Major Updates", majorUpdates(allArticles()).map(({ article }) => article), new Date()),
  { headers: CALENDAR_HEADERS },
);
