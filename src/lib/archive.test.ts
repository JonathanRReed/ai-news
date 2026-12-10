import { expect, test } from "bun:test";
import { archiveParts } from "./archiveParts.js";
import { admittedArticles } from "./articleAdmission.js";
import type { Article } from "../types/article.js";
import providerArticles from "../../public/data/provider-articles.json";

type Archive = typeof import("./archive.js");

const rows = admittedArticles(providerArticles as Article[]).slice(0, 100) as never[];

let instance = 0;
async function run(
  handler: (part: number | "index") => Response | null,
  body: (archive: Archive, requested: Array<number | "index">) => Promise<void>,
) {
  const archive = await import(`./archive.js?test=${instance++}`) as Archive;
  const { manifest, parts } = archiveParts(rows, 30);
  const requested: Array<number | "index"> = [];
  const original = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const part = String(input).match(/\/(\d+)\.json/);
    const name = part ? Number(part[1]) : "index" as const;
    requested.push(name);
    return handler(name) ?? Response.json(name === "index" ? manifest : parts.get(name));
  }, { preconnect: original.preconnect });
  try {
    await body(archive, requested);
  } finally {
    globalThis.fetch = original;
  }
}

const all = { company: "All", topics: [], q: "" };

test("parts are cut from the oldest record, so new stories leave older parts unchanged", () => {
  const before = archiveParts(rows.slice(5), 30);
  const after = archiveParts(rows, 30);
  expect(after.manifest.parts.map(({ part }) => part)).toEqual([4, 3, 2, 1]);
  expect(after.parts.get(1)).toEqual(before.parts.get(1)!);
  expect([...after.parts.values()].flat()).toHaveLength(100);
});

test("a page downloads only the parts it needs and pages through all of them", async () => {
  await run(() => null, async ({ fetchArchivePage }, requested) => {
    const first = (await fetchArchivePage(all, null, 20, "degraded"))!;
    // 100 rows in parts of 30: the newest part holds 10, so a page of 20 needs two.
    expect(requested).toEqual(["index", 4, 3]);
    expect(first.data).toHaveLength(20);
    expect(first.cacheFreshness).toBe(archiveParts(rows).manifest.newest);

    const seen = first.data.map(({ id }) => id);
    let cursor = first.nextCursor;
    while (cursor) {
      const next = (await fetchArchivePage(all, cursor, 20, "degraded"))!;
      seen.push(...next.data.map(({ id }) => id));
      cursor = next.nextCursor;
    }
    expect(seen).toHaveLength(100);
    expect(new Set(seen).size).toBe(100);
  });
});

test("a part that fails keeps the rows found and leaves a cursor to try again", async () => {
  let down = true;
  await run((part) => (part === 3 && down ? new Response("down", { status: 503 }) : null), async ({ fetchArchivePage }) => {
    const partial = (await fetchArchivePage(all, null, 20, "degraded"))!;
    expect(partial.partial).toBe(true);
    expect(partial.data).toHaveLength(10);
    down = false;
    const rest = (await fetchArchivePage(all, partial.nextCursor, 20, "degraded"))!;
    expect(rest.partial).toBeUndefined();
    expect(rest.data).toHaveLength(20);
  });
});

test("nothing loaded is reported as unavailable, not as no matches", async () => {
  await run((part) => (part === "index" ? new Response("down", { status: 503 }) : null), async ({ fetchArchivePage }) => {
    expect(await fetchArchivePage(all, null, 20, "degraded")).toBeNull();
  });
  await run((part) => (part === 4 ? new Response("down", { status: 503 }) : null), async ({ fetchArchivePage }) => {
    expect(await fetchArchivePage(all, null, 20, "degraded")).toBeNull();
  });
});

test("a publisher filter skips parts that do not hold that publisher", async () => {
  await run(() => null, async ({ fetchArchivePage }, requested) => {
    const page = (await fetchArchivePage({ ...all, company: "No Such Publisher" }, null, 20, "degraded"))!;
    expect(page.data).toEqual([]);
    expect(requested).toEqual(["index"]);
  });
});
