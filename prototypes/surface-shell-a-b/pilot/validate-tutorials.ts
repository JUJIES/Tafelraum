import type { Tutorial } from './tutorial';

export function validateTutorials(modules: Record<string, Tutorial>) {
  const tutorials = Object.values(modules).sort(
    (a, b) =>
      (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
      a.id.localeCompare(b.id, 'en'),
  );

  function checkIds(ids: string[], label: string) {
    if (
      !ids.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== 'string' || !/^[a-zA-Z][\w-]*$/.test(id))
    )
      throw Error('Invalid or duplicate IDs in ' + label);
  }
  checkIds(
    tutorials.map((t) => t.id),
    'tutorials',
  );
  for (const [path, lesson] of Object.entries(modules)) {
    if (path !== './tutorials/' + lesson.id + '/index.ts')
      throw Error('Folder must match tutorial ID ' + lesson.id);
    checkIds(
      lesson.chapters.map((c) => c.id),
      lesson.id,
    );
    const cues = lesson.chapters.flatMap((c) => c.cues);
    checkIds(cues, lesson.id);
    for (const [cue, starts] of Object.entries(lesson.sentenceStarts ?? {})) {
      if (!cues.includes(cue) || !Array.isArray(starts) ||
          starts.length !== lesson.lines[cue]?.split(/(?<=[.!?]) /).length - 1 ||
          starts.some((ms, i) => !Number.isInteger(ms) || ms <= (starts[i - 1] ?? 0)))
        throw Error('Invalid sentenceStarts for ' + cue + ' in ' + lesson.id);
    }
    const { pauseAfterMs } = lesson;
    if (pauseAfterMs !== undefined) {
      if (
        !pauseAfterMs || typeof pauseAfterMs !== 'object' || Array.isArray(pauseAfterMs) ||
        Object.entries(pauseAfterMs).some(([cue, ms]) =>
          !cues.includes(cue) || typeof ms !== 'number' || !Number.isInteger(ms) || ms < 0 || ms > 10000
        )
      )
        throw Error('Invalid pauseAfterMs in ' + lesson.id);
    }
    if (cues.some((id) => ['welcome', 'preparing', 'error'].includes(id)))
      throw Error('Reserved player cue in ' + lesson.id);
    if (lesson.chapters.some((c) => !c.cues.length) || cues.some((cue) => !Object.hasOwn(lesson.lines, cue)))
      throw Error('Missing chapter cues in ' + lesson.id);
    if (
      Object.keys(lesson.audio).length &&
      cues.some((cue) => lesson.lines[cue] && !lesson.audio['./audio/' + cue + '.mp3'])
    )
      throw Error('Missing recordings in ' + lesson.id);
  }

  return tutorials;
}
