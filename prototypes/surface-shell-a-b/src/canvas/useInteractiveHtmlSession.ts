import { useCallback, useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { JsonValue } from "../../../../shared/live-canvas/protocol";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { applyInteractiveHtmlState, getInteractiveHtmlState, interactiveHtmlApplyPending, requestInteractiveHtmlState,
  resetInteractiveHtmlState, subscribeInteractiveHtmlState } from "./interactive-html-live";
import { countUnsavedInteractiveHtmlChanges, withInteractiveHtmlState, withoutInteractiveHtmlState,
  type StoredInteractiveHtmlStates } from "./interactive-html-persistence";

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

  const getUnsavedInteractiveHtmlChangeCount = useCallback(() => {
    if (!api) return 0;
    const activeInteractiveHtmlIds = new Set(api.getSceneElements().flatMap((element) => (
      isInteractiveHtmlMaterialElement(element) ? [element.id] : []
    )));
    const activeDisabledIds = new Set([...interactiveHtmlPersistenceDisabledIdsRef.current].filter((elementId) => (
      activeInteractiveHtmlIds.has(elementId)
    )));
    return countUnsavedInteractiveHtmlChanges(
      activeDisabledIds,
      interactiveHtmlInitialStatesRef.current,
      interactiveHtmlCurrentStatesRef.current,
    );
  }, [api]);

  const canReplaceHtml = useCallback((elementId: string) => {
    if (interactiveHtmlApplyPending(elementId)) return false;
    return !interactiveHtmlPersistenceDisabledIdsRef.current.has(elementId)
      || countUnsavedInteractiveHtmlChanges(new Set([elementId]),
        interactiveHtmlInitialStatesRef.current, interactiveHtmlCurrentStatesRef.current) === 0;
  }, []);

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
    getStoredStates, replaceStoredStates, loadStoredStates, getUnsavedInteractiveHtmlChangeCount, canReplaceHtml,
    isHtmlReady: (id: string) => readyInteractiveHtmlIds.current.has(id),
    isHtmlRemembered: (id: string) => !interactiveHtmlPersistenceDisabledIdsRef.current.has(id),
    toggleInteractiveHtmlPersistence, interactiveHtmlResetTarget, setInteractiveHtmlResetTarget, confirmInteractiveHtmlReset,
  };
}
