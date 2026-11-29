import type { Id } from '../util/ids.js';
import { FORMAT, type Level, type Measurement, type PlacedObject, type Project, type Room, type Segment, type Snapshot, type Wall } from '../schema/types.js';

/*
 * Homes ⇄ flat records, one per home, level, room, wall, segment, measurement and object.
 * This is the shape synckosh stores: the public part carries only what structure needs
 * (home, parent, order); everything else is the private part, sealed when the bucket has a key.
 */

export const COLLECTIONS = ['homes', 'levels', 'rooms', 'walls', 'segments', 'measurements', 'objects', 'snapshots'] as const;
export type Collection = (typeof COLLECTIONS)[number];

export interface Public { home: Id; parent?: Id; order?: string; }
export interface SyncRecord { collection: Collection; datatype: string; guid: Id; public: Public; private: Record<string, unknown>; }

type HomeHead = Pick<Project, 'format' | 'name' | 'settings' | 'defs'>;

const split = <T extends { id: Id; parent?: Id; order?: string }>(home: Id, collection: Collection, datatype: string, x: T): SyncRecord => {
  const { id, parent, order, ...rest } = x;
  return { collection, datatype, guid: id, public: { home, ...(parent !== undefined ? { parent } : {}), ...(order !== undefined ? { order } : {}) }, private: rest };
};

export function toRecords(p: Project): SyncRecord[] {
  const h = p.id;
  const head: HomeHead = { format: p.format, name: p.name, settings: p.settings, ...(p.defs ? { defs: p.defs } : {}) };
  return [
    { collection: 'homes', datatype: 'home', guid: h, public: { home: h }, private: head as unknown as Record<string, unknown> },
    ...p.levels.map((x) => split(h, 'levels', 'level', x)),
    ...p.rooms.map((x) => split(h, 'rooms', 'room', x)),
    ...p.walls.map((x) => split(h, 'walls', 'wall', x)),
    ...p.segments.map((x) => split(h, 'segments', x.kind, x)),
    ...p.measurements.map((x) => split(h, 'measurements', x.target.kind, x)),
    ...p.objects.map((x) => split(h, 'objects', x.def.split('@')[0]!, x)),
    ...(p.snapshots ?? []).map((x) => split(h, 'snapshots', 'snapshot', x)),
  ];
}

const join = <T>(r: SyncRecord): T => ({ id: r.guid, ...(r.public.parent !== undefined ? { parent: r.public.parent } : {}), ...(r.public.order !== undefined ? { order: r.public.order } : {}), ...r.private }) as T;

/**
 * Rebuild homes from records. Records whose home record is missing are dropped (a home
 * deleted on another device); `loose` lists them so an app can show what was left over.
 */
export function fromRecords(recs: SyncRecord[]): { homes: Project[]; loose: SyncRecord[] } {
  const homes = new Map<Id, Project>();
  for (const r of recs) if (r.collection === 'homes') {
    const head = r.private as unknown as HomeHead;
    homes.set(r.guid, {
      format: FORMAT, id: r.guid, name: head.name ?? 'Home',
      settings: head.settings ?? { unit: 'cm', toleranceMm: 5, wallThicknessMm: 150 },
      ...(head.defs ? { defs: head.defs } : {}),
      levels: [], rooms: [], walls: [], segments: [], measurements: [], objects: [],
    });
  }
  const loose: SyncRecord[] = [];
  for (const r of recs) {
    if (r.collection === 'homes') continue;
    const p = homes.get(r.public.home);
    if (!p) { loose.push(r); continue; }
    switch (r.collection) {
      case 'levels': p.levels.push(join<Level>(r)); break;
      case 'rooms': p.rooms.push(join<Room>(r)); break;
      case 'walls': p.walls.push(join<Wall>(r)); break;
      case 'segments': p.segments.push(join<Segment>(r)); break;
      case 'measurements': p.measurements.push(join<Measurement>(r)); break;
      case 'objects': p.objects.push(join<PlacedObject>(r)); break;
      case 'snapshots': (p.snapshots ??= []).push(join<Snapshot>(r)); break;
      default: loose.push(r);
    }
  }
  const byId = (a: { id: Id }, b: { id: Id }) => (a.id < b.id ? -1 : 1);
  for (const p of homes.values()) for (const k of ['levels', 'rooms', 'walls', 'segments', 'measurements', 'objects', 'snapshots'] as const) (p[k] as { id: Id }[] | undefined)?.sort(byId);
  return { homes: [...homes.values()], loose };
}

/** Stable JSON for comparing a record's content. */
export function canonicalJSON(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonicalJSON).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).filter((k) => (x as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJSON((x as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(x);
}

export const sameRecord = (a: Pick<SyncRecord, 'public' | 'private' | 'datatype'>, b: Pick<SyncRecord, 'public' | 'private' | 'datatype'>) =>
  a.datatype === b.datatype && canonicalJSON(a.public) === canonicalJSON(b.public) && canonicalJSON(a.private) === canonicalJSON(b.private);
