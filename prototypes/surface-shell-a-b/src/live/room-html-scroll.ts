import type { Scene } from '../../../../shared/live-canvas/protocol.ts';
import type { RoomInteractiveMaterial } from '../canvas/interactive-html-live.ts';

export type RoomHtmlScrollMessage = {
  type: 'html-scroll';
  channel: string;
  generation: number;
  revision: number;
  localId: string;
  offset: { x: number; y: number };
};

export function acceptsRoomHtmlScroll(scene: Scene | null, message: RoomHtmlScrollMessage): boolean {
  return scene !== null && message.generation === scene.generation && message.revision === scene.revision
    && typeof message.localId === 'string'
    && !!(scene.materials as RoomInteractiveMaterial[] | undefined)?.some(material => material.roomLocalId === message.localId)
    && [message.offset?.x, message.offset?.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1_000_000);
}
