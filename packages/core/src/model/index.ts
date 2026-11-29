import type { Id } from '../util/ids.js';
import type { Measurement, MeasureTarget, PlacedObject, Project, Room, Segment, Wall } from '../schema/types.js';

const byOrder = <T extends { order: string; id: string }>(a: T, b: T) =>
  a.order < b.order ? -1 : a.order > b.order ? 1 : a.id < b.id ? -1 : 1;

export interface RoomView {
  room: Room;
  walls: Wall[];
  /** Segments per wall id, in order. */
  segments: Map<Id, Segment[]>;
  objects: PlacedObject[];
  /** Newest reading per target key. */
  readings: Map<string, Measurement>;
}

export const targetKey = (t: MeasureTarget): string =>
  t.kind === 'offset' ? `offset:${t.id}:${t.anchor}` : t.kind === 'diagonal' ? `diagonal:${t.from}:${t.to}` : t.kind === 'run' ? `run:${t.walls.join(',')}` : `${t.kind}:${t.id}`;

/** Ids a measurement depends on: if any is deleted, the reading goes too. */
export const targetIds = (t: MeasureTarget): Id[] =>
  t.kind === 'run' ? t.walls : t.kind === 'diagonal' ? [t.from, t.to] : [t.id];

/** Newest reading wins. Ties on time go to the later record. */
export function latestReadings(ms: Measurement[]): Map<string, Measurement> {
  const out = new Map<string, Measurement>();
  for (const m of ms) {
    const k = targetKey(m.target), cur = out.get(k);
    if (!cur || m.at >= cur.at) out.set(k, m);
  }
  return out;
}

export function roomView(p: Project, roomId: Id): RoomView {
  const room = p.rooms.find((r) => r.id === roomId);
  if (!room) throw new Error(`no room ${roomId}`);
  const walls = p.walls.filter((w) => w.parent === roomId).sort(byOrder);
  const wallIds = new Set(walls.map((w) => w.id));
  const segments = new Map<Id, Segment[]>(walls.map((w) => [w.id, []]));
  for (const s of p.segments) if (wallIds.has(s.parent)) segments.get(s.parent)!.push(s);
  for (const list of segments.values()) list.sort(byOrder);
  const objects = p.objects.filter((o) => o.parent === roomId).sort(byOrder);
  return { room, walls, segments, objects, readings: latestReadings(p.measurements) };
}

/** A, B, … Z, A1, B1 … — display only. */
export const cornerLabel = (i: number): string => {
  const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return i < 26 ? a[i]! : a[i % 26]! + Math.floor(i / 26);
};
export const wallLabel = (i: number, n: number) => `${cornerLabel(i)}–${cornerLabel((i + 1) % n)}`;
