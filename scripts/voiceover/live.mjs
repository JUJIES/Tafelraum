const endpoint = "wss://api.openai.com/v1/live/sessions";
const frameMs = 40;
const bytesPerMs = 48; // 24 kHz mono PCM16
const maximumMs = 175_000;

// Only retain known metering values. Provider messages may contain private fields.
function liveUsage(source) {
  const values = {};
  if (Number.isFinite(source?.seconds) && source.seconds >= 0) values.seconds = source.seconds;
  for (const key of ["total_tokens", "input_tokens", "output_tokens"]) {
    if (Number.isSafeInteger(source?.[key]) && source[key] >= 0) values[key] = source[key];
  }
  return Object.keys(values).length ? values : null;
}

// Keep the plain script authoritative for timing, alignment and transcript checks.
// Optional delivery notes belong only in the developer message sent to GPT-Live.
export function livePrompt(text, cues) {
  const plain = "Beginne sofort. Sprich auf Deutsch genau diesen Text wortgetreu ohne Zusätze und warte anschließend still: ";
  if (!cues?.some(c => c.direction !== undefined)) return plain + text;
  if (cues.map(c => c.text).join("\n\n") !== text || /[\[\]]/u.test(text))
    throw Error("Regieanweisungen erfordern einen eindeutigen Sprechertext ohne eckige Klammern.");
  const paragraphs = cues.map(({ text, direction }) => {
    if (direction === undefined) return text;
    if (typeof direction !== "string" || !direction.trim() || /[\[\]\r\n]/u.test(direction))
      throw Error("Ungültige Regieanweisung.");
    return "[" + direction.trim() + "] " + text;
  });
  return "Beginne sofort. Lies nur den deutschen Sprechertext wortgetreu, einmal und ohne Zusätze. "
    + "Eckige Klammern enthalten stumme Regieanweisungen für den jeweiligen Absatz. "
    + "Sprich sie nicht mit. Warte nach dem letzten Satz still.\n\n" + paragraphs.join("\n\n");
}

export async function recordLive({ text, cues, apiKey, voice = "flitz", model = "gpt-live-1.2", instructions, triggerPcm, maxSeconds = maximumMs / 1000 }) {
  if (![text, apiKey, voice, model].every(value => typeof value === "string" && value.trim()) ||
      !Number.isFinite(maxSeconds) || maxSeconds <= 0 || maxSeconds * 1000 > maximumMs ||
      (instructions !== undefined && typeof instructions !== "string") ||
      (triggerPcm !== undefined && (!Buffer.isBuffer(triggerPcm) || triggerPcm.length % 2))) {
    throw new Error("Ungültige Aufnahmeparameter.");
  }
  const cue = livePrompt(text, cues);
  const session = {
    model, instructions,
    audio: { format: { type: "audio/pcm", rate: 24000 }, output: { voice } },
    input: [{ type: "message", role: "developer", content: [{ type: "input_text", text: cue }] }],
  };
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(endpoint, { headers: { Authorization: "Bearer " + apiKey } });
    const chunks = [], events = [];
    const opened = Date.now();
    let transcript = "", bytes = 0, triggerOffset = 0, hasSound = false;
    let usage = null, deadline;
    let timer, started, lastWord, lastAudio = -Infinity, closing = false, done = false;
    let timeout = setTimeout(() => finish("Zeitlimit beim Verbindungsaufbau."), 15000);

    function finish(error) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      clearInterval(timer);
      socket.close();
      if (error) reject(new Error(error));
      else resolve({ pcm: Buffer.concat(chunks), transcript, events, seconds: bytes / 48000, usage });
    }

    function send(event) {
      try {
        socket.send(JSON.stringify(event));
      } catch {
        finish("Live-Verbindung unterbrochen.");
      }
    }

    function tick() {
      const elapsed = Date.now() - started;
      const playingTrigger = triggerOffset > 0 && triggerOffset < triggerPcm.length;
      if (!hasSound && elapsed >= 16500) return finish("Keine Live-Audioausgabe.");
      // Continue receiving buffered audio until the server confirms the close.
      if (!playingTrigger && hasSound && lastWord !== undefined && Date.now() - lastWord >= 2150 &&
          Date.now() - lastAudio >= 360 && transcript.length >= text.length * 0.85) {
        closing = true;
        clearInterval(timer);
        clearTimeout(timeout);
        timeout = setTimeout(() => finish("Live-Abschluss fehlt."), Math.min(4500, deadline - Date.now()));
        return send({ type: "session.close" });
      }
      const frame = Buffer.alloc(frameMs * bytesPerMs);
      if (playingTrigger || (triggerOffset === 0 && triggerPcm?.length && !hasSound && !transcript && elapsed >= 5500)) {
        triggerOffset += triggerPcm.copy(frame, 0, triggerOffset);
      }
      send({ type: "session.input_audio.append", audio: frame.toString("base64") });
    }

    socket.onopen = () => send({ type: "session.start", session });
    socket.onerror = socket.onclose = () => finish("Live-Verbindung unterbrochen.");
    socket.onmessage = ({ data }) => {
      if (done) return;
      try {
        if (typeof data !== "string" || data.length > 12_000_000) throw Error();
        const event = JSON.parse(data);
        switch (event.type) {
          case "error":
            return finish("Live-Aufnahme vom Dienst abgelehnt.");
          case "session.started": {
            const audio = event.session?.audio;
            if (started !== undefined || (audio?.output?.voice ?? voice) !== voice ||
                (audio?.format?.rate ?? 24000) !== 24000 || (audio?.format?.type ?? "audio/pcm") !== "audio/pcm") throw Error();
            started = Date.now();
            clearTimeout(timeout);
            const limit = Math.min(maxSeconds * 1000, Math.max(20000, text.length * 95 + 8000));
            deadline = started + limit;
            timeout = setTimeout(() => finish("Zeitlimit der Live-Aufnahme."), limit);
            timer = setInterval(tick, frameMs);
            break;
          }
          case "session.output_audio.delta": {
            if (started === undefined || typeof event.delta !== "string") throw Error();
            const chunk = Buffer.from(event.delta, "base64");
            bytes += chunk.length;
            if (!chunk.length || chunk.length % 2 || chunk.toString("base64") !== event.delta ||
                bytes > maximumMs * bytesPerMs) throw Error();
            // Live may stream silence before speech. Keep its samples for the clock.
            // The final audio can trail the transcript. A background noise floor
            // must not keep the session open indefinitely.
            for (let i = 0; i < chunk.length; i += 2) {
              const amplitude = Math.abs(chunk.readInt16LE(i));
              if (amplitude > 32) hasSound = true;
              if (amplitude > 520) { // approximately -36 dBFS
                lastAudio = Date.now();
                break;
              }
            }
            chunks.push(chunk);
            break;
          }
          case "session.output_transcript.delta":
            if (started === undefined || typeof event.delta !== "string" || events.length >= 16384 ||
                transcript.length + event.delta.length > 65536) throw Error();
            transcript += event.delta;
            lastWord = Date.now();
            events.push([Number.isFinite(event.start_ms) ? event.start_ms : null,
              Number.isFinite(event.end_ms) ? event.end_ms : null, event.delta, lastWord - opened, bytes / bytesPerMs]);
            break;
          case "session.usage.updated":
            usage = liveUsage(event.usage) ?? usage;
            break;
          case "session.closed":
            usage = liveUsage(event.session?.usage) ?? liveUsage(event.usage) ?? usage;
            return finish(closing ? undefined : "Live-Aufnahme vorzeitig beendet.");
        }
      } catch {
        finish("Ungültige Live-Antwort.");
      }
    };
  });
}
