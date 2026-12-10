import React from "react";

/** The bookmark control, shared by feed rows and the article page. */
export default function SaveButton({
  saved,
  onToggle,
  title,
  disabled,
  labelled,
}: {
  saved: boolean;
  onToggle: () => void;
  title: string;
  disabled?: boolean;
  /** Prints "Save" or "Saved" beside the mark, where there is room to read it. */
  labelled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={saved}
      aria-label={saved ? `Remove “${title}” from saved` : `Save “${title}” for later`}
      className={labelled ? "feed-save feed-save-labelled needs-js focus-industrial" : "feed-save needs-js focus-industrial"}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 3h14a1 1 0 0 1 1 1v17l-8-5-8 5V4a1 1 0 0 1 1-1z" />
      </svg>
      {labelled && <span>{saved ? "Saved" : "Save"}</span>}
    </button>
  );
}
