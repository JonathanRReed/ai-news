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
        onToggle={() => toggleSaved(savedIds.length ? savedIds : [id])}
      />
      {storageBlocked && (
        <p role="status" className="basis-full text-xs text-text-2">This browser could not store your changes to saved stories. They may last only until you leave.</p>
      )}
    </>
  );
}
