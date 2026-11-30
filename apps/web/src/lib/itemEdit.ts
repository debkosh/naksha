import { computed, type Ref } from 'vue';
import { ceilingOf, formatLength, setReading, targetKey, unitDir, updateObject, validate, type ParamDef, type ParamValue } from '@debkosh/naksha-core';
import { useStore } from './store';
import { registry } from './defs';
import { cornerOf } from './plan';

/** Everything needed to edit the selected item; shared by the side panel and the phone sheet. */
export function useItemEdit(selObj: Ref<string | null>) {
  const st = useStore();
  const sel = computed(() => (st.solved?.v.objects ?? []).find((o) => o.id === selObj.value) ?? null);
  const def = computed(() => { const o = sel.value; if (!o) return null; const id = o.def.split('@')[0]!; return registry.has(id) ? registry.get(id) : null; });
  const walls = computed(() => (st.solved?.v.walls ?? []).map((w, i, a) => ({ w, name: `${cornerOf(i)}–${cornerOf((i + 1) % a.length)}` })));
  const problems = computed(() => (sel.value && def.value ? validate(def.value, sel.value.params, { ceilingMm: ceilingOf(st.home!, sel.value.parent) }) : []));
  const findings = computed(() => st.findings.filter((f) => sel.value && (f.subject === sel.value.id || f.other === sel.value.id)));
  const params = computed(() => Object.entries(def.value?.params ?? {}) as [string, ParamDef][]);

  function setParam(k: string, v: ParamValue) { const o = sel.value; if (o) st.edit((p) => updateObject(p, o.id, registry, { params: { [k]: v }, preset: null })); }
  function setPreset(key: string) { const o = sel.value, d = def.value; if (o && d && key) st.edit((p) => updateObject(p, o.id, registry, { params: d.presets[key]!.params, preset: key })); }
  function rename(name: string) { const o = sel.value; if (o && name.trim()) st.edit((p) => updateObject(p, o.id, registry, { name: name.trim() })); }

  const anchorRows = computed(() => {
    const o = sel.value, v = st.solved?.v;
    if (!o || !v) return [];
    return o.anchors.map((a, i) => {
      const m = v.readings.get(targetKey({ kind: 'offset', id: o.id, anchor: i as 0 | 1 }));
      const other = o.anchors[1 - i]!;
      const ow = v.walls.find((w) => w.id === other.wall);
      const od = ow ? unitDir(ow.dir) : null;
      const choices = walls.value.filter(({ w }) => { if (!od) return true; const d = unitDir(w.dir); return Math.abs(d.x * od.y - d.y * od.x) > 0.5; });
      return { a, i, m: m?.valueMm ?? null, choices, wallName: walls.value.find((x) => x.w.id === a.wall)?.name ?? '?' };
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
  const fmt = (mm: number) => formatLength(mm, st.unit, { suffix: st.unit !== 'ftin' });
  return { st, sel, def, params, problems, findings, anchorRows, setParam, setPreset, rename, setOffset, setAnchorWall, fmt };
}
