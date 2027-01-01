/* global TextDecoder */
const UUID_PATH = /^\/article\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(\/|\/index\.html)?$/;

export function packedId(pathname) {
  return UUID_PATH.exec(pathname)?.[1];
}

// The first ten bits spread UUIDs across 1,024 files. No lookup table in the Worker.
export function packPath(id) {
  return `/article-packs/${parseInt(id.slice(0, 3), 16) >> 2}.bin`;
}

// Each file starts with one line of JSON. Offsets count bytes after that line.
export function packedEntry(bytes, id) {
  const start = bytes.indexOf(10) + 1;
  if (!start) throw new Error('Invalid article pack');
  const entry = JSON.parse(new TextDecoder().decode(bytes.subarray(0, start - 1)))[id];
  if (!entry) return null;
  const [offset, length, hash] = entry;
  return { gzip: bytes.subarray(start + offset, start + offset + length), etag: `"${hash}"` };
}
