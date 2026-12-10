import { cpuUsage } from "node:process";
import { allArticles } from "../src/lib/feeds.js";
import { buildMcpIndex, mcpLookupIndexes, recentMcpIndex } from "../src/lib/mcpIndex.js";
import { createMcpTools } from "../src/lib/mcpTools.js";

export function measureMcpAsset(label: string, json: string, create = createMcpTools) {
  const parseAndCreate = () => {
    const start = cpuUsage();
    create(JSON.parse(json));
    const { user, system } = cpuUsage(start);
    return (user + system) / 1000;
  };
  for (let i = 0; i < 20; i++) parseAndCreate();
  const samples = Array.from({ length: 101 }, parseAndCreate).sort((a, b) => a - b);
  return { asset: label, bytes: Buffer.byteLength(json), medianCpuMs: samples[50].toFixed(2), p95CpuMs: samples[95].toFixed(2) };
}

if (import.meta.main) {
  const { records, publishers } = buildMcpIndex(allArticles());
  const recent = JSON.stringify(recentMcpIndex({ records, publishers }));
  const largestLookup = mcpLookupIndexes(buildMcpIndex()).map((index) => JSON.stringify(index))
    .reduce((largest, next) => Buffer.byteLength(next) > Buffer.byteLength(largest) ? next : largest);
  console.table([
    measureMcpAsset("latest, major, publishers", recent),
    measureMcpAsset("get_record, largest shard", largestLookup),
    measureMcpAsset("search_records", JSON.stringify({ records, publishers })),
  ]);
}
