import * as THREE from 'three';
import { defaults, snapshot, type ParamValue } from '@debkosh/naksha-core';
import { registry } from './defs';
import { buildItem } from './models';

/* Small pictures of items for the picker, drawn from the same 3D models as the 3D view. */
const SIZE = 192;
let renderer: THREE.WebGLRenderer | null = null;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8070, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(2, 4, 3);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
const cache = new Map<string, string>();

export function thumb(def: string, preset?: string): string {
  const d = registry.get(def);
  return draw(def, { ...defaults(d), ...(preset ? d.presets[preset]?.params : {}) }, `${def}|${preset ?? ''}`);
}
/** A picture of a placed item with its own sizes and colours. */
export function thumbOf(def: string, params: Record<string, ParamValue>): string {
  const d = registry.get(def);
  return draw(def, { ...defaults(d), ...params, on: true }, `${def}|${JSON.stringify(params)}`);
}
function draw(def: string, params: Record<string, ParamValue>, key: string): string {
  const hit = cache.get(key);
  if (hit) return hit;
  const d = registry.get(def);
  const ceilingMm = 2700;
  const snap = snapshot(d, params, { ceilingMm });
  const item = {
    id: 't', name: d.name, def, front: { x: 0, y: 1 }, params, local: snap.footprint, zones: snap.zones,
    foot: { kind: 'circle' as const, c: { x: 0, y: 0 }, r: 1 }, tags: snap.tags, heightMm: snap.heightMm, elevMm: snap.elevMm,
    ...(snap.symbol ? { symbol: snap.symbol } : {}), rot: 0, centre: { x: 0, y: 0 },
  };
  const g = buildItem(item as never, ceilingMm, [], false);
  scene.add(g);
  // frame it from the front, a little to the right and above
  const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const r = Math.max(s.length() / 2, 0.05);
  const dir = new THREE.Vector3(0.55, 0.45, 1).normalize();
  camera.position.copy(c).addScaledVector(dir, r / Math.sin((camera.fov * Math.PI) / 360) * 1.02);
  camera.lookAt(c);
  camera.near = r / 20; camera.far = r * 20; camera.updateProjectionMatrix();
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(g);
  g.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose(); });
  cache.set(key, url);
  return url;
}
