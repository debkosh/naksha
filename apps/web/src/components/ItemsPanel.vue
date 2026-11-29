<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { ceilingOf, formatLength, removeObject, setReading, targetKey, unitDir, updateObject, validate, type ParamDef, type ParamValue, type PlacedObject } from '@debkosh/naksha-core';
import { useStore } from '../lib/store';
import { catalogue, registry } from '../lib/defs';
import { cornerOf } from '../lib/plan';
import LenInput from './LenInput.vue';

const props = defineProps<{ selObj: string | null }>();
const emit = defineEmits<{ obj: [id: string | null]; place: [def: string, preset?: string] }>();
const st = useStore();
const u = computed(() => st.unit);

const items = computed(() => st.solved?.v.objects ?? []);
const sel = computed(() => items.value.find((o) => o.id === props.selObj) ?? null);
const cardEl = ref<HTMLElement>();
watch(() => props.selObj, async (id) => { if (!id) return; await nextTick(); cardEl.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
const def = computed(() => { const o = sel.value; if (!o) return null; const id = o.def.split('@')[0]!; return registry.has(id) ? registry.get(id) : null; });
const walls = computed(() => (st.solved?.v.walls ?? []).map((w, i, a) => ({ w, name: `${cornerOf(i)}–${cornerOf((i + 1) % a.length)}` })));
const problems = computed(() => (sel.value && def.value ? validate(def.value, sel.value.params, { ceilingMm: ceilingOf(st.home!, sel.value.parent) }) : []));
const findings = computed(() => st.findings.filter((f) => sel.value && (f.subject === sel.value.id || f.other === sel.value.id)));

const params = computed(() => Object.entries(def.value?.params ?? {}) as [string, ParamDef][]);
function setParam(k: string, v: ParamValue) { const o = sel.value; if (o) st.edit((p) => updateObject(p, o.id, registry, { params: { [k]: v }, preset: null })); }
function setPreset(key: string) { const o = sel.value, d = def.value; if (o && d && key) st.edit((p) => updateObject(p, o.id, registry, { params: d.presets[key]!.params, preset: key })); }
function rotate() {
  const o = sel.value, rs = def.value?.mount?.rotations ?? [0];
  if (!o || rs.length < 2) return;
  const next = rs[(rs.indexOf(o.rot) + 1) % rs.length] as PlacedObject['rot'];
  st.edit((p) => updateObject(p, o.id, registry, { rot: next }));
}
function rename(name: string) { const o = sel.value; if (o && name.trim()) st.edit((p) => updateObject(p, o.id, registry, { name: name.trim() })); }
function remove() { const o = sel.value; if (o) { st.edit((p) => removeObject(p, o.id)); emit('obj', null); } }

const anchorRows = computed(() => {
  const o = sel.value, v = st.solved?.v;
  if (!o || !v) return [];
  return o.anchors.map((a, i) => {
    const m = v.readings.get(targetKey({ kind: 'offset', id: o.id, anchor: i as 0 | 1 }));
    const other = o.anchors[1 - i]!;
    const ow = v.walls.find((w) => w.id === other.wall);
    const od = ow ? unitDir(ow.dir) : null;
    const choices = walls.value.filter(({ w }) => { if (!od) return true; const d = unitDir(w.dir); return Math.abs(d.x * od.y - d.y * od.x) > 0.5; });
    return { a, i, m: m?.valueMm ?? null, choices };
  });
});
function setOffset(i: number, mm: number | null) { const o = sel.value; if (o) st.edit((p) => setReading(p, { kind: 'offset', id: o.id, anchor: i as 0 | 1 }, mm)); }
function setAnchorWall(i: number, wall: string) {
  const o = sel.value;
  if (!o) return;
  st.edit((p) => {
    const x = p.objects.find((q) => q.id === o.id);
    if (!x) return;
    x.anchors[i as 0 | 1].wall = wall;
    p.measurements = p.measurements.filter((m) => !(m.target.kind === 'offset' && m.target.id === o.id && m.target.anchor === i));
  });
}
const groups = computed(() => ['fixture', 'furniture'].map((c) => ({ c, items: catalogue.filter((x) => x.category === c) })));
function pick(e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  (e.target as HTMLSelectElement).value = '';
  if (!v) return;
  const [d, preset] = v.split('|');
  emit('place', d!, preset || undefined);
}
const fmt = (mm: number) => formatLength(mm, u.value, { suffix: u.value !== 'ftin' });
</script>

<template>
  <div>
    <div class="row">
      <select class="btn pri" aria-label="Add an item" @change="pick">
        <option value="">+ Add item…</option>
        <optgroup v-for="g in groups" :key="g.c" :label="g.c === 'fixture' ? 'Fans and lights' : 'Furniture'">
          <template v-for="it in g.items" :key="it.id">
            <option :value="it.id">{{ it.name }}</option>
            <option v-for="p in it.presets" :key="p.key" :value="`${it.id}|${p.key}`">&nbsp;&nbsp;{{ p.label }}</option>
          </template>
        </optgroup>
      </select>
    </div>
    <ul class="list">
      <li v-for="o in items" :key="o.id" :class="{ on: o.id === selObj, bad: st.findings.some((f) => !f.ok && (f.subject === o.id || f.other === o.id)) }" @click="emit('obj', o.id === selObj ? null : o.id)">{{ o.name }}</li>
    </ul>
    <div v-if="sel" ref="cardEl" class="card">
      <div class="row">
        <input class="name" :value="sel.name" aria-label="Name" @change="rename(($event.target as HTMLInputElement).value)" />
        <button v-if="(def?.mount?.rotations.length ?? 0) > 1" class="x" title="Rotate" aria-label="Rotate" @click="rotate">⟳</button>
        <button class="x" aria-label="Remove" @click="remove">×</button>
      </div>
      <p class="note">{{ def?.name ?? sel.def }}<template v-if="!def"> · definition not installed: drawn from its saved plan</template></p>
      <div v-if="def && Object.keys(def.presets).length" class="row">
        <span class="from">preset</span>
        <select :value="sel.preset ?? ''" aria-label="Preset" @change="setPreset(($event.target as HTMLSelectElement).value)">
          <option value="">custom</option>
          <option v-for="(p, k) in def.presets" :key="k" :value="k">{{ p.label ?? k }}</option>
        </select>
      </div>
      <div v-for="r in anchorRows" :key="r.i" class="row">
        <span class="from">from</span>
        <select :value="r.a.wall" aria-label="Wall" @change="setAnchorWall(r.i, ($event.target as HTMLSelectElement).value)">
          <option v-for="c in r.choices" :key="c.w.id" :value="c.w.id">wall {{ c.name }}</option>
        </select>
        <LenInput :value="r.m" :unit="u" :placeholder="'≈' + formatLength(r.a.estMm, u)" :label="`Distance from wall, to the ${r.a.ref === 'edge' ? 'nearest edge' : 'centre'}`" @commit="(mm) => setOffset(r.i, mm)" />
      </div>
      <p class="note">Measured square to the wall, to the {{ sel.anchors[0].ref === 'edge' ? 'nearest edge (0 = against the wall)' : 'centre' }}.</p>
      <template v-if="def">
        <div v-for="[k, p] in params" :key="k" class="row">
          <span class="from">{{ p.label ?? k }}</span>
          <LenInput v-if="p.type === 'length'" :value="Number(sel.params[k] ?? p.default)" :unit="u" :label="p.label ?? k" @commit="(mm) => mm != null && setParam(k, mm)" />
          <select v-else-if="p.type === 'enum'" :value="String(sel.params[k] ?? p.default)" :aria-label="p.label ?? k" @change="setParam(k, ($event.target as HTMLSelectElement).value)">
            <option v-for="o in p.options" :key="o" :value="o">{{ o }}</option>
          </select>
          <input v-else-if="p.type === 'bool'" type="checkbox" :checked="!!sel.params[k]" @change="setParam(k, ($event.target as HTMLInputElement).checked)" />
          <template v-else-if="p.type === 'color'">
            <input type="color" class="color" :value="String(sel.params[k] || p.default || '#a8835a')" :aria-label="p.label ?? k" @change="setParam(k, ($event.target as HTMLInputElement).value)" />
            <button v-if="p.default === '' && sel.params[k]" class="link" @click="setParam(k, '')">usual</button>
          </template>
          <input v-else class="num" type="number" :min="p.min" :max="p.max" :step="p.step ?? 1" :value="sel.params[k] ?? p.default" :aria-label="p.label ?? k" @change="setParam(k, Number(($event.target as HTMLInputElement).value))" />
        </div>
      </template>
      <ul class="iss">
        <li v-for="(x, k) in problems" :key="'p' + k">{{ x.message }}</li>
        <li v-for="f in findings" :key="f.rule + f.subject + f.other" :class="{ ok: f.ok }">{{ f.ok ? '✓' : '✗' }} {{ f.message.replace(/-?\d+ mm/g, (m) => fmt(parseInt(m))) }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
.list { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-wrap: wrap; gap: 6px; }
.list li { border: 1px solid var(--line); border-radius: 999px; padding: 4px 10px; font-size: 13px; cursor: pointer; background: var(--paper); }
.list li.on { border-color: var(--blue); color: var(--blue); } .list li.bad { border-color: var(--red); }
.card { background: var(--paper); border: 1px solid var(--blue); border-radius: 11px; padding: 8px 10px; }
.name { flex: 1; min-height: 36px; border: 1px solid var(--line); border-radius: 8px; padding: 0 8px; background: var(--bg); color: var(--ink); font: inherit; }
.from { font-size: 12px; color: var(--mut); min-width: 5em; }
.x { min-width: 36px; min-height: 36px; border: 0; background: none; color: var(--mut); font-size: 20px; cursor: pointer; }
.note { font-size: 12px; color: var(--mut); margin: 2px 0; }
.color { width: 44px; height: 34px; border: 1px solid var(--line); border-radius: 8px; padding: 2px; background: var(--bg); }
.link { border: 0; background: none; color: var(--blue); cursor: pointer; font-size: 12px; }
.num { width: 6em; min-height: 34px; border: 1px solid var(--line); border-radius: 8px; padding: 0 8px; background: var(--bg); color: var(--ink); }
select { min-height: 34px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); color: var(--ink); padding: 0 6px; max-width: 100%; }
.iss { list-style: none; padding: 0; margin: 6px 0 0; font-size: 13px; } .iss li { color: var(--red); } .iss li.ok { color: var(--mut); }
</style>
