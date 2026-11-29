import * as THREE from 'three';
import type { Shape } from '@debkosh/naksha-core';
import type { PlacedRoom } from './level';

/*
 * Simple parametric 3D models, built from an item's own parameters (no model files, so
 * nothing to license or download). Local frame: x along the item's width, z along its depth,
 * y up from the floor, centre at the origin. Anything unknown falls back to a box.
 */

const M = 0.001;
const mat = (color: number, roughness = 0.7, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
const MAT = {
  wood: mat(0x6b4429, 0.55), woodLight: mat(0xa8835a, 0.6), fabric: mat(0x8a8f99, 0.95), cushion: mat(0x9aa0aa, 0.95),
  white: mat(0xf2f2f0, 0.4), metal: mat(0xc9ccd0, 0.35, { metalness: 0.7 }), dark: mat(0x1d1d1f, 0.4),
  fixture: mat(0xe8e4dc, 0.5), glow: mat(0xfff3dc, 0.5, { emissive: 0xffcf8a, emissiveIntensity: 1.2 }), gap: mat(0x3a3a3a, 0.8),
  pooja: mat(0xd9b77a, 0.5), bedding: mat(0xe9e4da, 0.95),
};

/** A box in mm: size, and the position of its centre. */
function box(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) {
  if (w <= 0 || h <= 0 || d <= 0) return;
  const b = new THREE.Mesh(new THREE.BoxGeometry(w * M, h * M, d * M), m);
  b.position.set(x * M, y * M, z * M);
  g.add(b);
}
function cyl(g: THREE.Group, r: number, h: number, x: number, y: number, z: number, m: THREE.Material, seg = 24) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r * M, r * M, h * M, seg), m);
  c.position.set(x * M, y * M, z * M);
  g.add(c);
}

const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
const rectOf = (s: Shape) => ('rect' in s ? s.rect : null);

type Item = PlacedRoom['objects'][number];

/** Four legs inset from the corners. */
function legs(g: THREE.Group, w: number, d: number, h: number, t: number, inset: number, m: THREE.Material) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, t, h, t, sx * (w / 2 - inset - t / 2), h / 2, sz * (d / 2 - inset - t / 2), m);
}

function furniture(o: Item, g: THREE.Group) {
  const w = num(o.params.width, 1000), d = num(o.params.depth, 500), h = num(o.params.height, 750);
  switch (String(o.params.kind)) {
    case 'table': { const top = 40; box(g, w, top, d, 0, h - top / 2, 0, MAT.wood); legs(g, w, d, h - top, 60, 50, MAT.wood); break; }
    case 'chair': {
      const seatH = Math.min(450, h * 0.5), t = 35;
      box(g, w, t, d, 0, seatH - t / 2, 0, MAT.woodLight);
      legs(g, w, d, seatH - t, 35, 15, MAT.woodLight);
      box(g, w, h - seatH, 30, 0, seatH + (h - seatH) / 2, d / 2 - 15, MAT.woodLight); // back on the far side; rotate to turn it
      break;
    }
    case 'bench': {
      const t = 50;
      box(g, w, t, d, 0, h - t / 2, 0, MAT.woodLight);
      for (const sx of [-1, 1]) box(g, 40, h - t, d - 40, sx * (w / 2 - 80), (h - t) / 2, 0, MAT.woodLight);
      break;
    }
    case 'sofa': {
      const seat = h * 0.5, arm = Math.min(180, w * 0.12), backT = Math.min(200, d * 0.25);
      box(g, w, seat * 0.6, d, 0, seat * 0.3, 0, MAT.fabric);
      box(g, w - 2 * arm, seat * 0.4, d - backT, 0, seat * 0.8, -backT / 2, MAT.cushion);
      box(g, w, h, backT, 0, h / 2, d / 2 - backT / 2, MAT.fabric);
      for (const sx of [-1, 1]) box(g, arm, h * 0.7, d, sx * (w / 2 - arm / 2), h * 0.35, 0, MAT.fabric);
      break;
    }
    case 'bed': {
      box(g, w, h * 0.6, d, 0, h * 0.3, 0, MAT.woodLight);
      box(g, w - 40, h * 0.4, d - 40, 0, h * 0.8, 0, MAT.bedding);
      box(g, w, 1000, 60, 0, 500, -d / 2 + 30, MAT.wood); // headboard on the near side
      break;
    }
    case 'tv': {
      box(g, w, h, d, 0, h / 2, 0, MAT.wood);
      box(g, w - 20, 4, 4, 0, h * 0.5, d / 2, MAT.gap);
      const sw = Math.min(w * 0.75, 1450), sh = sw * 0.57;
      box(g, sw, sh, 30, 0, h + 300 + sh / 2, 0, MAT.dark);
      box(g, sw * 0.3, 300, 40, 0, h + 150, 0, MAT.dark);
      break;
    }
    case 'fridge': {
      box(g, w, h, d, 0, h / 2, 0, MAT.white);
      box(g, 6, h - 40, 4, 0, h / 2, -d / 2, MAT.gap); // side-by-side split on the front
      for (const sx of [-1, 1]) box(g, 20, 400, 30, sx * 40, h * 0.6, -d / 2 - 15, MAT.metal);
      break;
    }
    case 'pooja': {
      box(g, w, h, d, 0, h / 2, 0, MAT.pooja);
      box(g, w * 0.8, h * 0.5, 10, 0, h * 0.55, -d / 2, MAT.wood);
      break;
    }
    case 'cabinet': case 'wallcab': {
      box(g, w, h, d, 0, h / 2, 0, MAT.woodLight);
      box(g, 4, h - 20, 4, 0, h / 2, -d / 2, MAT.gap);
      break;
    }
    default: box(g, w, h, d, 0, h / 2, 0, MAT.woodLight);
  }
}

/** Build one item in its local frame. Fans add their blades to `spin`. */
export function buildItem(o: Item, ceilingMm: number, spin: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  const p = o.params;
  if (o.def === 'furniture.box') furniture(o, g);
  else if (o.def === 'fan.ceiling') {
    const sweep = num(p.sweep, 1200), rod = num(p.downrod, 300), mr = num(p.motorR, 100), mh = num(p.motorH, 80), cr = num(p.canopyR, 70);
    const top = ceilingMm;
    cyl(g, cr, 60, 0, top - 30, 0, MAT.fixture, 32);
    cyl(g, 10, rod, 0, top - rod / 2, 0, MAT.fixture, 12);
    cyl(g, mr, mh, 0, top - rod - mh / 2, 0, MAT.fixture, 32);
    const blades = new THREE.Group();
    const n = Math.round(num(p.blades, 3)), len = sweep / 2 - mr;
    for (let i = 0; i < n; i++) {
      const arm = new THREE.Group();
      box(arm, len, 8, Math.min(120, len * 0.25), mr + len / 2, 0, 0, MAT.fixture);
      arm.rotation.y = (i * Math.PI * 2) / n;
      blades.add(arm);
    }
    blades.position.y = (top - rod - mh * 0.6) * M;
    g.add(blades);
    spin.push(blades);
  } else if (o.def.startsWith('pendant.')) {
    const r = rectOf(o.local), len = r?.w ?? num(p.length, 1050), wid = r?.d ?? num(p.width, 80), bh = num(p.bodyH, 60), bottom = num(p.bottom, 1600);
    box(g, len, bh, wid, 0, bottom + bh / 2, 0, MAT.wood);
    box(g, len - 30, 4, Math.min(18, wid - 10), 0, bottom + 2, 0, MAT.glow); // the light strip underneath
    const sup = o.zones.supports;
    const pts = sup && 'points' in sup ? sup.points : [{ x: -len / 4, y: 0 }, { x: len / 4, y: 0 }];
    for (const q of pts) {
      const h = ceilingMm - (bottom + bh);
      cyl(g, 3, h, q.x, bottom + bh + h / 2, q.y, MAT.white, 12);
      cyl(g, 24, 12, q.x, ceilingMm - 6, q.y, MAT.white, 24);
    }
  } else if (o.tags.includes('light')) {
    const s = o.local, rr = 'circle' in s ? s.circle.r : 75;
    cyl(g, rr, Math.max(o.heightMm, 20), 0, o.elevMm + Math.max(o.heightMm, 20) / 2, 0, MAT.glow, 32);
  } else {
    // unknown definition: the plan footprint as a box (the 2D-complete fallback)
    const r = rectOf(o.local), c = 'circle' in o.local ? o.local.circle.r * 2 : 0;
    const h = Math.max(o.heightMm, 20);
    box(g, r?.w ?? (c || 200), h, r?.d ?? (c || 200), 0, o.elevMm + h / 2, 0, MAT.fixture);
  }
  // furniture may sit raised (a wall cabinet): lift the whole model
  if (o.def === 'furniture.box') g.position.y = num(p.elev, 0) * M;
  return g;
}
