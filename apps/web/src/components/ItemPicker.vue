<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { catalogue } from '../lib/defs';

/* A compact picker of items with pictures: kinds first, then that kind's versions. */
const props = defineProps<{ title: string; ids: string[] }>();
const emit = defineEmits<{ pick: [def: string, preset?: string]; close: [] }>();

const kinds = computed(() => catalogue.filter((c) => props.ids.includes(c.id)));
const cats = computed(() => [...new Set(kinds.value.map((k) => k.category))]);
const CAT: Record<string, string> = { fixture: 'Lights & fans', furniture: 'Furniture', bathroom: 'Bathroom' };
const cat = ref(cats.value[0] ?? 'fixture');
const open = ref<string | null>(null);
const shown = computed(() => kinds.value.filter((k) => k.category === cat.value));
const kind = computed(() => kinds.value.find((k) => k.id === open.value) ?? null);

const pics = reactive<Record<string, string>>({});
const key = (d: string, p?: string) => `${d}|${p ?? ''}`;
let draw: ((d: string, p?: string) => string) | null = null;
const queue: [string, string?][] = [];
function want(d: string, p?: string) { if (!pics[key(d, p)]) queue.push([d, p]); pump(); }
let busy = false;
function pump() {
  if (busy || !draw) return;
  busy = true;
  requestAnimationFrame(() => {
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < 30) {
      const [d, p] = queue.shift()!;
      if (!pics[key(d, p)]) { try { pics[key(d, p)] = draw!(d, p); } catch { pics[key(d, p)] = ''; } }
    }
    busy = false;
    if (queue.length) pump();
  });
}
onMounted(async () => {
  draw = (await import('../lib/thumbs')).thumb;
  // the kinds on show first, then everything else, so switching tabs or opening a kind is instant
  for (const k of shown.value) want(k.id, k.presets[0]?.key);
  for (const k of kinds.value) { want(k.id, k.presets[0]?.key); for (const p of k.presets) want(k.id, p.key); want(k.id); }
});
function choose(id: string) {
  const k = kinds.value.find((x) => x.id === id);
  if (k && k.presets.length) open.value = id;
  else emit('pick', id);
}
</script>

<template>
  <div class="ov" @click.self="emit('close')">
    <div class="pk" role="dialog" :aria-label="title">
      <div class="hd">
        <button v-if="kind" class="back" aria-label="Back" @click="open = null">‹</button>
        <b>{{ kind ? kind.name : title }}</b>
        <button class="x" aria-label="Close" @click="emit('close')">×</button>
      </div>
      <div v-if="!kind && cats.length > 1" class="tabs" role="tablist">
        <button v-for="c in cats" :key="c" role="tab" :aria-selected="cat === c" @click="cat = c">{{ CAT[c] ?? c }}</button>
      </div>
      <div class="grid">
        <template v-if="!kind">
          <button v-for="k in shown" :key="k.id" class="tile" :title="k.name" @click="choose(k.id)">
            <img v-if="pics[key(k.id, k.presets[0]?.key)]" :src="pics[key(k.id, k.presets[0]?.key)]" alt="" />
            <i v-else></i>
            <span>{{ k.name }}</span>
            <small v-if="k.presets.length">{{ k.presets.length + 1 }}</small>
          </button>
        </template>
        <template v-else>
          <button v-for="p in kind.presets" :key="p.key" class="tile" :title="p.label" @click="emit('pick', kind!.id, p.key)">
            <img v-if="pics[key(kind.id, p.key)]" :src="pics[key(kind.id, p.key)]" alt="" />
            <i v-else></i>
            <span>{{ p.label.replace(kind.name + ', ', '').replace(kind.name + ' ', '') }}</span>
          </button>
          <button class="tile" title="Standard" @click="emit('pick', kind!.id)">
            <img v-if="pics[key(kind.id)]" :src="pics[key(kind.id)]" alt="" />
            <i v-else></i>
            <span>Standard</span>
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ov { position: fixed; inset: 0; z-index: 40; background: rgba(10, 12, 16, .45); display: flex; align-items: flex-end; justify-content: center; }
.pk { width: 100%; max-width: 560px; max-height: 80dvh; background: var(--paper); border-radius: 18px 18px 0 0; padding: 10px 12px calc(12px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 8px; box-shadow: 0 -8px 30px rgba(0,0,0,.2); }
@media (min-width: 700px) { .ov { align-items: center; } .pk { border-radius: 16px; } }
.hd { display: flex; align-items: center; gap: 6px; }
.hd b { flex: 1; font: 600 19px/1.1 "Barlow Condensed", Inter, sans-serif; }
.back, .x { width: 36px; height: 36px; border: 0; border-radius: 9px; background: var(--grid); font-size: 22px; line-height: 1; cursor: pointer; }
.tabs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); background: var(--grid); border-radius: 10px; padding: 3px; gap: 3px; }
.tabs button { height: 32px; border: 0; border-radius: 8px; background: transparent; color: var(--mut); font-weight: 500; font-size: 13px; cursor: pointer; }
.tabs button[aria-selected=true] { background: var(--paper); color: var(--ink); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.1); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; overflow-y: auto; overscroll-behavior: contain; }
.tile { position: relative; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); padding: 4px 4px 5px; display: flex; flex-direction: column; align-items: center; gap: 2px; cursor: pointer; }
.tile:hover { border-color: var(--blue); }
.tile img, .tile i { width: 100%; aspect-ratio: 1; object-fit: contain; display: block; border-radius: 8px; }
.tile i { background: var(--grid); }
.tile span { font-size: 11px; line-height: 1.2; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tile small { position: absolute; top: 5px; right: 5px; font-size: 10px; background: var(--paper); color: var(--mut); border-radius: 6px; padding: 0 5px; }
</style>
