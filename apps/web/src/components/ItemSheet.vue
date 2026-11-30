<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import { formatLength, replaceObject, setPath, type ParamDef } from '@debkosh/naksha-core';
import { catalogue, registry } from '../lib/defs';
import { useItemEdit } from '../lib/itemEdit';
import LenInput from './LenInput.vue';
import ItemPicker from './ItemPicker.vue';

/* Phone: the selected item's settings in a fixed bottom sheet. Nothing here scrolls the page:
   tabs pick a group, chips pick one setting, one stepper row changes it. */
const props = defineProps<{ selObj: string | null; canRotate: boolean; docked?: boolean }>();
const emit = defineEmits<{ act: [what: 'rotate' | 'up' | 'down' | 'remove' | 'duplicate']; obj: [id: string | null] }>();
const { st, sel, def, params, problems, findings, anchorRows, setParam, setPreset, rename, setOffset, setAnchorWall, fmt } = useItemEdit(toRef(props, 'selObj'));
const u = computed(() => st.unit);

const LIGHT = new Set(['watts', 'wattsPerM', 'on', 'effect', 'color2', 'speed']);
const sizeP = computed(() => params.value.filter(([k, p]) => (p.type === 'length' || p.type === 'int' || p.type === 'number' || p.type === 'angle') && !LIGHT.has(k) && !(k === 'length' && sel.value?.path)));
const line = computed(() => (st.home?.objects.find((o) => o.id === props.selObj)?.path) ?? null);
function setClosed(c: boolean) { const o = sel.value, l = line.value; if (o && l) st.edit((p) => setPath(p, o.id, registry, l.pts, c)); }
/* a light's on/off is a switch in the head, one tap from any tab; other yes/no settings are switches in their rows */
const hasOn = computed(() => params.value.some(([k, p]) => k === 'on' && p.type === 'bool'));
const isOn = computed(() => sel.value?.params.on !== false);
/* the light itself first (its colour, how bright), then the colours of the body */
const lightRank = (k: string) => (k === 'lightColor' ? 0 : LIGHT.has(k) ? 1 : 2);
const colourP = computed(() => params.value.filter(([k, p]) => (p.type === 'color' || LIGHT.has(k)) && p.type !== 'bool').sort((a, b) => lightRank(a[0]) - lightRank(b[0])));
const UNIT_OF: Record<string, string> = { watts: ' W', wattsPerM: ' W/m' };
const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1).replace(/-/g, ' ');
const moreP = computed(() => params.value.filter(([k, p]) => (p.type === 'enum' || p.type === 'bool') && !LIGHT.has(k)));
const isLight = computed(() => params.value.some(([k]) => LIGHT.has(k)));
const bad = computed(() => problems.value.length > 0 || findings.value.some((f) => !f.ok));

type Tab = 'size' | 'place' | 'colour' | 'more';
const tabs = computed(() => {
  const size = sizeP.value.length || Object.keys(def.value?.presets ?? {}).length ? ['size', 'Size'] : null;
  const place = anchorRows.value.length && !line.value ? ['place', 'Place'] : null;
  const colour = colourP.value.length ? ['colour', isLight.value ? 'Light' : 'Colour'] : null;
  // a light is mostly dimmed and tinted, furniture mostly resized: that tab comes first
  return (isLight.value ? [colour, size, place, ['more', 'More']] : [size, place, colour, ['more', 'More']]).filter(Boolean) as [Tab, string][];
});
const tab = ref<Tab>('size');
const pick = ref<string>('');
watch(() => props.selObj, () => { tab.value = tabs.value[0]?.[0] ?? 'more'; pick.value = ''; }, { immediate: true });
watch(tabs, (t) => { if (!t.some(([k]) => k === tab.value)) tab.value = t[0]?.[0] ?? 'more'; });

/* chips of the open tab; the picked one (or the first) gets the stepper row */
type Chip = { key: string; label: string; value: string; swatch?: string };
const chips = computed<Chip[]>(() => {
  const o = sel.value;
  if (!o) return [];
  if (tab.value === 'size') return sizeP.value.map(([k, p]) => ({ key: k, label: p.label ?? k, value: show(p, o.params[k] ?? p.default) }));
  if (tab.value === 'place') return anchorRows.value.map((r) => ({ key: 'a' + r.i, label: `from wall ${r.wallName}`, value: r.m != null ? fmt(r.m) : '≈' + fmt(r.a.estMm) }));
  if (tab.value === 'colour') return colourP.value.map(([k, p]) => ({ key: k, label: p.label ?? k, value: p.type === 'color' ? '' : p.type === 'enum' ? cap(String(o.params[k] ?? p.default)) : String(o.params[k] ?? p.default) + (UNIT_OF[k] ?? ''), swatch: p.type === 'color' ? String(o.params[k] || p.default || '') : undefined }));
  return [];
});
const active = computed(() => chips.value.find((c) => c.key === pick.value) ?? chips.value[0] ?? null);
const activeParam = computed<[string, ParamDef] | null>(() => { const k = active.value?.key; return (k && params.value.find(([x]) => x === k)) || null; });
const activeAnchor = computed(() => { const k = active.value?.key; return k?.startsWith('a') && tab.value === 'place' ? anchorRows.value[Number(k.slice(1))] ?? null : null; });

function show(p: ParamDef, v: unknown) { return p.type === 'length' ? fmt(Number(v)) : String(v); }
const lenStep = computed(() => (u.value === 'in' || u.value === 'ftin' ? 25 : 10));
function clamp(p: ParamDef, v: number) { return Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, v)); }
function step(dir: 1 | -1) {
  const o = sel.value;
  if (!o) return;
  const ap = activeParam.value, an = activeAnchor.value;
  if (ap) {
    const [k, p] = ap, cur = Number(o.params[k] ?? p.default);
    const d = p.type === 'length' ? lenStep.value : p.step ?? 1;
    const v = clamp(p, Math.round((cur + dir * d) * 1000) / 1000);
    if (v !== cur) setParam(k, p.type === 'length' || p.type === 'int' ? Math.round(v) : v);
  } else if (an) setOffset(an.i, Math.max(0, (an.m ?? an.a.estMm) + dir * lenStep.value));
}

const SWATCH = ['#f4f1ea', '#d9cbb0', '#a8835a', '#6b4429', '#3b2a20', '#2f6f73', '#3f5a7a', '#8a8f96', '#1c2026', '#b3311b'];
const LIGHTS = [{ n: 'Warm', c: '#ffd49a' }, { n: 'Natural', c: '#fff1dc' }, { n: 'Cool', c: '#e3eeff' }];

/* change the item into another kind of the same sort, in the same spot */
const kinds = computed(() => {
  const o = sel.value;
  if (!o) return [];
  const cur = o.def.split('@')[0]!, d = registry.has(cur) ? registry.get(cur) : null;
  const wall = (id: string) => registry.get(id).mount?.surface === 'wall' || registry.get(id).tags.includes('strip');
  return catalogue.filter((c) => c.category === (d?.category ?? o.snapshot.tags[0]) && c.id !== cur && wall(c.id) === (d ? wall(cur) : false));
});
const changing = ref(false);
function change(d: string, preset?: string) {
  const o = sel.value;
  changing.value = false;
  if (!o) return;
  st.edit((p) => { replaceObject(p, o.id, registry, d, { preset }); });
  tab.value = tabs.value[0]?.[0] ?? 'more'; pick.value = '';
}


/* The tap that selected an item ends after the sheet appears under the finger: swallow clicks
   for a moment so it doesn't press whatever control landed there. */
let openedAt = 0;
watch(() => props.selObj, () => { openedAt = Date.now(); }, { immediate: true });
function guard(e: Event) { if (Date.now() - openedAt < 450) { e.preventDefault(); e.stopPropagation(); } }
/* the view above takes whatever height the sheet leaves */
const el = ref<HTMLElement>();
let ro: ResizeObserver | undefined;
const setH = (h: number) => document.documentElement.style.setProperty('--sheet-h', `${Math.ceil(h)}px`);
watch(el, (x) => { ro?.disconnect(); if (x && !props.docked) { ro = new ResizeObserver(() => setH(x.offsetHeight)); ro.observe(x); } });
onBeforeUnmount(() => ro?.disconnect());

/* keep the sheet above the on-screen keyboard while typing a size */
const lift = ref(0);
const vv = typeof window !== 'undefined' ? window.visualViewport : null;
const onVV = () => { if (vv) lift.value = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)); };
onMounted(() => { if (props.docked) return; vv?.addEventListener('resize', onVV); vv?.addEventListener('scroll', onVV); });
onBeforeUnmount(() => { vv?.removeEventListener('resize', onVV); vv?.removeEventListener('scroll', onVV); });
</script>

<template>
  <section v-if="sel" ref="el" class="sheet" @click.capture="guard" :class="{ docked }" :style="docked ? undefined : { bottom: lift + 'px' }" :aria-label="`${sel.name} settings`">
    <div class="head">
      <div class="title"><b>{{ sel.name }}</b><small>{{ def?.name ?? sel.def }}</small></div>
      <button v-if="hasOn" class="power" role="switch" :aria-checked="isOn" :aria-label="`${sel.name} on`" @click="setParam('on', !isOn)"><i class="switch" :class="{ on: isOn }"></i>{{ isOn ? 'On' : 'Off' }}</button>
      <button class="done" @click="emit('obj', null)">Done</button>
    </div>
    <div class="quick">
      <button :disabled="!canRotate" @click="emit('act', 'rotate')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 11-3-6.2" /><path d="M20 4v5h-5" /></svg>Rotate</button>
      <button @click="emit('act', 'duplicate')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></svg>Copy</button>
      <button @click="emit('act', 'up')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5" /><path d="M6 11l6-6 6 6" /></svg>Up</button>
      <button @click="emit('act', 'down')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14" /><path d="M18 13l-6 6-6-6" /></svg>Down</button>
      <button v-if="kinds.length" @click="changing = true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3" /><path d="M20 16H7l3 3" /></svg>Change</button>
      <button class="warn" @click="emit('act', 'remove')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></svg>Remove</button>
    </div>
    <div class="tabs" role="tablist">
      <button v-for="[k, l] in tabs" :key="k" role="tab" :aria-selected="tab === k" @click="tab = k; pick = ''">{{ l }}<i v-if="k === 'more' && bad" class="dot"></i></button>
    </div>

    <div class="body">
      <template v-if="tab !== 'more'">
        <div v-if="tab === 'size' && line" class="preset">
          <span>Shape</span>
          <div class="seg"><button :aria-pressed="!line.closed" @click="setClosed(false)">Line</button><button :aria-pressed="!!line.closed" :disabled="line.pts.length < 3" @click="setClosed(true)">Loop</button></div>
          <b class="len">{{ fmt(Number(sel.params.length ?? 0)) }}</b>
        </div>
        <p v-if="tab === 'size' && line" class="note">On the plan: drag a point, tap + to add one, tap a point to remove it.</p>
        <div v-if="tab === 'size' && def && Object.keys(def.presets).length" class="preset">
          <span>Preset</span>
          <select :value="sel.preset ?? ''" aria-label="Preset" @change="setPreset(($event.target as HTMLSelectElement).value)">
            <option value="">custom</option>
            <option v-for="(p, k) in def.presets" :key="k" :value="k">{{ p.label ?? k }}</option>
          </select>
        </div>
        <div class="chips">
          <button v-for="c in chips" :key="c.key" :aria-pressed="c.key === active?.key" @click="pick = c.key">
            <span class="l">{{ c.label }}</span>
            <span v-if="c.swatch !== undefined" class="sw" :style="{ background: c.swatch || 'transparent' }">{{ c.swatch ? '' : 'usual' }}</span>
            <b v-else>{{ c.value }}</b>
          </button>
        </div>

        <!-- one control for the picked chip -->
        <div v-if="activeAnchor" class="ctl">
          <select :value="activeAnchor.a.wall" aria-label="Measured from wall" @change="setAnchorWall(activeAnchor.i, ($event.target as HTMLSelectElement).value)">
            <option v-for="c in activeAnchor.choices" :key="c.w.id" :value="c.w.id">wall {{ c.name }}</option>
          </select>
        </div>
        <div v-if="activeAnchor || (activeParam && activeParam[1].type !== 'color' && activeParam[1].type !== 'enum')" class="ctl">
          <button class="st" aria-label="Less" @click="step(-1)">−</button>
          <LenInput v-if="activeAnchor" :value="activeAnchor.m" :unit="u" :placeholder="'≈' + formatLength(activeAnchor.a.estMm, u)" label="Distance from the wall" @commit="(mm) => setOffset(activeAnchor!.i, mm)" />
          <LenInput v-else-if="activeParam![1].type === 'length'" :value="Number(sel.params[activeParam![0]] ?? activeParam![1].default)" :unit="u" :label="activeParam![1].label ?? activeParam![0]" @commit="(mm) => mm != null && setParam(activeParam![0], mm)" />
          <input v-else class="num" type="number" inputmode="decimal" :min="activeParam![1].min" :max="activeParam![1].max" :step="activeParam![1].step ?? 1" :value="sel.params[activeParam![0]] ?? activeParam![1].default" :aria-label="activeParam![1].label ?? activeParam![0]" @change="setParam(activeParam![0], Number(($event.target as HTMLInputElement).value))" />
          <button class="st" aria-label="More" @click="step(1)">+</button>
        </div>
        <p v-if="activeAnchor" class="note">Square to the wall, to the {{ activeAnchor.a.ref === 'edge' ? 'nearest edge (0 = against it)' : 'centre' }}.</p>
        <div v-if="activeParam && activeParam[1].type === 'enum'" class="ctl opts">
          <button v-for="op in activeParam[1].options" :key="op" class="tog" :aria-pressed="String(sel.params[activeParam[0]] ?? activeParam[1].default) === op" @click="setParam(activeParam![0], op)">{{ cap(op) }}</button>
        </div>
        <div v-if="activeParam && activeParam[1].type === 'color'" class="ctl sws" :class="{ lights: activeParam[0] === 'lightColor' }">
          <template v-if="activeParam[0] === 'lightColor'">
            <button v-for="l in LIGHTS" :key="l.c" class="lt" :style="{ background: l.c }" :aria-pressed="sel.params.lightColor === l.c" @click="setParam('lightColor', l.c)">{{ l.n }}</button>
          </template>
          <template v-else>
            <button v-for="c in SWATCH" :key="c" class="swb" :style="{ background: c }" :aria-label="c" :aria-pressed="sel.params[activeParam[0]] === c" @click="setParam(activeParam![0], c)"></button>
          </template>
          <input type="color" class="swb" aria-label="Any colour" :value="String(sel.params[activeParam[0]] || activeParam[1].default || '#a8835a')" @change="setParam(activeParam![0], ($event.target as HTMLInputElement).value)" />
          <button v-if="activeParam[1].default === '' && sel.params[activeParam[0]]" class="link" @click="setParam(activeParam![0], '')">usual</button>
        </div>
      </template>

      <template v-else>
        <div class="preset"><span>Name</span><input class="name" :value="sel.name" aria-label="Name" @change="rename(($event.target as HTMLInputElement).value)" /></div>
        <div v-for="[k, p] in moreP" :key="k" class="preset">
          <span>{{ p.label ?? k }}</span>
          <div v-if="p.type === 'enum' && (p.options?.length ?? 0) <= 4" class="seg wide" role="group" :aria-label="p.label ?? k">
            <button v-for="o in p.options" :key="o" :aria-pressed="String(sel.params[k] ?? p.default) === o" @click="setParam(k, o)">{{ cap(o) }}</button>
          </div>
          <select v-else-if="p.type === 'enum'" :value="String(sel.params[k] ?? p.default)" :aria-label="p.label ?? k" @change="setParam(k, ($event.target as HTMLSelectElement).value)">
            <option v-for="o in p.options" :key="o" :value="o">{{ cap(o) }}</option>
          </select>
          <button v-else class="swrow" role="switch" :aria-checked="!!sel.params[k]" :aria-label="p.label ?? k" @click="setParam(k, !sel.params[k])"><i class="switch" :class="{ on: !!sel.params[k] }"></i></button>
        </div>
        <ul class="iss">
          <li v-for="(x, k) in problems" :key="'p' + k">{{ x.message }}</li>
          <li v-for="f in findings" :key="f.rule + f.subject + f.other" :class="{ ok: f.ok }">{{ f.ok ? '✓' : '✗' }} {{ f.message.replace(/-?\d+ mm/g, (m) => fmt(parseInt(m))) }}</li>
        </ul>
      </template>
    </div>
    <ItemPicker v-if="changing" :title="`Change ${sel.name} into`" :ids="kinds.map((k) => k.id)" @pick="change" @close="changing = false" />
  </section>
</template>

<style scoped>
.sheet { position: fixed; left: 0; right: 0; z-index: 15; max-height: 62dvh; background: var(--paper); border-radius: 18px 18px 0 0; box-shadow: 0 -6px 24px rgba(0,0,0,.16); padding: 10px 12px calc(10px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 7px; }
.head { display: flex; align-items: center; gap: 8px; }
.title { flex: 1; display: flex; flex-direction: column; }
.title b { font: 600 19px/1.1 "Barlow Condensed", Inter, sans-serif; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.title small { font-size: 12px; color: var(--mut); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.done { min-height: 36px; padding: 0 16px; border: 0; border-radius: 10px; background: var(--ink); color: var(--paper); font-weight: 600; cursor: pointer; }
.quick { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; }
.quick button { position: relative; height: 44px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; font-size: 10.5px; font-weight: 500; cursor: pointer; }
.quick button:disabled { opacity: .4; }
.quick svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; }
.quick .warn { color: var(--red); }
.sheet.docked { position: static; height: auto; border: 1px solid var(--blue); border-radius: 12px; box-shadow: none; padding: 10px 12px; }
.sheet.docked .body { overflow: visible; }
.tabs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); background: var(--grid); border-radius: 10px; padding: 3px; gap: 3px; }
.tabs button { height: 32px; border: 0; border-radius: 8px; background: transparent; color: var(--mut); font-weight: 500; font-size: 13px; cursor: pointer; position: relative; }
.tabs button[aria-selected=true] { background: var(--paper); color: var(--ink); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.1); }
.dot { position: absolute; top: 6px; right: 10px; width: 7px; height: 7px; border-radius: 50%; background: var(--red); }
.body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 6px; }
.preset { display: flex; align-items: center; gap: 10px; }
.preset span { font-size: 12px; color: var(--mut); min-width: 4.5em; }
.preset select, .preset .name { flex: 1; min-height: 34px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); padding: 0 8px; }
.chips { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.chips button { min-height: 44px; border: 1px solid var(--line); border-radius: 11px; background: var(--paper); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 3px 4px; cursor: pointer; }
.chips button[aria-pressed=true] { border: 2px solid var(--blue); background: var(--soft); }
.chips .l { font-size: 10.5px; color: var(--mut); line-height: 1.2; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chips b { font: 600 16px/1.1 "Barlow Condensed", Inter, sans-serif; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sw { width: 28px; height: 16px; border-radius: 5px; border: 1px solid var(--line); margin-top: 3px; font-size: 9px; color: var(--mut); }
.ctl { display: flex; align-items: center; gap: 8px; justify-content: center; }
.ctl select { flex: 1; min-height: 40px; }
.st { width: 56px; height: 44px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper); font-size: 22px; font-weight: 600; cursor: pointer; touch-action: manipulation; }
.ctl :deep(input.len), .num { width: 8em; min-height: 44px; font-size: 20px; }
.num { border: 1px solid var(--line); border-radius: 8px; padding: 0 8px; background: var(--bg); text-align: right; font: 600 20px "Barlow Condensed", Inter, sans-serif; }
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
.seg button { min-height: 34px; padding: 0 14px; border: 0; background: var(--paper); font-weight: 600; cursor: pointer; }
.seg button[aria-pressed=true] { background: var(--ink); color: var(--paper); }
.seg button:disabled { opacity: .4; }
.len { margin-left: auto; font: 600 16px "Barlow Condensed", Inter, sans-serif; }
.power { min-height: 40px; padding: 0 10px 0 6px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); display: inline-flex; align-items: center; gap: 7px; font-weight: 600; min-width: 86px; cursor: pointer; touch-action: manipulation; }
.swrow { margin-left: auto; min-height: 40px; min-width: 56px; border: 0; background: none; display: inline-flex; align-items: center; justify-content: flex-end; cursor: pointer; }
.seg.wide { flex: 1; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); } .seg.wide button { padding: 0 4px; min-height: 38px; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tog { min-height: 40px; min-width: 72px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); font-weight: 600; cursor: pointer; }
.tog[aria-pressed=true] { background: var(--ink); color: var(--paper); }
.sws { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; } .sws .swb { width: auto; height: 36px; } .sws .lt { grid-column: span 2; min-height: 40px; padding: 0 4px; } .sws input.swb { width: 100%; }
.sws.lights, .sheet.docked .sws.lights { display: flex; flex-wrap: nowrap; } .sws.lights .lt { flex: 1; } .sws.lights input.swb { flex: 0 0 44px; height: 40px; }
.sheet.docked .sws { grid-template-columns: repeat(12, minmax(0, 1fr)); } .sheet.docked .sws .swb { height: 32px; }
.opts { flex-wrap: wrap; gap: 6px; } .opts .tog { min-width: 0; padding: 0 12px; min-height: 36px; }
.swb { width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line); padding: 0; cursor: pointer; }
.swb[aria-pressed=true], .lt[aria-pressed=true] { outline: 2px solid var(--blue); outline-offset: 2px; }
input.swb { padding: 2px; background: var(--bg); }
.lt { min-height: 36px; padding: 0 12px; border: 1px solid var(--line); border-radius: 9px; color: #1c2026; font-weight: 600; cursor: pointer; }
.link { border: 0; background: none; color: var(--blue); cursor: pointer; font-size: 12px; }
.note { font-size: 12px; color: var(--mut); margin: 0; text-align: center; }
.iss { list-style: none; padding: 0; margin: 0; font-size: 13px; } .iss li { color: var(--red); } .iss li.ok { color: var(--mut); }
/* a phone on its side: the sheet stands at the right, the view keeps the left */
@media (max-width: 999px) and (orientation: landscape) and (max-height: 520px) {
  .sheet:not(.docked) { left: 50%; top: 0; max-height: none; border-radius: 18px 0 0 18px; padding-right: calc(12px + env(safe-area-inset-right)); }
}
</style>
