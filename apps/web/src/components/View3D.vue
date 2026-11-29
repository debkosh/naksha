<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useStore } from '../lib/store';
import { placeLevel, placeRoom, type PlacedRoom } from '../lib/level';
import { buildItem } from '../lib/models';

/*
 * 3D from the same model: walls extruded to each room's ceiling with gaps for doors,
 * windows and openings; items as boxes from their plan snapshot (the fallback for every
 * item until model generators land), fans with a spinning blade disc.
 */
const st = useStore();
const host = ref<HTMLDivElement>();
const whole = ref(false);
const lit = ref(false);
let hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, framed = '';
const noGL = ref(false);
let renderer: THREE.WebGLRenderer | null = null, scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: OrbitControls;
let content = new THREE.Group(), spinners: THREE.Object3D[] = [], raf = 0, ro: ResizeObserver | undefined;
const M = 0.001; // mm → m

const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2eee7, roughness: 0.9 });
const floorMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c6, roughness: 0.6, side: THREE.DoubleSide });
const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfd8e6, transparent: true, opacity: 0.25 });

function slab(a: { x: number; y: number }, b: { x: number; y: number }, z0: number, z1: number, thick: number, out: { x: number; y: number }, mat: THREE.Material) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1 || z1 - z0 < 1) return;
  const g = new THREE.BoxGeometry(len * M, (z1 - z0) * M, thick * M);
  const m = new THREE.Mesh(g, mat);
  // walls sit just outside the room's floor outline
  const cx = (a.x + b.x) / 2 + out.x * thick / 2, cy = (a.y + b.y) / 2 + out.y * thick / 2;
  m.position.set(cx * M, ((z0 + z1) / 2) * M, cy * M);
  m.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
  content.add(m);
}

function addRoom(r: PlacedRoom) {
  const H = r.ceilingMm, T = 100;
  const shape = new THREE.Shape(r.outline.map((p) => new THREE.Vector2(p.x * M, p.y * M)));
  const fl = new THREE.Mesh(new THREE.ShapeGeometry(shape), floorMat);
  fl.rotation.x = Math.PI / 2;
  content.add(fl);
  for (const w of r.walls) {
    const out = { x: -w.inward.x, y: -w.inward.y };
    for (const p of w.pieces) {
      const top = p.top ?? 2130;
      if (p.kind === 'wall') slab(p.a, p.b, 0, H, T, out, wallMat);
      else if (p.kind === 'window') { slab(p.a, p.b, 0, p.sill ?? 900, T, out, wallMat); slab(p.a, p.b, top, H, T, out, wallMat); slab(p.a, p.b, p.sill ?? 900, top, 10, out, glassMat); }
      else slab(p.a, p.b, top, H, T, out, wallMat); // doors and openings: wall above
    }
  }
  for (const o of r.objects) addItem(o, H);
}

function addItem(o: PlacedRoom['objects'][number], ceilingMm: number) {
  const g = buildItem(o, ceilingMm, spinners, lit.value);
  g.position.x = o.centre.x * M;
  g.position.z = o.centre.y * M;
  g.rotation.y = (-o.rot * Math.PI) / 180;
  content.add(g);
}

function build() {
  if (!renderer) return;
  // lights on: an evening room, lit only by its own lamps, strips and fittings
  hemi.intensity = lit.value ? 0.08 : 1.1;
  sun.intensity = lit.value ? 0 : 1.2;
  scene.background = new THREE.Color(lit.value ? 0x0c0b0a : 0x1e1c1a);
  scene.remove(content);
  content.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose(); });
  content = new THREE.Group(); spinners = [];
  const h = st.home;
  if (h) {
    const rooms = whole.value && st.level ? placeLevel(h, st.level.id) : st.room ? [placeRoom(h, { ...st.room, place: { x: 0, y: 0, rot: 0 } })] : [];
    rooms.forEach(addRoom);
    const box = new THREE.Box3().setFromObject(content);
    // frame the view only when what's shown changes, not on every edit or lights toggle
    const key = `${st.room?.id}|${st.level?.id}|${whole.value}`;
    if (!box.isEmpty() && key !== framed) {
      framed = key;
      const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      // look down into the room at a steep angle, so walls don't hide what's inside
      const d = Math.max(sz.x, sz.z);
      controls.target.set(c.x, 0.6, c.z);
      camera.position.set(c.x + d * 0.15, d * 0.95 + 1.5, c.z + d * 0.45);
    }
  }
  scene.add(content);
}

onMounted(() => {
  const el = host.value!;
  try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { renderer = null; noGL.value = true; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  el.prepend(renderer.domElement);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1e1c1a);
  camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  hemi = new THREE.HemisphereLight(0xfffaf2, 0x6d665c, 1.1); scene.add(hemi);
  sun = new THREE.DirectionalLight(0xfff6e8, 1.2); sun.position.set(5, 10, 3); scene.add(sun);
  const size = () => { const r = el.getBoundingClientRect(); renderer!.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(r.height, 1); camera.updateProjectionMatrix(); };
  ro = new ResizeObserver(size); ro.observe(el); size();
  build();
  let last = performance.now();
  const loop = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    for (const s of spinners) s.rotation.y += dt * 8;
    controls.update();
    renderer!.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
});
onBeforeUnmount(() => { cancelAnimationFrame(raf); ro?.disconnect(); renderer?.dispose(); });
watch(() => [st.version, st.room?.id, st.level?.id, whole.value, lit.value], build);
</script>

<template>
  <div ref="host" class="v3">
    <div class="tb"><button class="btn" :aria-pressed="whole" @click="whole = !whole">{{ whole ? 'Whole floor' : 'This room' }}</button><button class="btn" :aria-pressed="lit" @click="lit = !lit">{{ lit ? '💡 Lights on' : 'Lights off' }}</button></div>
    <div class="msg">{{ noGL ? '3D needs WebGL, which this browser has turned off.' : 'Drag to orbit, pinch or scroll to zoom. Fans spin; tap the floor plan to edit.' }}</div>
  </div>
</template>

<style scoped>
.v3 { position: relative; height: 100%; min-height: 320px; border-radius: 14px; overflow: hidden; background: #1e1c1a; border: 1px solid var(--line); }
.v3 :deep(canvas) { display: block; width: 100%; height: 100%; touch-action: none; }
.tb { position: absolute; top: 8px; left: 8px; display: flex; gap: 6px; z-index: 2; }
.msg { position: absolute; inset: auto 0 0 0; padding: 8px; color: #ddd; font-size: 12px; text-align: center; pointer-events: none; }
</style>
