import { useEffect, useMemo, useRef, useState, type MouseEvent, type KeyboardEvent } from "react";
import type { LessonClass, TestLesson } from "./lesson-catalog";

// Keep the open board independent of the temporary selection. Always act in tree order.
export function useArchiveLessonSelection(group: LessonClass) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const series = useMemo(() => group.subjects.flatMap(subject => subject.series), [group]);
  const lessons = useMemo(() => series.flatMap(unit => unit.lessons), [series]);
  const selected = useMemo(() => ids.size ? lessons.filter(lesson => ids.has(lesson.id)) : [], [lessons, ids]);

  function clear() {
    anchor.current = null;
    setIds(current => current.size ? new Set() : current);
  }
  useEffect(() => {
    if (selected.length !== ids.size) clear();
  }, [selected.length, ids]);

  function click(event: MouseEvent<HTMLButtonElement>, lesson: TestLesson) {
    event.currentTarget.focus({ preventScroll: true });
    const additive = event.metaKey || event.ctrlKey;
    if (!additive && !event.shiftKey) {
      clear();
      anchor.current = lesson.id;
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    const next = new Set(ids);
    // Only the visible slice of a long unit is mounted. Include offscreen rows too.
    const visibleIds = () => {
      const tree = event.currentTarget.closest(".archive-tree")!;
      const expanded = new Set(Array.from(tree.querySelectorAll<HTMLElement>("[data-series-id]"))
        .filter(row => !row.closest("details:not([open])")).map(row => row.dataset.seriesId));
      return series.flatMap(unit => expanded.has(unit.id) ? unit.lessons.map(row => row.id) : []);
    };
    if (event.shiftKey) {
      const visible = visibleIds();
      const end = visible.indexOf(lesson.id);
      let start = visible.indexOf(anchor.current ?? "");
      if (start < 0) {
        start = end;
        anchor.current = lesson.id;
      }
      if (!additive) next.clear();
      for (const id of visible.slice(Math.min(start,end), Math.max(start,end)+1)) next.add(id);
    } else {
      if (!ids.size && anchor.current && visibleIds().includes(anchor.current)) next.add(anchor.current);
      if (next.has(lesson.id)) next.delete(lesson.id);
      else next.add(lesson.id);
      anchor.current = next.size ? lesson.id : null;
    }
    setIds(next);
    return true;
  }

  function markClass() {
    setIds(new Set(lessons.map(lesson => lesson.id)));
    anchor.current = lessons[0]?.id ?? null;
  }

  function selectAll(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "a" ||
        !(event.target instanceof Element && event.target.closest(".archive-sortable")) ||
        event.target.closest("input,textarea,[contenteditable]")) return false;
    event.preventDefault();
    event.stopPropagation();
    markClass();
    return true;
  }

  return { ids, selected, clear, click, selectAll, markClass };
}
