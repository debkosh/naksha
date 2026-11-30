import { describe, expect, it } from 'vitest';
import { addCove, addObject, addRoom, counterIds, layout, newHome, pose, rectSides, replaceObject, roomView, setIdFactory, setLayer, solve, toWorld } from '../src/index.js';
import { registry } from './helpers.js';

setIdFactory(counterIds('i'));
const R = registry();
const room = () => { const h = newHome('H'); const r = addRoom(h, h.levels[0]!.id, 'R', rectSides(4000, 3000), { measured: true }); return { h, r }; };
const where = (h: ReturnType<typeof room>['h'], id: string) => { const o = h.objects.find((x) => x.id === id)!; const v = roomView(h, o.parent); return { o, ps: pose(o, v, layout(v, solve(v)))! }; };

describe('new items', () => {
  it('a 55 inch TV snaps flush to the nearest wall and faces the room', () => {
    // rectSides(4000, 3000): x from 0 to 4000, y from 0 to 3000; tap near the right wall (x = 4000)
    const { h, r } = room();
    const tv = addObject(h, r.id, R, 'tv.wall', { x: 3800, y: 1500 }, { preset: '55' });
    const { o, ps } = where(h, tv.id);
    expect(o.rot === 90 || o.rot === 270).toBe(true);
    const foot = toWorld(o.snapshot.footprint, ps);
    const xs = foot.kind === 'poly' ? foot.pts.map((q) => q.x) : [];
    expect(Math.round(Math.max(...xs))).toBe(4000); // back of the TV on the wall
    expect(o.snapshot.footprint).toEqual({ rect: { w: 1218, d: 30 } }); // 55" 16:9 is 1218 wide
    expect(o.snapshot.heightMm).toBe(685);
  });

  it('plants, lamps and the two-seat sofa place with their sizes', () => {
    const { h, r } = room();
    const plant = addObject(h, r.id, R, 'decor.plant', { x: 500, y: 500 }, { preset: 'on-stand' });
    expect(plant.snapshot.heightMm).toBe(650 + 550);
    const lamp = addObject(h, r.id, R, 'light.lamp', { x: 1000, y: 500 }, { preset: 'table-lamp' });
    expect(lamp.snapshot.elevMm).toBe(750);
    // dropped so it pokes 0.5 m into the far wall: it lands flat against it
    const sofa = addObject(h, r.id, R, 'sofa.modern', { x: 1500, y: 3000 }, { preset: '2-seater' });
    expect(sofa.snapshot.footprint).toEqual({ rect: { w: 1397, d: 813 } });
    expect(sofa.name).toBe('Sofa, 2 seater');
    expect(sofa.anchors.map((a) => a.estMm)).toContain(0);
  });

  it('cove lighting puts a strip along every wall, just under the ceiling', () => {
    const { h, r } = room();
    const strips = addCove(h, r.id, R);
    expect(strips).toHaveLength(4);
    expect(strips.map((s) => (s.snapshot.footprint as { rect: { w: number } }).rect.w).sort()).toEqual([2900, 2900, 3900, 3900]);
    expect(strips.every((s) => s.snapshot.elevMm === 2700 - 50 - 8)).toBe(true);
    const { ps } = where(h, strips[0]!.id);
    expect(ps.centre.x).toBe(50); // 50 in from the first wall (x = 0)
  });

  it('layers move items up and down the drawing order', () => {
    const { h, r } = room();
    const t = addObject(h, r.id, R, 'furniture.box', { x: 1500, y: 2000 }, { preset: 'dining-table-5x4ft' });
    setLayer(h, t.id, 1); setLayer(h, t.id, 1);
    expect(h.objects.find((o) => o.id === t.id)!.layer).toBe(2);
    setLayer(h, t.id, -1);
    expect(h.objects.find((o) => o.id === t.id)!.layer).toBe(1);
  });
});

describe('furniture that stands against a wall', () => {
  it('sofa, TV unit and shoe cabinet turn their back to the nearest wall and sit flush; a rocking chair does not', () => {
    const { h, r } = room(); // x 0..4000, y 0..3000
    const sofa = addObject(h, r.id, R, 'sofa.modern', { x: 2000, y: 2700 }, { preset: '3-seater' }); // near y = 3000
    const unit = addObject(h, r.id, R, 'storage.tvunit', { x: 2000, y: 250 }, { preset: '140' }); // near y = 0
    const shoes = addObject(h, r.id, R, 'storage.shoecabinet', { x: 3800, y: 1500 }); // near x = 4000
    const rock = addObject(h, r.id, R, 'chair.rocking', { x: 2000, y: 1500 });
    expect([sofa.rot, unit.rot, shoes.rot, rock.rot]).toEqual([180, 0, 90, 0]);
    for (const o of [sofa, unit, shoes]) expect(o.anchors[0].estMm).toBe(0);
    expect(sofa.snapshot.footprint).toEqual({ rect: { w: 1829, d: 813 } });
    expect(shoes.snapshot.heightMm).toBe(768);
    expect(unit.name).toBe('TV unit, 140 cm, walnut and white');
  });
});

describe('duplicate', () => {
  it('copies an item 30 cm away with the same size, colour and rotation', async () => {
    const { duplicateObject } = await import('../src/index.js');
    const { h, r } = room();
    const s = addObject(h, r.id, R, 'sofa.modern', { x: 2000, y: 1500 }, { preset: '2-seater', rot: 90 });
    const c = duplicateObject(h, s.id)!;
    expect(c.id).not.toBe(s.id);
    expect(c).toMatchObject({ name: 'Sofa, 2 seater (copy)', rot: 90, params: s.params, def: s.def });
    const a = where(h, s.id).ps.centre, b = where(h, c.id).ps.centre;
    expect([Math.round(b.x - a.x), Math.round(b.y - a.y)]).toEqual([300, 300]);
  });

  it('an item can be changed into another kind in the same spot', () => {
    const { h, r } = room();
    const l = addObject(h, r.id, R, 'light.ceiling', { x: 1200, y: 900 }, { params: { lightColor: '#e3eeff' } });
    const at = where(h, l.id).ps.centre;
    replaceObject(h, l.id, R, 'pendant.pinecone', { preset: 'lotus-2b' });
    const { o, ps } = where(h, l.id);
    expect(o.def).toBe('pendant.pinecone@1');
    expect(o.name).toBe('Pinecone pendant, Lotus 2B (35 cm)');
    expect(o.params.lightColor).toBe('#e3eeff'); // the light's colour carries over
    expect(o.params.diameter).toBe(350);
    expect(ps.centre).toEqual(at);
    // a name the user chose stays; furniture placed by its edge keeps its centre
    const s = addObject(h, r.id, R, 'sofa.modern', { x: 2000, y: 1500 }, { name: 'Big sofa', rot: 0 });
    const c0 = where(h, s.id).ps.centre;
    replaceObject(h, s.id, R, 'chair.rocking');
    const c1 = where(h, s.id).ps.centre;
    expect(where(h, s.id).o.name).toBe('Big sofa');
    expect(Math.hypot(c1.x - c0.x, c1.y - c0.y)).toBeLessThan(2);
  });
});
