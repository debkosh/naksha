import type { Registry } from '../defs/index.js';
import type { Project } from '../schema/types.js';
import { importRoomSketch, type ImportOptions, type RSFile } from '../import/roomsketch.js';
import { addObject, ceilingOf, updateObject } from '../edit/index.js';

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

  // the pinecone pendant in the middle of the foyer (the 1220 × 1723 passage past the TV wall)
  if (has('pendant.pinecone')) addObject(p, id, defs, 'pendant.pinecone', { x: 610, y: 7000 + 1723 / 2 }, { name: 'Foyer pendant', preset: 'lotus-2b' });
  return p;
}
