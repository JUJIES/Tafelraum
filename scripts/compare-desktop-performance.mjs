// Local, read-only analysis. Pass one or more explicitly selected desktop reports.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const round = value => Math.round(value * 10) / 10;
const ratio = (count, time, scale) => time ? round(count * scale / time) : null;
const max = numbers => numbers.length ? Math.max(...numbers) : null;
const p95 = values => values.sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1] ?? null;
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const groups = ['catalog', 'board', 'assets', 'materials', 'write', 'other'];

export function summarize(text) {
  // The host may be writing the last line when a live report is inspected.
  const lines = text.slice(0, text.lastIndexOf('\n') + 1).trimEnd().split('\n');
  const [header, ...rows] = lines.map(line => JSON.parse(line));
  if (header.schema !== 1 || !rows.length || rows.length > 1900) throw Error('Expected a desktop report with complete samples.');
  const visible = rows.filter(row => row.frames > 0);
  const events = rows.flatMap(row => row.events);
  const motion = sum(visible, 'motionMs');
  const time = sum(visible, 'frameMs');
  const cpus = visible.map(row => row.systemCpu).filter(Number.isFinite);
  const spikes = visible.filter(row => row.over50).sort((a, b) => b.worst - a.worst).slice(0, 5);
  const readyEvents = events.filter(e => e.phase === 'ready');
  const ready = readyEvents[0];
  function sinceReady(row) {
    const previous = readyEvents.findLast(e => e.at <= row.worstAt);
    return previous ? row.worstAt - previous.at : null;
  }
  // The slow frame can straddle two samples or end before a long phase
  // gets reported. Compare intervals across the whole recording.
  function overlaps(row) {
    const matching = events.filter(e => e.ms > 0 && e.at > row.worstAt - row.worst && e.at - e.ms < row.worstAt);
    return [...new Set(matching.map(e => e.phase))].join(', ');
  }
  let switchStart;
  const switches = [];
  for (const event of events) {
    if (event.phase === 'switch') switchStart = event.at - event.ms;
    if (event.phase === 'ready' && switchStart !== undefined) {
      switches.push(event.at - switchStart);
      switchStart = undefined;
    }
  }
  switches.sort((a, b) => a - b);
  const mid = Math.floor(switches.length / 2);
  return {
    version: header.version, build: header.build, host: header.desktop ? 'desktop' : 'browser',
    startup: header.startup, completed: rows.at(-1).stopped,
    window: rows[0].width + '×' + rows[0].height, lessons: max(rows.map(r => r.lessons)),
    maxInitialElements: max(rows.map(r => r.elements)), observedSeconds: round(time / 1000),
    firstSceneMs: header.startup && ready ? header.navigationMs + ready.at : null,
    completedSwitches: switches.length,
    switchToReadyMedianMs: !switches.length ? null : switches.length % 2 ? switches[mid] : (switches[mid - 1] + switches[mid]) / 2,
    switchToReadyP95Ms: p95(switches), switchToReadyMaxMs: max(switches),
    maxServerLoopDelayMs: max(rows.map(r => r.loopDelayMs).filter(Number.isFinite)),
    fps: ratio(sum(visible, 'frames'), time, 1000), motionFps: ratio(sum(visible, 'motionFrames'), motion, 1000),
    motionSeconds: round(motion / 1000), motionGaps50PerMinute: ratio(sum(visible, 'motionSlow'), motion, 60000),
    gaps33: sum(visible, 'over33'), gaps50: sum(visible, 'over50'), gaps100: sum(visible, 'over100'),
    gaps50PerMinute: ratio(sum(visible, 'over50'), time, 60000),
    worstGapMs: max(visible.map(r => r.worst)), maxInputToFrameMs: max(visible.map(r => r.inputMax)),
    systemCpuP95: p95(cpus), serverCpuP95: p95(visible.map(r => r.serverCpu)), serverPeakMB: max(rows.map(r => r.serverMB)),
    ...Object.fromEntries(['catalog', 'merge', 'board', 'switch', 'ready', 'imageLocal', 'imageArchive', 'imageCache', 'imageWait'].map(phase =>
      [phase + 'MaxMs', max(events.filter(e => e.phase === phase).map(e => e.ms))])),
    ...Object.fromEntries(groups.map(group => ['server_' + group + 'MaxMs',
      max(rows.map(r => r.requests[group]?.max).filter(Number.isFinite))])),
    spikes: spikes.map(r => ({atMs: r.worstAt, gapMs: r.worst, systemCpu: r.systemCpu, serverCpu: r.serverCpu,
      serverLoopMs: r.loopDelayMs, room: r.room, assistantBusy: r.assistantBusy,
      serverMB: r.serverMB, freeMB: r.freeMB, motionGaps: r.motionSlow,
      sinceReadyMs: sinceReady(r), overlap: overlaps(r),
      phases: r.events.map(e => e.phase + ' ' + e.ms + 'ms').join(', '),
      archive: groups.filter(key => r.requests[key]).map(key => key + ' ' + r.requests[key].max + 'ms').join(', ')})),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2);
  if (!paths.length) throw Error('Specify one or more run-*.jsonl files in comparison order.');
  const reports = await Promise.all(paths.map(async path => summarize(await readFile(path, 'utf8'))));
  const table = {};
  reports.forEach(({spikes, ...metrics}, i) => {
    for (const [key, value] of Object.entries(metrics)) (table[key] ??= {})['Run ' + (i + 1)] = value ?? '–';
  });
  console.table(table);
  reports.forEach(({spikes}, i) => {
    console.log('Run', i + 1, '· largest frame gaps and activity in the same sampling window');
    console.table(spikes);
  });
}
