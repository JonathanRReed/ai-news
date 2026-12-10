import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import publisherLogos from "../data/publisher-logos.json";
import { companyMonogram, resolveCompanyLogo } from "./companyCatalog.js";
import { intelligenceEntities } from "./intelligenceCatalog.js";

const LOGO_ROOT = join(import.meta.dir, "../../public/logos");
const KINDS = new Set(["brand-kit", "site-icon", "github-avatar"]);
const entityBySlug = new Map(intelligenceEntities.map((entity) => [entity.slug, entity]));
const { marks, monograms } = publisherLogos;

// Anything that could run code or load a second file. References inside the same SVG ("#id") are fine.
const UNSAFE_SVG = [
  /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i,
  /<(script|foreignObject|iframe|embed|object|image|a|animate|set)\b/i,
  /\son[a-z]+\s*=/i,
  /(href|src)\s*=\s*["'](?!#)/i,
  /url\(\s*["']?(?!#)/i,
  /@import/i,
  /javascript:/i,
];

describe("publisher logo manifest", () => {
  test("names each catalog entity once and records where its file came from", () => {
    expect(new Set(marks.map((mark) => mark.slug)).size).toBe(marks.length);
    for (const mark of marks) {
      expect(entityBySlug.has(mark.slug)).toBe(true);
      expect(KINDS.has(mark.kind)).toBe(true);
      expect(mark.sourceUrl.startsWith("https://")).toBe(true);
      expect(mark.fetched).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  test("gives a reason and a source for each publisher kept as a monogram", () => {
    for (const entry of monograms) {
      expect(resolveCompanyLogo(entityBySlug.get(entry.slug)!.name).startsWith("data:")).toBe(true);
      expect(entry.reason.length).toBeGreaterThan(0);
      expect(entry.sourceUrl.startsWith("https://")).toBe(true);
    }
  });

  test("lists exactly the files that are checked in", () => {
    for (const mark of marks) expect(existsSync(join(LOGO_ROOT, mark.file))).toBe(true);
    const checkedIn = readdirSync(join(LOGO_ROOT, "publishers")).map((file) => `publishers/${file}`);
    expect(checkedIn.sort()).toEqual(marks.map((mark) => mark.file).sort());
  });

  test("keeps every SVG free of scripts, handlers and outside references", () => {
    for (const mark of marks.filter((entry) => entry.file.endsWith(".svg"))) {
      const svg = readFileSync(join(LOGO_ROOT, mark.file), "utf8");
      expect(svg).toContain("viewBox");
      for (const pattern of UNSAFE_SVG) expect({ file: mark.file, unsafe: pattern.test(svg) }).toEqual({ file: mark.file, unsafe: false });
    }
  });

  test("keeps raster marks at no more than twice the largest rendered size", () => {
    for (const mark of marks.filter((entry) => entry.file.endsWith(".png"))) {
      const file = join(LOGO_ROOT, mark.file);
      const header = readFileSync(file);
      expect(header.readUInt32BE(16)).toBeLessThanOrEqual(64);
      expect(header.readUInt32BE(20)).toBeLessThanOrEqual(64);
      expect(statSync(file).size).toBeLessThan(10_000);
    }
  });
});

describe("resolveCompanyLogo", () => {
  test("returns the manifest file for each listed publisher", () => {
    for (const mark of marks) {
      expect(resolveCompanyLogo(entityBySlug.get(mark.slug)!.name)).toBe(`/logos/${mark.file}`);
    }
  });

  test("keeps the marks that were already supplied", () => {
    expect(resolveCompanyLogo("OpenAI")).toBe("/logos/OpenAI_logo.svg");
    expect(resolveCompanyLogo("Google DeepMind")).toBe("/logos/DeepMind_logo.svg");
    expect(resolveCompanyLogo("Amazon Nova Act")).toBe("/logos/AWS_logo.svg");
    expect(resolveCompanyLogo("Alibaba Qwen")).toBe("/logos/Qwen_logo.svg");
  });

  test("draws the publisher's letters when there is no mark", () => {
    const logo = resolveCompanyLogo("Apple Machine Learning Research");
    expect(logo.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(logo)).toContain(`>${companyMonogram("Apple Machine Learning Research")}</text>`);
  });
});
