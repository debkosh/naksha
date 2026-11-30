<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from '../lib/store';
import { catalogue } from '../lib/defs';

/* The add menu and the list of items; the selected item is edited in ItemSheet. */
defineProps<{ selObj: string | null }>();
const emit = defineEmits<{ obj: [id: string | null]; place: [def: string, preset?: string] }>();
const st = useStore();
const items = computed(() => st.solved?.v.objects ?? []);
const groups = computed(() => ['fixture', 'furniture'].map((c) => ({ c, items: catalogue.filter((x) => x.category === c) })));
function pick(e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  (e.target as HTMLSelectElement).value = '';
  if (!v) return;
  const [d, preset] = v.split('|');
  emit('place', d!, preset || undefined);
}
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
  </div>
</template>

<style scoped>
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
.list { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-wrap: wrap; gap: 6px; }
.list li { border: 1px solid var(--line); border-radius: 999px; padding: 4px 10px; font-size: 13px; cursor: pointer; background: var(--paper); }
.list li.on { border-color: var(--blue); color: var(--blue); } .list li.bad { border-color: var(--red); }
select { min-height: 34px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); color: var(--ink); padding: 0 6px; max-width: 100%; }
</style>
