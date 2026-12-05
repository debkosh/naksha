<script setup lang="ts">
import { computed, nextTick, watch } from 'vue';
import { addSegment, flipSegments, formatLength, moveSegment, removeSegment, runThrough, setSegmentKind, setReading, targetKey, type Issue, type SegmentKind } from '@debkosh/naksha-core';
import { ref } from 'vue';
import { useStore } from '../lib/store';
import { cornerOf } from '../lib/plan';
import LenInput from './LenInput.vue';

const props = defineProps<{ selWall: string | null }>();
const emit = defineEmits<{ wall: [id: string | null] }>();
const st = useStore();

const KINDS: { k: SegmentKind; label: string }[] = [
  { k: 'wall', label: 'Wall' }, { k: 'door', label: 'Door' }, { k: 'door2', label: 'Double door' }, { k: 'sliding', label: 'Sliding door' },
  { k: 'window', label: 'Window' }, { k: 'opening', label: 'Opening' },
];
const ARROW: Record<string, string> = { '0': '→', '90': '↓', '180': '←', '270': '↑' };

const rows = computed(() => {
  const s = st.solved;
  if (!s) return [];
  const n = s.v.walls.length;
  return s.v.walls.map((w, i) => {
    const reading = s.v.readings.get(targetKey({ kind: 'wall', id: w.id }));
    const val = s.s.values.get(w.id);
    return {
      w, name: `${cornerOf(i)}–${cornerOf((i + 1) % n)}`, arrow: ARROW[String(((w.dir % 360) + 360) % 360)] ?? '',
      reading: reading?.valueMm ?? null, val, bad: s.s.bad.has(w.id),
      segs: (s.v.segments.get(w.id) ?? []).map((sg) => ({ sg, reading: s.v.readings.get(targetKey({ kind: 'segment', id: sg.id }))?.valueMm ?? null, val: s.s.values.get(sg.id) })),
    };
  });
});

const u = computed(() => st.unit);
const ph = (v?: { mm: number | null; source: string }) => (v?.source === 'calculated' && v.mm != null ? `= ${formatLength(v.mm, u.value)}` : '?');

const label = (i: number) => rows.value[i]?.name ?? '?';
const wallIdx = computed(() => new Map(rows.value.map((r, i) => [r.w.id, i])));
function issueText(x: Issue): string {
  const f = (mm: number) => formatLength(mm, u.value, { suffix: u.value !== 'ftin' });
  if (x.code === 'closure') return `${x.axis === 'x' ? 'Left–right' : 'Up–down'} walls don't close: off by ${f(Math.abs(x.residualMm))}. Re-check one of them.`;
  if (x.code === 'segments') return `Wall ${label(wallIdx.value.get(x.wall) ?? -1)}: pieces add to ${f(x.segmentsMm)} but the wall is ${f(x.wallMm)}.`;
  if (x.code === 'run') return `End to end ${x.walls.map((w) => label(wallIdx.value.get(w) ?? -1)).join(' + ')}: measured ${f(x.runMm)}, but those walls add to ${f(x.wallsMm)}.`;
  return `Wall ${label(wallIdx.value.get(x.wall) ?? -1)}${x.segment ? ': pieces are longer than the wall' : ` works out negative (${f(x.mm)}). A number is off, or the sketch has this step the wrong way`}.`;
}
const counts = computed(() => {
  const c = { entered: 0, calculated: 0, unknown: 0 };
  for (const r of rows.value) c[(r.val?.source ?? 'unknown') as keyof typeof c]++;
  return c;
});

const ceiling = computed(() => st.room && st.home ? st.home.measurements.filter((m) => m.target.kind === 'ceiling' && m.target.id === st.room!.id).sort((a, b) => (a.at < b.at ? 1 : -1))[0]?.valueMm ?? null : null);

/* end-to-end readings: one straight line across several walls, e.g. past a nook */
const runs = computed(() => {
  const s = st.solved;
  if (!s) return [];
  const mine = new Set(s.v.walls.map((w) => w.id));
  return [...s.v.readings.values()].filter((m) => m.target.kind === 'run' && m.target.walls.every((w) => mine.has(w)))
    .map((m) => ({ m, walls: (m.target as { walls: string[] }).walls, name: (m.target as { walls: string[] }).walls.map((w) => label(wallIdx.value.get(w) ?? -1)).join(' + ') }));
});
const newRun = ref<string[] | null>(null);
function runFor(wall: string) {
  const r = st.room;
  if (!r || !st.home) return null;
  const ws = runThrough(st.home, r.id, wall);
  if (!ws || runs.value.some((x) => x.walls.join() === ws.join())) return null;
  return ws;
}
function setRun(walls: string[], mm: number | null) { st.edit((p) => setReading(p, { kind: 'run', walls }, mm)); newRun.value = null; }

function setWall(id: string, mm: number | null) { st.edit((p) => setReading(p, { kind: 'wall', id }, mm)); }
function setSeg(id: string, mm: number | null) { st.edit((p) => setReading(p, { kind: 'segment', id }, mm)); }
function setCeil(mm: number | null) { const r = st.room; if (r) st.edit((p) => setReading(p, { kind: 'ceiling', id: r.id }, mm)); }
function segField(id: string, key: 'topMm' | 'sillMm', mm: number | null) {
  st.edit((p) => { const s = p.segments.find((x) => x.id === id); if (!s) return; if (mm == null) delete s[key]; else s[key] = mm; });
}
function segSet(id: string, patch: Record<string, unknown>) { st.edit((p) => { const s = p.segments.find((x) => x.id === id); if (s) Object.assign(s, patch); }); }
function add(wall: string, e: Event) {
  const k = (e.target as HTMLSelectElement).value as SegmentKind;
  (e.target as HTMLSelectElement).value = '';
  if (k) st.edit((p) => addSegment(p, wall, k));
}

watch(() => props.selWall, async (id) => {
  if (!id) return;
  await nextTick();
  document.getElementById('w-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
</script>

<template>
  <div v-if="st.solved">
    <p class="sum"><b>{{ rows.length }} walls</b> · {{ counts.entered }} measured · {{ counts.calculated }} calculated · {{ counts.unknown }} unknown
      <template v-if="counts.unknown"><br>Leave at most one left–right and one up–down wall blank; those get calculated.</template></p>
    <ul v-if="st.solved.s.issues.length" class="iss"><li v-for="(x, k) in st.solved.s.issues" :key="k">{{ issueText(x) }}</li></ul>
    <div class="key"><span><i class="k-in"></i>entered</span><span><i class="k-calc"></i>calculated</span><span><i class="k-unk"></i>unknown</span><span><i class="k-bad"></i>doesn't add up</span></div>
    <div class="row ceil"><span class="from">Ceiling height</span><LenInput :value="ceiling" :unit="u" label="Ceiling height" @commit="setCeil" /></div>
    <div v-if="runs.length || newRun" class="card runs">
      <p class="note">End to end, across the walls on one line:</p>
      <div v-for="x in runs" :key="x.m.id" class="row"><span class="from">{{ x.name }}</span><LenInput :value="x.m.valueMm" :unit="u" :label="`End to end ${x.name}`" @commit="(mm) => setRun(x.walls, mm)" /></div>
      <div v-if="newRun" class="row"><span class="from">{{ newRun.map((w) => label(wallIdx.get(w) ?? -1)).join(' + ') }}</span><LenInput :value="null" :unit="u" label="New end-to-end reading" @commit="(mm) => setRun(newRun!, mm)" /><button class="x" aria-label="Cancel" @click="newRun = null">×</button></div>
    </div>
    <div v-for="r in rows" :id="'w-' + r.w.id" :key="r.w.id" class="card" :class="{ on: r.w.id === selWall }" @click="emit('wall', r.w.id)">
      <div class="row">
        <span class="nm">{{ r.name }}<small>{{ r.arrow }}</small></span>
        <LenInput :value="r.reading" :unit="u" :placeholder="ph(r.val)" :tone="r.val?.source" :label="`Wall ${r.name} length`" @commit="(mm) => setWall(r.w.id, mm)" />
        <span class="st" :class="{ bad: r.bad, calc: r.val?.source === 'calculated' }">{{ r.bad ? 'check' : r.val?.source === 'calculated' ? 'calculated' : r.val?.source === 'unknown' ? 'unknown' : '' }}</span>
      </div>
      <div v-if="r.segs.length" class="parts">
        <div v-for="(s, k) in r.segs" :key="s.sg.id" class="seg">
          <div class="row">
            <select :value="s.sg.kind" aria-label="Piece type" @change="st.edit((p) => setSegmentKind(p, s.sg.id, ($event.target as HTMLSelectElement).value as SegmentKind))">
              <option v-for="t in KINDS" :key="t.k" :value="t.k">{{ t.label }}</option>
            </select>
            <LenInput :value="s.reading" :unit="u" :placeholder="ph(s.val)" :tone="s.val?.source" label="Piece length" @commit="(mm) => setSeg(s.sg.id, mm)" />
            <button class="x" aria-label="Move toward start" :disabled="k === 0" @click.stop="st.edit((p) => moveSegment(p, s.sg.id, -1))">↑</button>
            <button class="x" aria-label="Remove piece" @click.stop="st.edit((p) => removeSegment(p, s.sg.id))">×</button>
          </div>
          <div v-if="s.sg.kind !== 'wall'" class="row sub">
            <template v-if="s.sg.kind === 'door' || s.sg.kind === 'door2'">
              <span class="from">opens</span>
              <span class="seg2" role="group" aria-label="Swing"><button v-for="d in ['in', 'out']" :key="d" :aria-pressed="(s.sg.swing ?? 'in') === d" @click.stop="segSet(s.sg.id, { swing: d })">{{ d }}</button></span>
            </template>
            <template v-if="s.sg.kind === 'window'"><span class="from">sill</span><LenInput :value="s.sg.sillMm" :unit="u" label="Sill height" @commit="(mm) => segField(s.sg.id, 'sillMm', mm)" /></template>
            <span class="from">top from floor</span><LenInput :value="s.sg.topMm" :unit="u" label="Top above floor" @commit="(mm) => segField(s.sg.id, 'topMm', mm)" />
          </div>
        </div>
        <p class="note">In order from corner {{ r.name.split('–')[0] }}. <button class="link" @click.stop="st.edit((p) => flipSegments(p, r.w.id))">⇄ Flip order</button></p>
      </div>
      <button v-if="r.w.id === selWall && runFor(r.w.id)" class="link run" @click.stop="newRun = runFor(r.w.id)">↔ Measure end to end along this line</button>
      <select class="add" aria-label="Add a piece" @click.stop @change="add(r.w.id, $event)">
        <option value="">{{ r.segs.length ? '+ Add piece…' : '+ Add a door, window or opening…' }}</option>
        <option v-for="t in KINDS" :key="t.k" :value="t.k">{{ t.label }}</option>
      </select>
    </div>
  </div>
</template>

<style scoped>
.sum { margin: 4px 0; font-size: 13px; color: var(--mut); } .sum b { color: var(--ink); }
.iss { margin: 4px 0; padding: 0; list-style: none; } .iss li { color: var(--red); font-size: 13px; padding: 2px 0; }
.key { display: flex; gap: 12px; flex-wrap: wrap; font-size: 12px; color: var(--mut); margin: 4px 0 10px; }
.key i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 4px; }
.k-in { background: var(--ink); } .k-calc { background: var(--blue); } .k-unk { background: var(--mut); } .k-bad { background: var(--red); }
.card { background: var(--paper); border: 1px solid var(--line); border-radius: 11px; padding: 8px 10px; margin: 6px 0; scroll-margin: 80px; }
.card.on { border-color: var(--blue); box-shadow: 0 0 0 2px var(--soft); }
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.row.sub { padding-left: 12px; margin-top: 4px; }
.ceil { margin: 6px 0; }
.nm { font: 600 18px/1 "Barlow Condensed", sans-serif; min-width: 3.6em; } .nm small { font: 500 12px Inter; color: var(--mut); margin-left: 4px; }
.st { font-size: 12px; color: var(--mut); margin-left: auto; } .st.calc { color: var(--blue); } .st.bad { color: var(--red); }
.parts { margin: 8px 0 2px; padding-left: 10px; border-left: 2px solid var(--line); }
.seg { margin: 6px 0; }
.from { font-size: 12px; color: var(--mut); }
.x { min-width: 34px; min-height: 34px; border: 0; background: none; color: var(--mut); font-size: 18px; cursor: pointer; border-radius: 8px; }
.x:disabled { opacity: .3; }
.note { font-size: 12px; color: var(--mut); margin: 4px 0 0; }
.link { border: 0; background: none; color: var(--blue); cursor: pointer; font-size: 12px; padding: 0; }
.run { display: block; margin: 6px 0 2px; }
.add { border: 0; background: none; color: var(--blue); min-height: 32px; font-size: 13px; padding: 0; max-width: 100%; }
select { min-height: 34px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); color: var(--ink); padding: 0 6px; }
.seg2 { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.seg2 button { min-height: 34px; min-width: 40px; padding: 0 10px; border: 0; background: var(--paper); color: var(--ink); cursor: pointer; font-size: 13px; }
.seg2 button[aria-pressed=true] { background: var(--ink); color: var(--paper); font-weight: 600; }
</style>
