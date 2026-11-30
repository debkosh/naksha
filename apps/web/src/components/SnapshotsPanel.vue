<script setup lang="ts">
import { computed } from 'vue';
import { removeSnapshot, restoreSnapshot, saveSnapshot, toWorld, type Snapshot } from '@debkosh/naksha-core';
import { useStore } from '../lib/store';
import { polyPath } from '../lib/plan';

/* Saved arrangements of this room's items. The walls stay as they are. */
const st = useStore();
const emit = defineEmits<{ say: [text: string] }>();

const snaps = computed(() => (st.home?.snapshots ?? []).filter((s) => s.parent === st.room?.id).sort((a, b) => (a.at < b.at ? 1 : -1)));
const outline = computed(() => st.solved?.L.walls.map((w) => w.start) ?? []);
const box = computed(() => {
  const xs = outline.value.map((p) => p.x), ys = outline.value.map((p) => p.y);
  if (!xs.length) return '0 0 1 1';
  const pad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.06;
  return `${Math.min(...xs) - pad} ${Math.min(...ys) - pad} ${Math.max(...xs) - Math.min(...xs) + 2 * pad} ${Math.max(...ys) - Math.min(...ys) + 2 * pad}`;
});
type Thumb = { k: 'c'; cx: number; cy: number; r: number; furn: boolean } | { k: 'p'; d: string; furn: boolean };
function shapes(s: Snapshot): Thumb[] {
  return s.objects.flatMap((o): Thumb[] => {
    const c = s.centres[o.id];
    if (!c) return [];
    const w = toWorld(o.snapshot.footprint, { centre: c, rot: o.rot });
    const furn = o.snapshot.tags.includes('furniture');
    if (w.kind === 'circle') return [{ k: 'c', cx: w.c.x, cy: w.c.y, r: w.r, furn }];
    if (w.kind === 'poly') return [{ k: 'p', d: polyPath(w.pts), furn }];
    return [];
  });
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function save() {
  const r = st.room;
  if (!r) return;
  const n = (window.prompt('Name this arrangement', `Arrangement ${snaps.value.length + 1}`) ?? '').trim();
  if (!n) return;
  st.edit((p) => saveSnapshot(p, r.id, n));
  emit('say', `Saved "${n}".`);
}
function restore(s: Snapshot) {
  if (!confirm(`Put the items back as in "${s.name}"? The current arrangement is replaced (Undo brings it back).`)) return;
  st.edit((p) => restoreSnapshot(p, s.id));
  emit('say', `Restored "${s.name}". Undo to go back.`);
}
function rename(s: Snapshot) {
  const n = (window.prompt('Rename', s.name) ?? '').trim();
  if (n) st.edit((p) => { const x = p.snapshots?.find((y) => y.id === s.id); if (x) x.name = n; });
}
function remove(s: Snapshot) { if (confirm(`Delete snapshot "${s.name}"?`)) st.edit((p) => removeSnapshot(p, s.id)); }
</script>

<template>
  <section class="snaps">
    <div class="hd"><span class="note">{{ snaps.length ? `${snaps.length} saved. Walls aren't included.` : "Save this room's arrangement to come back to it, or to compare layouts. Walls aren't included." }}</span><button class="btn pri" @click="save">Save snapshot</button></div>
    <div class="list">
      <figure v-for="s in snaps" :key="s.id" class="snap">
        <svg :viewBox="box" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <path :d="polyPath(outline)" class="room" />
          <template v-for="(x, i) in shapes(s)" :key="i">
            <circle v-if="x.k === 'c'" :cx="x.cx" :cy="x.cy" :r="x.r" :class="x.furn ? 'furn' : 'fix'" />
            <path v-else :d="x.d" :class="x.furn ? 'furn' : 'fix'" />
          </template>
        </svg>
        <figcaption>
          <b>{{ s.name }}</b><small>{{ when(s.at) }} · {{ s.objects.length }} items</small>
          <span class="row">
            <button class="btn pri" @click="restore(s)">Restore</button>
            <button class="link" @click="rename(s)">Rename</button>
            <button class="link warn" @click="remove(s)">Delete</button>
          </span>
        </figcaption>
      </figure>
    </div>
  </section>
</template>

<style scoped>
.snaps { margin: 4px 0 12px; }
.hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.note { font-size: 12px; color: var(--mut); margin: 4px 0; }
.list { display: grid; gap: 8px; margin-top: 8px; }
.snap { margin: 0; display: grid; grid-template-columns: 96px 1fr; gap: 10px; align-items: center; background: var(--paper); border: 1px solid var(--line); border-radius: 10px; padding: 6px; }
svg { width: 96px; height: 72px; background: var(--bg); border-radius: 6px; }
.room { fill: var(--fill); stroke: var(--ink); stroke-width: 40; }
.furn { fill: var(--furn); stroke: var(--furnl); stroke-width: 20; }
.fix { fill: none; stroke: var(--blue); stroke-width: 20; }
figcaption { display: grid; gap: 2px; font-size: 13px; }
small { color: var(--mut); font-size: 12px; }
.row { display: flex; gap: 10px; align-items: center; margin-top: 4px; }
.link { border: 0; background: none; color: var(--blue); cursor: pointer; font-size: 13px; padding: 0 4px; min-height: 36px; }
.link.warn { color: var(--red); }
.snap .btn.pri { min-height: 36px; }
.hd .btn { flex-shrink: 0; }
</style>
