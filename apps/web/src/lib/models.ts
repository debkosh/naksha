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
const BASE = {
  wood: mat(0x6b4429, 0.55), woodLight: mat(0xa8835a, 0.6), fabric: mat(0x8a8f99, 0.95), cushion: mat(0x9aa0aa, 0.95),
  white: mat(0xf2f2f0, 0.4), metal: mat(0xc9ccd0, 0.35, { metalness: 0.7 }), dark: mat(0x1d1d1f, 0.4),
  fixture: mat(0xe8e4dc, 0.5), gap: mat(0x3a3a3a, 0.8),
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
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const cache = new Map<string, THREE.MeshStandardMaterial>();
/** A material in a person-picked colour (shared, so many items don't make many materials). */
const tint = (c: string, roughness = 0.6) => { const k = c + roughness; let m = cache.get(k); if (!m) cache.set(k, (m = mat(new THREE.Color(c).getHex(), roughness))); return m; };
const glowCache = new Map<string, THREE.MeshStandardMaterial>();
/** Something that gives light: its colour, brighter when the room's lights are on. */
const glow = (c: string, on: boolean, lit: boolean) => {
  const k = `${c}${on}${lit}`; let m = glowCache.get(k);
  if (!m) glowCache.set(k, (m = new THREE.MeshStandardMaterial({ color: on ? c : 0xdddddd, emissive: on ? c : 0x000000, emissiveIntensity: on ? (lit ? 2.2 : 0.8) : 0, roughness: 0.5 })));
  return m;
};
/** A real light, only in "lights on" mode (they are costly, and daylight hides them anyway). */
function lamp(g: THREE.Group, c: string, power: number, x: number, y: number, z: number, lit: boolean, on: boolean, distance = 6) {
  if (!lit || !on) return;
  const l = new THREE.PointLight(c, power, distance, 2);
  l.position.set(x * M, y * M, z * M);
  g.add(l);
}
const rectOf = (s: Shape) => ('rect' in s ? s.rect : null);

type Item = PlacedRoom['objects'][number];

/** Four legs inset from the corners. */
function legs(g: THREE.Group, w: number, d: number, h: number, t: number, inset: number, m: THREE.Material) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, t, h, t, sx * (w / 2 - inset - t / 2), h / 2, sz * (d / 2 - inset - t / 2), m);
}

function furniture(o: Item, g: THREE.Group) {
  const w = num(o.params.width, 1000), d = num(o.params.depth, 500), h = num(o.params.height, 750);
  // a picked colour replaces the main material of every part
  const pick = typeof o.params.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.params.color) ? tint(o.params.color) : null;
  const MAT = pick ? Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, k === 'gap' || k === 'metal' || k === 'dark' || k === 'bedding' || k === 'cushion' ? v : pick])) as typeof BASE : BASE;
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

/** A tapered leg: thicker at the top. */
function leg(g: THREE.Group, top: number, bottom: number, h: number, x: number, z: number, m: THREE.Material, tilt = 0) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(top * M, bottom * M, h * M, 12), m);
  c.position.set(x * M, (h / 2) * M, z * M);
  if (tilt) { c.rotation.z = x > 0 ? -tilt : tilt; c.rotation.x = z > 0 ? tilt : -tilt; }
  g.add(c);
}
function button(g: THREE.Group, x: number, y: number, z: number, m: THREE.Material) {
  const s = new THREE.Mesh(new THREE.SphereGeometry(9 * M, 8, 6), m);
  s.position.set(x * M, y * M, z * M);
  g.add(s);
}

/** Upholstered sofa: square arms, a seat cushion per seat, tufted back cushions, tapered legs. */
function sofa(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 1829), d = num(p.depth, 813), h = num(p.height, 889), seatH = num(p.seatH, 457), sd = num(p.seatDepth, 559);
  const armW = num(p.armW, 150), armH = num(p.armH, 610), legH = num(p.legH, 110), n = Math.max(1, Math.round(num(p.seats, 3)));
  const fab = tint(hex(p.color, '#d9ccb6'), 0.95), legs = tint(hex(p.legColor, '#3a2a1e'), 0.5);
  const dark = tint(new THREE.Color(hex(p.color, '#d9ccb6')).multiplyScalar(0.72).getHexString().replace(/^/, '#'), 0.95);
  const cushT = 140, baseTop = seatH - cushT, backT = d - sd;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(g, 22, 14, legH, sx * (w / 2 - 70), sz * (d / 2 - 70), legs);
  box(g, w, baseTop - legH, d, 0, legH + (baseTop - legH) / 2, 0, fab); // base
  for (const sx of [-1, 1]) box(g, armW, armH - legH, d, sx * (w / 2 - armW / 2), legH + (armH - legH) / 2, 0, fab); // arms
  const inner = w - 2 * armW, each = inner / n, frameT = Math.min(160, backT * 0.55);
  box(g, inner, h - baseTop, frameT, 0, baseTop + (h - baseTop) / 2, -d / 2 + frameT / 2, fab); // back frame
  for (let i = 0; i < n; i++) {
    const x = -inner / 2 + each * (i + 0.5);
    box(g, each - 8, cushT, sd, x, baseTop + cushT / 2, d / 2 - sd / 2, fab); // seat cushion
    const bt = backT - frameT, bz = -d / 2 + frameT + bt / 2, bh = h - seatH - 30;
    box(g, each - 8, bh, bt, x, seatH + bh / 2, bz, fab); // back cushion
    for (const ry of [0.35, 0.7]) for (const rx of [-0.25, 0.25]) button(g, x + rx * each, seatH + bh * ry, bz + bt / 2, dark); // tufting
  }
}

/** Rocking chair: two side frames on curved rockers, a seat and a reclined back cushion. */
function rocker(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 610), d = num(p.depth, 1016), h = num(p.height, 787), armH = num(p.armH, 533), seatH = num(p.seatH, 380);
  const wood = tint(hex(p.color, '#b5652b'), 0.5), cush = tint(hex(p.cushion, '#efe9dc'), 0.95);
  const z = (f: number) => f * d / 2;
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 25);
    // side profile, seen from the side: rocker curve, front post, arm, back post
    const pts = [[z(-1), 170], [z(-0.6), 60], [z(0), 20], [z(0.6), 60], [z(1), 170], [z(0.45), armH], [z(-0.45), armH]];
    const curve = new THREE.CatmullRomCurve3(pts.map(([zz, y]) => new THREE.Vector3(x * M, y! * M, zz! * M)), true, 'catmullrom', 0.15);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 16 * M, 8, true), wood));
  }
  for (const f of [-0.35, 0.35]) box(g, w - 50, 30, 40, 0, seatH - 60, z(f), wood); // stretchers under the seat
  const seat = new THREE.Mesh(new THREE.BoxGeometry((w - 70) * M, 80 * M, d * 0.5 * M), cush);
  seat.position.set(0, seatH * M, z(0.05) * M); seat.rotation.x = -0.08; g.add(seat);
  const backH = h - seatH + 40;
  const back = new THREE.Mesh(new THREE.BoxGeometry((w - 70) * M, backH * M, 80 * M), cush);
  back.position.set(0, (seatH + backH / 2 - 20) * M, z(-0.42) * M); back.rotation.x = -0.38; g.add(back);
  const rail = new THREE.Mesh(new THREE.BoxGeometry((w - 50) * M, 30 * M, 30 * M), wood);
  rail.position.set(0, (seatH + backH * 0.9) * M, z(-0.62) * M); g.add(rail);
}

/** TV unit: walnut body on white legs, two white doors on the left, open shelves on the right, a raised top shelf. */
function tvUnit(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 1400), d = num(p.depth, 350), bh = num(p.bodyH, 350), legH = num(p.legH, 118), sd = num(p.shelfD, 200), rise = num(p.shelfRise, 80);
  const body = tint(hex(p.color, '#6b4429'), 0.55), acc = tint(hex(p.accent, '#ece9e3'), 0.5);
  const inside = tint(new THREE.Color(hex(p.color, '#6b4429')).multiplyScalar(0.55).getHexString().replace(/^/, '#'), 0.8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(g, 18, 10, legH, sx * (w / 2 - 80), sz * (d / 2 - 60), acc, 0.08);
  const y0 = legH, t = 18, front = d / 2;
  box(g, w, bh, d, 0, y0 + bh / 2, 0, body);
  const doorW = w * 0.42, xL = -w / 2 + t;
  for (let i = 0; i < 2; i++) box(g, doorW / 2 - 2, bh - 2 * t, 4, xL + doorW / 4 + i * doorW / 2, y0 + bh / 2, front + 2, acc); // two doors
  for (const i of [0, 1]) box(g, 14, 90, 10, xL + doorW / 2 + (i ? 18 : -18), y0 + bh * 0.55, front + 8, acc); // handles
  // open compartments: two stacked in the middle, one tall on the right
  const mx = xL + doorW + t, mw = 360, rw = w / 2 - t - (mx + mw + t);
  box(g, mw, bh / 2 - 1.5 * t, 6, mx + mw / 2, y0 + t + (bh / 2 - 1.5 * t) / 2, front + 1, inside);
  box(g, mw, bh / 2 - 1.5 * t, 6, mx + mw / 2, y0 + bh / 2 + t / 2 + (bh / 2 - 1.5 * t) / 2, front + 1, inside);
  if (rw > 50) box(g, rw, bh - 2 * t, 6, mx + mw + t + rw / 2, y0 + bh / 2, front + 1, inside);
  if (sd > 0) {
    for (const sx of [-0.28, 0.28]) box(g, 30, rise, 30, sx * w, y0 + bh + rise / 2, -d / 2 + sd / 2, body);
    box(g, w, t, sd, 0, y0 + bh + rise + t / 2, -d / 2 + sd / 2, acc); // the white top shelf, at the back
  }
}

/** Shoe cabinet: walnut carcass on angled legs, white drawer over two doors, a tall right door, a brown band. */
function shoeCabinet(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 985), d = num(p.depth, 342), h = num(p.height, 768), legH = num(p.legH, 110), dh = num(p.drawerH, 100);
  const body = tint(hex(p.color, '#6b4429'), 0.55), acc = tint(hex(p.accent, '#ece9e3'), 0.5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(g, 18, 10, legH, sx * (w / 2 - 70), sz * (d / 2 - 50), body, 0.12);
  const y0 = legH, bh = h - legH, t = 16, front = d / 2;
  box(g, w, bh, d, 0, y0 + bh / 2, 0, body);
  const lw = (w - 2 * t) * 0.667, rw = w - 2 * t - lw, xL = -w / 2 + t;
  const top = y0 + bh - t, bottom = y0 + t;
  if (dh > 0) box(g, lw - 4, dh - 4, 6, xL + lw / 2, top - dh / 2, front + 3, acc); // drawer
  const doorTop = top - (dh > 0 ? dh : 0);
  for (let i = 0; i < 2; i++) box(g, lw / 2 - 4, doorTop - bottom - 4, 6, xL + lw / 4 + (i * lw) / 2, bottom + (doorTop - bottom) / 2, front + 3, acc);
  box(g, rw - 4, top - bottom - 4, 6, xL + lw + rw / 2, bottom + (top - bottom) / 2, front + 3, acc);
  box(g, w - 2 * t - 60, 50, 8, 0, bottom + 90, front + 7, body); // the brown band across the doors
  for (const x of [xL + lw / 2 - 25, xL + lw / 2 + 25, xL + lw + 40]) box(g, 18, 110, 10, x, (dh > 0 ? doorTop : top) - 120, front + 10, acc); // handles
  if (dh > 0) box(g, 120, 14, 10, xL + lw / 2, top - dh / 2, front + 9, acc);
}

/** Build one item in its local frame. Fans add their blades to `spin`. */
export function buildItem(o: Item, ceilingMm: number, spin: THREE.Object3D[], lit = false): THREE.Group {
  const MAT = BASE;
  const on = o.params.on !== false;
  const g = new THREE.Group();
  const p = o.params;
  if (o.def === 'furniture.box') furniture(o, g);
  else if (o.def === 'sofa.modern') sofa(p, g);
  else if (o.def === 'chair.rocking') rocker(p, g);
  else if (o.def === 'storage.tvunit') tvUnit(p, g);
  else if (o.def === 'storage.shoecabinet') shoeCabinet(p, g);
  else if (o.def === 'fan.ceiling') {
    const sweep = num(p.sweep, 1200), rod = num(p.downrod, 300), mr = num(p.motorR, 100), mh = num(p.motorH, 80), cr = num(p.canopyR, 70);
    const top = ceilingMm, fm = tint(hex(p.color, '#e8e4dc'), 0.5);
    cyl(g, cr, 60, 0, top - 30, 0, fm, 32);
    cyl(g, 10, rod, 0, top - rod / 2, 0, fm, 12);
    cyl(g, mr, mh, 0, top - rod - mh / 2, 0, fm, 32);
    const blades = new THREE.Group();
    const n = Math.round(num(p.blades, 3)), len = sweep / 2 - mr;
    for (let i = 0; i < n; i++) {
      const arm = new THREE.Group();
      box(arm, len, 8, Math.min(120, len * 0.25), mr + len / 2, 0, 0, fm);
      arm.rotation.y = (i * Math.PI * 2) / n;
      blades.add(arm);
    }
    blades.position.y = (top - rod - mh * 0.6) * M;
    g.add(blades);
    spin.push(blades);
  } else if (o.def.startsWith('pendant.')) {
    const r = rectOf(o.local), len = r?.w ?? num(p.length, 1050), wid = r?.d ?? num(p.width, 80), bh = num(p.bodyH, 60), bottom = num(p.bottom, 1600);
    const finish: Record<string, string> = { walnut: '#6b4429', 'light-oak': '#c9a273', 'matte-black': '#1f1e1d', white: '#ece9e3' };
    const lc = hex(p.lightColor, '#ffd7a0');
    box(g, len, bh, wid, 0, bottom + bh / 2, 0, tint(finish[String(p.finish)] ?? '#6b4429', 0.55));
    box(g, len - 30, 4, Math.min(18, wid - 10), 0, bottom + 2, 0, glow(lc, on, lit)); // the light strip underneath
    lamp(g, lc, 1.6, 0, bottom - 80, 0, lit, on, 4);
    const sup = o.zones.supports;
    const pts = sup && 'points' in sup ? sup.points : [{ x: -len / 4, y: 0 }, { x: len / 4, y: 0 }];
    for (const q of pts) {
      const h = ceilingMm - (bottom + bh);
      cyl(g, 3, h, q.x, bottom + bh + h / 2, q.y, MAT.white, 12);
      cyl(g, 24, 12, q.x, ceilingMm - 6, q.y, MAT.white, 24);
    }
  } else if (o.def === 'decor.plant') {
    const potD = num(p.potD, 350), potH = num(p.potH, 350), spread = num(p.spread, 700), height = num(p.height, 1300), stand = num(p.stand, 0);
    if (stand > 0) { // a slim stand: top, three legs
      box(g, potD + 60, 20, potD + 60, 0, stand - 10, 0, MAT.wood);
      for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3; cyl(g, 12, stand - 20, Math.cos(a) * potD * 0.4, (stand - 20) / 2, Math.sin(a) * potD * 0.4, MAT.wood, 8); }
    }
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(potD / 2 * M, potD * 0.38 * M, potH * M, 24), tint(hex(p.potColor, '#c9b8a0'), 0.8));
    pot.position.y = (stand + potH / 2) * M; g.add(pot);
    // foliage: a few overlapping leaf clusters within the spread and height
    const leaves = tint(hex(p.color, '#4f7a46'), 0.9), fh = Math.max(height - potH, 100);
    const narrow = spread < potD * 1.4;
    const clusters = narrow ? 5 : 7;
    for (let i = 0; i < clusters; i++) {
      const a = (i / clusters) * Math.PI * 2, rr = i === 0 ? 0 : spread * 0.22;
      const r = narrow ? spread * 0.25 : spread * 0.3;
      const s = new THREE.Mesh(new THREE.SphereGeometry(r * M, 12, 10), leaves);
      s.scale.y = narrow ? fh / r / 2.2 : Math.max(0.8, fh / spread);
      s.position.set(Math.cos(a) * rr * M, (stand + potH + fh * (i === 0 ? 0.55 : 0.4)) * M, Math.sin(a) * rr * M);
      g.add(s);
    }
  } else if (o.def === 'light.lamp') {
    const h = num(p.height, 1600), sd = num(p.shadeD, 420), bd = num(p.baseD, 300), el = num(p.elev, 0), table = p.style === 'table';
    const body = tint(hex(p.color, '#2b2b2b'), 0.4), lc = hex(p.lightColor, '#ffd49a');
    const shadeH = table ? h * 0.4 : Math.min(320, h * 0.2);
    cyl(g, bd / 2, table ? h * 0.12 : 25, 0, el + (table ? h * 0.06 : 12), 0, body, 24);
    cyl(g, table ? 14 : 12, h - shadeH, 0, el + (h - shadeH) / 2, 0, body, 12);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(sd * 0.36 * M, sd / 2 * M, shadeH * M, 28, 1, true), new THREE.MeshStandardMaterial({ color: hex(p.shadeColor, '#f3ead8'), emissive: on ? lc : '#000000', emissiveIntensity: on ? (lit ? 0.9 : 0.25) : 0, side: THREE.DoubleSide, roughness: 0.9 }));
    shade.position.y = (el + h - shadeH / 2) * M; g.add(shade);
    lamp(g, lc, table ? 1.2 : 2, 0, el + h - shadeH / 2, 0, lit, on, table ? 4 : 6);
  } else if (o.def === 'tv.wall') {
    const r = rectOf(o.local), w = r?.w ?? 1218, t = r?.d ?? 30, h = Math.max(o.heightMm, 100), el = o.elevMm;
    box(g, w, h, t, 0, el + h / 2, 0, tint(hex(p.color, '#151515'), 0.3));
    // the screen faces the room: local +z
    box(g, w - 16, h - 16, 2, 0, el + h / 2, t / 2 + 1, new THREE.MeshStandardMaterial({ color: 0x0a0d12, roughness: 0.15, metalness: 0.2 }));
  } else if (o.def === 'light.strip') {
    const r = rectOf(o.local), len = r?.w ?? 1000, wid = r?.d ?? 17, th = Math.max(o.heightMm, 4), lc = hex(p.lightColor, '#ffcf90');
    box(g, len, th, wid, 0, o.elevMm + th / 2, 0, glow(lc, on, lit));
    // a few lights along the strip, so it washes the ceiling and walls
    const n = Math.max(1, Math.min(4, Math.round(len / 1500)));
    for (let i = 0; i < n; i++) lamp(g, lc, 0.5, -len / 2 + (len * (i + 0.5)) / n, o.elevMm - 40, 0, lit, on, 2.5);
  } else if (o.tags.includes('light')) {
    const s = o.local, rr = 'circle' in s ? s.circle.r : 75, lc = hex(p.lightColor, '#fff1dc');
    cyl(g, rr, Math.max(o.heightMm, 20), 0, o.elevMm + Math.max(o.heightMm, 20) / 2, 0, glow(lc, on, lit), 32);
    lamp(g, lc, 1.4, 0, o.elevMm - 60, 0, lit, on, 5);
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
