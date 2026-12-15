import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mediaRuntime} from './host-layout.mjs';
import {join} from 'node:path';
import {withMaterialSnapshot} from './workspace-material.mjs';
import {decodeAudio, maxSourceBytes, maxClipSeconds} from './listen-audio.mjs';

const exec = promisify(execFile);
class ClipError extends Error {}
const maxFrames = 12;
const maxFrameBytes = 512 * 1024;
const format = 'mov';
const maxPixels = 16777216;
const parameters = ['-max_pixels', String(maxPixels), '-v', 'error', '-protocol_whitelist', 'file,pipe', '-f', format];
const options = {env:{PATH:'/usr/bin:/bin'}, timeout:15000, maxBuffer:maxFrameBytes};

export async function viewVideo(workspace, stagingRoot, args, cancellation, audioInput) {
  const {path, startSeconds = 0, durationSeconds, fps, modalities = ['image']} = args;
  if (!mediaRuntime || !stagingRoot) throw Error('Lokale Videoanalyse ist nicht verfügbar.');
  if (Object.keys(args).some(key => !['path','startSeconds','durationSeconds','fps','modalities'].includes(key))
    || typeof path !== 'string' || !/\.mp4$/i.test(path) || path.includes('\0')
    || !Number.isFinite(startSeconds) || startSeconds < 0
    || (durationSeconds !== undefined && (!Number.isFinite(durationSeconds) || durationSeconds < 0.01))
    || (fps !== undefined && (!Number.isFinite(fps) || fps <= 0 || fps > 12))
    || !Array.isArray(modalities) || modalities.length !== new Set(modalities).size
    || modalities.some(m => !['image','audio'].includes(m))) throw Error('Ungültiger MP4-Ausschnitt.');
  const audio = modalities.includes('audio');
  if (audio && !audioInput) throw Error('Das Modell unterstützt hier keinen Ton. Wähle nur Bilder.');
  const signal = AbortSignal.any([cancellation, AbortSignal.timeout(45000)]);
  return withMaterialSnapshot({sourceRoot:workspace, sourcePath:path, stagingRoot, signal,
    packageFolder:false, maxBytes:maxSourceBytes, timeout:30000}, async source => {
    try {
      const probe = await exec(join(mediaRuntime, 'ffprobe'), [...parameters, '-show_entries',
        'format=duration:stream=codec_type,width,height:stream_disposition=attached_pic','-of','json',source], {...options,signal});
      const {format:info, streams} = JSON.parse(probe.stdout);
      const total = Number(info.duration);
      const video = streams.find(item => item.codec_type === 'video' && !item.disposition?.attached_pic);
      const hasAudio = streams.some(item => item.codec_type === 'audio');
      if (!video || !Number.isFinite(total) || total <= 0 || video.width * video.height > maxPixels) throw Error();
      const duration = Math.min(durationSeconds ?? total, total - startSeconds);
      if (duration <= 0) throw new ClipError('Der Ausschnitt liegt außerhalb des Videos.');
      if (audio && (!hasAudio || duration > maxClipSeconds)) throw new ClipError(hasAudio
        ? 'Wähle für den Ton einen Ausschnitt von höchstens 180 Sekunden.' : 'Das Video hat keine Tonspur.');
      const count = !modalities.includes('image') ? 0 : fps ? Math.ceil(duration * fps) : Math.min(6, Math.ceil(duration));
      if (count > maxFrames) throw new ClipError('Höchstens 12 Bilder pro Aufruf. Wähle weniger fps oder einen kürzeren Ausschnitt.');
      const frames = [];
      const times = [];
      for (let i = 0; i < count; i++) {
        const second = startSeconds + (fps ? i / fps : i * duration / count);
        const {stdout} = await exec(join(mediaRuntime, 'ffmpeg'), ['-nostdin', ...parameters,
          '-threads','2','-ss', second.toFixed(6), '-i', source, '-map', '0:V:0', '-an', '-frames:v','1',
          '-vf',"scale='min(iw,768)':'min(ih,768)':force_original_aspect_ratio=decrease", '-threads','1',
          '-c:v','mjpeg','-q:v','4','-f','image2pipe','pipe:1'], {...options,signal,encoding:'buffer'});
        if (!stdout.length) continue;
        times.push(second);
        frames.push({type:'inputImage',imageUrl:'data:image/jpeg;base64,' + stdout.toString('base64')});
      }
      if (count && !frames.length) throw Error();
      const sound = audio ? await decodeAudio(source, format, startSeconds, duration, signal) : [];
      signal.throwIfAborted();
      return [{type:'inputText',text:JSON.stringify({durationSeconds:total, hasAudio, width:video.width, height:video.height,
        frameSeekSeconds:times, ...(audio && {audioStartSeconds:startSeconds, audioRequestedSeconds:duration})})}, ...frames, ...sound];
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ClipError) throw error;
      throw Error('MP4 konnte nicht gelesen werden. Prüfe Format und Ausschnitt.');
    }
  });
}
