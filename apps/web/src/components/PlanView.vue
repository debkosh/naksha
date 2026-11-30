<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { straighten, type Pt, type Side, type WorldShape } from '@debkosh/naksha-core';
import { useStore } from '../lib/store';
import { planModel, polyPath } from '../lib/plan';

const props = defineProps<{ mode: 'select' | 'place' | 'draw'; selWall: string | null; selObj: string | null; phone?: boolean }>();
const emit = defineEmits<{ wall: [id: string | null]; obj: [id: string | null]; place: [at: Pt]; move: [id: string, at: Pt]; drawn: [sides: Side[] | null]; path: [id: string, pts: Pt[]] }>();

const st = useStore();
const box = ref<HTMLDivElement>();
const size = ref({ w: 600, h: 400 });
const zoom = ref(1), pan = ref({ x: 0, y: 0 });

const model = computed(() => {
  const s = st.solved;
  if (!s) return null;
  return planModel(s.v, s.s, s.L, st.unit, st.findings.filter((f) => f.room === st.room?.id));
});

/* view box: fit the room, then zoom and pan (in mm) */
const LABEL_PX = 84, GAP_PX = 40;
const base = computed(() => {
  const b = model.value?.bounds ?? { x0: 0, y0: 0, x1: 4000, y1: 3000 };
  const w = b.x1 - b.x0 || 1, h = b.y1 - b.y0 || 1;
  const pad = Math.max(w, h) * 0.14 + 300;
  // item names sit in a column either side of the room: leave them room on screen
  const side = 2 * (LABEL_PX + GAP_PX), fitW = size.value.w - side > 110 ? (size.value.w - side) / (w + 400) : size.value.w / (w + 2 * pad);
  const scale = Math.min(fitW, size.value.h / (h + 2 * pad));
  return { cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, scale };
});
/** mm per screen pixel: labels and strokes use it to keep a constant on-screen size. */
const upx = computed(() => 1 / (base.value.scale * zoom.value));
const vb = computed(() => {
  const w = size.value.w * upx.value, h = size.value.h * upx.value;
  return [base.value.cx + pan.value.x - w / 2, base.value.cy + pan.value.y - h / 2, w, h];
});
const fs = computed(() => 12 * upx.value);

function fit() { zoom.value = 1; pan.value = { x: 0, y: 0 }; }
watch(() => st.room?.id, fit);
function zoomBy(f: number, at?: Pt) {
  const z = Math.min(12, Math.max(0.5, zoom.value * f));
  if (at) { // keep the point under the cursor still
    const k = 1 - zoom.value / z;
    pan.value = { x: pan.value.x + (at.x - (base.value.cx + pan.value.x)) * k, y: pan.value.y + (at.y - (base.value.cy + pan.value.y)) * k };
  }
  zoom.value = z;
}

let ro: ResizeObserver | undefined;
/** Drawn only once its real size is known, so the plan doesn't jump on load. */
const sized = ref(false);
onMounted(() => {
  ro = new ResizeObserver(([e]) => { if (e && e.contentRect.width > 0) { size.value = { w: e.contentRect.width, h: e.contentRect.height || 400 }; sized.value = true; } });
  if (box.value) ro.observe(box.value);
});
onBeforeUnmount(() => ro?.disconnect());

/* pointer handling: tap, drag item, pan, pinch, draw */
const svg = ref<SVGSVGElement>();
function toRoom(e: { clientX: number; clientY: number }): Pt {
  const r = svg.value!.getBoundingClientRect();
  const [x, y, w, h] = vb.value as [number, number, number, number];
  return { x: x + ((e.clientX - r.left) / r.width) * w, y: y + ((e.clientY - r.top) / r.height) * h };
}

const pointers = new Map<number, Pt>();
let gesture: { kind: 'pan' | 'drag' | 'draw' | 'pinch' | 'point'; start: Pt; moved: boolean; obj?: string; offset?: Pt; d0?: number; z0?: number; idx?: number; wall?: string | null } | null = null;
/* a line item's points (LED strips): drag a handle to move it, a + to add one, tap a handle to pick it for removal */
const draft = ref<{ id: string; pts: Pt[] } | null>(null);
const activePt = ref<number | null>(null);
watch(() => props.selObj, () => { activePt.value = null; draft.value = null; });
const selPath = computed(() => {
  const o = model.value?.objects.find((x) => x.o.id === props.selObj)?.o;
  if (!o?.path?.pts.length || props.mode !== 'select') return null;
  const pts = draft.value?.id === o.id ? draft.value.pts : o.path.pts;
  const closed = !!o.path.closed && pts.length > 2;
  const mids = pts.map((a, i) => { const b = pts[i + 1] ?? (closed ? pts[0] : null); return b ? { i, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null; }).filter((x): x is { i: number; x: number; y: number } => !!x);
  return { id: o.id, pts, closed, mids };
});
const linePts = (pts: Pt[]) => pts.map((q) => `${q.x},${q.y}`).join(' ');
/** Snap a dragged point onto the cove lines 5 cm in from the walls, and square with its neighbours. */
function snapPt(p: Pt, pts: Pt[], idx: number, closed: boolean): Pt {
  const tol = 14 * upx.value, xs: number[] = [], ys: number[] = [];
  for (const w of model.value?.walls ?? []) {
    if (Math.abs(w.a.y - w.b.y) < 1) ys.push(w.a.y + w.inward.y * 50);
    else if (Math.abs(w.a.x - w.b.x) < 1) xs.push(w.a.x + w.inward.x * 50);
  }
  const n = pts.length;
  for (const j of [idx - 1, idx + 1]) { const q = pts[closed ? (j + n) % n : j]; if (q && j !== idx) { xs.push(q.x); ys.push(q.y); } }
  const pick = (v: number, ls: number[]) => { let best: number | null = null; for (const l of ls) if (Math.abs(l - v) < tol && (best === null || Math.abs(l - v) < Math.abs(best - v))) best = l; return best ?? Math.round(v / 10) * 10; };
  return { x: pick(p.x, xs), y: pick(p.y, ys) };
}
function removePt() {
  const sp = selPath.value, i = activePt.value;
  if (!sp || i == null || sp.pts.length <= 2) return;
  emit('path', sp.id, sp.pts.filter((_, k) => k !== i));
  activePt.value = null;
}
const dragAt = ref<{ id: string; at: Pt } | null>(null);
const stroke = ref<Pt[]>([]);

function down(e: PointerEvent) {
  svg.value!.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [Pt, Pt];
    gesture = { kind: 'pinch', start: toRoom(e), moved: true, d0: Math.hypot(a.x - b.x, a.y - b.y), z0: zoom.value };
    return;
  }
  const p = toRoom(e);
  if (props.mode === 'draw') { gesture = { kind: 'draw', start: p, moved: false }; stroke.value = [p]; return; }
  const tgt = e.target as Element, pt = tgt.closest('[data-pt]'), mid = tgt.closest('[data-mid]');
  if ((pt || mid) && selPath.value) {
    const sp = selPath.value;
    if (pt) { const i = Number(pt.getAttribute('data-pt')); draft.value = { id: sp.id, pts: [...sp.pts] }; gesture = { kind: 'point', start: p, moved: false, obj: sp.id, idx: i }; }
    else { const m = sp.mids[Number(mid!.getAttribute('data-mid'))]!; const pts = [...sp.pts]; pts.splice(m.i + 1, 0, { x: Math.round(m.x), y: Math.round(m.y) }); draft.value = { id: sp.id, pts }; gesture = { kind: 'point', start: p, moved: true, obj: sp.id, idx: m.i + 1 }; }
    return;
  }
  const objId = tgt.closest('[data-obj]')?.getAttribute('data-obj');
  if (objId && props.mode === 'select') {
    const o = model.value?.objects.find((x) => x.o.id === objId);
    gesture = { kind: 'drag', start: p, moved: false, obj: objId, offset: o ? { x: o.centre.x - p.x, y: o.centre.y - p.y } : { x: 0, y: 0 } };
    return;
  }
  // the wall under the finger is noted now: once the pointer is captured, later events no longer say what was hit
  gesture = { kind: 'pan', start: { x: e.clientX, y: e.clientY }, moved: false, wall: tgt.closest('[data-wall]')?.getAttribute('data-wall') ?? null };
}

function move(e: PointerEvent) {
  if (!pointers.has(e.pointerId) || !gesture) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.kind === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [Pt, Pt];
    zoom.value = Math.min(12, Math.max(0.5, gesture.z0! * Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0!));
    return;
  }
  if (gesture.kind === 'draw') { stroke.value.push(toRoom(e)); return; }
  if (gesture.kind === 'pan') {
    const dx = e.clientX - gesture.start.x, dy = e.clientY - gesture.start.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 6) return;
    gesture.moved = true;
    pan.value = { x: pan.value.x - dx * upx.value, y: pan.value.y - dy * upx.value };
    gesture.start = { x: e.clientX, y: e.clientY };
    return;
  }
  if (gesture.kind === 'point' && draft.value) {
    const p = toRoom(e);
    if (!gesture.moved && Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) < 6 * upx.value) return;
    gesture.moved = true;
    const pts = [...draft.value.pts];
    pts[gesture.idx!] = snapPt(p, pts, gesture.idx!, !!selPath.value?.closed);
    draft.value = { id: draft.value.id, pts };
    return;
  }
  if (gesture.kind === 'drag') {
    const p = toRoom(e);
    if (!gesture.moved && Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) < 8 * upx.value) return;
    gesture.moved = true;
    dragAt.value = { id: gesture.obj!, at: snap({ x: p.x + gesture.offset!.x, y: p.y + gesture.offset!.y }, gesture.obj) };
  }
}

/** Snap a dragged centre to the room's centre lines, thirds and quarters, and to 10 mm. */
function snap(p: Pt, id?: string): Pt {
  const b = model.value?.bounds;
  if (!b) return p;
  const lines = (a: number, c: number) => [1 / 2, 1 / 3, 2 / 3, 1 / 4, 3 / 4].map((f) => a + (c - a) * f);
  const xs = lines(b.x0, b.x1), ys = lines(b.y0, b.y1);
  let tol = 10 * upx.value;
  const me = model.value?.objects.find((x) => x.o.id === id);
  if (me?.o.snapshot.tags.includes('strip') && !me.o.path) {
    // LED strips pull hard onto the cove line 5 cm in from each wall, and onto furniture edges
    tol = 40 * upx.value;
    xs.length = 0; ys.length = 0;
    for (const w of model.value!.walls) {
      if (Math.abs(w.a.y - w.b.y) < 1) ys.push(w.a.y + w.inward.y * 50);
      else if (Math.abs(w.a.x - w.b.x) < 1) xs.push(w.a.x + w.inward.x * 50);
    }
    for (const d of model.value!.objects) {
      if (d.o.id === id || d.foot.kind !== 'poly' || !d.o.snapshot.tags.includes('furniture')) continue;
      for (const q of d.foot.pts) { xs.push(q.x); ys.push(q.y); }
    }
  }
  const pick = (v: number, ls: number[]) => {
    let best: number | null = null;
    for (const l of ls) if (Math.abs(l - v) < tol && (best === null || Math.abs(l - v) < Math.abs(best - v))) best = l;
    return best ?? Math.round(v / 10) * 10;
  };
  return { x: pick(p.x, xs), y: pick(p.y, ys) };
}

function up(e: PointerEvent) {
  pointers.delete(e.pointerId);
  const g = gesture;
  if (pointers.size) return;
  gesture = null;
  if (!g) return;
  if (g.kind === 'draw') {
    const s = straighten(stroke.value);
    stroke.value = [];
    emit('drawn', s);
    return;
  }
  if (g.kind === 'point') {
    if (g.moved && draft.value) { emit('path', g.obj!, draft.value.pts); activePt.value = null; }
    else activePt.value = activePt.value === g.idx ? null : g.idx!;
    setTimeout(() => { draft.value = null; }, 0); // keep the drawn points until the edit lands
    return;
  }
  if (g.kind === 'drag') {
    if (g.moved && dragAt.value) emit('move', g.obj!, dragAt.value.at);
    else emit('obj', g.obj!);
    dragAt.value = null;
    return;
  }
  if (g.kind === 'pan' && !g.moved) {
    const p = toRoom(e);
    if (props.mode === 'place') { emit('place', p); return; }
    emit('wall', g.wall ?? null);
    emit('obj', null); // a tap on anything but an item lets go of it
  }
}

function wheel(e: WheelEvent) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, toRoom(e)); }

/* drawing helpers */
const tone = (t: string) => `var(--t-${t})`;
function shapeEl(s: WorldShape) {
  if (s.kind === 'circle') return { tag: 'circle', attrs: { cx: s.c.x, cy: s.c.y, r: s.r } };
  if (s.kind === 'poly') return { tag: 'path', attrs: { d: polyPath(s.pts) } };
  return null;
}
function labelAt(a: Pt, b: Pt, n: Pt, off: number) {
  const m = { x: (a.x + b.x) / 2 + n.x * off, y: (a.y + b.y) / 2 + n.y * off };
  const anchor = Math.abs(n.x) > Math.abs(n.y) ? (n.x > 0 ? 'start' : 'end') : 'middle';
  return { x: m.x, y: m.y + (Math.abs(n.y) > Math.abs(n.x) ? (n.y > 0 ? fs.value * 0.8 : 0) : fs.value * 0.35), anchor };
}
function doorArc(a: Pt, b: Pt, n: Pt, double: boolean) {
  const leaf = (h: Pt, to: Pt) => {
    const r = Math.hypot(to.x - h.x, to.y - h.y), lf = { x: h.x + n.x * r, y: h.y + n.y * r };
    const cr = (lf.x - h.x) * (to.y - h.y) - (lf.y - h.y) * (to.x - h.x);
    return `M${h.x} ${h.y}L${lf.x} ${lf.y}A${r} ${r} 0 0 ${cr > 0 ? 1 : 0} ${to.x} ${to.y}`;
  };
  if (!double) return leaf(a, b);
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return leaf(a, m) + leaf(b, m);
}
const centroid = computed(() => {
  const w = model.value?.walls ?? [];
  return { x: w.reduce((s, x) => s + x.a.x, 0) / (w.length || 1), y: w.reduce((s, x) => s + x.a.y, 0) / (w.length || 1) };
});
function cornerLabel(p: Pt) {
  const c = centroid.value, dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1;
  return { x: p.x + (dx / l) * 16 * upx.value, y: p.y + (dy / l) * 16 * upx.value + fs.value * 0.35 };
}
const outline = computed(() => polyPath((model.value?.walls ?? []).map((w) => w.a)));
const objAt = (id: string, c: Pt) => (dragAt.value?.id === id ? { x: dragAt.value.at.x - c.x, y: dragAt.value.at.y - c.y } : { x: 0, y: 0 });
const strokePath = computed(() => stroke.value.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(''));
const ptAt = computed(() => {
  const sp = selPath.value, i = activePt.value;
  if (!sp || i == null || !sp.pts[i]) return null;
  const [x0, y0, w, h] = vb.value as [number, number, number, number], q = sp.pts[i]!;
  const sx = ((q.x - x0) / w) * size.value.w, sy = ((q.y - y0) / h) * size.value.h;
  return { left: Math.min(Math.max(sx - 60, 6), size.value.w - 126), top: sy > 70 ? sy - 52 : sy + 22 };
});
/*
 * Item names as call-outs: a column on each side of the room (kept on screen when zoomed in),
 * each name level with its item where it can be, pushed apart where they would overlap, with
 * a thin line to the item. Tapping a name selects its item, however thin the item is.
 */
const short = (t: string) => (t.length > 16 ? t.slice(0, 15) + '…' : t);
const labels = computed(() => {
  const m = model.value, b = m?.bounds;
  if (!m || !b) return [];
  const [vx, vy, vw, vh] = vb.value as [number, number, number, number], u = upx.value;
  const gap = fs.value * 0.8 * 1.45, mid = (b.x0 + b.x1) / 2;
  // columns at the screen's edges, leaving the space next to the walls for their lengths
  const lx = Math.min(vx + (LABEL_PX + 8) * u, b.x0 - GAP_PX * u), rx = Math.max(vx + vw - (LABEL_PX + 8) * u, b.x1 + GAP_PX * u);
  const rows = m.objects.map((d) => {
    const q = d.o.path?.pts, at = q && q.length > 1 ? { x: (q[0]!.x + q[1]!.x) / 2, y: (q[0]!.y + q[1]!.y) / 2 } : d.centre;
    return { d, at, left: at.x < mid };
  }).filter((r) => r.at.x >= vx && r.at.x <= vx + vw && r.at.y >= vy && r.at.y <= vy + vh);
  const out: { id: string; text: string; x: number; y: number; at: Pt; left: boolean; furn: boolean; bad: boolean }[] = [];
  for (const left of [true, false]) {
    const col = rows.filter((r) => r.left === left).sort((a, c) => a.at.y - c.at.y);
    const ys = col.map((r) => r.at.y);
    const top = vy + 52 * u; // under the view switch and zoom buttons
    if (ys.length) ys[0] = Math.max(ys[0]!, top);
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i]!, ys[i - 1]! + gap);
    const bottom = vy + vh - gap;
    if (ys.length && ys.at(-1)! > bottom) { ys[ys.length - 1] = bottom; for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i]!, ys[i + 1]! - gap); }
    col.forEach((r, i) => out.push({ id: r.d.o.id, text: short(r.d.o.name), x: left ? lx : rx, y: ys[i]!, at: r.at, left, furn: r.d.o.snapshot.tags.includes('furniture'), bad: r.d.bad }));
  }
  return out;
});
/*
 * A picture of exactly what the plan shows, without the buttons: the SVG with its styles written
 * in (they live in this component's stylesheet), drawn onto a canvas at 2-3× the screen.
 */
const PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'paint-order', 'text-anchor', 'display', 'visibility'];
async function exportPlan() {
  const src = svg.value;
  if (!src) return;
  const copy = src.cloneNode(true) as SVGSVGElement;
  const a = [src, ...src.querySelectorAll('*')], b = [copy, ...copy.querySelectorAll('*')];
  a.forEach((el, i) => {
    const cs = getComputedStyle(el), to = b[i] as SVGElement;
    to.setAttribute('style', PROPS.map((k) => `${k}:${cs.getPropertyValue(k)}`).join(';'));
    to.removeAttribute('class');
  });
  copy.querySelectorAll('[data-pt], [data-mid]').forEach((x) => x.remove()); // editing handles stay out
  const w = size.value.w, h = size.value.h, k = Math.max(2, devicePixelRatio * 1.5);
  copy.setAttribute('width', String(w)); copy.setAttribute('height', String(h));
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const bg = getComputedStyle(box.value!).backgroundColor || '#fff';
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  const img = new Image();
  await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  c.toBlob((blob) => {
    if (!blob) return;
    const l = document.createElement('a');
    l.href = URL.createObjectURL(blob);
    l.download = `${st.home?.name ?? 'naksha'} - ${st.room?.name ?? 'plan'} plan.png`.replace(/[\\/:*?"<>|]/g, '');
    l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 5000);
  }, 'image/png');
}
defineExpose({ fit, zoomBy });
</script>

<template>
  <div ref="box" class="plan" :class="mode">
    <svg v-if="sized" ref="svg" :viewBox="vb.join(' ')" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @wheel="wheel" font-family="Barlow Condensed, Arial Narrow, sans-serif">
      <template v-if="model">
        <path :d="outline" class="floor" />
        <!-- zones under everything -->
        <g v-for="d in model.objects" :key="'z' + d.o.id" :transform="`translate(${objAt(d.o.id, d.centre).x} ${objAt(d.o.id, d.centre).y})`">
          <template v-for="z in d.zones" :key="z.name">
            <component :is="shapeEl(z.shape)!.tag" v-if="shapeEl(z.shape)" v-bind="shapeEl(z.shape)!.attrs" class="zone" :class="[z.name, { bad: d.bad }]" :stroke-width="1.2 * upx" :stroke-dasharray="`${5 * upx} ${4 * upx}`" />
            <template v-if="z.shape.kind === 'points'"><circle v-for="(p, k) in z.shape.pts" :key="k" :cx="p.x" :cy="p.y" :r="4 * upx" class="pt" :class="{ bad: d.bad }" /></template>
          </template>
        </g>
        <!-- walls -->
        <g v-for="w in model.walls" :key="w.id">
          <line v-if="w.id === selWall" :x1="w.a.x" :y1="w.a.y" :x2="w.b.x" :y2="w.b.y" class="sel" :stroke-width="16 * upx" />
          <template v-for="(p, k) in w.pieces" :key="k">
            <line v-if="p.kind === 'whole' || p.kind === 'wall'" :x1="p.a.x" :y1="p.a.y" :x2="p.b.x" :y2="p.b.y" class="wall" :stroke-width="5 * upx" />
            <template v-else-if="p.kind === 'window'">
              <line v-for="o in [-2.5, 2.5]" :key="o" :x1="p.a.x + w.inward.x * o * upx" :y1="p.a.y + w.inward.y * o * upx" :x2="p.b.x + w.inward.x * o * upx" :y2="p.b.y + w.inward.y * o * upx" class="win" :stroke-width="1.5 * upx" />
            </template>
            <path v-else-if="p.kind === 'door' || p.kind === 'door2'" :d="doorArc(p.a, p.b, p.seg?.swing === 'out' ? { x: -w.inward.x, y: -w.inward.y } : w.inward, p.kind === 'door2')" class="door" :stroke-width="1.5 * upx" />
            <line v-else :x1="p.a.x" :y1="p.a.y" :x2="p.b.x" :y2="p.b.y" class="open" :stroke-width="1.4 * upx" :stroke-dasharray="`${4 * upx} ${3 * upx}`" />
            <line v-if="k > 0" :x1="p.a.x - w.inward.x * 7 * upx" :y1="p.a.y - w.inward.y * 7 * upx" :x2="p.a.x + w.inward.x * 7 * upx" :y2="p.a.y + w.inward.y * 7 * upx" class="tick" :stroke-width="1.2 * upx" />
            <text v-if="p.kind !== 'whole'" v-bind="{ x: labelAt(p.a, p.b, w.inward, 9 * upx).x, y: labelAt(p.a, p.b, w.inward, 9 * upx).y }" :text-anchor="labelAt(p.a, p.b, w.inward, 9 * upx).anchor" :font-size="fs * 0.85" class="lbl" :fill="tone(p.tone)" :stroke-width="3 * upx">{{ p.kind === 'wall' ? '' : p.kind === 'door2' ? 'dbl door ' : p.kind + ' ' }}{{ p.label }}</text>
          </template>
          <text v-bind="{ x: labelAt(w.a, w.b, { x: -w.inward.x, y: -w.inward.y }, 10 * upx).x, y: labelAt(w.a, w.b, { x: -w.inward.x, y: -w.inward.y }, 10 * upx).y }" :text-anchor="labelAt(w.a, w.b, { x: -w.inward.x, y: -w.inward.y }, 10 * upx).anchor" :font-size="fs * 1.15" font-weight="600" class="lbl" :fill="tone(w.tone)" :stroke-width="3 * upx">{{ w.label }}</text>
          <text v-bind="cornerLabel(w.a)" text-anchor="middle" :font-size="fs * 0.9" class="corner">{{ w.corner }}</text>
          <line :data-wall="w.id" :x1="w.a.x" :y1="w.a.y" :x2="w.b.x" :y2="w.b.y" class="hit" :stroke-width="28 * upx" />
        </g>
        <line v-if="model.gap" :x1="model.gap.a.x" :y1="model.gap.a.y" :x2="model.gap.b.x" :y2="model.gap.b.y" class="gap" :stroke-width="2 * upx" :stroke-dasharray="`${5 * upx} ${4 * upx}`" />
        <!-- items -->
        <g v-for="d in model.objects" :key="d.o.id" :data-obj="d.o.id" :transform="`translate(${objAt(d.o.id, d.centre).x} ${objAt(d.o.id, d.centre).y})`" class="obj" :class="{ on: d.o.id === selObj, bad: d.bad, furn: d.o.snapshot.tags.includes('furniture') }">
          <template v-if="d.o.id === selObj && (!dragAt || dragAt.id !== d.o.id)">
            <g v-for="(m, k) in d.dims" :key="k">
              <line :x1="m.from.x" :y1="m.from.y" :x2="m.to.x" :y2="m.to.y" class="dim" :stroke-width="1 * upx" :stroke-dasharray="`${3 * upx} ${3 * upx}`" />
              <text :x="(m.from.x + m.to.x) / 2 + 5 * upx" :y="(m.from.y + m.to.y) / 2 - 4 * upx" :font-size="fs * 0.8" class="lbl" :class="{ est: !m.measured }" :stroke-width="3 * upx">{{ m.text }}</text>
            </g>
          </template>
          <template v-if="d.o.path?.pts.length">
            <component :is="d.o.path.closed ? 'polygon' : 'polyline'" :points="linePts(selPath?.id === d.o.id ? selPath.pts : d.o.path.pts)" class="hit" :stroke-width="16 * upx" />
            <defs v-if="d.o.params.effect === 'rainbow' || d.o.params.effect === 'gradient'">
              <linearGradient :id="'sg' + d.o.id" gradientUnits="userSpaceOnUse" :x1="d.foot.kind === 'poly' ? Math.min(...d.foot.pts.map((q) => q.x)) : 0" :x2="d.foot.kind === 'poly' ? Math.max(...d.foot.pts.map((q) => q.x)) : 1" y1="0" y2="0">
                <template v-if="d.o.params.effect === 'rainbow'"><stop v-for="(c, k) in ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#af52de']" :key="k" :offset="k / 6" :stop-color="c" /></template>
                <template v-else><stop offset="0" :stop-color="String(d.o.params.lightColor ?? '#ffcf90')" /><stop offset="1" :stop-color="String(d.o.params.color2 ?? '#4f7dff')" /></template>
              </linearGradient>
            </defs>
            <component :is="d.o.path.closed ? 'polygon' : 'polyline'" :points="linePts(selPath?.id === d.o.id ? selPath.pts : d.o.path.pts)" class="sline" :class="{ off: d.o.params.on === false }" :style="{ stroke: d.o.params.effect === 'rainbow' || d.o.params.effect === 'gradient' ? `url(#sg${d.o.id})` : String(d.o.params.lightColor ?? '#ffcf90') }" :stroke-width="(d.o.id === selObj ? 6 : 4) * upx" />
          </template>
          <component :is="shapeEl(d.foot)!.tag" v-if="shapeEl(d.foot) && !d.o.path" v-bind="shapeEl(d.foot)!.attrs" class="foot" :stroke-width="(d.o.id === selObj ? 2.6 : 1.3) * upx" />
          <circle v-if="d.o.snapshot.symbol === 'plant'" :cx="d.centre.x" :cy="d.centre.y" :r="Math.max(40, ('circle' in d.o.snapshot.footprint ? d.o.snapshot.footprint.circle.r : 200) * 0.55)" class="leaf" />
          <g v-if="d.o.snapshot.symbol === 'lamp' || d.o.snapshot.symbol === 'light'">
            <circle :cx="d.centre.x" :cy="d.centre.y" :r="7 * upx" :style="{ fill: String(d.o.params.lightColor ?? '#ffd49a') }" :class="{ off: d.o.params.on === false }" class="bulb" />
          </g>
          <component :is="shapeEl(d.foot)!.tag" v-if="d.o.snapshot.symbol === 'strip' && !d.o.path && shapeEl(d.foot)" v-bind="shapeEl(d.foot)!.attrs" class="strip" :style="{ fill: String(d.o.params.lightColor ?? '#ffcf90'), stroke: String(d.o.params.lightColor ?? '#ffcf90') }" :stroke-width="3 * upx" />
          <g v-if="d.o.snapshot.symbol === 'fan'">
            <line v-for="a in [0, 2.094, 4.189]" :key="a" :x1="d.centre.x" :y1="d.centre.y" :x2="d.centre.x + Math.cos(a - 1.571) * 11 * upx" :y2="d.centre.y + Math.sin(a - 1.571) * 11 * upx" class="sym" :stroke-width="2.4 * upx" />
          </g>
          <circle v-if="!d.o.path?.pts.length" :cx="d.centre.x" :cy="d.centre.y" :r="22 * upx" fill="transparent" />
        </g>
      </template>
      <!-- names: call-outs at the sides with thin lines to their items -->
      <g v-if="model && mode === 'select'" class="callouts">
        <g v-for="l in labels" :key="'l' + l.id" :data-obj="l.id" class="co" :class="{ on: l.id === selObj, furn: l.furn, bad: l.bad }">
          <line :x1="l.x + (l.left ? 3 : -3) * upx" :y1="l.y" :x2="l.at.x" :y2="l.at.y" class="lead" :stroke-width="(l.id === selObj ? 1.4 : 0.7) * upx" />
          <circle :cx="l.at.x" :cy="l.at.y" :r="2.2 * upx" class="leadot" />
          <rect :x="l.left ? l.x - LABEL_PX * upx : l.x" :y="l.y - fs * 0.62" :width="LABEL_PX * upx" :height="fs * 1.15" fill="transparent" />
          <text :x="l.x" :y="l.y + fs * 0.28" :text-anchor="l.left ? 'end' : 'start'" :font-size="fs * 0.8" class="name" :stroke-width="3 * upx">{{ l.text }}</text>
        </g>
      </g>
      <!-- the selected line's handles, over everything -->
      <g v-if="selPath && (!dragAt || dragAt.id !== selPath.id)">
        <g v-for="(m, k) in selPath.mids" :key="'m' + k" :data-mid="k" class="mid">
          <circle :cx="m.x" :cy="m.y" :r="12 * upx" fill="transparent" />
          <circle :cx="m.x" :cy="m.y" :r="7 * upx" class="midc" :stroke-width="1.2 * upx" />
          <path :d="`M${m.x - 3.5 * upx} ${m.y}h${7 * upx}M${m.x} ${m.y - 3.5 * upx}v${7 * upx}`" class="midp" :stroke-width="1.5 * upx" />
        </g>
        <g v-for="(q, k) in selPath.pts" :key="'p' + k" :data-pt="k" class="pt">
          <circle :cx="q.x" :cy="q.y" :r="16 * upx" fill="transparent" />
          <circle :cx="q.x" :cy="q.y" :r="8 * upx" class="ptc" :class="{ on: activePt === k }" :stroke-width="2 * upx" />
        </g>
      </g>
      <path v-if="stroke.length" :d="strokePath" class="stroke" :stroke-width="3 * upx" />
    </svg>
    <div v-if="selPath && activePt != null && ptAt" class="ptbar" :style="{ left: ptAt.left + 'px', top: ptAt.top + 'px' }" @pointerdown.stop>
      <button :disabled="selPath.pts.length <= 2" @click="removePt">Remove point</button>
    </div>
    <div class="zm">
      <button aria-label="Zoom in" @click="zoomBy(1.4)">+</button>
      <button aria-label="Zoom out" @click="zoomBy(1 / 1.4)">−</button>
      <button aria-label="Fit" @click="fit">Fit</button>
    </div>
    <button class="expb" title="Save this view as a picture" aria-label="Save this view as a picture" @click="exportPlan"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></svg></button>
    <div v-if="mode !== 'select'" class="hint">
      <template v-if="mode === 'place'"><b>Tap where it goes.</b> Then type its distance from two walls.</template>
      <template v-else><b>Draw the outline in one stroke</b>, then lift. Rough is fine; walls snap to 90°.</template>
    </div>
  </div>
</template>

<style scoped>
.plan { position: relative; height: 100%; min-height: 320px; border: 1px solid var(--line); border-radius: 14px; overflow: hidden; background-color: var(--paper);
  background-image: linear-gradient(var(--grid) 1px, transparent 1px), linear-gradient(90deg, var(--grid) 1px, transparent 1px); background-size: 22px 22px; }
.plan.draw, .plan.place { outline: 2px solid var(--blue); outline-offset: -2px; }
svg { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; user-select: none; }
.floor { fill: var(--fill); }
.wall { stroke: var(--ink); stroke-linecap: square; }
.win { stroke: var(--blue); }
.door { fill: none; stroke: var(--door); }
.open { stroke: var(--mut); }
.tick { stroke: var(--ink); }
.sel { stroke: var(--blue); opacity: .22; stroke-linecap: round; }
.hit { stroke: transparent; cursor: pointer; }
.gap { stroke: var(--red); }
.lbl { stroke: var(--paper); paint-order: stroke; }
.lbl.est { fill: var(--mut); }
.corner { fill: var(--mut); }
.zone { fill: none; stroke: var(--blue); opacity: .55; }
.zone.keepout { opacity: .3; }
.zone.bad, .pt.bad { stroke: var(--red); fill: var(--red); opacity: .8; }
.zone.body { display: none; }
.pt { fill: var(--ink); }
.obj { cursor: grab; }
.foot { fill: var(--paper); stroke: var(--blue); }
.obj.furn .foot { fill: var(--furn); stroke: var(--furnl); }
.obj.on .foot { stroke: var(--blue); }
.obj.bad .foot { stroke: var(--red); }
.leaf { fill: #4f7a46; opacity: .55; }
.bulb { stroke: var(--door); stroke-width: 1px; } .bulb.off { opacity: .3; }
.strip { opacity: .9; }
.hit { fill: none; stroke: transparent; }
.sline { fill: none; stroke-linejoin: round; stroke-linecap: round; opacity: .95; }
.sline.off { opacity: .35; }
.ptc { fill: var(--paper); stroke: var(--blue); cursor: grab; } .ptc.on { fill: var(--blue); }
.midc { fill: var(--soft); stroke: var(--blue); cursor: copy; } .midp { stroke: var(--blue); }
.ptbar { position: absolute; z-index: 3; background: var(--paper); border: 1px solid var(--blue); border-radius: 10px; padding: 3px; box-shadow: 0 4px 14px rgba(0,0,0,.16); }
.ptbar button { min-height: 36px; padding: 0 12px; border: 0; border-radius: 8px; background: none; color: var(--red); font-weight: 600; cursor: pointer; }
.ptbar button:disabled { color: var(--mut); }
.obj.furn .foot { fill: var(--furn); }
.sym { stroke: var(--blue); stroke-linecap: round; }
.dim { stroke: var(--furnl); }
.name { fill: var(--blue); stroke: var(--paper); paint-order: stroke; font-weight: 600; }
.co .name { fill: var(--blue); } .co.furn .name { fill: var(--furnl); } .co.bad .name { fill: var(--red); }
.co { cursor: pointer; }
.co.on .name { fill: var(--ink); font-weight: 700; }
.lead { stroke: var(--mut); opacity: .55; } .co.on .lead { stroke: var(--blue); opacity: 1; }
.leadot { fill: var(--mut); opacity: .7; } .co.on .leadot { fill: var(--blue); opacity: 1; }
.stroke { fill: none; stroke: var(--blue); stroke-linecap: round; stroke-linejoin: round; }
.expb { position: absolute; right: 8px; bottom: 8px; width: 38px; height: 38px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); color: var(--ink); display: flex; align-items: center; justify-content: center; cursor: pointer; }
.expb svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.zm { position: absolute; top: 8px; right: 8px; display: flex; gap: 6px; }
.zm button { min-width: 38px; min-height: 38px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); color: var(--ink); font: 600 15px Inter, sans-serif; cursor: pointer; }
.hint { position: absolute; inset: auto 0 0 0; padding: 10px 14px; font-size: 13px; color: var(--mut); text-align: center; pointer-events: none; background: color-mix(in srgb, var(--paper) 85%, transparent); }
.hint b { color: var(--ink); }
</style>
