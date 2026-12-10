import React from "react";
import SaveButton from "./SaveButton.js";
import { useReadState } from "../hooks/useReadState.js";

export default function SaveArticleButton({ id, routeIds, title }: { id: string; routeIds: string[]; title: string }) {
  const { saved, toggleSaved, hydrated, storageBlocked } = useReadState();
  // A report can have more than one address. The feed treats them as one record, so this does too.
  const savedIds = routeIds.filter((routeId) => saved.has(routeId));

  return (
    <>
      <SaveButton
        labelled
        title={title}
        saved={savedIds.length > 0}
        disabled={!hydrated}
        onToggle={() => (savedIds.length ? savedIds : [id]).forEach(toggleSaved)}
      />
      {storageBlocked && savedIds.length > 0 && (
        <p role="status" className="basis-full text-xs text-text-2">This browser is blocking storage, so this save lasts only until you leave.</p>
      )}
    </>
  );
}
