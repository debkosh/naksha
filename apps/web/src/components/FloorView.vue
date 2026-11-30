<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Pt } from '@debkosh/naksha-core';
import { useStore } from '../lib/store';
import { placeLevel, type PlacedRoom } from '../lib/level';
import { polyPath } from '../lib/plan';

const emit = defineEmits<{ open: [room: string] }>();
const st = useStore();
const box = ref<HTMLDivElement>();
const size = ref({ w: 600, h: 400 });
const selected = ref<string | null>(null);
const drag = ref<{ id: string; dx: number; dy: number } | null>(null);

const rooms = computed<PlacedRoom[]>(() => (st.home && st.level ? placeLevel(st.home, st.level.id) : []));
const shown = computed(() => rooms.value.map((r) => drag.value?.id === r.room.id ? shift(r, drag.value.dx, drag.value.dy) : r));
function shift(r: PlacedRoom, dx: number, dy: number): PlacedRoom {
  const m = (q: Pt) => ({ x: q.x + dx, y: q.y + dy });
  return { ...r, outline: r.outline.map(m), walls: r.walls.map((w) => ({ ...w, a: m(w.a), b: m(w.b) })), bounds: { x0: r.bounds.x0 + dx, y0: r.bounds.y0 + dy, x1: r.bounds.x1 + dx, y1: r.bounds.y1 + dy } };
}

const all = computed(() => {
  const bs = rooms.value.map((r) => r.bounds);
  if (!bs.length) return { x0: 0, y0: 0, x1: 5000, y1: 4000 };
  return { x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) };
});
const upx = computed(() => {
  const b = all.value, pad = 800;
  return 1 / Math.min(size.value.w / (b.x1 - b.x0 + 2 * pad), size.value.h / (b.y1 - b.y0 + 2 * pad));
});
const vb = computed(() => {
  const b = all.value, w = size.value.w * upx.value, h = size.value.h * upx.value;
  return [(b.x0 + b.x1) / 2 - w / 2, (b.y0 + b.y1) / 2 - h / 2, w, h];
});
const fs = computed(() => 12 * upx.value);

let ro: ResizeObserver | undefined;
onMounted(() => { ro = new ResizeObserver(([e]) => { if (e) size.value = { w: e.contentRect.width || 600, h: e.contentRect.height || 400 }; }); if (box.value) ro.observe(box.value); });
onBeforeUnmount(() => ro?.disconnect());

const svg = ref<SVGSVGElement>();
let start: Pt | null = null, moved = false;
function down(e: PointerEvent, id: string) {
  e.stopPropagation();
  svg.value!.setPointerCapture(e.pointerId);
  selected.value = id;
  start = { x: e.clientX, y: e.clientY }; moved = false;
  drag.value = { id, dx: 0, dy: 0 };
}
function move(e: PointerEvent) {
  if (!drag.value || !start) return;
  const dx = (e.clientX - start.x) * upx.value, dy = (e.clientY - start.y) * upx.value;
  if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
  moved = true;
  drag.value = { id: drag.value.id, ...snap(drag.value.id, dx, dy) };
}
/** Line edges up with other rooms, a wall thickness apart (or flush), within 12 px. */
function snap(id: string, dx: number, dy: number) {
  const me = rooms.value.find((r) => r.room.id === id)!.bounds, t = st.home?.settings.wallThicknessMm ?? 150, tol = 12 * upx.value;
  let bx = dx, by = dy, best = { x: tol, y: tol };
  for (const o of rooms.value) {
    if (o.room.id === id) continue;
    const b = o.bounds;
    for (const [mine, theirs] of [[me.x0, b.x1 + t], [me.x1, b.x0 - t], [me.x0, b.x0], [me.x1, b.x1]] as const) { const d = theirs - (mine + dx); if (Math.abs(d) < best.x) { best.x = Math.abs(d); bx = dx + d; } }
    for (const [mine, theirs] of [[me.y0, b.y1 + t], [me.y1, b.y0 - t], [me.y0, b.y0], [me.y1, b.y1]] as const) { const d = theirs - (mine + dy); if (Math.abs(d) < best.y) { best.y = Math.abs(d); by = dy + d; } }
  }
  return { dx: Math.round(bx), dy: Math.round(by) };
}
function up() {
  const d = drag.value;
  drag.value = null; start = null;
  if (!d) return;
  if (!moved) return;
  st.edit((p) => { const r = p.rooms.find((x) => x.id === d.id); if (r) r.place = { ...r.place, x: r.place.x + d.dx, y: r.place.y + d.dy }; });
}
function rotateSel() {
  const id = selected.value;
  if (!id) return;
  st.edit((p) => { const r = p.rooms.find((x) => x.id === id); if (r) r.place = { ...r.place, rot: ((r.place.rot + 90) % 360) as 0 | 90 | 180 | 270 }; });
}
function setThickness(e: Event) {
  const v = Number((e.target as HTMLInputElement).value);
  if (v >= 0 && v < 1000) st.edit((p) => { p.settings.wallThicknessMm = Math.round(v); });
}
const total = computed(() => rooms.value.reduce((a, r) => a + r.areaM2, 0));
</script>

<template>
  <div ref="box" class="floor">
    <svg ref="svg" :viewBox="vb.join(' ')" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerdown="selected = null" font-family="Barlow Condensed, Arial Narrow, sans-serif">
      <g v-for="r in shown" :key="r.room.id" class="room" :class="{ on: r.room.id === selected }" @pointerdown="down($event, r.room.id)" @dblclick="emit('open', r.room.id)">
        <path :d="polyPath(r.outline)" class="fl" :stroke-width="(r.room.id === selected ? 3 : 2) * upx" />
        <template v-for="(w, i) in r.walls" :key="i">
          <template v-for="(p, k) in w.pieces" :key="k">
            <line v-if="p.kind !== 'wall'" :x1="p.a.x" :y1="p.a.y" :x2="p.b.x" :y2="p.b.y" class="gapline" :stroke-width="4 * upx" />
          </template>
        </template>
        <text :x="(r.bounds.x0 + r.bounds.x1) / 2" :y="(r.bounds.y0 + r.bounds.y1) / 2" text-anchor="middle" :font-size="fs * 1.2" font-weight="600" class="nm">{{ r.room.name }}</text>
        <text :x="(r.bounds.x0 + r.bounds.x1) / 2" :y="(r.bounds.y0 + r.bounds.y1) / 2 + fs * 1.3" text-anchor="middle" :font-size="fs" class="ar">{{ r.areaM2.toFixed(1) }} m²</text>
      </g>
    </svg>
    <div class="tb">
      <button class="btn" :disabled="!selected" @click="rotateSel">⟳ Rotate room</button>
      <button class="btn" :disabled="!selected" @click="selected && emit('open', selected)">Open in plan</button>
      <label class="th">wall <input type="number" min="0" max="999" step="10" :value="st.home?.settings.wallThicknessMm" aria-label="Wall thickness between rooms (mm)" @change="setThickness" /> mm</label>
    </div>
    <div class="msg">Drag rooms to arrange them; they snap into line a wall thickness apart. {{ rooms.length }} rooms · {{ total.toFixed(1) }} m²</div>
  </div>
</template>

<style scoped>
.floor { position: relative; height: 100%; min-height: 320px; border: 1px solid var(--line); border-radius: 14px; overflow: hidden; background: var(--paper); }
svg { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; user-select: none; }
.fl { fill: var(--fill); stroke: var(--ink); cursor: grab; }
.room.on .fl { stroke: var(--blue); }
.gapline { stroke: var(--fill); }
.nm { fill: var(--ink); pointer-events: none; } .ar { fill: var(--mut); pointer-events: none; }
.tb { position: absolute; top: 52px; left: 8px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.th { font-size: 13px; color: var(--mut); background: var(--paper); padding: 4px 6px; border-radius: 8px; border: 1px solid var(--line); }
.th input { width: 4.5em; min-height: 28px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--ink); }
.msg { position: absolute; inset: auto 0 0 0; padding: 8px 12px; font-size: 13px; color: var(--mut); text-align: center; pointer-events: none; }
</style>
