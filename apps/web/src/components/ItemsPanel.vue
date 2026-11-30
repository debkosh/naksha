<script setup lang="ts">
import { computed, ref } from 'vue';
import ItemPicker from './ItemPicker.vue';
import { useStore } from '../lib/store';
import { catalogue } from '../lib/defs';

/* The add menu and the list of items; the selected item is edited in ItemSheet. */
defineProps<{ selObj: string | null }>();
const emit = defineEmits<{ obj: [id: string | null]; place: [def: string, preset?: string] }>();
const st = useStore();
const items = computed(() => st.solved?.v.objects ?? []);
const all = catalogue.map((c) => c.id);
const picking = ref(false);
function pick(d: string, preset?: string) { picking.value = false; emit('place', d, preset); }
</script>

<template>
  <div>
    <div class="row">
      <button class="btn pri" @click="picking = true">+ Add item</button>
    </div>
    <ul class="list">
      <li v-for="o in items" :key="o.id" :class="{ on: o.id === selObj, bad: st.findings.some((f) => !f.ok && (f.subject === o.id || f.other === o.id)) }" @click="emit('obj', o.id)">{{ o.name }}</li>
    </ul>
    <ItemPicker v-if="picking" title="Add an item" :ids="all" @pick="pick" @close="picking = false" />
  </div>
</template>

<style scoped>
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
.list { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-wrap: wrap; gap: 6px; }
.list li { border: 1px solid var(--line); border-radius: 999px; padding: 4px 10px; font-size: 13px; cursor: pointer; background: var(--paper); }
.list li.on { border-color: var(--blue); color: var(--blue); } .list li.bad { border-color: var(--red); }
select { min-height: 34px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); color: var(--ink); padding: 0 6px; max-width: 100%; }
</style>
