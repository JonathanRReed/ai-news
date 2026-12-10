import * as z from "zod/v4";
import { articlePath, isSafeArticleRouteId } from "./articleRoutes.js";
import type { IndexedRecord, McpIndex } from "./mcpIndex.js";

const DEFAULT_LIMIT = 10;
export const MCP_RECORD_LIMIT = 25;
export const MCP_RECORD_BUCKETS = 16;

export function mcpRecordBucket(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash, 31) + id.charCodeAt(i);
  return hash & (MCP_RECORD_BUCKETS - 1);
}
const MAX_PUBLISHERS = 100;
const SITE_URL = "https://ai-news.helloworldfirm.com";

const limit = z.number().int().min(1).max(MCP_RECORD_LIMIT).optional();
const publisher = z.string().trim().min(1).max(100).optional()
  .describe("Exact publisher name or slug, case-insensitive.");
const utcDay = z.iso.date();

export const mcpToolSchemas = {
  latest_records: z.strictObject({
    limit, publisher,
    type: z.enum(["news", "releases", "builds"]).optional()
      .describe("news, releases, or builds (pre-release and per-package tags). Without a type, builds are left out."),
  }),
  search_records: z.strictObject({
    query: z.string().trim().min(1).max(200).describe("Case-insensitive substring of the title or excerpt."),
    publisher, limit,
    from: utcDay.optional().describe("First UTC date to include, YYYY-MM-DD."),
    to: utcDay.optional().describe("Last UTC date to include, YYYY-MM-DD."),
  }).refine(({ from, to }) => !from || !to || from <= to, { message: "from must be on or before to" }),
  major_updates: z.strictObject({
    limit,
    since: z.union([utcDay, z.iso.datetime({ offset: true })]).optional()
      .describe("Inclusive cutoff as a UTC date or an ISO timestamp with a timezone."),
  }),
  get_record: z.strictObject({
    id: z.string().max(200).refine(isSafeArticleRouteId).describe("The ID in the permanent article URL."),
  }),
  list_publishers: z.strictObject({
    limit: z.number().int().min(1).max(MAX_PUBLISHERS).optional(),
    offset: z.number().int().nonnegative().optional(),
  }),
};

function publicRecord(row: IndexedRecord) {
  return {
    id: row.id,
    title: row.title,
    publisher: row.publisher,
    publishedAt: row.publishedAt,
    recordType: row.recordType,
    excerpt: row.excerpt,
    permalink: `${SITE_URL}${articlePath(row.id)}`,
    sourceUrl: row.sourceUrl,
  };
}

export function normalizeMcpText(text: string) {
  return text.normalize("NFC").toLowerCase();
}

function matchesPublisher(record: IndexedRecord, publisher: string | undefined) {
  return !publisher || normalizeMcpText(record.publisher) === publisher || record.publisherSlug === publisher;
}

type McpToolIndex = Pick<McpIndex, "records"> & Partial<Omit<McpIndex, "records">>;

export function createMcpTools({ records, publishers = [], aliases = {}, routeRecords = [] }: McpToolIndex) {
  return {
    latest_records(args: z.infer<typeof mcpToolSchemas.latest_records>) {
      const publisher = args.publisher && normalizeMcpText(args.publisher);
      return { records: records.filter((row) => matchesPublisher(row, publisher) && (args.type ? row.type === args.type : row.type !== "builds"))
        .slice(0, args.limit ?? DEFAULT_LIMIT).map(publicRecord) };
    },
    search_records(args: z.infer<typeof mcpToolSchemas.search_records>) {
      const query = normalizeMcpText(args.query);
      const publisher = args.publisher && normalizeMcpText(args.publisher);
      const matches = [];
      for (const row of records) {
        const day = row.publishedAt.slice(0, 10);
        if (args.from && day < args.from) break;
        if ((args.to && day > args.to) || !matchesPublisher(row, publisher)) continue;
        if (!normalizeMcpText(row.title).includes(query) && !normalizeMcpText(row.excerpt).includes(query)) continue;
        matches.push(publicRecord(row));
        if (matches.length === (args.limit ?? DEFAULT_LIMIT)) break;
      }
      return { records: matches };
    },
    major_updates(args: z.infer<typeof mcpToolSchemas.major_updates>) {
      const since = args.since ? new Date(args.since).toISOString() : "";
      return { records: records.filter((row) => row.majorReason && row.publishedAt >= since)
        .slice(0, args.limit ?? DEFAULT_LIMIT).map((row) => ({ ...publicRecord(row), reason: row.majorReason! })) };
    },
    get_record({ id }: z.infer<typeof mcpToolSchemas.get_record>) {
      const canonicalId = Object.hasOwn(aliases, id) ? aliases[id] : id;
      const row = records.find((record) => record.id === canonicalId) ?? routeRecords.find((record) => record.id === canonicalId);
      return { record: row ? { ...publicRecord(row), ...(canonicalId !== id ? { canonicalId } : {}) } : null };
    },
    list_publishers({ limit = MAX_PUBLISHERS, offset = 0 }: z.infer<typeof mcpToolSchemas.list_publishers>) {
      const end = offset + limit;
      return { publishers: publishers.slice(offset, end), nextOffset: end < publishers.length ? end : null };
    },
  };
}
