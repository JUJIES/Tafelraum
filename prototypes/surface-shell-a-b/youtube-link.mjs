const youtubeVideoIdPattern = /^[a-zA-Z0-9_-]{11}$/;

export function youtubeLink(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("YouTube-Link fehlt.");
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("Bitte einen vollständigen YouTube-Link einfügen.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Bitte einen gültigen YouTube-Link einfügen.");
  }

  const host = parsed.hostname.toLocaleLowerCase("en-US").replace(/^www\./, "");
  let videoId = null;
  if (host === "youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (host === "youtube.com" || host === "m.youtube.com") {
    if (parsed.pathname === "/watch") videoId = parsed.searchParams.get("v");
    else {
      const [kind, id] = parsed.pathname.split("/").filter(Boolean);
      if (kind === "embed" || kind === "shorts" || kind === "live") videoId = id ?? null;
    }
  } else if (host === "youtube-nocookie.com") {
    const [kind, id] = parsed.pathname.split("/").filter(Boolean);
    if (kind === "embed") videoId = id ?? null;
  }

  if (!videoId || !youtubeVideoIdPattern.test(videoId)) {
    throw new Error("Der Link enthält keine unterstützte YouTube-Video-ID.");
  }
  return {
    provider: "youtube",
    url: `https://www.youtube.com/watch?v=${videoId}`,
    videoId,
  };
}

export function transcriptName(videoId) {
  return `YouTube-${videoId}.txt`;
}
