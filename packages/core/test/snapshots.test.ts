import { describe, expect, it } from 'vitest';
import { addObject, addRoom, counterIds, fromRecords, layout, moveObject, newHome, pose, rectSides, redrawRoom, removeObject, removeRoom, restoreSnapshot, roomView, saveSnapshot, setIdFactory, setReading, solve, toRecords, updateObject } from '../src/index.js';
import { registry } from './helpers.js';

setIdFactory(counterIds('s'));
const R = registry();
const centre = (h: ReturnType<typeof newHome>, id: string) => { const o = h.objects.find((x) => x.id === id)!; const v = roomView(h, o.parent); return pose(o, v, layout(v, solve(v)))!.centre; };

function setup() {
  const h = newHome('H');
  const r = addRoom(h, h.levels[0]!.id, 'R', rectSides(4000, 3000), { measured: true });
  const sofa = addObject(h, r.id, R, 'sofa.modern', { x: 2000, y: 1500 }, { preset: '2-seater' });
  const lamp = addObject(h, r.id, R, 'light.lamp', { x: 3500, y: 2500 }, { preset: 'floor-lamp' });
  setReading(h, { kind: 'offset', id: lamp.id, anchor: 0 }, 400);
  return { h, r, sofa, lamp };
}

describe('room snapshots (items only)', () => {
  it('restores positions, sizes, colours and measured distances; walls untouched', () => {
    const { h, r, sofa, lamp } = setup();
    const before = { sofa: centre(h, sofa.id), lamp: centre(h, lamp.id), walls: JSON.stringify(h.walls) };
    const snap = saveSnapshot(h, r.id, 'Evening');
    // rearrange: move the sofa, recolour it, drop the lamp, add a plant
    moveObject(h, sofa.id, { x: 1000, y: 1000 });
    updateObject(h, sofa.id, R, { params: { color: '#2e5e8c' } });
    removeObject(h, lamp.id);
    addObject(h, r.id, R, 'decor.plant', { x: 500, y: 500 }, { preset: 'floor-small' });
    expect(restoreSnapshot(h, snap.id)).toBe(2);
    expect(h.objects.map((o) => o.name).sort()).toEqual(['Floor lamp', 'Sofa, 2 seater']);
    expect(centre(h, sofa.id)).toEqual(before.sofa);
    expect(centre(h, lamp.id)).toEqual(before.lamp);
    expect(h.objects.find((o) => o.id === sofa.id)!.params.color).toBe('#2f6f73');
    expect(h.measurements.filter((m) => m.target.kind === 'offset').map((m) => m.valueMm)).toEqual([400]);
    expect(JSON.stringify(h.walls)).toBe(before.walls);
  });

  it('items whose wall was redrawn go back where they were saved', () => {
    const { h, r, sofa } = setup();
    const at = centre(h, sofa.id);
    const snap = saveSnapshot(h, r.id, 'A');
    redrawRoom(h, r.id, rectSides(4000, 3000)); // new wall ids
    setReading(h, { kind: 'wall', id: roomView(h, r.id).walls[0]!.id }, 3000);
    setReading(h, { kind: 'wall', id: roomView(h, r.id).walls[1]!.id }, 4000);
    restoreSnapshot(h, snap.id);
    const now = centre(h, sofa.id);
    expect(Math.abs(now.x - at.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(now.y - at.y)).toBeLessThanOrEqual(1);
  });

  it('sync records carry snapshots, and deleting the room deletes them', () => {
    const { h, r } = setup();
    saveSnapshot(h, r.id, 'One'); saveSnapshot(h, r.id, 'Two');
    const recs = toRecords(h);
    expect(recs.filter((x) => x.collection === 'snapshots')).toHaveLength(2);
    expect(fromRecords(recs).homes[0]!.snapshots!.map((s) => s.name).sort()).toEqual(['One', 'Two']);
    removeRoom(h, r.id);
    expect(h.snapshots).toEqual([]);
  });
});
