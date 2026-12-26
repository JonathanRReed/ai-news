/* global AbortController */
import React, { useEffect, useMemo, useState } from "react";
import { displayedSourceHealth, type SourceHealthState } from "../lib/source-health.js";
import { fetchSourceHealth } from "../lib/fetchSourceHealth.js";

type HealthRow = { active: boolean; health: SourceHealthState; last_checked_at: string | null; last_success_at: string | null };
const CHECKED = ", all checked in the last 12 hours";
const HEALTH_STATES = new Set(["healthy", "stale", "failing", "pending", "inactive"]);

function validDate(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && Number.isFinite(Date.parse(value)));
}

function isHealthRow(value: unknown): value is HealthRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.active === "boolean" && typeof row.health === "string" && HEALTH_STATES.has(row.health) && validDate(row.last_checked_at) && validDate(row.last_success_at);
}

export default function SourceHealthOverview({ registryActive }: { registryActive: number }) {
  const [rows, setRows] = useState<HealthRow[] | null>();

  useEffect(() => {
    const controller = new AbortController();
    fetchSourceHealth(controller.signal)
      .then(({ sources }) => {
        const active = sources.filter(isHealthRow).filter((row) => row.active);
        if (active.length === 0) return setRows(null);
        setRows(active.map(row => ({ ...row, health: displayedSourceHealth(row.health, row.last_success_at) })));
      })
      .catch(() => {
        // An outage leaves the registry count on its own; nothing is guessed.
        setRows(null);
      });
    return () => controller.abort();
  }, []);

  const counts = useMemo(() => {
    const result = { healthy: 0, stale: 0, failing: 0, pending: 0 };
    for (const row of rows ?? []) {
      if (row.health in result) result[row.health as keyof typeof result] += 1;
    }
    return result;
  }, [rows]);
  const lastChecked = (rows ?? [])
    .map((row) => row.last_checked_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  const lastCheckedLabel = lastChecked
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(lastChecked))
    : "Unavailable";

  // A listed source without a status in the file is not known to be fine.
  const unavailable = counts.failing + counts.pending + Math.max(0, registryActive - (rows?.length ?? 0));
  const troubled = counts.stale + unavailable;

  // One inline fact in the masthead. The registry count is always true; the live check is
  // added only when it loaded, so an outage never prints a guess.
  return (
    <span aria-live="polite">
      <a href="/sources/" className="rail-link focus-industrial !text-xs md:!text-sm" title={rows ? `Last check ${lastCheckedLabel}` : undefined}>
        <span className="font-mono tabular-nums text-white">{registryActive}</span> active sources
      </a>
      {/* Size the pending line with the same font and wrapping as the usual result.
          Only the empty spacer gets a pseudo-element. No status is announced before the check. */}
      {rows === undefined && <span className="needs-js after:invisible after:content-[attr(data-size)]" data-size={CHECKED} aria-hidden="true" />}
      {rows && troubled === 0 && CHECKED}
      {rows && troubled > 0 && (
        <>
          , <span className="font-mono tabular-nums text-white">{counts.healthy}</span> checked in the last 12 hours
          {counts.stale > 0 && <>, <span className="font-mono tabular-nums text-warn">{counts.stale}</span> delayed</>}
          {unavailable > 0 && <>, <span className="font-mono tabular-nums text-brand-hover">{unavailable}</span> unavailable</>}
        </>
      )}
    </span>
  );
}
