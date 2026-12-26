import { readFileSync } from "node:fs";

// Pages carry this script themselves. As a file it was checked again on most return visits, and
// nothing could be drawn before the answer. `bun run build:theme` writes the file before each build.
// It stays at /site-theme.js for pages that a browser still holds.
export const themeScript = readFileSync("public/site-theme.js", "utf8").trim();
