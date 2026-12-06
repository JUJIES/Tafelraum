// One connection owns the teacher's local exchanges. Only retrieve other
// lessons after resolving their current class and subject in the archive.
export function createLessonChats() {
  const exchanges = new Map();
  function messages(id) {
    return exchanges.get(id) ?? [];
  }
  function append(id, question, answer, sources) {
    const history = messages(id);
    history.push({question, answer, sources});
    exchanges.delete(id); // Map insertion order tracks the most recent exchange.
    exchanges.set(id, history);
  }
  async function search(lessons, lessonId, scope, query) {
    if (!['series', 'subject'].includes(scope) || typeof query !== 'string' || query.length > 200) {
      throw Error('Wähle Reihe oder Fach und einen kurzen Suchtext.');
    }
    const {lesson} = await lessons.archiveCommand('resolve', {lesson: lessonId});
    const selectors = {class: lesson.classId, subject: lesson.subjectId};
    if (scope === 'series') selectors.series = lesson.seriesId;
    const {lessons: candidates} = await lessons.archiveCommand('find', selectors);
    const needle = query.trim().toLocaleLowerCase('de');
    const results = [];
    const visible = new Map(candidates.map(item => [item.id, item]));
    const excerpt = (text, limit) => {
      const offset = Math.max(0, text.toLocaleLowerCase('de').indexOf(needle) - 100);
      return text.slice(offset, offset + limit);
    };
    for (const id of [...exchanges.keys()].reverse()) {
      const item = visible.get(id);
      if (!item || id === lessonId) continue;
      const hits = messages(item.id).filter(({question, answer}) =>
        [item.title, question, answer].some(value => value.toLocaleLowerCase('de').includes(needle)));
      if (hits.length) results.push({id: item.id, title: item.title, series: item.seriesName,
        excerpts: hits.slice(-3).map(({question, answer}) => ({question: excerpt(question, 400), answer: excerpt(answer, 900)}))});
      if (results.length === 5) break;
    }
    return results;
  }
  return {messages, append, search, clear: () => exchanges.clear()};
}
