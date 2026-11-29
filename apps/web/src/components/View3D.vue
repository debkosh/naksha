<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { WorldShape } from '@debkosh/naksha-core';
import { useStore } from '../lib/store';
import { placeLevel, placeRoom, type PlacedRoom } from '../lib/level';

/*
 * 3D from the same model: walls extruded to each room's ceiling with gaps for doors,
 * windows and openings; items as boxes from their plan snapshot (the fallback for every
 * item until model generators land), fans with a spinning blade disc.
 */
const st = useStore();
const host = ref<HTMLDivElement>();
const whole = ref(false);
const noGL = ref(false);
let renderer: THREE.WebGLRenderer | null = null, scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: OrbitControls;
let content = new THREE.Group(), spinners: THREE.Object3D[] = [], raf = 0, ro: ResizeObserver | undefined;
const M = 0.001; // mm → m

const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2eee7, roughness: 0.9 });
const floorMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c6, roughness: 0.6, side: THREE.DoubleSide });
const furnMat = new THREE.MeshStandardMaterial({ color: 0x9a7b5a, roughness: 0.7 });
const fixMat = new THREE.MeshStandardMaterial({ color: 0xcfcac2, roughness: 0.5 });
const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff3dc, emissive: 0xffcf8a, emissiveIntensity: 0.8 });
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
      else if (p.kind === 'nook') {
        const d = p.depth ?? 750, back = (q: { x: number; y: number }) => ({ x: q.x + out.x * d, y: q.y + out.y * d });
        slab(back(p.a), back(p.b), 0, H, T, out, wallMat);
        slab(p.a, p.b, top, H, T, out, wallMat);
        const side = { x: (p.b.x - p.a.x), y: (p.b.y - p.a.y) }, sl = Math.hypot(side.x, side.y) || 1;
        slab(p.a, back(p.a), 0, H, T, { x: -side.x / sl, y: -side.y / sl }, wallMat);
        slab(back(p.b), p.b, 0, H, T, { x: side.x / sl, y: side.y / sl }, wallMat);
      } else slab(p.a, p.b, top, H, T, out, wallMat); // doors and openings: wall above
    }
  }
  for (const o of r.objects) addItem(o);
}

function addItem(o: PlacedRoom['objects'][number]) {
  const h = Math.max(o.heightMm, 10), z = o.elevMm;
  const fan = o.symbol === 'fan', light = o.tags.includes('light') && !o.tags.includes('pendant');
  const mat = o.tags.includes('furniture') ? furnMat : light || o.tags.includes('pendant') ? lightMat : fixMat;
  const mesh = shapeMesh(o.foot, h, mat);
  if (!mesh) return;
  mesh.position.y = (z + h / 2) * M;
  content.add(mesh);
  if (fan) {
    const blades = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.008, 0.1), fixMat);
      b.position.x = 0.32;
      const arm = new THREE.Group(); arm.add(b); arm.rotation.y = (i * Math.PI * 2) / 3; blades.add(arm);
    }
    blades.position.set(o.centre.x * M, z * M, o.centre.y * M);
    content.add(blades);
    spinners.push(blades);
  }
}

function shapeMesh(s: WorldShape, h: number, mat: THREE.Material): THREE.Mesh | null {
  if (s.kind === 'circle') {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(s.r * M, s.r * M, h * M, 32), mat);
    m.position.set(s.c.x * M, 0, s.c.y * M);
    return m;
  }
  if (s.kind === 'poly') {
    const shape = new THREE.Shape(s.pts.map((p) => new THREE.Vector2(p.x * M, -p.y * M)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h * M, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -h * M / 2, 0);
    return new THREE.Mesh(g, mat);
  }
  return null;
}

function build() {
  if (!renderer) return;
  scene.remove(content);
  content.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose(); });
  content = new THREE.Group(); spinners = [];
  const h = st.home;
  if (h) {
    const rooms = whole.value && st.level ? placeLevel(h, st.level.id) : st.room ? [placeRoom(h, { ...st.room, place: { x: 0, y: 0, rot: 0 } })] : [];
    rooms.forEach(addRoom);
    const box = new THREE.Box3().setFromObject(content);
    if (!box.isEmpty()) {
      const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      controls.target.set(c.x, 1.2, c.z);
      const d = Math.max(sz.x, sz.z) * 1.1 + 2;
      camera.position.set(c.x + d * 0.6, d * 0.8, c.z + d * 0.8);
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
  scene.add(new THREE.HemisphereLight(0xfffaf2, 0x6d665c, 1.1));
  const sun = new THREE.DirectionalLight(0xfff6e8, 1.2); sun.position.set(5, 10, 3); scene.add(sun);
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
watch(() => [st.version, st.room?.id, st.level?.id, whole.value], build);
</script>

<template>
  <div ref="host" class="v3">
    <div class="tb"><button class="btn" :aria-pressed="whole" @click="whole = !whole">{{ whole ? 'Whole floor' : 'This room' }}</button></div>
    <div class="msg">{{ noGL ? '3D needs WebGL, which this browser has turned off.' : 'Drag to orbit, pinch or scroll to zoom. Items show as boxes until their 3D models are built.' }}</div>
  </div>
</template>

<style scoped>
.v3 { position: relative; height: 100%; min-height: 320px; border-radius: 14px; overflow: hidden; background: #1e1c1a; border: 1px solid var(--line); }
.v3 :deep(canvas) { display: block; width: 100%; height: 100%; touch-action: none; }
.tb { position: absolute; top: 8px; left: 8px; }
.msg { position: absolute; inset: auto 0 0 0; padding: 8px; color: #ddd; font-size: 12px; text-align: center; pointer-events: none; }
</style>
