// Answers /article/provider-* only (public/_routes.json). Old provider route IDs either still
// are a page, moved to the current page for the same source (301), or have no source left (410).
// The table is built with the site: /data/provider-routes.json.

const PROVIDER_ROUTE = /^\/article\/(provider-[0-9a-f]{18})\/?$/;
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
};

let tablePromise = null;

async function routeTable(context) {
  if (!tablePromise) {
    tablePromise = context.env.ASSETS.fetch(new URL("/data/provider-routes.json", context.request.url))
      .then((response) => (response.ok ? response.json() : null))
      .then((table) => (table ? { redirects: table.redirects ?? {}, live: new Set(table.live ?? []) } : null))
      .catch(() => null);
    const pending = tablePromise;
    // A failed load is retried on the next request instead of being remembered.
    pending.then((table) => { if (!table && tablePromise === pending) tablePromise = null; });
  }
  return tablePromise;
}

const GONE_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Record removed | AI News</title></head>
<body style="background:#0a0a0a;color:#eaeaea;font-family:Arial,sans-serif;padding:3rem 1.5rem;max-width:40rem;margin:auto">
<h1>This record is no longer available</h1>
<p>The source this page recorded is no longer part of the AI News index, and there is no current page for it.</p>
<p><a href="/" style="color:#ff3b3b">Go to the latest AI news</a></p>
</body></html>`;

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const match = url.pathname.match(PROVIDER_ROUTE);
  if (!match) return context.next();
  const table = await routeTable(context);
  // Without the table the static site answers as it always has.
  if (!table) return context.next();
  const id = match[1];
  if (table.live.has(id)) return context.next();
  const destination = table.redirects[id];
  if (destination) {
    return new Response(null, {
      status: 301,
      headers: { ...SECURITY_HEADERS, Location: new URL(destination, url).toString(), "Cache-Control": "public, max-age=86400" },
    });
  }
  return new Response(context.request.method === "HEAD" ? null : GONE_PAGE, {
    status: 410,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      "X-Robots-Tag": "noindex",
    },
  });
}
