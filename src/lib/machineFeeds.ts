import stringWidth from "string-width";
import { articlePath } from "./articleRoutes.js";
import type { DailyDigest } from "./dailyDigest.js";
import { dayKeyOf } from "./dailyDigest.js";
import { displayHeadline } from "./displayHeadline.js";
import { utcClockTime } from "./feedRows.js";
import { SITE_URL } from "./feeds.js";
import { classifyMajorUpdate } from "./majorUpdates.js";
import type { Article } from "../types/article.js";

export const CALENDAR_HEADERS = { "Content-Type": "text/calendar; charset=utf-8" };
export const TEXT_HEADERS = { "Content-Type": "text/plain; charset=utf-8" };

function calendarText(value: string) {
  return value.replaceAll("\\", "\\\\").replace(/\r\n|\r|\n/g, "\\n")
    .replaceAll(",", "\\,").replaceAll(";", "\\;").replace(/(?!\t)\p{Cc}/gu, "");
}

function foldCalendarLine(value: string) {
  const lines = [];
  let line = "";
  let bytes = 0;
  for (const char of value) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      lines.push(line);
      line = " ";
      bytes = 1;
    }
    line += char;
    bytes += size;
  }
  return [...lines, line].join("\r\n");
}

export function buildCalendar(name: string, articles: Article[], stamp: Date): string {
  const host = new URL(SITE_URL).host;
  const dtstamp = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const events = articles.flatMap((article) => {
    const date = dayKeyOf(article.published_at).replaceAll("-", "");
    if (!date) return [];
    return [
      "BEGIN:VEVENT",
      `UID:${article.id}@${host}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${date}`,
      `SUMMARY:${calendarText(article.title)}`,
      `DESCRIPTION:${calendarText(`Publisher: ${article.company}\nSource: ${article.url}`)}`,
      `URL:${SITE_URL}${articlePath(article.id)}`,
      "END:VEVENT",
    ];
  });
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${host}//AI News//EN`,
    "CALSCALE:GREGORIAN", `X-WR-CALNAME:${calendarText(name)}`,
    ...events, "END:VCALENDAR", "",
  ].map(foldCalendarLine).join("\r\n");
}

const segmenter = new Intl.Segmenter();
const TEXT_WIDTH = 72;

function wrapText(value: string): string {
  const segments = [...segmenter.segment(value)];
  const lines = [];
  let start = 0;
  while (start < segments.length) {
    const indent = start ? "  " : "";
    let width = indent.length;
    let end = start;
    let space = -1;
    for (; end < segments.length; end++) {
      const char = segments[end].segment;
      width += stringWidth(char);
      if (width > TEXT_WIDTH) break;
      if (char === " ") space = end;
    }
    const cut = end < segments.length && space > start ? space : end;
    const offset = segments[cut]?.index ?? value.length;
    lines.push(indent + value.slice(segments[start].index, offset));
    start = segments[cut]?.segment === " " ? cut + 1 : cut;
  }
  return lines.join("\n");
}

function textRecord(article: Article, redated: boolean) {
  const time = utcClockTime(article.published_at);
  const title = displayHeadline(article).replace(/\s+/g, " ").trim();
  const fields = [
    ...(redated ? [dayKeyOf(article.published_at)] : []),
    ...(time ? [`${time} UTC`] : []),
    article.company,
    title,
  ];
  return [
    wrapText(fields.join(" | ")),
    "AI News:",
    wrapText(`${SITE_URL}${articlePath(article.id)}`),
    "Source:",
    wrapText(article.url),
  ].join("\n");
}

export function buildTextEdition(digest: DailyDigest | undefined): string {
  if (!digest) return "AI News\n\nNo records in the published cache.\n";
  const sections = [`AI News | ${digest.day} UTC`];
  const major: Article[] = [];
  const other: Article[] = [];
  for (const article of digest.stories) {
    (classifyMajorUpdate(article) ? major : other).push(article);
  }
  for (const [heading, articles] of [
    ["Major updates", major], ["Other updates", other], ["Re-dated records", digest.redated ?? []],
  ] as const) {
    if (articles.length) sections.push(heading, ...articles.map((article) => textRecord(article, heading === "Re-dated records")));
  }
  return sections.join("\n\n") + "\n";
}
