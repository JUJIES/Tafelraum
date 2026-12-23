// The private exchange owns these observations. Keep both ends of a long turn
// and never copy model input, tool arguments, output text, or attachments here.
const eventLimit = 64;
export const diagnosticTurnLimit = 24;
const nativeItems = new Set([
  'commandExecution', 'fileChange', 'imageView', 'imageGeneration', 'codeMode', 'codeModeExecution',
  'dynamicToolCall', 'mcpToolCall', 'webSearch', 'contextCompaction', 'agentMessage',
]);
export const diagnosticId = value => typeof value === 'string'
  && /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|(?:call|req|item|fc|cm|msg|rs|resp|tool|ws)_[a-zA-Z0-9_-]{1,96})$/.test(value) ? value : undefined;

export function startTurnDiagnostics(identity) {
  const start = performance.now();
  const entry = {version: 1, startedAt: new Date().toISOString(), ...identity, events: [], eventCounts: {}, omittedEvents: 0};
  const sinceStart = () => Math.round(performance.now() - start);
  let currentCall;
  function event(kind, fields = {}) {
    const row = {kind, atMs: sinceStart(), ...fields};
    entry.eventCounts[kind] = (entry.eventCounts[kind] ?? 0) + 1;
    if (entry.events.length === eventLimit) {
      entry.events.splice(eventLimit / 2, 1);
      entry.omittedEvents++;
    }
    entry.events.push(row);
    return row;
  }
  return {
    event,
    native(item) {
      if (!nativeItems.has(item.type)) return;
      const {id, type, durationMs, status, exitCode} = item;
      event('native-item', {type, itemId: diagnosticId(id),
        durationMs: Number.isSafeInteger(durationMs) ? durationMs : undefined,
        status: ['completed', 'failed', 'declined', 'inProgress', 'interrupted'].includes(status) ? status : undefined,
        exitCode: Number.isSafeInteger(exitCode) ? exitCode : undefined});
    },
    call({callId: id, tool, arguments: args}, schemas, reviewer = false) {
      // Only record names and actions declared by the host. Arguments are private.
      const schema = schemas.get(tool);
      const name = schemas.has(tool) ? tool : 'unknown';
      const value = args?.action ?? args?.scope;
      const allowed = schema?.properties?.action?.enum ?? schema?.properties?.scope?.enum;
      const action = typeof value === 'string' && allowed?.includes(value) ? value : undefined;
      const row = event('tool', {...(reviewer && {reviewer: true}), callId: diagnosticId(id), name, action});
      currentCall = row.callId;
      return (outcome, fields) => {
        Object.assign(row, {outcome, durationMs: sinceStart() - row.atMs}, fields);
        currentCall = undefined;
      };
    },
    effect({id, status}) {
      event('effect', {effectId: diagnosticId(id), callId: currentCall, status});
    },
    offer(id) { event('offer', {artifactId: diagnosticId(id), callId: currentCall}); },
    usage(tokens, breakdown) { entry.tokens = tokens; if (breakdown) entry.tokenBreakdown = breakdown; },
    snapshot(outcome) {
      return structuredClone({...entry, outcome, durationMs: sinceStart()});
    },
  };
}
