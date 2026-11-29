<script setup lang="ts">
import { ref } from 'vue';
import { lSides, rectSides, type Side } from '@debkosh/naksha-core';
import { useStore } from '../lib/store';
import LenInput from './LenInput.vue';

/* A new room: a rectangle or an L from measurements, or a freehand outline to measure after. */
const emit = defineEmits<{ close: []; create: [name: string, sides: Side[] | 'draw', measured: boolean] }>();
const st = useStore();
const name = ref(`Room ${(st.rooms.length ?? 0) + 1}`);
const shape = ref<'rect' | 'l' | 'draw'>('rect');
const w = ref<number | null>(4000), d = ref<number | null>(3000), cw = ref<number | null>(1500), cd = ref<number | null>(1200);

function make() {
  if (shape.value === 'draw') { emit('create', name.value, 'draw', false); return; }
  if (!w.value || !d.value) return;
  const sides = shape.value === 'rect' ? rectSides(w.value, d.value) : lSides(w.value, d.value, Math.min(cw.value ?? 1000, w.value - 100), Math.min(cd.value ?? 1000, d.value - 100));
  emit('create', name.value, sides, true);
}
</script>

<template>
  <div class="ov" role="dialog" aria-modal="true" aria-label="New room" @click.self="emit('close')">
    <div class="card">
      <div class="hd"><b>New room</b><button class="btn" @click="emit('close')">Close</button></div>
      <input v-model="name" class="in" aria-label="Room name" />
      <div class="seg">
        <button class="btn" :aria-pressed="shape === 'rect'" @click="shape = 'rect'">Rectangle</button>
        <button class="btn" :aria-pressed="shape === 'l'" @click="shape = 'l'">L shape</button>
        <button class="btn" :aria-pressed="shape === 'draw'" @click="shape = 'draw'">Draw it</button>
      </div>
      <template v-if="shape !== 'draw'">
        <div class="row"><span class="from">width</span><LenInput :value="w" :unit="st.unit" label="Width" @commit="(v) => (w = v)" /><span class="from">depth</span><LenInput :value="d" :unit="st.unit" label="Depth" @commit="(v) => (d = v)" /></div>
        <div v-if="shape === 'l'" class="row"><span class="from">cut-out</span><LenInput :value="cw" :unit="st.unit" label="Cut-out width" @commit="(v) => (cw = v)" /><span class="from">×</span><LenInput :value="cd" :unit="st.unit" label="Cut-out depth" @commit="(v) => (cd = v)" /></div>
        <p class="note">These go in as measured readings. Change any wall later; the solver checks they add up.</p>
      </template>
      <p v-else class="note">Draw the outline on the plan in one stroke. Corner A is where you start. Then type the lengths you measured.</p>
      <div class="row"><button class="btn pri" @click="make">Create</button></div>
    </div>
  </div>
</template>

<style scoped>
.ov { position: fixed; inset: 0; background: rgba(10, 12, 16, .7); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 20; }
.card { background: var(--paper); border-radius: 14px; padding: 16px; max-width: 460px; width: 100%; }
.hd { display: flex; justify-content: space-between; align-items: center; }
.in { width: 100%; min-height: 40px; border: 1px solid var(--line); border-radius: 9px; padding: 0 10px; background: var(--bg); color: var(--ink); font: inherit; margin: 8px 0; }
.seg, .row { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; align-items: center; }
.from { font-size: 12px; color: var(--mut); }
.note { font-size: 12px; color: var(--mut); }
</style>
