<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { useStore } from '../lib/store';
import { placeLevel, placeRoom, type PlacedRoom } from '../lib/level';
import { buildItem } from '../lib/models';
import { cornerOf } from '../lib/plan';

/*
 * 3D from the same model. Day: the room has a ceiling (seen only from inside, so you can
 * still look down into it) and the sun casts shadows, so daylight comes in only through the
 * windows and openings. Night: only the room's own lights; a
 * tapped light is changed in the item panel.
 */
const st = useStore();
const props = defineProps<{ selObj: string | null; wholeFloor?: boolean }>();
const emit = defineEmits<{ select: [id: string | null]; move: [id: string, at: { x: number; y: number }] }>();
const host = ref<HTMLDivElement>();
const whole = ref(!!props.wholeFloor); // the whole floor (all its rooms where they sit), or just this room
const night = ref(false);
/** Move items: the camera is locked and dragging moves an item. Off: dragging moves the camera. */
const moving = ref(false);
const litNote = ref('');
/* the hint shows for a few seconds when the view or a mode changes, then fades */
const showMsg = ref(true);
let msgT: ReturnType<typeof setTimeout> | undefined;
const flash = () => { showMsg.value = true; clearTimeout(msgT); msgT = setTimeout(() => (showMsg.value = false), 4000); };
let hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, framed = '';
const noGL = ref(false);
let renderer: THREE.WebGLRenderer | null = null, scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: OrbitControls;
let content = new THREE.Group(), spinners: THREE.Object3D[] = [], raf = 0, ro: ResizeObserver | undefined;
const M = 0.001; // mm → m

const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2eee7, roughness: 0.9 });
const floorMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c6, roughness: 0.6, side: THREE.DoubleSide });
// faces down: visible from inside the room, invisible from above, but still blocks the sun
const ceilMat = new THREE.MeshStandardMaterial({ color: 0xf6f3ee, roughness: 0.9, side: THREE.FrontSide, shadowSide: THREE.DoubleSide });
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfd8e6, transparent: true, opacity: 0.2 });

/** Light colours a tap cycles through. */

/* walls the user made see-through, per home, kept on this device */
const seeKey = () => `naksha.see.${st.homeId ?? ''}`;
const readSee = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(seeKey()) ?? '[]')); } catch { return new Set<string>(); } };
const see = ref(readSee());
function setSee(ids: Set<string>) { see.value = ids; try { localStorage.setItem(seeKey(), JSON.stringify([...ids])); } catch { /* private mode */ } build(); }
const seeMat = new THREE.MeshStandardMaterial({ color: 0xf2eee7, roughness: 0.9, transparent: true, opacity: 0.12, depthWrite: false });
/** The wall picked in 3D (to make it see-through), with its name. */
const pickedWall = ref<{ id: string; name: string } | null>(null);
let wallNow = '', wallName = '';
function slab(a: { x: number; y: number }, b: { x: number; y: number }, z0: number, z1: number, thick: number, out: { x: number; y: number }, mat: THREE.Material, shadow = true) {
  const clear = !!wallNow && see.value.has(wallNow);
  if (clear && mat === wallMat) { mat = seeMat; shadow = false; }
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1 || z1 - z0 < 1) return;
  const m = new THREE.Mesh(new THREE.BoxGeometry(len * M, (z1 - z0) * M, thick * M), mat);
  // walls sit just outside the room's floor outline
  const cx = (a.x + b.x) / 2 + out.x * thick / 2, cy = (a.y + b.y) / 2 + out.y * thick / 2;
  m.position.set(cx * M, ((z0 + z1) / 2) * M, cy * M);
  m.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
  m.castShadow = shadow; m.receiveShadow = shadow;
  m.userData.wall = true;
  m.userData.wallId = wallNow; m.userData.wallName = wallName; m.userData.clear = clear;
  if (pickedWall.value?.id === wallNow && wallNow) content.add(new THREE.BoxHelper(m, 0x1b5fd0));
  content.add(m);
}

function addRoom(r: PlacedRoom) {
  const H = r.ceilingMm, T = 100;
  const shape = new THREE.Shape(r.outline.map((p) => new THREE.Vector2(p.x * M, p.y * M)));
  const fl = new THREE.Mesh(new THREE.ShapeGeometry(shape), floorMat);
  fl.rotation.x = Math.PI / 2; fl.receiveShadow = true;
  content.add(fl);
  // the ceiling: seen only from inside; blocks the sun by day and catches the cove light at night
  const ce = new THREE.Mesh(new THREE.ShapeGeometry(shape), ceilMat);
  ce.rotation.x = Math.PI / 2; ce.position.y = H * M; ce.castShadow = true; ce.receiveShadow = true;
  content.add(ce);
  // corners: a wall block sits outside its wall line, so at an outside corner it must run on
  // by the wall thickness to meet its neighbour, and at an inside corner stop short of it
  const n = r.walls.length;
  const unit = (w: PlacedRoom['walls'][number]) => { const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1; return { x: (w.b.x - w.a.x) / l, y: (w.b.y - w.a.y) / l }; };
  r.walls.forEach((w, i) => {
    const d = unit(w), prev = unit(r.walls[(i - 1 + n) % n]!), next = unit(r.walls[(i + 1) % n]!);
    const turn = (v: { x: number; y: number }) => v.x * w.inward.x + v.y * w.inward.y;
    // the next wall heading into the room means an outside corner at this wall's end; the previous wall
    // arriving from the room side means one at its start
    const endExt = turn(next) > 0.5 ? T : turn(next) < -0.5 ? -T : 0;
    const startExt = turn(prev) < -0.5 ? T : turn(prev) > 0.5 ? -T : 0;
    const k = w.pieces.length;
    w.pieces.forEach((pc, j) => {
      if (j === 0) pc.a = { x: pc.a.x - d.x * startExt, y: pc.a.y - d.y * startExt };
      if (j === k - 1) pc.b = { x: pc.b.x + d.x * endExt, y: pc.b.y + d.y * endExt };
    });
  });
  for (const [i, w] of r.walls.entries()) {
    const out = { x: -w.inward.x, y: -w.inward.y };
    wallNow = w.id; wallName = `${whole.value ? r.room.name + ', ' : ''}wall ${cornerOf(i)}–${cornerOf((i + 1) % n)}`;
    for (const p of w.pieces) {
      const top = p.top ?? 2130;
      if (p.kind === 'wall') slab(p.a, p.b, 0, H, T, out, wallMat);
      else if (p.kind === 'window') { slab(p.a, p.b, 0, p.sill ?? 900, T, out, wallMat); slab(p.a, p.b, top, H, T, out, wallMat); slab(p.a, p.b, p.sill ?? 900, top, 10, out, glassMat, false); }
      else slab(p.a, p.b, top, H, T, out, wallMat); // doors and openings: wall above
    }
  }
  wallNow = ''; wallName = '';
  placeOf = { ...r.room.place };
  for (const o of r.objects) addItem(o, H);
}

let placeOf = { x: 0, y: 0, rot: 0 };
function addItem(o: PlacedRoom['objects'][number], ceilingMm: number) {
  const g = buildItem(o, ceilingMm, spinners, night.value);
  g.position.x = o.centre.x * M;
  g.position.z = o.centre.y * M;
  g.rotation.y = (-o.rot * Math.PI) / 180;
  const isLight = o.tags.includes('light') || o.tags.includes('lamp') || o.tags.includes('pendant');
  g.userData = { itemId: o.id, isLight, place: placeOf };
  g.traverse((x) => { if (x instanceof THREE.Mesh) { x.castShadow = !isLight; x.receiveShadow = true; } });
  content.add(g);
  if (o.id === props.selObj) content.add(new THREE.BoxHelper(g, 0x1b5fd0)); // the selected item's outline
  if (isLight && o.def !== 'light.strip') { // strips carry their own thin tap targets along each run
    // lights are small: give each a bigger, invisible target to tap
    g.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.25, Math.min(Math.max(s.x, s.z) / 2, 0.6)), 8, 6), hitMat);
    hit.position.copy(g.worldToLocal(c.clone()));
    g.add(hit);
  }
}

/**
 * The sun comes in through the wall with the most glass and openings, at 35° up. With
 * none, from the front-left.
 */
function aimSun(rooms: PlacedRoom[], centre: THREE.Vector3, size: number) {
  let best = { area: 0, dir: { x: 0.6, y: 0.8 } };
  for (const r of rooms) for (const w of r.walls) {
    const area = w.pieces.reduce((a, p) => a + (['window', 'opening', 'sliding', 'door2'].includes(p.kind) ? Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) : 0), 0);
    if (area > best.area) best = { area, dir: w.inward };
  }
  const el = (35 * Math.PI) / 180, k = size + 6;
  // light travels along the wall's inward normal (from outside into the room) and down
  sun.position.set(centre.x - best.dir.x * Math.cos(el) * k, centre.y + Math.sin(el) * k, centre.z - best.dir.y * Math.cos(el) * k);
  sun.target.position.copy(centre);
  const cam = sun.shadow.camera, half = size / 2 + 1.5;
  cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half; cam.near = 0.5; cam.far = k * 2 + 10;
  cam.updateProjectionMatrix();
}

/** Watts a light item draws while on (0 when off or not a light). */
function wattsOf(o: PlacedRoom['objects'][number]): number {
  const lightish = o.tags.includes('light') || o.tags.includes('lamp') || o.tags.includes('pendant');
  if (!lightish || o.params.on === false) return 0;
  if (o.def === 'light.strip') return (Number(o.params.wattsPerM) || 10) * (Number(o.params.length) || 1000) / 1000;
  const dflt: Record<string, number> = { 'light.ceiling': 15, 'pendant.linear': 12, 'light.lamp': 9, 'pendant.pinecone': 9, 'pendant.globebar': 35, 'pendant.sputnik': 30, 'pendant.twinglobe': 18 };
  return Number(o.params.watts) || dflt[o.def] || 10;
}

/**
 * Light bouncing off walls and ceiling isn't simulated, so at night the room gets an even
 * fill in proportion to the watts that are on per square metre of floor, in their colours.
 * About 10 W/m² (five 15 W lights, a cove and a pendant in a 23 m² room) reads as a
 * comfortably lit room.
 */
/** The night fill's colour sum from steady lights, and the total watts, for mixing in effects live. */
let fill: { base: THREE.Color; watts: number } | null = null;
const mix = new THREE.Color(), tmpC = new THREE.Color();
function bounce(rooms: PlacedRoom[]) {
  let watts = 0, area = 0;
  const c = new THREE.Color(0, 0, 0);
  for (const r of rooms) {
    area += r.areaM2;
    for (const o of r.objects) {
      const w = wattsOf(o);
      if (!w) continue;
      watts += w;
      // an addressable strip running an effect adds its colour live, frame by frame (see the loop)
      if (o.def === 'light.strip' && (o.params.effect ?? 'solid') !== 'solid') continue;
      c.add(new THREE.Color(typeof o.params.lightColor === 'string' ? o.params.lightColor : '#fff1dc').multiplyScalar(w));
    }
  }
  const perM2 = area > 0 ? watts / area : 0;
  hemi.intensity = Math.min(1.6, 0.04 + perM2 * 0.09);
  fill = watts > 0 ? { base: c.clone(), watts } : null;
  if (watts > 0) { c.multiplyScalar(1 / watts); hemi.color.copy(c); hemi.groundColor.copy(c).multiplyScalar(0.55); }
  litNote.value = watts > 0 ? `${Math.round(watts)} W on · ${perM2.toFixed(1)} W/m²` : 'All lights off';
}

/* camera: from above (the default), or inside the room at eye level from a corner */
let corner = 0, shown: PlacedRoom[] = [];
function frame(inside: boolean) {
  const box = new THREE.Box3().setFromObject(content);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), d = Math.max(sz.x, sz.z);
  if (!inside) { controls.target.set(c.x, 0.6, c.z); camera.position.set(c.x + d * 0.15, d * 0.95 + 1.5, c.z + d * 0.45); return; }
  // the room's own inside corners (not its bounding box, which can sit inside a wall in an
  // L-shaped room), 60 cm into the room along both walls; each press moves to the next
  const spots: { x: number; y: number; tx: number; ty: number }[] = [];
  for (const r of shown) {
    const n = r.walls.length, cx = r.outline.reduce((a, q) => a + q.x, 0) / n, cy = r.outline.reduce((a, q) => a + q.y, 0) / n;
    r.walls.forEach((w, i) => {
      const pw = r.walls[(i - 1 + n) % n]!, dIn = { x: (w.b.x - w.a.x), y: (w.b.y - w.a.y) }, l = Math.hypot(dIn.x, dIn.y) || 1;
      // an inside corner: this wall heads away from the previous one's room side
      if ((dIn.x / l) * pw.inward.x + (dIn.y / l) * pw.inward.y < 0.5) return;
      const x = w.a.x + (w.inward.x + pw.inward.x) * 600, y = w.a.y + (w.inward.y + pw.inward.y) * 600;
      spots.push({ x, y, tx: cx, ty: cy });
    });
  }
  const s = spots[corner++ % Math.max(spots.length, 1)];
  if (!s) return;
  camera.position.set(s.x * M, 1.5, s.y * M);
  controls.target.set(s.tx * M, 1.2, s.ty * M);
}

function build() {
  if (!renderer) return;
  const isNight = night.value;
  // day: a strong sun through the openings, with a little sky light bouncing around; night: nearly dark
  hemi.intensity = isNight ? 0.04 : 1.3;
  hemi.color.set(isNight ? 0xfff1dc : 0xe8f0ff); hemi.groundColor.set(0x8a7f70);
  litNote.value = '';
  sun.intensity = isNight ? 0 : 7;
  sun.castShadow = !isNight;
  scene.background = new THREE.Color(isNight ? 0x0a0b10 : 0xcfdae3);
  scene.remove(content);
  content.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose(); });
  content = new THREE.Group(); spinners = []; fill = null;
  const h = st.home;
  if (h) {
    const rooms = whole.value && st.level ? placeLevel(h, st.level.id) : st.room ? [placeRoom(h, { ...st.room, place: { x: 0, y: 0, rot: 0 } })] : [];
    shown = rooms;
    rooms.forEach(addRoom);
    if (isNight) bounce(rooms);
    const box = new THREE.Box3().setFromObject(content);
    if (!box.isEmpty()) {
      const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      const d = Math.max(sz.x, sz.z);
      aimSun(rooms, c, d);
      // frame the view only when what's shown changes, not on every edit or toggle
      const key = `${st.room?.id}|${st.level?.id}|${whole.value}`;
      if (key !== framed) { framed = key; frame(false); }
    }
  }
  scene.add(content);
}

/*
 * Pointer on the canvas. Press on an item and drag: it slides (across the floor, or along the
 * ceiling for ceiling items) and is saved where you let go. A quick tap selects it; a tap
 * on nothing clears the selection. Press anywhere else and drag: orbit.
 */
let downAt: { x: number; y: number } | null = null;
let drag: { g: THREE.Object3D; id: string; plane: THREE.Plane; offset: THREE.Vector3; moved: boolean; place: { x: number; y: number; rot: number } } | null = null;
const ray = new THREE.Raycaster();
function aim(e: PointerEvent) {
  const r = renderer!.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
}
/** The item a pointer is over (the first thing hit, if it's an item), and where. */
function itemAt(e: PointerEvent): { g: THREE.Object3D; point: THREE.Vector3 } | null {
  aim(e);
  for (const hit of ray.intersectObjects(content.children, true)) {
    let o: THREE.Object3D | null = hit.object;
    while (o && !o.userData.itemId) o = o.parent;
    if (o) return { g: o, point: hit.point };
    if (hit.object.userData.wall && !hit.object.userData.clear) return null; // a wall is in the way (a see-through one isn't)
  }
  return null;
}
function wallAt(e: PointerEvent): THREE.Object3D | null {
  aim(e);
  for (const hit of ray.intersectObjects(content.children, true)) if (hit.object.userData.wallId) return hit.object;
  return null;
}
function toggleSee() {
  const w = pickedWall.value;
  if (!w) return;
  const ids = new Set(see.value);
  if (ids.has(w.id)) ids.delete(w.id); else ids.add(w.id);
  setSee(ids);
}

/* a picture of exactly what the view shows, at twice the screen's sharpness, without the buttons */
function exportImage() {
  if (!renderer) return;
  const helpers: THREE.Object3D[] = [];
  content.traverse((x) => { if (x instanceof THREE.BoxHelper && x.visible) { x.visible = false; helpers.push(x); } });
  const pr = renderer.getPixelRatio();
  renderer.setPixelRatio(Math.max(2, pr * 1.5));
  const r = renderer.domElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  renderer.render(scene, camera);
  renderer.domElement.toBlob((b) => {
    if (b) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${(st.home?.name ?? 'naksha')} - ${whole.value ? st.level?.name : st.room?.name ?? ''} 3D.png`.replace(/[\\/:*?"<>|]/g, ''); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  }, 'image/png');
  renderer.setPixelRatio(pr); renderer.setSize(r.width, r.height, false);
  for (const h of helpers) h.visible = true;
}

function onDown(e: PointerEvent) {
  downAt = { x: e.clientX, y: e.clientY };
  if (!moving.value) return; // camera mode: OrbitControls has the drag
  const it = renderer && itemAt(e);
  if (!it) return;
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -it.point.y);
  drag = { g: it.g, id: it.g.userData.itemId as string, plane, offset: it.g.position.clone().sub(it.point), moved: false, place: it.g.userData.place ?? { x: 0, y: 0, rot: 0 } };
  renderer!.domElement.setPointerCapture(e.pointerId);
}
function onMove(e: PointerEvent) {
  if (!drag || !downAt) return;
  if (!drag.moved && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 6) return;
  drag.moved = true;
  aim(e);
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(drag.plane, p)) return;
  drag.g.position.x = p.x + drag.offset.x;
  drag.g.position.z = p.z + drag.offset.z;
}
function onUp(e: PointerEvent) {
  const d = drag;
  drag = null;
  if (d?.moved) {
    // back from the floor's frame into the room's own, then save
    const wx = d.g.position.x / M - d.place.x, wy = d.g.position.z / M - d.place.y, a = (-d.place.rot * Math.PI) / 180;
    emit('move', d.id, { x: Math.round(wx * Math.cos(a) - wy * Math.sin(a)), y: Math.round(wx * Math.sin(a) + wy * Math.cos(a)) });
    downAt = null;
    return;
  }
  if (!downAt || !renderer || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) { downAt = null; return; }
  downAt = null;
  // a tap selects an item (its panel changes it); a tap on nothing lets go of the selection
  const it = itemAt(e);
  emit('select', it ? (it.g.userData.itemId as string) : null);
  // no item: a tap on a wall picks it (to make it see-through); anywhere else lets go
  const w = it ? null : wallAt(e);
  const next = w ? { id: w.userData.wallId as string, name: w.userData.wallName as string } : null;
  if (next?.id !== pickedWall.value?.id) { pickedWall.value = next; build(); }
}
watch([night, moving], flash);
watch(() => st.homeId, () => { see.value = readSee(); pickedWall.value = null; });
onMounted(() => {
  flash();
  const el = host.value!;
  try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { renderer = null; noGL.value = true; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  RectAreaLightUniformsLib.init(); // LED strips are area lights
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // keeps sun patches and light pools from blowing out
  el.prepend(renderer.domElement);
  // capture phase, so a press on an item turns orbiting off before the camera controls see it
  renderer.domElement.addEventListener('pointerdown', onDown, true);
  renderer.domElement.addEventListener('pointermove', onMove);
  renderer.domElement.addEventListener('pointerup', onUp);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  hemi = new THREE.HemisphereLight(0xe8f0ff, 0x8a7f70, 0.45); scene.add(hemi);
  sun = new THREE.DirectionalLight(0xfff3df, 3.2);
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const size = () => { const r = el.getBoundingClientRect(); renderer!.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(r.height, 1); camera.updateProjectionMatrix(); };
  ro = new ResizeObserver(size); ro.observe(el); size();
  build();
  let last = performance.now();
  const loop = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    let live = false;
    if (fill) mix.copy(fill.base);
    for (const s of spinners) {
      if (!s.userData.tick) { s.rotation.y += dt * 8; continue; } // fans turn
      s.userData.tick(t / 1000); // addressable strips run their effect...
      if (fill && s.userData.avg) { mix.add(tmpC.copy(s.userData.avg).multiplyScalar(s.userData.watts)); live = true; }
    }
    if (live && fill) { mix.multiplyScalar(1 / fill.watts); hemi.color.copy(mix); hemi.groundColor.copy(mix).multiplyScalar(0.55); } // ...and tint the room's glow
    controls.update();
    renderer!.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
});
onBeforeUnmount(() => { cancelAnimationFrame(raf); ro?.disconnect(); renderer?.dispose(); });
watch(() => [st.version, st.room?.id, st.level?.id, whole.value, night.value, props.selObj], build);
watch(moving, (m) => { if (controls) controls.enabled = !m; });
</script>

<template>
  <div ref="host" class="v3" :class="{ night, moving }">
    <div class="tb">
      <button class="ic wide" :aria-pressed="whole" :title="whole ? 'Showing the whole floor: tap for just this room' : 'Showing this room: tap for the whole floor'" @click="whole = !whole">
        <svg viewBox="0 0 24 24" aria-hidden="true"><template v-if="whole"><rect x="3" y="4" width="8" height="7" /><rect x="13" y="4" width="8" height="7" /><rect x="3" y="13" width="18" height="7" /></template><rect v-else x="4" y="5" width="16" height="14" /></svg>
        <span>{{ whole ? 'Floor' : 'Room' }}</span>
      </button>
      <button class="ic" title="Look from above" aria-label="Look from above" @click="frame(false)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9l9-5 9 5-9 5z" /><path d="M3 14l9 5 9-5" /></svg></button>
      <button class="ic" title="Eye level from a corner; press again for the next corner" aria-label="Look from inside" @click="frame(true)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg></button>
      <button class="ic" :aria-pressed="moving" :title="moving ? 'Moving items: the camera is locked' : 'Move items (locks the camera)'" aria-label="Move items" @click="moving = !moving"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18" /><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" /></svg></button>
      <button class="ic" :aria-pressed="night" :title="night ? 'Night: the room’s own lights' : 'Day: sunlight'" :aria-label="night ? 'Night' : 'Day'" @click="night = !night">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path v-if="night" d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" /><template v-else><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></template></svg>
      </button>
    </div>
    <div v-if="night && litNote" class="watts">{{ litNote }}</div>
    <div class="exp"><button class="ic" title="Save this view as a picture" aria-label="Save this view as a picture" @click="exportImage"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></svg></button></div>
    <div v-if="pickedWall" class="wallbar">
      <b>{{ pickedWall.name }}</b>
      <label class="sw"><input type="checkbox" :checked="see.has(pickedWall.id)" @change="toggleSee" /> See-through</label>
      <button v-if="see.size" class="lnk" @click="setSee(new Set())">All solid</button>
      <button class="x" aria-label="Close" @click="pickedWall = null; build()">×</button>
    </div>
    <div class="msg" :class="{ gone: !showMsg }">{{ noGL ? '3D needs WebGL, which this browser has turned off.' : moving ? 'Moving items: drag one to move it. The camera is locked.' : night ? 'Night: only the room’s own lights. Tap a light to change it.' : 'Drag to look around · tap an item to change it' }}</div>
  </div>
</template>

<style scoped>
.v3 { position: relative; height: 100%; min-height: 320px; border-radius: 14px; overflow: hidden; background: #cfdae3; border: 1px solid var(--line); }
.v3.night { background: #0a0b10; }
.v3 :deep(canvas) { display: block; width: 100%; height: 100%; touch-action: none; }
.tb { position: absolute; top: 8px; right: 8px; display: flex; gap: 4px; z-index: 2; background: var(--paper); border: 1px solid var(--line); border-radius: 11px; padding: 2px; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
.ic { width: 34px; height: 34px; border: 0; border-radius: 9px; background: none; color: var(--ink); display: flex; align-items: center; justify-content: center; cursor: pointer; }
.ic svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.ic.wide { width: auto; padding: 0 9px 0 7px; gap: 4px; font: 600 12px Inter, sans-serif; }
.ic[aria-pressed=true] { background: var(--blue); color: #fff; }
/* narrow screens: the tools run down the right edge, clear of the view switch */
@media (max-width: 479px) { .tb { flex-direction: column; } .ic { width: 38px; height: 38px; } }
.exp { position: absolute; right: 8px; bottom: 8px; z-index: 2; background: var(--paper); border: 1px solid var(--line); border-radius: 11px; padding: 2px; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
.wallbar { position: absolute; left: 8px; bottom: 8px; right: 56px; z-index: 3; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; background: var(--paper); color: var(--ink); border: 1px solid var(--blue); border-radius: 11px; padding: 6px 8px 6px 12px; font-size: 13px; box-shadow: 0 4px 14px rgba(0,0,0,.16); }
.wallbar b { font-weight: 600; }
.wallbar .sw { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; cursor: pointer; }
.wallbar .sw input { width: 20px; height: 20px; accent-color: var(--blue); }
.wallbar .lnk { border: 0; background: none; color: var(--blue); font: inherit; cursor: pointer; min-height: 36px; }
.wallbar .x { margin-left: auto; width: 34px; height: 34px; border: 0; border-radius: 9px; background: var(--grid); font-size: 20px; cursor: pointer; }
.watts { position: absolute; left: 8px; top: 52px; z-index: 2; background: rgba(20, 18, 16, .7); color: #f1ece4; padding: 3px 9px; border-radius: 8px; font-size: 12px; pointer-events: none; }
.v3.moving { outline: 2px solid var(--blue); outline-offset: -2px; }
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; background: var(--paper); }
.seg button { border: 0; background: none; color: var(--ink); padding: 0 12px; min-height: 36px; cursor: pointer; font: 600 13px Inter, sans-serif; }
.seg button[aria-pressed=true] { background: var(--ink); color: var(--paper); }
.msg { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); max-width: calc(100% - 16px); padding: 4px 10px; border-radius: 8px; color: #333; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; background: rgba(255, 255, 255, .75); transition: opacity .6s; }
.msg.gone { opacity: 0; }
.v3.night .msg { color: #ddd; background: rgba(0, 0, 0, .55); }
</style>
