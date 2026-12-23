import { useCallback, useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { JsonValue } from "../../../../shared/live-canvas/protocol";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { applyInteractiveHtmlState, getInteractiveHtmlState, interactiveHtmlApplyPending, requestInteractiveHtmlState,
  resetInteractiveHtmlState, subscribeInteractiveHtmlState } from "./interactive-html-live";
import { unsavedInteractiveHtmlChanges, withInteractiveHtmlState, withoutInteractiveHtmlState,
  type InteractiveHtmlSessionStates, type StoredInteractiveHtmlState, type StoredInteractiveHtmlStates } from "./interactive-html-persistence";

export function useInteractiveHtmlSession(
  api: ExcalidrawImperativeAPI | null, lessonId: string,
  scheduleSnapshot: (states: StoredInteractiveHtmlStates) => void,
  setCanvasActionError: (message: string | null) => void,
) {
  const interactiveHtmlStatesRef = useRef<StoredInteractiveHtmlStates>({});
  const interactiveHtmlInitialStatesRef = useRef(new Map<string, JsonValue>());
  const interactiveHtmlCurrentStatesRef = useRef(new Map<string, JsonValue>());
  const interactiveHtmlPersistenceDisabledIdsRef = useRef(new Set<string>());
  const readyInteractiveHtmlIds = useRef(new Set<string>());
  const [, setInteractiveHtmlStateVersion] = useState(0);
  const [interactiveHtmlResetTarget, setInteractiveHtmlResetTarget] = useState<string | null>(null);

  const getStoredStates = useCallback(() => interactiveHtmlStatesRef.current, []);
  const replaceStoredStates = useCallback((states: StoredInteractiveHtmlStates) => {
    interactiveHtmlStatesRef.current = states;
    setInteractiveHtmlStateVersion(version => version + 1);
  }, []);
  const loadStoredStates = useCallback((states: StoredInteractiveHtmlStates) => {
    readyInteractiveHtmlIds.current.clear();
    replaceStoredStates(states);
  }, [replaceStoredStates]);
  const storeInteractiveHtmlStates = useCallback((states: StoredInteractiveHtmlStates) => {
    replaceStoredStates(states);
    scheduleSnapshot(states);
  }, [replaceStoredStates, scheduleSnapshot]);

  const getUnsavedInteractiveHtmlChanges = useCallback((approved?: InteractiveHtmlSessionStates): InteractiveHtmlSessionStates => {
    if (!api) return new Map();
    const activeInteractiveHtmlIds = new Set(api.getSceneElements().flatMap((element) => (
      isInteractiveHtmlMaterialElement(element) ? [element.id] : []
    )));
    const activeDisabledIds = new Set([...interactiveHtmlPersistenceDisabledIdsRef.current].filter((elementId) => (
      activeInteractiveHtmlIds.has(elementId)
    )));
    return unsavedInteractiveHtmlChanges(
      activeDisabledIds,
      interactiveHtmlInitialStatesRef.current,
      interactiveHtmlCurrentStatesRef.current,
      approved,
    );
  }, [api]);

  // Session-only answers participate in the revision guard and undo, never in the archive.
  const pendingTransfers = useRef(new Map<string, JsonValue>());
  const canSwapHtml = useCallback((id: string) =>
    !interactiveHtmlApplyPending(id) && !pendingTransfers.current.has(id), []);
  // The new frame publishes its defaults asynchronously after a reset.
  // This is not an edit and must not expire the replacement's undo receipt.
  const resetFrames = useRef(new Set<string>());
  const getAgentStates = useCallback((revisionOnly = false) => {
    const states = {...interactiveHtmlStatesRef.current};
    for (const id of interactiveHtmlPersistenceDisabledIdsRef.current) {
      const state = interactiveHtmlCurrentStatesRef.current.get(id);
      if (state !== undefined) states[id] = {state};
    }
    if (revisionOnly) for (const id of resetFrames.current) {
      if (interactiveHtmlCurrentStatesRef.current.get(id) === interactiveHtmlInitialStatesRef.current.get(id)) delete states[id];
    }
    return states;
  }, []);
  const commitHtml = useCallback((changes: Map<string, StoredInteractiveHtmlState | undefined>) => {
    if (!changes.size) return;
    const states = {...interactiveHtmlStatesRef.current};
    resetFrames.current.clear();
    for (const [id, entry] of changes) {
      if (!entry) resetFrames.current.add(id);
      if (interactiveHtmlPersistenceDisabledIdsRef.current.has(id)) {
        if (entry) {
          pendingTransfers.current.set(id, entry.state);
          interactiveHtmlCurrentStatesRef.current.set(id, entry.state);
        } else interactiveHtmlCurrentStatesRef.current.delete(id);
      } else if (entry) states[id] = entry;
      else delete states[id];
    }
    replaceStoredStates(states);
  }, [replaceStoredStates]);

  const canReplaceHtml = useCallback((elementId: string) => {
    if (!canSwapHtml(elementId)) return false;
    return !interactiveHtmlPersistenceDisabledIdsRef.current.has(elementId)
      || unsavedInteractiveHtmlChanges(new Set([elementId]),
        interactiveHtmlInitialStatesRef.current, interactiveHtmlCurrentStatesRef.current).size === 0;
  }, [canSwapHtml]);

  useEffect(() => subscribeInteractiveHtmlState((change) => {
    if (change.lessonId !== lessonId) return;
    // Source replacement and undo keep the element ID, but start a new frame
    // revision sequence. Rehydrate each fresh frame once, including after removal.
    if (change.stateRevision === 1) {
      interactiveHtmlInitialStatesRef.current.set(change.elementId, change.state);
    }
    interactiveHtmlCurrentStatesRef.current.set(change.elementId, change.state);
    if (!readyInteractiveHtmlIds.current.has(change.elementId)) {
      readyInteractiveHtmlIds.current.add(change.elementId);
      setInteractiveHtmlStateVersion(version => version + 1);
    }
    const transfer = pendingTransfers.current.get(change.elementId);
    if (change.stateRevision === 1 && transfer !== undefined) {
      pendingTransfers.current.delete(change.elementId);
      applyInteractiveHtmlState(change.elementId, transfer);
      return;
    }
    const stored = interactiveHtmlStatesRef.current[change.elementId];
    if (change.stateRevision === 1 && stored && applyInteractiveHtmlState(change.elementId, stored.state)) return;
    if (interactiveHtmlPersistenceDisabledIdsRef.current.has(change.elementId)) return;
    storeInteractiveHtmlStates(withInteractiveHtmlState(
      interactiveHtmlStatesRef.current,
      change.elementId,
      change.state,
    ));
  }), [lessonId, storeInteractiveHtmlStates]);

  const toggleInteractiveHtmlPersistence = useCallback((elementId: string) => {
    setCanvasActionError(null);
    if (!interactiveHtmlPersistenceDisabledIdsRef.current.has(elementId)) {
      interactiveHtmlPersistenceDisabledIdsRef.current.add(elementId);
      storeInteractiveHtmlStates(withoutInteractiveHtmlState(interactiveHtmlStatesRef.current, elementId));
      return;
    }
    interactiveHtmlPersistenceDisabledIdsRef.current.delete(elementId);
    const state = getInteractiveHtmlState(elementId);
    if (state === null) {
      requestInteractiveHtmlState(elementId);
      setCanvasActionError("Das interaktive Material ist noch nicht bereit.");
      return;
    }
    storeInteractiveHtmlStates(withInteractiveHtmlState(interactiveHtmlStatesRef.current, elementId, state));
  }, [setCanvasActionError, storeInteractiveHtmlStates]);

  const confirmInteractiveHtmlReset = useCallback(() => {
    if (!interactiveHtmlResetTarget) return;
    setCanvasActionError(null);
    if (!resetInteractiveHtmlState(interactiveHtmlResetTarget)) {
      setCanvasActionError("Das interaktive Material ist noch nicht bereit.");
    }
    setInteractiveHtmlResetTarget(null);
  }, [interactiveHtmlResetTarget, setCanvasActionError]);

  useEffect(() => {
    if (!interactiveHtmlResetTarget) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setInteractiveHtmlResetTarget(null);
    };
    window.addEventListener("keydown", closeOnEscape, true);
    return () => window.removeEventListener("keydown", closeOnEscape, true);
  }, [interactiveHtmlResetTarget]);

  return {
    getAgentStates, commitHtml, canSwapHtml, getStoredStates, replaceStoredStates, loadStoredStates, getUnsavedInteractiveHtmlChanges, canReplaceHtml,
    isHtmlReady: (id: string) => readyInteractiveHtmlIds.current.has(id),
    isHtmlRemembered: (id: string) => !interactiveHtmlPersistenceDisabledIdsRef.current.has(id),
    toggleInteractiveHtmlPersistence, interactiveHtmlResetTarget, setInteractiveHtmlResetTarget, confirmInteractiveHtmlReset,
  };
}
