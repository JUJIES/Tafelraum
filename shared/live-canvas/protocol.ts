/** Local Room and preview projection. No engine imports. */
export const LIMITS = {
  assetBytes: 12 * 1024 * 1024,
  elements: 10000, points: 20000, assets: 256, coordinate: 1_000_000,
  interactiveStateBytes: 64 * 1024,
} as const;
export type Viewport = { x: number; y: number; width: number; height: number };
export type LiveClip = Viewport & { id: string };
export type Presentation = { revision: number; mode: 'free' | 'clip'; clip: LiveClip | null; reset: number };
export type CoverTransition = {
  type: 'cover' | 'reveal'; direction: 'left' | 'right' | 'top' | 'bottom';
  x: number; y: number; width: number; height: number; angle: number;
  shape?: 'rectangle' | 'ellipse' | 'diamond' | 'polygon';
  points?: [number, number][];
  roundness?: { type: 1 | 2 | 3; value?: number } | null;
  strokeWidth?: number;
};
export type PublicElementType = 'rectangle' | 'ellipse' | 'diamond' | 'line' | 'arrow' | 'freedraw' | 'text' | 'image';
/** Explicit rendering allowlist. fileId is a room asset ID. No customData, link,
 * crop, originalText, source, history, frames or embedded content is transmitted.
 * The host bakes image crop into raster bytes. Covers are opaque
 * public basic shapes for attention control, not a confidentiality boundary. */
export type PublicElement = {
  id: string; type: PublicElementType; x: number; y: number; width: number; height: number;
  angle?: number; strokeColor?: string; backgroundColor?: string;
  fillStyle?: 'solid' | 'hachure' | 'cross-hatch'; strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted'; roughness?: number; opacity?: number;
  seed?: number; version?: number; versionNonce?: number;
  roundness?: { type: 1 | 2 | 3; value?: number } | null;
  groupIds?: string[]; boundElements?: { id: string; type: 'text' | 'arrow' }[] | null;
  penGeometryVersion?: 3;
  points?: [number, number][]; pressures?: number[]; simulatePressure?: boolean;
  lastCommittedPoint?: [number, number] | null;
  startArrowhead?: 'arrow' | 'bar' | 'dot' | 'triangle' | null;
  endArrowhead?: 'arrow' | 'bar' | 'dot' | 'triangle' | null;
  text?: string; fontSize?: number; fontFamily?: number; lineHeight?: number;
  textAlign?: 'left' | 'center' | 'right'; verticalAlign?: 'top' | 'middle' | 'bottom';
  containerId?: string | null; autoResize?: boolean;
  fileId?: string; scale?: [number, number]; status?: 'saved';
};
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type LiveMaterialCover = { x: number; y: number; width: number; height: number };
export type LiveMaterialStroke = {
  kind: 'stroke'; x: number; y: number; width: number; height: number; angle: number;
  opacity: number; strokeColor: string; strokeWidth: number; points: [number, number][];
  fillColor?: string;
};
export type LiveMaterialText = {
  kind: 'text'; x: number; y: number; width: number; height: number; angle: number;
  opacity: number; color: string; fontSize: number; lineHeight: number;
  text: string; textAlign: 'left' | 'center' | 'right';
};
export type LiveMaterialAnnotation = LiveMaterialStroke | LiveMaterialText;
export type LiveInteractiveMaterial = {
  instanceId: string; title: string;
  x: number; y: number; width: number; height: number; angle: number;
  stateRevision: number; state: JsonValue;
  cover?: LiveMaterialCover; annotations?: LiveMaterialAnnotation[];
};
export type Scene = {
  generation: number; revision: number; elements: PublicElement[]; presentation?: Presentation;
  assetIds: string[]; viewport: Viewport; background: string;
  materials?: LiveInteractiveMaterial[];
};
export type LaserStyle = 'comet' | 'ribbon' | 'spark';
export type HostPointer = { x: number; y: number; tool: 'laser' | 'hand' | 'selection' | 'pen' | 'marker' | 'eraser' | 'text' | 'shape'; color: string; pressed: boolean; style?: LaserStyle };
/** Ephemeral scene coordinates, never part of a snapshot, asset or archive. */
export type PointerMessage = { type: 'pointer'; generation: number; pointer: HostPointer | null };
export type PatchEnvelope = { type: 'patch'; generation: number; id: string; baseRevision: number; revision: number };
export type InkPreviewPatch = PatchEnvelope & ({
  channel: 'ink'; operation: 'upsert'; pointStart: number; pointDeleteCount: number; element: PublicElement;
} | {
  channel: 'ink'; operation: 'end' | 'cancel';
});

type ErrorCode = 'invalid_message' | 'conflict' | 'too_large';
export class ProtocolError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode = 'invalid_message') { super(code); this.code = code; }
}

/** Reconstruct a transient Room ink element from an ordered point-range patch. */
export function applyInkPreviewPatch(
  current: { revision: number; element: PublicElement } | undefined,
  patch: InkPreviewPatch,
): { revision: number; element: PublicElement } | null {
  if (patch.operation !== 'upsert') {
    if (!current || patch.baseRevision !== current.revision) throw new ProtocolError('conflict');
    return null;
  }
  if (current ? patch.baseRevision !== current.revision : patch.baseRevision !== 0) throw new ProtocolError('conflict');
  const previous = current?.element;
  if (previous && (previous.id !== patch.element.id || previous.type !== patch.element.type)) throw new ProtocolError('conflict');
  const beforePoints = previous?.points ?? [];
  if (patch.pointStart > beforePoints.length || patch.pointStart + patch.pointDeleteCount > beforePoints.length
    || (!previous && (patch.pointStart !== 0 || patch.pointDeleteCount !== 0))) throw new ProtocolError('conflict');
  const points = [...beforePoints.slice(0, patch.pointStart), ...(patch.element.points ?? []),
    ...beforePoints.slice(patch.pointStart + patch.pointDeleteCount)];
  if (points.length > LIMITS.points) throw new ProtocolError('too_large');
  let pressures: number[] | undefined;
  if (patch.element.pressures !== undefined) {
    const beforePressures = previous?.pressures ?? [];
    if (patch.pointStart + patch.pointDeleteCount > beforePressures.length) throw new ProtocolError('conflict');
    pressures = [...beforePressures.slice(0, patch.pointStart), ...patch.element.pressures,
      ...beforePressures.slice(patch.pointStart + patch.pointDeleteCount)];
    if (pressures.length !== points.length) throw new ProtocolError('conflict');
  } else if (previous?.pressures !== undefined) throw new ProtocolError('conflict');
  return { revision: patch.revision, element: { ...patch.element, points, ...(pressures ? { pressures } : {}) } };
}
function check(value: unknown): asserts value { if (!value) throw new ProtocolError(); }
function record(value: unknown): Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}
export function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
function id(value: unknown): string { check(validId(value)); return value; }
function number(value: unknown, min: number = -LIMITS.coordinate, max: number = LIMITS.coordinate): number {
  check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max); return value;
}
function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = number(value, min, max); check(Number.isSafeInteger(n)); return n;
}
function bool(value: unknown): boolean { check(typeof value === 'boolean'); return value; }
function enumeration<const T extends string>(value: unknown, values: readonly T[]): T {
  check(typeof value === 'string' && values.includes(value as T)); return value as T;
}
function ids(value: unknown, max: number): string[] {
  check(Array.isArray(value) && value.length <= max); const result = value.map(id);
  check(new Set(result).size === result.length); return result;
}
function color(value: unknown): string {
  check(typeof value === 'string' && /^(#[0-9a-fA-F]{3,4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|transparent|black|white)$/.test(value)); return value;
}
export function parseViewport(value: unknown): Viewport {
  const v = record(value); return { x: number(v.x), y: number(v.y), width: number(v.width, 0.001), height: number(v.height, 0.001) };
}
export function parseCoverTransition(value: unknown): CoverTransition {
  const v = record(value);
  const shape = v.shape === undefined ? undefined : enumeration(v.shape, ['rectangle','ellipse','diamond','polygon']);
  const points = v.points === undefined ? undefined : (() => {
    check(shape === 'polygon' && Array.isArray(v.points) && v.points.length >= 5 && v.points.length <= 512);
    return v.points.map(point) as [number, number][];
  })();
  check(shape !== 'polygon' || points !== undefined);
  const roundness = v.roundness === undefined ? undefined : v.roundness === null
    ? null : (() => {
      const r = record(v.roundness);
      const type = integer(r.type, 1, 3) as 1 | 2 | 3;
      return { type, ...(r.value === undefined ? {} : { value: number(r.value,0,1000) }) };
    })();
  check(!roundness || shape === undefined || shape === 'rectangle');
  return {
    type: enumeration(v.type, ['cover','reveal']),
    direction: enumeration(v.direction, ['left','right','top','bottom']),
    x: number(v.x), y: number(v.y), width: number(v.width, 0.001), height: number(v.height, 0.001),
    angle: number(v.angle, -1000, 1000),
    ...(shape === undefined ? {} : { shape }),
    ...(points === undefined ? {} : { points }),
    ...(roundness === undefined ? {} : { roundness }),
    ...(v.strokeWidth === undefined ? {} : { strokeWidth: number(v.strokeWidth,0,1000) }),
  };
}
function point(value: unknown): [number, number] {
  check(Array.isArray(value) && value.length === 2); return [number(value[0]), number(value[1])];
}
export function sanitizeElement(value: unknown): PublicElement {
  const v = record(value);
  check(v.isDeleted !== true);
  const e: PublicElement = { id: id(v.id), type: enumeration(v.type, ['rectangle','ellipse','diamond','line','arrow','freedraw','text','image']), x: number(v.x), y: number(v.y), width: number(v.width, 0), height: number(v.height, 0) };
  for (const key of ['angle','strokeWidth','roughness','opacity','seed','version','versionNonce','fontSize','fontFamily','lineHeight'] as const) {
    if (v[key] === undefined) continue;
    const bounds: Record<string, [number, number]> = { angle: [-1000,1000], strokeWidth: [0,1000], roughness: [0,10], opacity: [0,100], seed: [0,2147483647], version: [0,Number.MAX_SAFE_INTEGER], versionNonce: [0,2147483647], fontSize: [1,10000], fontFamily: [1,100], lineHeight: [0.1,10] };
    e[key] = number(v[key], ...bounds[key]);
  }
  for (const key of ['strokeColor','backgroundColor'] as const) if (v[key] !== undefined) e[key] = color(v[key]);
  if (v.fillStyle !== undefined) e.fillStyle = enumeration(v.fillStyle, ['solid','hachure','cross-hatch']);
  if (v.strokeStyle !== undefined) e.strokeStyle = enumeration(v.strokeStyle, ['solid','dashed','dotted']);
  if (v.roundness !== undefined) {
    if (v.roundness === null) e.roundness = null;
    else { const r = record(v.roundness); e.roundness = { type: integer(r.type,1,3) as 1 | 2 | 3 }; if (r.value !== undefined) e.roundness.value = number(r.value,0,1000); }
  }
  if (v.groupIds !== undefined) e.groupIds = ids(v.groupIds, 100);
  if (v.boundElements !== undefined) {
    if (v.boundElements === null) e.boundElements = null;
    else { check(Array.isArray(v.boundElements) && v.boundElements.length <= 100); e.boundElements = v.boundElements.map(item => { const b = record(item); return { id: id(b.id), type: enumeration(b.type,['text','arrow']) }; }); }
  }
  if (['line','arrow','freedraw'].includes(e.type)) {
    check(Array.isArray(v.points) && v.points.length <= LIMITS.points); e.points = v.points.map(point);
    if (v.pressures !== undefined) { check(Array.isArray(v.pressures) && v.pressures.length <= LIMITS.points); e.pressures = v.pressures.map(p => number(p,0,1)); }
    if (e.type === 'freedraw' && v.penGeometryVersion === 3) e.penGeometryVersion = 3;
    if (v.simulatePressure !== undefined) e.simulatePressure = bool(v.simulatePressure);
    if (v.lastCommittedPoint !== undefined) e.lastCommittedPoint = v.lastCommittedPoint === null ? null : point(v.lastCommittedPoint);
    for (const key of ['startArrowhead','endArrowhead'] as const) if (v[key] !== undefined) e[key] = v[key] === null ? null : enumeration(v[key],['arrow','bar','dot','triangle']);
  }
  if (e.type === 'text') {
    check(typeof v.text === 'string' && v.text.length <= 100000); e.text = v.text;
    if (v.textAlign !== undefined) e.textAlign = enumeration(v.textAlign,['left','center','right']);
    if (v.verticalAlign !== undefined) e.verticalAlign = enumeration(v.verticalAlign,['top','middle','bottom']);
    if (v.containerId !== undefined) e.containerId = v.containerId === null ? null : id(v.containerId);
    if (v.autoResize !== undefined) e.autoResize = bool(v.autoResize);
  }
  if (e.type === 'image') { e.fileId = id(v.fileId); e.status = 'saved'; if (v.scale !== undefined) { const s = point(v.scale); check(s.every(n => n === -1 || n === 1)); e.scale = s; } }
  return e;
}
export function parsePresentation(value: unknown): Presentation {
  const v = record(value);
  // Accept the former name only at the wire/storage boundary. Internally and in
  // every new outbound message the unrestricted mode is unambiguously `free`.
  const wireMode = enumeration(v.mode, ['free', 'follow', 'clip']);
  const mode: Presentation['mode'] = wireMode === 'follow' ? 'free' : wireMode;
  const clip = v.clip === null ? null : { ...parseViewport(v.clip), id: id(record(v.clip).id) };
  check(mode === 'clip' || clip === null);
  return { revision: integer(v.revision, 0), mode, clip, reset: integer(v.reset, 0) };
}

export function parseHostPointer(value: unknown): HostPointer {
  const p = record(value);
  return {
    x: number(p.x), y: number(p.y), tool: enumeration(p.tool, ['laser','hand','selection','pen','marker','eraser','text','shape']),
    color: color(p.color), pressed: bool(p.pressed),
    ...(p.style === undefined ? {} : {style: enumeration(p.style,['comet','ribbon','spark'])}),
  };
}
