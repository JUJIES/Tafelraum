/** Versioned, engine-independent local preparation commands. Shared by host and broker. */
export const canvasAgentProtocol = 'tafelraum-canvas-agent-v1';
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const finite = (v, min = -100000, max = 100000) => Number.isFinite(v) && v >= min && v <= max;
const color = v => v === undefined || (typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v));
const object = v => v && typeof v === 'object' && !Array.isArray(v);
function requireValue(ok, message) { if (!ok) throw new Error(message); }
function geometry(v) {
  requireValue(object(v) && finite(v.x) && finite(v.y) && finite(v.width, 1, 20000) && finite(v.height, 1, 20000), 'Ungültige Canvasgeometrie.');
  return {x:v.x,y:v.y,width:v.width,height:v.height};
}
function drawingStyle(op) {
  const {color:stroke,fill,strokeWidth,strokeStyle,fontSize}=op;
  requireValue(color(stroke) && (color(fill)||fill==='transparent')
    && (strokeWidth===undefined||finite(strokeWidth,0.5,12))
    && (strokeStyle===undefined||['solid','dashed','dotted'].includes(strokeStyle))
    && (fontSize===undefined||finite(fontSize,12,200)), 'Ungültige Farbe, Strichart, Strichstärke oder Schriftgröße.');
  return Object.fromEntries(Object.entries({color:stroke,fill,strokeWidth,strokeStyle,fontSize}).filter(([,v])=>v!==undefined));
}
function reference(value,keys,allowPoint=false) {
  requireValue(object(value), 'Objektreferenz oder Punkt erforderlich.');
  const {key,elementId,x,y}=value;
  if (allowPoint && key===undefined && elementId===undefined && finite(x) && finite(y)) return {x,y};
  requireValue(x===undefined && y===undefined && ((id(key)&&keys.has(key)&&elementId===undefined)
    || (id(elementId)&&key===undefined)), 'Genau eine bestehende elementId oder ein früherer key im Auftrag erforderlich.');
  if (key!==undefined) {
    requireValue(keys.get(key)!=='material', 'Material über die bestätigte Objekt-ID bearbeiten.');
    requireValue(!allowPoint||keys.get(key)==='shape','Pfeilziel muss eine Grundform sein.');
  }
  return key===undefined?{elementId}:{key};
}
function label(value) {
  if(value===undefined)return {};
  requireValue(object(value)&&typeof value.text==='string'&&value.text.trim()&&value.text.length<=10000
    &&color(value.color)&&(value.fontSize===undefined||finite(value.fontSize,12,200)), 'Ungültige Beschriftung.');
  return {label:{text:value.text,fontSize:value.fontSize??28,...(value.color?{color:value.color}:{})}};
}
export function isSelectionOnly(command) {
  return command.type === 'apply' && !command.viewport && command.operations.length === 1 && command.operations[0].type === 'select';
}
export function readCanvasAgentCommand(value) {
  requireValue(object(value), 'Ungültiger Agent-Befehl.');
  if (value.type === 'inspect') return {type:'inspect'};
  requireValue(typeof value.expectedRevision === 'string' && value.expectedRevision.length <= 200, 'Aktuelle Canvasrevision erforderlich.');
  const base = {expectedRevision:value.expectedRevision};
  if (value.type === 'undo') {
    requireValue(id(value.undoId) && base.expectedRevision.length > 0, 'Bestätigter Canvas-Schritt erforderlich.');
    return {...base,type:'undo',undoId:value.undoId};
  }
  if (value.type === 'clip') {
    requireValue(Number.isInteger(value.number) && value.number >= 1 && value.number <= 99, 'Ungültige Clipnummer.');
    requireValue(value.elementId === undefined || id(value.elementId), 'Ungültiges Clipziel.');
    requireValue(value.replace === undefined || typeof value.replace === 'boolean', 'Ungültige Clipoption.');
    return {...base,type:'clip',number:value.number,replace:value.replace === true,...(value.elementId ? {elementId:value.elementId} : {rect:geometry(value.rect)})};
  }
  requireValue(value.type === 'apply' && Array.isArray(value.operations) && value.operations.length <= 100, 'Maximal 100 Canvasoperationen je Auftrag.');
  const keys = new Map();
  const removed = new Set();
  const replaced = new Set();
  const operations = value.operations.map((op,index) => {
    requireValue(object(op), 'Ungültige Canvasoperation.');
    if (op.type === 'select' || op.type === 'remove') {
      const ids = op.elementIds;
      requireValue(Array.isArray(ids) && ids.length <= 500 && Array.from(ids).every(id) && new Set(ids).size === ids.length, 'Erwartet werden bis zu 500 eindeutige Element-IDs.');
      if (op.type === 'select') {
        requireValue(index === value.operations.length - 1 && (index > 0 || value.viewport === undefined), 'Auswahl nur am Ende und als Einzeloperation ohne Kamera.');
        return {type:'select',elementIds:[...ids]};
      }
      requireValue(['erase','object','placement'].includes(op.mode) && ids.length > 0 && removed.size + ids.length <= 500 && !ids.some(key => removed.has(key)), 'Ungültiger Löschmodus oder mehrdeutige Löschziele (1 bis 500).');
      for (const key of ids) removed.add(key);
      return {type:'remove',mode:op.mode,elementIds:[...ids]};
    }
    if (['group','ungroup','move'].includes(op.type)) {
      const move=op.type==='move';
      requireValue(Array.isArray(op.targets)&&op.targets.length>=(move?1:2)&&op.targets.length<=100,'Bis zu 100 Zeichenobjekte angeben, für Gruppen mindestens zwei.');
      const targets=Array.from(op.targets,item=>reference(item,keys));
      requireValue(new Set(targets.map(item=>JSON.stringify(item))).size===targets.length,'Doppelte Zeichenziele.');
      if(!move)return {type:op.type,targets};
      requireValue(finite(op.dx)&&finite(op.dy)&&(op.dx!==0||op.dy!==0),'Verschiebung dx und dy angeben.');
      return {type:op.type,targets,dx:op.dx,dy:op.dy};
    }
    if (op.type === 'style') {
      const style=drawingStyle(op);
      requireValue(Object.keys(style).length, 'Mindestens eine Stileigenschaft erforderlich.');
      return {type:'style',target:reference(op.target,keys),...style};
    }
    if (op.type === 'line' || op.type === 'arrow') {
      const start=reference(op.start,keys,true), end=reference(op.end,keys,true);
      requireValue(id(op.key)&&!keys.has(op.key)&&op.replaceElementId===undefined,'Eindeutiger Objektschlüssel erforderlich.');
      requireValue(op.type==='arrow'||('x' in start&&'x' in end),'Linien benötigen zwei freie Punkte.');
      requireValue(JSON.stringify(start)!==JSON.stringify(end),'Start und Ende müssen verschieden sein.');
      requireValue(op.fill===undefined&&op.fontSize===undefined&&op.label===undefined,'Linien und Pfeile unterstützen nur Strichstile.');
      keys.set(op.key,op.type);
      return {type:op.type,key:op.key,start,end,...drawingStyle(op)};
    }
    if (op.type === 'transform') {
      requireValue(id(op.elementId) && (op.angle === undefined || finite(op.angle, -Math.PI*20, Math.PI*20)), 'Ungültiges Transformationsziel.');
      return {type:op.type,elementId:op.elementId,...geometry(op),...(op.angle === undefined ? {} : {angle:op.angle})};
    }
    if (op.type === 'setText') {
      if (op.target !== undefined) {
        const ref=reference(op.target,keys);
        requireValue(op.elementId===undefined && ref.elementId,'Genau eine vorhandene Text- oder Träger-ID angeben.');
        op={...op,elementId:ref.elementId};
      }
      requireValue(id(op.elementId) && typeof op.text === 'string' && op.text.trim().length > 0 && op.text.length <= 10000, 'Ungültiger Text.');
      return {type:op.type,elementId:op.elementId,text:op.text};
    }
    if (op.replaceElementId !== undefined) {
      requireValue(op.type === 'material' && id(op.replaceElementId) && !replaced.has(op.replaceElementId) && base.expectedRevision.length > 0, 'Aktuelle Revision und eindeutiges Materialziel erforderlich.');
      replaced.add(op.replaceElementId);
      op = {...op, x:0, y:0}; // Existing object owns its geometry.
    }
    requireValue(id(op.key) && !keys.has(op.key) && finite(op.x) && finite(op.y), 'Eindeutiger Objektschlüssel und gültige Position erforderlich.'); keys.set(op.key,op.type);
    const position = {key:op.key,x:op.x,y:op.y};
    if (op.type === 'text') {
      requireValue(typeof op.text === 'string' && op.text.trim().length > 0 && op.text.length <= 10000 && (op.fontSize === undefined || finite(op.fontSize,12,200)) && color(op.color), 'Ungültiger Text oder Schriftstil.');
      return {...position,type:'text',text:op.text,fontSize:op.fontSize ?? 28,...(op.color ? {color:op.color} : {})};
    }
    if (op.type === 'shape') {
      requireValue(['rectangle','ellipse','diamond'].includes(op.shape ?? 'rectangle'), 'Ungültige Form.');
      requireValue(op.fontSize===undefined,'Schriftgröße in label angeben.');
      return {...position,...geometry(op),type:'shape',shape:op.shape ?? 'rectangle',...drawingStyle(op),fill:op.fill ?? 'transparent',...label(op.label)};
    }
    requireValue(op.type === 'material' && typeof op.path === 'string' && op.path.length <= 1000 && op.path.length > 0 && !op.path.split('/').includes('..'), 'Unbekannte Operation oder ungültiger Materialpfad.');
    const size = {};
    for (const axis of ['width','height']) {
      if (op[axis] === undefined) continue;
      requireValue(!op.replaceElementId && finite(op[axis],1,20000), 'Maße von 1 bis 20000 nur für neue Platzierungen angeben.');
      size[axis] = op[axis];
    }
    return {...position,type:'material',path:op.path,...size,...(op.replaceElementId ? {replaceElementId:op.replaceElementId} : {})};
  });
  for (const op of operations) {
    for (const ref of [op.target, op.start, op.end, ...(op.targets??[])]) {
      requireValue(!removed.has(ref?.elementId),'Entfernte Objekte können nicht referenziert werden.');
    }
    requireValue(!removed.has(op.elementId) && !removed.has(op.replaceElementId) && !(op.type === 'select' && op.elementIds.some(key => removed.has(key))), 'Entfernte Objekte können nicht zugleich geändert oder ausgewählt werden.');
  }
  let viewport;
  if (value.viewport !== undefined) {
    const v = value.viewport;
    requireValue(object(v) && finite(v.scrollX) && finite(v.scrollY) && finite(v.zoom, .1, 3), 'Ungültige Startansicht.');
    viewport = {scrollX:v.scrollX,scrollY:v.scrollY,zoom:v.zoom};
  }
  requireValue(operations.length > 0 || viewport, 'Leerer Änderungsauftrag.');
  return {...base,type:'apply',operations,...(viewport ? {viewport} : {})};
}
