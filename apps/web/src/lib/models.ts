import * as THREE from 'three';
import type { Pt, Shape } from '@debkosh/naksha-core';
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
  return c;
}

const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
/** Spot intensity per watt: a 15 W fitting gives 5. */
const PER_W = 1 / 3;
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
/**
 * A light that shines one way, like the real fitting: down from a ceiling light, pendant or
 * lamp shade, up onto the ceiling from a cove strip. `angle` is the half-angle of the cone.
 */
function spot(g: THREE.Group, c: string, power: number, x: number, y: number, z: number, lit: boolean, on: boolean, aim: 1 | -1, angle: number, distance = 6) {
  if (!lit || !on) return;
  const l = new THREE.SpotLight(c, power, distance, (angle * Math.PI) / 180, 0.75, 2);
  l.position.set(x * M, y * M, z * M);
  l.target.position.set(x * M, (y + aim * 1000) * M, z * M);
  g.add(l, l.target);
}
function lamp(g: THREE.Group, c: string, power: number, x: number, y: number, z: number, lit: boolean, on: boolean, distance = 6) {
  if (!lit || !on) return;
  const l = new THREE.PointLight(c, power, distance, 2);
  l.position.set(x * M, y * M, z * M);
  g.add(l);
}
const HIT = new THREE.MeshBasicMaterial({ visible: false });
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
      // the upholstered model (arms, a cushion per seat, tufted back), sized to this item; the
      // generic box's back was at +z, so it's turned round to keep placed sofas facing the same way
      const inner = new THREE.Group();
      const seats = Math.max(1, Math.round((w - 300) / 520));
      sofa({ width: w, depth: d, height: h, seats, seatH: Math.min(457, h * 0.52), seatDepth: d * 0.69, armW: Math.min(150, w * 0.12), armH: h * 0.69, legH: Math.min(110, h * 0.13), color: typeof o.params.color === 'string' && o.params.color ? o.params.color : '#2f6f73' }, inner);
      inner.rotation.y = Math.PI;
      g.add(inner);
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
    case 'pooja': pooja(o, g, w, d, h); break;
    case 'cabinet': case 'wallcab': {
      box(g, w, h, d, 0, h / 2, 0, MAT.woodLight);
      box(g, 4, h - 20, 4, 0, h / 2, -d / 2, MAT.gap);
      break;
    }
    default: box(g, w, h, d, 0, h / 2, 0, MAT.woodLight);
  }
}

/**
 * Pooja unit, as in the Room Sketch prototype: teak base, dark back panel, sides with two
 * turned pillars each at the front, a carved band across the top, a dark top slab, an arched
 * crest and three finials. Built facing +z, then turned to face away from its wall.
 */
function pooja(o: Item, outer: THREE.Group, w: number, d: number, h: number) {
  const g = new THREE.Group();
  const f = o.front, across = Math.abs(f.y) >= Math.abs(f.x);
  const W = across ? w : d, D = across ? d : w; // width across the front, depth back to front
  const teak = tint(hex(o.params.color, '#b4602a'), 0.45), dark = tint('#8a4419', 0.5);
  const base = 90, body = h * 0.62, top = base + body;
  box(g, W, base, D, 0, base / 2, 0, teak);
  box(g, W * 0.96, body, 20, 0, base + body / 2, -(D / 2 - 10), dark); // back panel
  for (const s of [-1, 1]) {
    box(g, 20, body, D * 0.9, s * (W / 2 - 10), base + body / 2, 0, teak); // sides
    for (const off of [45, 100]) { // turned pillars at the front
      const c = new THREE.Mesh(new THREE.CylinderGeometry(18 * M, 22 * M, body * 0.62 * M, 12), teak);
      c.position.set(s * (W / 2 - off) * M, (base + body * 0.31) * M, (D / 2 - 40) * M);
      g.add(c);
    }
  }
  box(g, W, body * 0.38, D * 0.95, 0, base + body * 0.81, 0, teak); // carved band
  box(g, W * 1.04, 30, D, 0, top + 15, 0, dark); // top slab
  const crest = new THREE.Mesh(new THREE.CircleGeometry(W * 0.4 * M, 24, 0, Math.PI), new THREE.MeshStandardMaterial({ color: hex(o.params.color, '#b4602a'), roughness: 0.45, side: THREE.DoubleSide }));
  crest.scale.set(1, 0.55, 1);
  crest.position.set(0, (top + 30) * M, (D / 2 - 50) * M);
  g.add(crest);
  for (const [u, hh] of [[-W / 2 + 40, 100], [W / 2 - 40, 100], [0, 200]] as const) { // finials
    const fn = new THREE.Mesh(new THREE.CylinderGeometry(12 * M, 30 * M, hh * M, 12), teak);
    fn.position.set(u * M, (top + 30 + hh / 2) * M, (D / 2 - 50) * M);
    g.add(fn);
    const k = new THREE.Mesh(new THREE.SphereGeometry(25 * M, 12, 10), teak);
    k.position.set(u * M, (top + 30 + hh) * M, (D / 2 - 50) * M);
    g.add(k);
  }
  g.rotation.y = Math.atan2(f.x, f.y); // +z → the front
  outer.add(g);
}

/** Bookshelf (DeckUp Plank Cove): two glass-door compartments, an open shelf, a cupboard with white doors, on a plinth. */
function bookshelf(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 600), d = num(p.depth, 290), h = num(p.height, 1780), plinth = num(p.plinth, 70);
  const body = tint(hex(p.color, '#5a3b26'), 0.6), acc = tint(hex(p.accent, '#ece9e3'), 0.5);
  const inside = tint(new THREE.Color(hex(p.color, '#5a3b26')).multiplyScalar(0.6).getHexString().replace(/^/, '#'), 0.8);
  const glass = new THREE.MeshStandardMaterial({ color: 0x9aa7ad, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.2 });
  const t = 18, front = d / 2;
  box(g, w, plinth, d - 20, 0, plinth / 2, -10, body);
  for (const s of [-1, 1]) box(g, t, h - plinth, d, s * (w / 2 - t / 2), plinth + (h - plinth) / 2, 0, body); // sides
  box(g, w, t, d, 0, h - t / 2, 0, body); // top
  box(g, w - 2 * t, h - plinth - t, 6, 0, plinth + (h - plinth - t) / 2, -front + 3, inside); // back
  // compartments from the bottom: cupboard 400, open 400, glass 390, glass 390 (scaled to the height)
  const parts = [400, 400, 390, 390], inner = h - plinth - t - (parts.length) * t;
  const k = inner / parts.reduce((a, b) => a + b, 0);
  let y = plinth;
  parts.forEach((ph0, i) => {
    box(g, w - 2 * t, t, d - 6, 0, y + t / 2, 3, body); // shelf
    const ph = ph0 * k, yc = y + t + ph / 2;
    if (i === 0) for (const s of [-1, 1]) { box(g, (w - 2 * t) / 2 - 3, ph - 4, 16, s * ((w - 2 * t) / 4), yc, front - 8, acc); box(g, 14, 14, 10, s * 25, yc + ph * 0.25, front + 4, MAT_KNOB); }
    else if (i === 1) { // a few books on the open shelf
      let x = -w / 2 + t + 20;
      for (const [bw, bh, c] of [[30, 0.85, '#7a2e2e'], [24, 0.78, '#2e4a7a'], [36, 0.9, '#c9a24a'], [28, 0.7, '#3d6b4a'], [22, 0.82, '#8a8a8a']] as const) {
        if (x + bw > w / 2 - t - 120) break;
        box(g, bw, ph * bh, d * 0.7, x + bw / 2, y + t + (ph * bh) / 2, -d * 0.1, tint(c, 0.8)); x += bw + 3;
      }
    } else box(g, w - 2 * t - 4, ph - 4, 6, 0, yc, front - 4, glass); // glass doors
    y += t + ph;
  });
}
const MAT_KNOB = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.4 });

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

// no environment map to reflect, so 'chrome' is a light, slightly shiny grey rather than true metal (which renders black)
const MAT_CHROME = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 0.3, roughness: 0.25 });
/* bathroom: local frame as for furniture, the wall behind at −z, the front at +z */
function toilet(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 370), d = num(p.depth, 660), h = num(p.height, 760), sh = num(p.seatH, 400);
  const china = tint(hex(p.color, '#f4f3ef'), 0.25), back = -d / 2, tankD = num(p.tankD, 170);
  box(g, w * 0.78, sh - 140, d - tankD - 120, 0, (sh - 140) / 2, back + tankD + (d - tankD - 120) / 2, china); // the foot, narrower
  box(g, w, 120, d - tankD + 20, 0, sh - 85, back + tankD - 20 + (d - tankD + 20) / 2, china); // the bowl
  box(g, w - 6, 22, d - tankD - 10, 0, sh - 14, back + tankD + (d - tankD - 10) / 2, tint('#fbfbf9', 0.2)); // seat and lid
  box(g, w, h - (sh - 150), tankD, 0, sh - 150 + (h - (sh - 150)) / 2, back + tankD / 2, china); // tank, to the wall
  box(g, w - 30, 14, tankD - 20, 0, h + 7, back + tankD / 2, china); // tank lid
  box(g, 70, 8, 30, 0, h + 18, back + tankD / 2, MAT_CHROME); // flush button
}
function basinCabinet(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 410), d = num(p.depth, 410), bh = num(p.basinH, 140), cw = num(p.cabW, 380), cd = num(p.cabD, 380), ch = num(p.cabH, 450), cb = num(p.cabBottom, 330);
  const back = -d / 2, top = cb + ch + bh;
  if (cw > 0) {
    const cab = tint(hex(p.cabColor, '#8d9094'), 0.6);
    box(g, cw, ch, cd, 0, cb + ch / 2, back + cd / 2, cab);
    box(g, cw - 8, ch - 8, 4, 0, cb + ch / 2, back + cd + 2, tint(hex(p.cabColor, '#8d9094'), 0.45)); // the door
  }
  const china = tint(hex(p.color, '#f6f5f1'), 0.2);
  // a square vessel: four sides and a floor, open at the top
  const t = 18;
  box(g, w, bh, t, 0, top - bh / 2, back + t / 2, china); box(g, w, bh, t, 0, top - bh / 2, back + d - t / 2, china);
  box(g, t, bh, d, -w / 2 + t / 2, top - bh / 2, 0 + back + d / 2, china); box(g, t, bh, d, w / 2 - t / 2, top - bh / 2, back + d / 2, china);
  box(g, w, 20, d, 0, top - bh + 10, back + d / 2, china);
  cyl(g, 22, 4, 0, top - bh + 22, back + d / 2, MAT_CHROME, 20); // the drain
  // a wall tap above it
  cyl(g, 14, 70, 0, top + 230, back + 35, MAT_CHROME, 12);
  rod(g, 10, new THREE.Vector3(0, top + 260, back + 30), new THREE.Vector3(0, top + 330, back + 90), MAT_CHROME);
  rod(g, 10, new THREE.Vector3(0, top + 330, back + 90), new THREE.Vector3(0, top + 250, back + 150), MAT_CHROME);
}
function mirrorCabinet(p: Record<string, unknown>, g: THREE.Group) {
  const w = num(p.width, 350), h = num(p.height, 500), d = num(p.depth, 120), y = num(p.elev, 1300) + h / 2;
  box(g, w, h, d - 6, 0, y, -3, tint(hex(p.color, '#b9bcbf'), 0.35));
  box(g, w - 4, h - 4, 6, 0, y, d / 2 - 3, MIRROR); // the mirror door
  cyl(g, 6, 12, (p.hinge === 'right' ? -1 : 1) * (w / 2 - 25), y - h / 2 + 50, d / 2 + 4, MAT_CHROME, 12).rotation.x = Math.PI / 2; // knob
}
/* wall fittings: the footprint's back edge (−z) is the wall */
const chrome = (p: Record<string, unknown>) => { const c = hex(p.color, '#d6d8db'); return c === '#d6d8db' ? MAT_CHROME : new THREE.MeshStandardMaterial({ color: c, metalness: 0.3, roughness: 0.25 }); };
const wallZ = (s: Shape) => -((rectOf(s)?.d ?? 100) / 2);
function showerHead(p: Record<string, unknown>, g: THREE.Group, s: Shape) {
  const size = num(p.size, 250), arm = num(p.arm, 330), y = num(p.elev, 2130), z0 = wallZ(s), m = chrome(p);
  cyl(g, 32, 10, 0, y + 60, z0 + 5, m, 20).rotation.x = Math.PI / 2; // wall plate
  rod(g, 11, new THREE.Vector3(0, y + 60, z0 + 8), new THREE.Vector3(0, y + 25, z0 + arm), m); // the arm, angled a little down
  box(g, size, 22, size, 0, y, z0 + arm, m); // the head
  box(g, size - 24, 3, size - 24, 0, y - 12, z0 + arm, tint('#e9eaec', 0.5)); // nozzle face
}
function showerMixer(p: Record<string, unknown>, g: THREE.Group, s: Shape) {
  const w = num(p.width, 170), h = num(p.height, 230), y = num(p.elev, 1300), z0 = wallZ(s), m = chrome(p);
  // a teardrop plate: a round bottom with a narrower top
  const plate = new THREE.Mesh(new THREE.CylinderGeometry((w / 2) * M, (w / 2) * M, 10 * M, 28), m);
  plate.rotation.x = Math.PI / 2; plate.position.set(0, (y - h / 2 + w / 2) * M, (z0 + 5) * M); g.add(plate);
  const top = new THREE.Mesh(new THREE.CylinderGeometry((w * 0.18) * M, (w / 2) * M, (h - w / 2) * M, 24, 1), m);
  top.scale.z = 10 / w; top.position.set(0, (y + (w / 2 - h / 2 + h / 2) / 2 + w / 4) * M, (z0 + 5) * M); g.add(top);
  cyl(g, 26, 60, 0, y - 20, z0 + 40, m, 16).rotation.x = Math.PI / 2; // the handle's body
  box(g, 36, 120, 22, 0, y - 80, z0 + 72, m); // the lever, pointing down
  cyl(g, 7, 40, 0, y + 45, z0 + 25, m, 10).rotation.x = Math.PI / 2; // the diverter knob
}
function wallTap(p: Record<string, unknown>, g: THREE.Group, s: Shape) {
  const y = num(p.elev, 760), reach = num(p.reach, 160), z0 = wallZ(s), m = chrome(p);
  cyl(g, 28, 8, 0, y, z0 + 4, m, 20).rotation.x = Math.PI / 2;
  rod(g, 14, new THREE.Vector3(0, y, z0 + 8), new THREE.Vector3(0, y - 20, z0 + reach), m); // the spout
  box(g, 30, 16, 70, 0, y + 25, z0 + 60, m); // the lever on top
}
function handShower(p: Record<string, unknown>, g: THREE.Group, s: Shape) {
  const y = num(p.elev, 1100), z0 = wallZ(s), m = chrome(p);
  box(g, 30, 40, 30, 0, y, z0 + 15, m); // the holder
  box(g, 32, 160, 26, 0, y - 60, z0 + 45, m); // the handle, resting in it
  box(g, 58, 90, 30, 0, y + 50, z0 + 50, m); // the head
}
const MIRROR = new THREE.MeshStandardMaterial({ color: 0xd3dde4, metalness: 0.25, roughness: 0.08 });
function exhaust(p: Record<string, unknown>, g: THREE.Group) {
  const s = num(p.size, 300), t = num(p.thickness, 120), y = num(p.elev, 1800) + s / 2, frame = tint(hex(p.color, '#f1f0ec'), 0.5);
  box(g, s, s, t, 0, y, 0, frame);
  cyl(g, s * 0.36, 6, 0, y, t / 2 + 2, tint('#c98f6a', 0.5), 28).rotation.x = Math.PI / 2; // the blades behind the louvres
  for (let i = 0; i < 9; i++) box(g, s - 50, 8, 10, 0, y - s / 2 + 40 + (i * (s - 80)) / 8, t / 2 + 8, frame);
}

/** A thin rod from a to b (mm, local frame). */
function rod(g: THREE.Group, r: number, a: THREE.Vector3, b: THREE.Vector3, m: THREE.Material) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r * M, r * M, len * M, 10), m);
  c.position.copy(a).add(b).multiplyScalar(0.5 * M);
  c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.add(c);
}
function globe(g: THREE.Group, d: number, x: number, y: number, z: number, m: THREE.Material) {
  const s = new THREE.Mesh(new THREE.SphereGeometry((d / 2) * M, 20, 14), m);
  s.position.set(x * M, y * M, z * M);
  g.add(s);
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
  else if (o.def === 'storage.bookshelf') bookshelf(p, g);
  else if (o.def === 'bath.wc') toilet(p, g);
  else if (o.def === 'bath.basin') basinCabinet(p, g);
  else if (o.def === 'fan.exhaust') exhaust(p, g);
  else if (o.def === 'bath.mirrorcab') mirrorCabinet(p, g);
  else if (o.def === 'bath.shower') showerHead(p, g, o.local);
  else if (o.def === 'bath.mixer') showerMixer(p, g, o.local);
  else if (o.def === 'bath.tap') wallTap(p, g, o.local);
  else if (o.def === 'bath.handshower') handShower(p, g, o.local);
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
  } else if (o.def === 'pendant.pinecone') {
    // canopy, rod, then rings of wooden petals that widen and then close in, light glowing between them
    const dia = num(p.diameter, 350), sh = num(p.shadeH, 220), drop = num(p.drop, 700), lc = hex(p.lightColor, '#ffd49a');
    const black = tint('#1c1c1c', 0.5), wood = tint(hex(p.color, '#b8743e'), 0.6);
    const top = ceilingMm - drop;
    cyl(g, 60, 25, 0, ceilingMm - 12, 0, black, 24);
    cyl(g, 5, drop, 0, ceilingMm - drop / 2, 0, black, 8);
    const core = new THREE.Mesh(new THREE.SphereGeometry(dia * 0.32 * M, 16, 12), glow(lc, on, lit));
    core.position.y = (top - sh * 0.5) * M; g.add(core);
    const rings = 6;
    for (let i = 0; i < rings; i++) {
      const f = (i + 0.5) / rings, y = top - sh * f;
      const r = (dia / 2) * Math.sin(Math.PI * (0.15 + 0.8 * f)); // narrow at the top, widest below middle, closing at the bottom
      const n = 10 + Math.round(r / 18), size = Math.max(40, r * 0.55);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + (i % 2) * (Math.PI / n);
        const petal = new THREE.Mesh(new THREE.BoxGeometry(size * M, 3 * M, size * 0.9 * M), wood);
        petal.position.set(Math.cos(a) * r * M, y * M, Math.sin(a) * r * M);
        petal.rotation.y = -a;
        petal.rotation.z = -0.9 + f * 0.6; // scales tilt outward and down, like a cone's
        g.add(petal);
      }
    }
    const pw = num(p.watts, 9) * PER_W;
    spot(g, lc, pw, 0, top - sh, 0, lit, on, -1, 60, 5);
    lamp(g, lc, pw * 0.15, 0, top - sh * 0.5, 0, lit, on, 3); // the glow through the petals, onto the ceiling too
  } else if (o.def === 'pendant.globebar') {
    // rod to a horizontal bar; opal globes alternate sitting on top of it and hanging just below
    const L = num(p.length, 1105), n = Math.max(2, Math.round(num(p.globes, 7))), D = num(p.globeD, 155), drop = num(p.drop, 800), lc = hex(p.lightColor, '#ffd49a');
    const metal = tint(hex(p.color, '#c9a24a'), 0.3), glass = on ? glow(lc, on, lit) : tint(hex(p.glass, '#f6f1e7'), 0.25);
    const y = ceilingMm - drop;
    cyl(g, 55, 22, 0, ceilingMm - 11, 0, metal, 24);
    cyl(g, 6, drop, 0, ceilingMm - drop / 2, 0, metal, 10);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(9 * M, 9 * M, L * M, 10), metal);
    bar.rotation.z = Math.PI / 2; bar.position.y = y * M; g.add(bar);
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + D / 2 + (i * (L - D)) / (n - 1);
      if (i % 2 === 0) { cyl(g, 28, 18, x, y + 18, 0, metal, 16); globe(g, D, x, y + D * 0.55, 0, glass); }
      else { cyl(g, 4, D * 0.25, x, y - D * 0.125, 0, metal, 8); globe(g, D, x, y - D * 0.75, 0, glass); }
    }
    const pw = num(p.watts, 35) * PER_W;
    spot(g, lc, pw * 0.7, 0, y - D * 1.25, 0, lit, on, -1, 70, 6);
    lamp(g, lc, pw * 0.3, 0, y, 0, lit, on, 4);
  } else if (o.def === 'pendant.sputnik') {
    // rod to two brass hub balls; straight arms reach out, alternately up from the top hub and down from the lower one, each ending in a cup and an opal globe
    const span = num(p.span, 600), n = Math.max(3, Math.round(num(p.globes, 6))), D = num(p.globeD, 150), drop = num(p.drop, 600), lc = hex(p.lightColor, '#ffd49a');
    const metal = tint(hex(p.color, '#d4a843'), 0.3), glass = on ? glow(lc, on, lit) : tint(hex(p.glass, '#f6f1e7'), 0.25);
    const hy = ceilingMm - drop, ly = hy - 140, R = span / 2 - D / 2;
    cyl(g, 55, 22, 0, ceilingMm - 11, 0, metal, 24);
    cyl(g, 7, drop, 0, ceilingMm - drop / 2, 0, metal, 10);
    globe(g, 64, 0, hy, 0, metal);
    globe(g, 56, 0, ly, 0, metal);
    rod(g, 5, new THREE.Vector3(0, hy, 0), new THREE.Vector3(0, ly, 0), metal);
    globe(g, 18, 0, ly - 36, 0, metal); // the little finial underneath
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, up = i % 2 === 0;
      const cy = up ? hy + 100 - D / 2 : hy - 260 + D / 2 - D;
      const gc = new THREE.Vector3(Math.cos(a) * R, cy, Math.sin(a) * R);
      const from = new THREE.Vector3(0, up ? hy : ly, 0);
      const dir = new THREE.Vector3().subVectors(gc, from).normalize();
      const cup = gc.clone().addScaledVector(dir, -D / 2);
      rod(g, 6, from, cup, metal);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.22 * M, D * 0.12 * M, 16 * M, 16), metal);
      c.position.copy(cup).multiplyScalar(M); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().negate()); g.add(c);
      globe(g, D, gc.x, gc.y, gc.z, glass);
    }
    const pw = num(p.watts, 30) * PER_W;
    spot(g, lc, pw * 0.6, 0, ly - 40, 0, lit, on, -1, 75, 6);
    lamp(g, lc, pw * 0.4, 0, hy - 70, 0, lit, on, 5);
  } else if (o.def === 'pendant.twinglobe') {
    // a rod with one globe on its side; below it an arm angles across to a short drop holding the second globe on the other side
    const D = num(p.globeD, 150), k = D / 150, drop = num(p.drop, 960), lc = hex(p.lightColor, '#ffd49a');
    const metal = tint(hex(p.color, '#1c1c1c'), 0.4), glass = on ? glow(lc, on, lit) : tint(hex(p.glass, '#f6f1e7'), 0.25);
    const y0 = ceilingMm - drop, V = (x: number, y: number) => new THREE.Vector3(x * k, y, 0);
    cyl(g, 60, 64, 0, ceilingMm - 32, 0, metal, 24);
    cyl(g, 7, drop + 130 * k, 0, ceilingMm - (drop + 130 * k) / 2, 0, metal, 10);
    cyl(g, 24, 10, 0, y0 - 75 * k, 0, metal, 16);
    box(g, 14, 30, 30, 8 * k, y0 - 75 * k, 0, metal);
    globe(g, D, 85 * k, y0 - 75 * k, 0, glass);
    rod(g, 7, V(-40, y0 - 115 * k), V(35, y0 - 225 * k), metal);
    rod(g, 7, V(35, y0 - 225 * k), V(35, y0 - 340 * k), metal);
    box(g, 14, 30, 30, 27 * k, y0 - 281 * k, 0, metal);
    globe(g, D, -50 * k, y0 - 281 * k, 0, glass);
    const pw = num(p.watts, 18) * PER_W;
    spot(g, lc, pw * 0.6, 0, y0 - 356 * k, 0, lit, on, -1, 70, 6);
    lamp(g, lc, pw * 0.4, 0, y0 - 180 * k, 0, lit, on, 4);
  } else if (o.def.startsWith('pendant.')) {
    const r = rectOf(o.local), len = r?.w ?? num(p.length, 1050), wid = r?.d ?? num(p.width, 80), bh = num(p.bodyH, 60), bottom = num(p.bottom, 1600);
    const finish: Record<string, string> = { walnut: '#6b4429', 'light-oak': '#c9a273', 'matte-black': '#1f1e1d', white: '#ece9e3' };
    const lc = hex(p.lightColor, '#ffd7a0');
    box(g, len, bh, wid, 0, bottom + bh / 2, 0, tint(finish[String(p.finish)] ?? '#6b4429', 0.55));
    box(g, len - 30, 4, Math.min(18, wid - 10), 0, bottom + 2, 0, glow(lc, on, lit)); // the light strip underneath
    spot(g, lc, num(p.watts, 12) * PER_W, 0, bottom - 10, 0, lit, on, -1, 55, 5);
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
    spot(g, lc, num(p.watts, 9) * PER_W, 0, el + h - shadeH * 0.6, 0, lit, on, -1, 60, table ? 3 : 5);
    lamp(g, lc, num(p.watts, 9) * 0.03, 0, el + h - shadeH / 2, 0, lit, on, 2); // the shade's own glow
  } else if (o.def === 'tv.wall') {
    const r = rectOf(o.local), w = r?.w ?? 1218, t = r?.d ?? 30, h = Math.max(o.heightMm, 100), el = o.elevMm;
    box(g, w, h, t, 0, el + h / 2, 0, tint(hex(p.color, '#151515'), 0.3));
    // the screen faces the room: local +z
    box(g, w - 16, h - 16, 2, 0, el + h / 2, t / 2 + 1, new THREE.MeshStandardMaterial({ color: 0x0a0d12, roughness: 0.15, metalness: 0.2 }));
  } else if (o.def === 'light.strip') {
    const r = rectOf(o.local), wid = num(p.width, r?.d ?? 17), th = Math.max(o.heightMm, 4), lc = hex(p.lightColor, '#ffcf90');
    // a line of runs (or, for older data, one run the footprint's length)
    const q = o.path?.pts ?? [{ x: -(r?.w ?? 1000) / 2, y: 0 }, { x: (r?.w ?? 1000) / 2, y: 0 }];
    const runs = q.map((a, i) => [a, q[i + 1] ?? (o.path?.closed && q.length > 2 ? q[0]! : null)] as const).filter((x): x is readonly [Pt, Pt] => !!x[1] && Math.hypot(x[1].x - x[0].x, x[1].y - x[0].y) >= 1);
    const effect = String(p.effect ?? 'solid'), live = on && effect !== 'solid';
    const total = runs.reduce((t, [a, b]) => t + Math.hypot(b.x - a.x, b.y - a.y), 0);
    // addressable effects: the strip is drawn as "pixels" (about 10 cm each, at most 240) that the tick recolours
    const pxLen = Math.max(100, total / 240);
    const pixels: { m: THREE.MeshStandardMaterial; u: number; seed: number }[] = [];
    const lights: { l: THREE.RectAreaLight; from: number; to: number }[] = [];
    let along = 0;
    for (const [a, b] of runs) {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const run = new THREE.Group();
      run.position.set(((a.x + b.x) / 2) * M, 0, ((a.y + b.y) / 2) * M);
      run.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
      if (!live) box(run, len + wid, th, wid, 0, o.elevMm + th / 2, 0, glow(lc, on, lit)); // overlapping at corners
      else {
        const n = Math.max(1, Math.round(len / pxLen)), each = len / n;
        for (let k = 0; k < n; k++) {
          const m = new THREE.MeshStandardMaterial({ color: lc, emissive: lc, emissiveIntensity: lit ? 2.2 : 0.9, roughness: 0.5 });
          box(run, each + (k === 0 || k === n - 1 ? wid / 2 : 0), th, wid, -len / 2 + each * (k + 0.5), o.elevMm + th / 2, 0, m);
          pixels.push({ m, u: along + each * (k + 0.5), seed: Math.random() * 1000 });
        }
      }
      // an invisible target a little wider than the strip, along the run only, so a cove round the room doesn't catch taps in the middle
      box(run, len + 120, Math.max(th, 60), 120, 0, o.elevMm + th / 2, 0, HIT);
      // one continuous source the length of the run, washing up onto the ceiling (no hot spots)
      if (lit && on) {
        // with an effect, the wash comes in pieces of about a metre so each takes the colour running past it
        const parts = live ? Math.max(1, Math.round(len / Math.max(1000, total / 24))) : 1, each = len / parts;
        for (let k = 0; k < parts; k++) {
          const area = new THREE.RectAreaLight(lc, num(p.wattsPerM, 10) * (live ? 0.72 : 0.45), each * M, Math.max(wid, 20) * M);
          area.position.set((-len / 2 + each * (k + 0.5)) * M, (o.elevMm + th + 2) * M, 0);
          area.rotation.x = Math.PI / 2; // a light's −z is where it shines: turn it to face up
          run.add(area);
          lights.push({ l: area, from: along + each * k, to: along + each * (k + 1) });
        }
      }
      along += len;
      g.add(run);
    }
    if (live && pixels.length) {
      const c1 = new THREE.Color(lc), c2 = new THREE.Color(hex(p.color2, '#4f7dff')), sp = num(p.speed, 5) / 5, L = Math.max(total, 1);
      const tmp = new THREE.Color(), sum = new THREE.Color();
      const colour = (u: number, seed: number, t: number, out: THREE.Color) => {
        const f = u / L;
        switch (effect) {
          case 'gradient': return out.copy(c1).lerp(c2, 0.5 - 0.5 * Math.cos(f * Math.PI * 2 + t * sp * 0.3));
          case 'rainbow': return out.setHSL((f + t * sp * 0.08) % 1, 1, 0.55);
          case 'chase': { const head = (t * sp * 900) % L, d = (head - u + L) % L; return out.copy(c2).lerp(c1, Math.exp(-d / 600)); } // like WLED: colour 1 runs over colour 2
          case 'breathe': return out.copy(c1).multiplyScalar(0.2 + 0.8 * (0.5 + 0.5 * Math.sin(t * sp * 1.6)));
          case 'twinkle': { const s = Math.max(0, Math.sin(t * sp * 1.7 + seed)); return out.copy(c1).multiplyScalar(0.6).lerp(c2, s ** 12); }
          case 'fire': { const n = 0.5 + 0.25 * Math.sin(t * sp * 7 + seed) + 0.25 * Math.sin(t * sp * 11.3 + seed * 1.7); return out.setHSL(0.02 + 0.08 * n, 1, 0.25 + 0.3 * n); }
          default: return out.copy(c1);
        }
      };
      const tick = new THREE.Object3D(), avg = new THREE.Color();
      tick.userData.avg = avg; // the strip's overall colour right now, for the room's glow
      tick.userData.watts = (num(p.wattsPerM, 10) * total) / 1000;
      tick.userData.tick = (t: number) => {
        avg.setRGB(0, 0, 0);
        for (const px of pixels) { colour(px.u, px.seed, t, tmp); px.m.color.copy(tmp); px.m.emissive.copy(tmp); avg.add(tmp); }
        avg.multiplyScalar(1 / pixels.length);
        for (const L2 of lights) { // each run's wash takes the average colour of its pixels
          sum.setRGB(0, 0, 0); let n = 0;
          for (const px of pixels) if (px.u >= L2.from && px.u < L2.to) { colour(px.u, px.seed, t, tmp); sum.add(tmp); n++; }
          if (n) L2.l.color.copy(sum.multiplyScalar(1 / n));
        }
      };
      tick.userData.tick(0);
      spin.push(tick);
    }
  } else if (o.tags.includes('light')) {
    const s = o.local, rr = 'circle' in s ? s.circle.r : 75, lc = hex(p.lightColor, '#fff1dc');
    cyl(g, rr, Math.max(o.heightMm, 20), 0, o.elevMm + Math.max(o.heightMm, 20) / 2, 0, glow(lc, on, lit), 32);
    spot(g, lc, num(p.watts, 15) * PER_W, 0, o.elevMm - 10, 0, lit, on, -1, 50, 6);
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
