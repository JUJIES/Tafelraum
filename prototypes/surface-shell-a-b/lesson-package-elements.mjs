// Both directions use the same projection. Keep extensions out of the transport,
// including metadata attached to otherwise supported nested records.
function check(ok) {
  if (!ok) throw new Error('Ungültiges Element im Tafelbild.');
}
function fields(source, strings='', numbers='', flags='') {
  check(source && typeof source==='object' && !Array.isArray(source));
  const result = {};
  for (const [keys,type] of [[strings,'string'],[numbers,'number'],[flags,'boolean']]) {
    if (!keys) continue;
    for (const key of keys.split(' ')) {
      if (!Object.hasOwn(source,key)) continue;
      const value = source[key];
      check(value === null || (type==='number' ? Number.isFinite(value) : typeof value===type));
      result[key] = value;
    }
  }
  return result;
}
function point(p) {
  check(Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  return [p[0],p[1]];
}
function richText(value) {
  const result = fields(value,'text','version');
  check(result.version===1 && typeof result.text==='string' && Array.isArray(value.runs) && Array.isArray(value.paragraphs));
  result.runs = value.runs.map(run=>({
    ...fields(run,'','start end'),
    style:fields(run.style,'color','fontFamily fontSize','italic underline strike'),
  }));
  result.paragraphs = value.paragraphs.map(p=>fields(p,'align','start'));
  return result;
}
export function teachingData(data) {
  const result = fields(data,
    'role assetId imageId materialId surfaceKind materialKind sourceEntry sourceFileName sourceKind sourceMimeType sourceTitle sourceUrl videoId interactiveHtmlId interactiveHtmlFrameLayout interactiveHtmlPageOrientation coverEdge archiveMaterialPath packageMaterialId',
    'sourcePageNumber interactiveHtmlContentZoom penGeometryVersion markerGeometryVersion timerDurationSeconds',
    'richTextVerticalAnchorV1 timerSoundEnabled wheelOnce wheelSoundEnabled');
  if (data.scanEnhancement) result.scanEnhancement = fields(data.scanEnhancement,
    'kind originalAssetId originalFileId sourceOriginalFileId enhancedFileId');
  if (data.richText) result.richText = richText(data.richText);
  if (data.interactiveHtmlScrollAnchor)
    result.interactiveHtmlScrollAnchor = fields(data.interactiveHtmlScrollAnchor,'materialId','x y');
  for (const key of ['coverRect','closedRect','freeFrame'])
    if (data[key]) result[key] = fields(data[key],'','x y width height');
  return result;
}

export function projectElement(source) {
  const e = fields(source,
    'id type strokeColor backgroundColor fillStyle strokeStyle index frameId link',
    'x y width height strokeWidth roughness opacity angle seed version versionNonce updated','isDeleted locked');
  e.groupIds = source.groupIds ?? [];
  check(Array.isArray(e.groupIds) && e.groupIds.every(id=>typeof id==='string'));
  e.strokeColor ??= '#1e1e1e';
  e.backgroundColor ??= 'transparent';
  e.angle ??= 0;
  e.opacity ??= 100;
  if (source.boundElements != null) {
    check(Array.isArray(source.boundElements));
    e.boundElements = source.boundElements.map(b=>fields(b,'id type'));
  }
  e.roundness = source.roundness == null ? null : fields(source.roundness,'','type value');
  if (e.type==='text') {
    Object.assign(e,fields(source,'text originalText textAlign verticalAlign containerId','fontSize fontFamily lineHeight','autoResize'));
    e.originalText ??= e.text;
    e.fontSize ??= 20;
    e.fontFamily ??= 6; // Nunito, as in the canvas text tool.
    e.lineHeight ??= e.fontFamily===6 ? 1.35 : 1.25;
    check(e.fontSize>0 && e.lineHeight>0);
  }
  if (e.type==='frame' || e.type==='magicframe') Object.assign(e,fields(source,'name'));
  if (e.type==='image') {
    Object.assign(e,fields(source,'fileId status'));
    e.scale = source.scale == null ? [1,1] : point(source.scale);
    e.crop = source.crop == null ? null : fields(source.crop,'','x y width height naturalWidth naturalHeight');
  }
  if (['line','arrow','freedraw'].includes(e.type)) {
    check(Array.isArray(source.points) && source.points.length);
    e.points = source.points.map(point);
    e.lastCommittedPoint = source.lastCommittedPoint == null ? null : point(source.lastCommittedPoint);
    if (e.type==='freedraw') {
      e.pressures = source.pressures ?? [];
      check(Array.isArray(e.pressures) && e.pressures.every(Number.isFinite));
      e.simulatePressure = source.simulatePressure !== false;
    } else {
      Object.assign(e,fields(source,'startArrowhead endArrowhead','','elbowed startIsSpecial endIsSpecial'));
      for (const key of ['startBinding','endBinding']) {
        const binding = source[key];
        e[key] = binding == null ? null : fields(binding,'elementId','focus gap');
        if (binding?.fixedPoint) e[key].fixedPoint = point(binding.fixedPoint);
      }
      if (source.fixedSegments != null) {
        check(Array.isArray(source.fixedSegments));
        e.fixedSegments = source.fixedSegments.map(s=>({...fields(s,'','index'),start:point(s.start),end:point(s.end)}));
      }
    }
  }
  return e;
}
