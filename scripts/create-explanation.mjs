// The author script runs only in the HTML sandbox, never with Node permissions.
import {constants} from 'node:fs';
import {lstat, open, readFile, writeFile, copyFile, mkdir, rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {checkInteractiveMaterial} from './check-interactive-material.mjs';
import {prepareNarration} from './lesson-audio.mjs';
import {interactiveMaterialMaxBytes, interactiveMaterialMaxFiles} from '../prototypes/surface-shell-a-b/interactive-material.mjs';

const player = fileURLToPath(new URL('../docs/agent-video/player/', import.meta.url));
const usage = 'Tafelraum · node scripts/create-explanation.mjs QUELLE.js ZIELORDNER "Titel" [SPRACHORDNER] [--image DATEI ...]\nSprechertext anzeigen: node scripts/create-explanation.mjs --text QUELLE.js';

export function readScenes(source) {
  const block = source.split('/* scenes */');
  const parts = block[1]?.split('/* /scenes */');
  if (block.length !== 2 || parts.length !== 2) throw Error('Genau ein markierter Szenenblock erforderlich.');
  const scenes = JSON.parse(parts[0]);
  if (!Array.isArray(scenes) || !scenes.length || scenes.length > 200) throw Error('1 bis 200 Szenen erwartet.');
  for (const [i, scene] of scenes.entries()) {
    if (!scene || ![scene.title, scene.text].every(t => typeof t === 'string' && t.trim())
        || scene.title.length > 100 || scene.text.length > 210
        || !Number.isFinite(scene.seconds) || scene.seconds <= 0) {
      throw Error('Szene '+(i+1)+': Titel, kurzer Sprechertext (bis 210 Zeichen) und positive Dauer erforderlich.');
    }
    if (scene.series !== undefined && (i !== 0 || scene.series !== 'language-bites'))
      throw Error('Serienprofil nur in der ersten Szene als language-bites angeben.');
    if (scene.pauseAt !== undefined && !(Number.isFinite(scene.pauseAt) && scene.pauseAt > 0 && scene.pauseAt < 1))
      throw Error('Szene '+(i+1)+': Ungültiger Aufgabenstopp.');
    if (scene.captions !== undefined) {
      // Character offsets keep the spoken script canonical, even for repeated words.
      if (scene.reveal !== undefined || !Array.isArray(scene.captions) || !scene.captions.length ||
          scene.captions.some((mark,j,list) => !Array.isArray(mark) || mark.length !== 2 ||
            !Number.isFinite(mark[0]) || !Number.isInteger(mark[1]) || mark[0] >= 1 || mark[1] >= scene.text.length ||
            (j === 0 ? mark[0] !== 0 || mark[1] !== 0 :
              mark[0] <= list[j-1][0] || mark[1] <= list[j-1][1] ||
              !/\s/.test(scene.text[mark[1]-1]) || /\s/.test(scene.text[mark[1]]))))
        throw Error('Szene '+(i+1)+': Ungültige Untertitelmarken.');
    }
    const cue = scene.reveal;
    if (cue !== undefined && (!Array.isArray(cue) || cue.length !== 2 || !Number.isFinite(cue[0])
        || cue[0] <= 0 || cue[0] >= 1 || typeof cue[1] !== 'string' || !cue[1].trim() || scene.text.trimStart().indexOf(cue[1]) <= 0)) {
      throw Error('Szene '+(i+1)+': Ungültiger Einsatz für den Antworttext.');
    }
  }
  return scenes;
}

// Check the container only. Pixel decoding and transparency still need a browser.
async function checkImageHeader(file, name) {
  const handle = await open(file, 'r');
  try {
    const {size} = await handle.stat();
    const header = Buffer.alloc(20);
    const {bytesRead} = await handle.read(header,0,header.length,0);
    const extension = path.extname(name).toLowerCase();
    let matches = false;
    if (bytesRead === header.length && size <= interactiveMaterialMaxBytes) {
      if (extension === '.webp') {
        const end = 8 + header.readUInt32LE(4);
        matches = header.toString('latin1',0,4) === 'RIFF' && header.toString('latin1',8,12) === 'WEBP'
          && end >= 26 && end <= size && 20 + header.readUInt32LE(16) <= end;
      } else {
        const png = extension === '.png';
        const signature = png ? size >= 57 && header.toString('hex',0,16) === '89504e470d0a1a0a0000000d49484452'
          : header.toString('hex',0,3) === 'ffd8ff';
        if (signature) {
          const end = Buffer.from(png ? '0000000049454e44ae426082' : 'ffd9','hex');
          const tail = Buffer.alloc(end.length);
          await handle.read(tail,0,tail.length,size-tail.length);
          // Some cameras append data after the image. Keep it byte-for-byte.
          matches = tail.equals(end) || (await handle.readFile()).includes(end);
        }
      }
    }
    if (!matches) throw Error('Bildformat unvollständig oder unpassend: '+name);
  } finally {
    await handle.close();
  }
}

// Only explicitly selected raster files travel with the lesson, never an entire work folder.
async function copyImages(images, target) {
  if (!images.length) return;
  if (images.length > interactiveMaterialMaxFiles) throw Error('Zu viele Bilder.');
  const folder = path.join(target,'assets');
  await mkdir(folder);
  const names = new Set();
  let bytes = 0;
  for (const image of images) {
    const name = path.basename(image);
    const info = await lstat(image);
    if (!/^[a-z0-9][a-z0-9._-]*\.(png|jpe?g|webp)$/i.test(name) || !info.isFile() || !info.size)
      throw Error('Reguläre PNG-, JPEG- oder WebP-Datei mit einfachem Dateinamen erwartet.');
    bytes += info.size;
    if (bytes > interactiveMaterialMaxBytes) throw Error('Bildbudget überschritten.');
    if (names.has(name.toLowerCase())) throw Error('Doppelter Bildname: '+name);
    names.add(name.toLowerCase());
    const copy = path.join(folder,name);
    await copyFile(image,copy,constants.COPYFILE_EXCL);
    await checkImageHeader(copy,name);
  }
}

export async function createExplanation(input, target, title, voice, images = []) {
  const source = await readFile(input, 'utf8');
  const scenes = readScenes(source);
  target = path.resolve(target);
  const id = path.basename(target);
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) throw Error("Zielordner: mit Buchstabe oder Ziffer beginnen und nur A–Z, a–z, 0–9, Punkt, Bindestrich oder Unterstrich verwenden.");
  if (!title?.trim() || title.length > 160) throw Error("Titel mit 1 bis 160 Zeichen erforderlich.");
  if (/^language bites\b/i.test(title.trim()) && scenes[0].series !== 'language-bites')
    throw Error('Language Bites benötigt series: "language-bites" in der ersten Szene.');
  const manifest = {
    format:'tafelraum-interactive-html', schemaVersion:1, displayDensity:'native', id, title, entry:'index.html',
    defaultViewport:{width:1280,height:900},
    playback:{protocol:'room-v1',initialState:{version:1,position:0}}
  };
  await mkdir(target); // Refuse any pre-existing project, even an empty directory.
  try {
    await copyImages(images,target);
    const durations = voice ? await prepareNarration(voice, target) : scenes.map(s => s.seconds);
    if (durations.length !== scenes.length || durations.reduce((a,b) => a+b, 0) > 86400) {
      throw Error('Szenenzahl und Sprachdateien müssen übereinstimmen. Höchstdauer 24 Stunden.');
    }
    for (const file of ['index.html','player.js','player.css']) {
      await copyFile(path.join(player,file),path.join(target,file));
    }
    await writeFile(path.join(target,'manifest.json'), JSON.stringify(manifest,null,2)+'\n');
    await writeFile(path.join(target,'lesson.js'), source);
    await writeFile(path.join(target,'timing.js'), 'window.timing = '+JSON.stringify({title,durations,audio:Boolean(voice)})+';\n');
    return await checkInteractiveMaterial({sourceDirectory:target});
  } catch (error) {
    await rm(target,{recursive:true,force:true});
    throw error;
  }
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--help') console.log(usage);
  else if (args[0] === '--text' && args.length === 2) {
    const scenes = readScenes(await readFile(args[1],'utf8'));
    console.log(JSON.stringify(scenes.map(({text},i) => ({file:String(i+1).padStart(2,'0')+'.wav',text})),null,2));
  } else if (args.length >= 3) {
    const [input,target,title,...options] = args;
    const voice = options[0]?.startsWith('--') ? undefined : options.shift();
    const images = [];
    while (options.length) {
      if (options.shift() !== '--image' || !options.length || options[0].startsWith('--')) throw Error(usage);
      images.push(options.shift());
    }
    const material = await createExplanation(input,target,title,voice,images);
    console.log(JSON.stringify({ok:true,id:material.id,directory:path.resolve(args[1])}));
  } else throw Error(usage);
}
