// The archive owns exchanges. Resolve the visible lesson and its current
// class and subject before retrieving related history for the agent.
export async function createLessonChats(files) {
  const exchanges = new Map((await files.histories()).map(record => [record.lessonId, record.messages]));
  function messages(id) {
    return exchanges.get(id) ?? [];
  }
  async function append(id, exchange) {
    const history = [...messages(id), exchange];
    await files.saveHistory(id, history);
    exchanges.delete(id); // Map insertion order tracks the most recent exchange.
    exchanges.set(id, history);
  }
  async function search(lessons, lessonId, scope, query, canRead = () => true) {
    if (!['lesson', 'series', 'subject'].includes(scope) || typeof query !== 'string' || query.length > 200) {
      throw Error('Wähle Stunde, Reihe oder Fach und einen kurzen Suchtext.');
    }
    const {lesson} = await lessons.archiveCommand('resolve', {lesson: lessonId});
    const selectors = {class: lesson.classId, subject: lesson.subjectId};
    if (scope === 'series') selectors.series = lesson.seriesId;
    const candidates = scope === 'lesson' ? [lesson] :
      (await lessons.archiveCommand('find', selectors)).lessons.filter(item => item.id !== lesson.id);
    const allowed = candidates.filter(item => canRead(item.id));
    const needle = query.trim().toLocaleLowerCase('de');
    const results = [];
    const visible = new Map(allowed.map(item => [item.id, item]));
    const excerpt = (text, limit) => {
      const offset = Math.max(0, text.toLocaleLowerCase('de').indexOf(needle) - 100);
      return text.slice(offset, offset + limit);
    };
    for (const id of [...exchanges.keys()].reverse()) {
      const item = visible.get(id);
      if (!item) continue;
      const hits = messages(item.id).filter(({question, answer}) =>
        [item.title, question, answer].some(value => value.toLocaleLowerCase('de').includes(needle)));
      if (hits.length) results.push({id: item.id, title: item.title, series: item.seriesName,
        excerpts: hits.slice(-3).map(({question, answer}) => ({question: excerpt(question, 400), answer: excerpt(answer, 900)}))});
      if (results.length === 5) break;
    }
    return {scope, limited: allowed.length !== candidates.length, matches: results};
  }
  return {messages, append, search};
}
