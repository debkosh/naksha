import { uuidv7, type Id, type IdFactory } from '../util/ids.js';
import type { Project } from '../schema/types.js';

/**
 * A copy of a home with every id replaced: the home, floors, rooms, walls, pieces, readings,
 * items and snapshots, and every reference to them. Use it when the same home may be added
 * twice (the sample, an import of a home this device already has), so synced records never
 * share an id.
 */
export function reid(p: Project, newId: IdFactory = () => uuidv7()): Project {
  const ids = new Set<Id>([p.id]);
  for (const k of ['levels', 'rooms', 'walls', 'segments', 'measurements', 'objects'] as const) for (const x of p[k]) ids.add(x.id);
  for (const s of p.snapshots ?? []) { ids.add(s.id); for (const o of s.objects) ids.add(o.id); for (const m of s.offsets) ids.add(m.id); }
  const map = new Map([...ids].map((x) => [x, newId()]));
  // ids are UUIDs (or other unique tokens), so swapping them as whole JSON strings is exact
  // every JSON string, empty and escaped ones included, so the scan never falls out of step
  const text = JSON.stringify(p).replace(/"((?:[^"\\]|\\.)*)"/g, (m, s: string) => (map.has(s) ? JSON.stringify(map.get(s)) : m));
  return JSON.parse(text) as Project;
}

/** The sample home: the measured flat as Sudipta arranged it, with fresh ids each time. */
export function sampleHome(home: Project, opts: { ids?: IdFactory } = {}): Project {
  return reid(home, opts.ids);
}
