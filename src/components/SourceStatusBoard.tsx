/* global AbortController */
import React, { useCallback, useEffect, useState } from "react";
import { isSourceHealth, statusLabel, type SourceHealth } from "./SourceHealthReceipt.js";
import { fetchSourceHealth } from "../lib/fetchSourceHealth.js";
import { displayedSourceHealth, newestItemDate, receiptStatus, type ReceiptStatus } from "../lib/source-health.js";

export interface BoardSource {
  sourceKey: string;
  name: string;
  entitySlug: string;
  officialUrl: string;
  domain: string;
  publishedCount: number;
}

type Receipts =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "live"; rows: Map<string, SourceHealth & { status: ReceiptStatus }>; readAt: string };

const NOT_LOADED = "Not loaded";

function utcTime(value: string | null): string {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(value));
}

function tone(status: ReceiptStatus): "ok" | "warn" | "bad" {
  if (status === "healthy") return "ok";
  return status === "failing" ? "bad" : "warn";
}

export default function SourceStatusBoard({ sources }: { sources: BoardSource[] }) {
  const [receipts, setReceipts] = useState<Receipts>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchSourceHealth(controller.signal, { fresh: attempt > 0 })
      .then(({ read_at: readAt, sources: found }) => {
        const rows = found.filter(isSourceHealth);
        if (!rows.length) throw new Error("invalid receipts");
        setReceipts({
          state: "live",
          readAt,
          rows: new Map(rows.filter((row) => row.active).map((row) => [row.source_key, {
            ...row,
            status: receiptStatus(displayedSourceHealth(row.health, row.last_success_at), row.consecutive_failures),
          }])),
        });
      })
      .catch(() => { if (!controller.signal.aborted) setReceipts({ state: "unavailable" }); });
    return () => controller.abort();
  }, [attempt]);

  const reload = useCallback(() => {
    setReceipts({ state: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  const live = receipts.state === "live" ? receipts : null;
  const statuses = live ? sources.map((source) => live.rows.get(source.sourceKey)?.status ?? "pending") : null;
  const figure = (matches: (status: ReceiptStatus) => boolean) => (statuses ? statuses.filter(matches).length : NOT_LOADED);
  const attention = sources.filter((_, index) => statuses && statuses[index] !== "healthy");
  const waiting = receipts.state === "loading";

  return (
    <>
      <dl className="status-figures">
        <div><dt>Active sources</dt><dd>{sources.length}</dd></div>
        <div className="needs-js"><dt>Checked in the last 12 hours</dt><dd>{waiting ? "…" : figure((s) => s === "healthy")}</dd></div>
        <div className="needs-js"><dt>Delayed</dt><dd>{waiting ? "…" : figure((s) => s === "stale")}</dd></div>
        <div className="needs-js"><dt>Failing or unavailable</dt><dd>{waiting ? "…" : figure((s) => s !== "healthy" && s !== "stale")}</dd></div>
      </dl>

      <div className="needs-js status-line">
        <p role="status">
          {waiting && "Checking live status."}
          {receipts.state === "unavailable" && "Live status is unavailable. The list of sources below is still current."}
          {live && attention.length === 0 && "No source needs attention."}
          {live && attention.length > 0 && (
            <>
              Needs attention:{" "}
              {attention.map((source, index) => (
                <React.Fragment key={source.sourceKey}>
                  {index > 0 && ", "}
                  <a href={`#${source.sourceKey}`} className="focus-industrial">{source.name}</a>
                </React.Fragment>
              ))}
              .
            </>
          )}
        </p>
        {!waiting && (
          <button type="button" className="feed-notice-action focus-industrial" onClick={reload}>
            {live ? "Reload status" : "Try again"}
          </button>
        )}
        {live && <span className="font-mono text-xs text-text-2">Read {utcTime(live.readAt)} UTC</span>}
      </div>

      <div className="status-ledger">
        <div className="status-head needs-js" aria-hidden="true">
          <span>Source</span>
          <span>Status</span>
          <span>Last check, UTC</span>
          <span>Last success, UTC</span>
          <span>Newest item</span>
          <span>Records</span>
          <span>Failures in a row</span>
        </div>
        <ul>
          {sources.map((source) => {
            const row = live?.rows.get(source.sourceKey);
            const status = row?.status;
            const pending = waiting ? "…" : NOT_LOADED;
            return (
              <li key={source.sourceKey} id={source.sourceKey} className="status-row" data-tone={status ? tone(status) : undefined}>
                <div className="status-name">
                  <h3><a href={`/entities/${source.entitySlug}/`} className="focus-industrial">{source.name}</a></h3>
                  <a href={source.officialUrl} target="_blank" rel="noopener noreferrer" className="feed-source focus-industrial" aria-label={`Official source for ${source.name} on ${source.domain}`}>
                    {source.domain}
                  </a>
                </div>
                <p className="status-word needs-js">
                  {status ? statusLabel(status) : waiting ? "Checking" : live ? "No receipt yet" : NOT_LOADED}
                </p>
                <dl className="needs-js">
                  <div><dt>Last check, UTC</dt><dd>{row ? utcTime(row.last_checked_at) : pending}</dd></div>
                  <div><dt>Last success, UTC</dt><dd>{row ? utcTime(row.last_success_at) : pending}</dd></div>
                  <div><dt>Newest item</dt><dd>{row ? (row.last_item_at ? newestItemDate(row.last_item_at) : "Not recorded") : pending}</dd></div>
                  <div><dt>Records</dt><dd>{source.publishedCount.toLocaleString("en-US")}</dd></div>
                  <div><dt>Failures in a row</dt><dd>{row ? row.consecutive_failures : pending}</dd></div>
                </dl>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
