<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import ItemPicker from './ItemPicker.vue';
import { useStore } from '../lib/store';
import { catalogue, registry } from '../lib/defs';

/* The add menu and the list of items; the selected item is edited in ItemSheet. */
defineProps<{ selObj: string | null }>();
const emit = defineEmits<{ obj: [id: string | null]; place: [def: string, preset?: string] }>();
const st = useStore();
const items = computed(() => st.solved?.v.objects ?? []);
const all = catalogue.map((c) => c.id);

/* each placed item as a small picture of itself, drawn a few at a time */
const pics = reactive<Record<string, string>>({});
let draw: ((def: string, params: Record<string, unknown>) => string) | null = null;
const keyOf = (o: { id: string; def: string; params: Record<string, unknown> }) => o.id + JSON.stringify(o.params);
function fill() {
  if (!draw) return;
  const todo = items.value.filter((o) => !pics[keyOf(o)] && registry.has(o.def.split('@')[0]!));
  let i = 0;
  const step = () => {
    const t0 = performance.now();
    while (i < todo.length && performance.now() - t0 < 25) { const o = todo[i++]!; try { pics[keyOf(o)] = draw!(o.def.split('@')[0]!, o.params); } catch { pics[keyOf(o)] = ''; } }
    if (i < todo.length) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
onMounted(async () => { draw = (await import('../lib/thumbs')).thumbOf as typeof draw; fill(); });
watch(items, fill);
const picking = ref(false);
function pick(d: string, preset?: string) { picking.value = false; emit('place', d, preset); }
</script>

<template>
  <div>
    <div class="row">
      <button class="btn pri" @click="picking = true">+ Add item</button>
    </div>
    <ul class="tiles">
      <li v-for="o in items" :key="o.id">
        <button :class="{ on: o.id === selObj, bad: st.findings.some((f) => !f.ok && (f.subject === o.id || f.other === o.id)) }" :title="o.name" @click="emit('obj', o.id)">
          <img v-if="pics[keyOf(o)]" :src="pics[keyOf(o)]" alt="" />
          <i v-else></i>
          <span>{{ o.name }}</span>
        </button>
      </li>
    </ul>
    <ItemPicker v-if="picking" title="Add an item" :ids="all" @pick="pick" @close="picking = false" />
  </div>
</template>

<style scoped>
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
.tiles { list-style: none; padding: 2px; margin: 8px 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(70px, 1fr)); gap: 6px; max-height: 236px; overflow-y: auto; overscroll-behavior: contain; }
.tiles button { width: 100%; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); padding: 3px 3px 4px; display: flex; flex-direction: column; align-items: center; gap: 1px; cursor: pointer; }
.tiles button.on { border: 2px solid var(--blue); padding: 2px 2px 3px; background: var(--soft); }
.tiles button.bad { border-color: var(--red); }
.tiles img, .tiles i { width: 100%; aspect-ratio: 1; object-fit: contain; display: block; border-radius: 7px; background: var(--bg); }
@media (min-width: 1000px) { .tiles { max-height: 46vh; } }
.tiles span { font-size: 10.5px; line-height: 1.2; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); }
select { min-height: 34px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); color: var(--ink); padding: 0 6px; max-width: 100%; }
</style>
