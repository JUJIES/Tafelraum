#!/bin/bash
# Prepare the portable hardware acceptance kit on a Mac with FFmpeg.
set -eu
root="$(cd "$(dirname "$0")/../.." && pwd)"
dest="$root/output/room-display-probe"
bash "$root/scripts/room-display-probe/build.sh"
ffmpeg -nostdin -loglevel error -y -f lavfi -i testsrc2=size=640x360:rate=25 \
  -f lavfi -i sine=frequency=440:sample_rate=44100 -t 6 -af volume=0.25 \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart "$dest/Testvideo.mp4"
cat > "$dest/Browserprobe.html" <<'HTML'
<!doctype html><html lang="de"><meta charset="utf-8"><title>Room-Hub · Browserprobe</title>
<style>body{margin:0;background:#14181c;color:white;font:1rem system-ui;display:grid;min-height:100vh;place-content:center}video{width:min(90vw,1024px)}</style>
<main><h1>Browserprobe</h1><video src="Testvideo.mp4" controls loop playsinline></video></main></html>
HTML
cp "$root/scripts/room-display-probe/Hub-Abnahme.txt" "$dest/"
ditto -c -k --sequesterRsrc --keepParent "$dest" "$root/output/Room-Hub-Test.zip"
