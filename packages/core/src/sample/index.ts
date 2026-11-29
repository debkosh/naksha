import type { Registry } from '../defs/index.js';
import type { Project } from '../schema/types.js';
import { importRoomSketch, type ImportOptions, type RSFile } from '../import/roomsketch.js';
import { addObject, ceilingOf, removeObject, updateObject } from '../edit/index.js';
import { roomView } from '../model/index.js';
import { layout, pose } from '../model/geometry.js';
import { solve } from '../solver/index.js';

/*
 * The sample home: the measured flat from the Room Sketch prototype, plus what was added
 * since: cove lighting round the 3000 × 7000 living ceiling, the black cabinet over the
 * fridge up to the ceiling, the teal sofa facing the TV, and the pinecone pendant in the
 * middle of the foyer.
 */
export function sampleHome(file: RSFile, defs: Registry, opts: ImportOptions = {}): Project {
  const p = importRoomSketch(file, defs, { projectName: 'Sample home', ...opts });
  const living = p.rooms.find((r) => r.name === 'Living room');
  if (!living) return p;
  const id = living.id, ceiling = ceilingOf(p, id);
  const has = (d: string) => defs.has(d);

  // cove: x 0..3000 across, y 0..7000 from the balcony to the TV wall; strips 5 cm in
  if (has('light.strip')) {
    const W = 3000, L = 7000, i = 50;
    for (const [name, at, rot, len] of [
      ['Cove, kitchen side', { x: i, y: L / 2 }, 90, L - 2 * i],
      ['Cove, table side', { x: W - i, y: L / 2 }, 90, L - 2 * i],
      ['Cove, balcony', { x: W / 2, y: i }, 0, W - 2 * i],
      ['Cove, TV end', { x: W / 2, y: L - i }, 0, W - 2 * i],
    ] as const) addObject(p, id, defs, 'light.strip', at, { name, rot, preset: 'cove', params: { length: len } });
  }

  // the cabinet over the fridge: black, from 5 cm above the fridge up to the ceiling
  const cab = p.objects.find((o) => o.parent === id && o.name === 'Cabinet above fridge');
  if (cab) {
    const elev = Number(cab.params.elev) || 1830;
    updateObject(p, cab.id, defs, { params: { color: '#1d1d1f', height: Math.max(100, ceiling - elev) } });
  }

  // the teal three-seater, facing the TV wall, behind the TV-end fan
  if (has('sofa.modern')) addObject(p, id, defs, 'sofa.modern', { x: 1500, y: 4700 }, { name: 'Sofa', preset: '3-seater', rot: 0, params: { color: '#2f6f73' } });

  // the TV unit (Bluewud, 140 cm, 59.3 cm overall) against the TV wall, the 55" TV on the wall above it
  const unit = p.objects.find((o) => o.parent === id && o.name === 'TV unit');
  if (unit && has('storage.tvunit')) {
    const v = roomView(p, id), L = layout(v, solve(v));
    const at = pose(unit, v, L)?.centre;
    removeObject(p, unit.id);
    if (at) {
      // the old unit was 40 cm deep: keep it against the same wall, centred where it was
      addObject(p, id, defs, 'storage.tvunit', at, { name: 'TV unit', preset: '140' });
      if (has('tv.wall')) addObject(p, id, defs, 'tv.wall', at, { name: 'TV', preset: '55', params: { elev: 800 } });
    }
  }

  // the pinecone pendant in the middle of the foyer (the 1220 × 1723 passage past the TV wall)
  if (has('pendant.pinecone')) addObject(p, id, defs, 'pendant.pinecone', { x: 610, y: 7000 + 1723 / 2 }, { name: 'Foyer pendant', preset: 'lotus-2b' });
  return p;
}
