import { expect, test } from "bun:test";
import { isInternalReleaseBuild } from "./articleAdmission.js";
import { archiveParts } from "./archiveParts.js";
import { providerFeedRows } from "./providerFeed.js";

type Archive = typeof import("./archive.js");

const rows = providerFeedRows().filter((row) => !isInternalReleaseBuild(row)).slice(0, 100);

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
    const part = String(input).match(/\/(\d+)-[^/]+\.json/);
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

test.each([404, 200])("a missing part (%i) refreshes the manifest and restarts both archive reads", async (status) => {
  const first = archiveParts(rows, 30);
  const second = archiveParts(rows.filter((_, index) => index !== 40), 30);
  const saved = rows[9].id;
  for (const read of [
    (archive: Archive) => archive.fetchSavedArticles([saved, rows[10].id]),
    async (archive: Archive) => (await archive.fetchArchivePage(all, null, 12, "static"))?.data,
  ]) {
    const archive = await import(`./archive.js?test=${instance++}`) as Archive;
    const original = globalThis.fetch;
    let manifestReads = 0;
    const requests: string[] = [];
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      requests.push(path);
      if (path.endsWith("/index.json")) {
        if (++manifestReads === 1) return Response.json(first.manifest);
        expect(init?.cache).toBe("reload");
        return Response.json(second.manifest);
      }
      const snapshot = manifestReads === 1 ? first : second;
      const descriptor = snapshot.manifest.parts.find(({ part, version }) => path.endsWith(`/${part}-${version}.json`));
      if (!descriptor || (manifestReads === 1 && descriptor.part !== 4)) {
        return status === 404 ? new Response(null, { status }) : new Response("<html>AI News</html>", {
          status, headers: { "Content-Type": "text/html" },
        });
      }
      return Response.json(snapshot.parts.get(descriptor.part));
    }, { preconnect: original.preconnect });
    try {
      expect((await read(archive))?.map(({ id }) => id)).toEqual(expect.arrayContaining([saved, rows[10].id]));
      expect(manifestReads).toBe(2);
      const newest = second.manifest.parts[0];
      expect(requests[4]).toBe(`/data/archive/${newest.part}-${newest.version}.json`);
    } finally {
      globalThis.fetch = original;
    }
  }
});

test("a part that still returns 404 after the manifest reload stops the read", async () => {
  await run((part) => part === 4 ? new Response(null, { status: 404 }) : null, async ({ fetchArchivePage }, requested) => {
    expect(await fetchArchivePage(all, null, 20, "degraded")).toBeNull();
    expect(requested).toEqual(["index", 4, "index", 4]);
  });
});
