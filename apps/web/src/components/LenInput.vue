<script setup lang="ts">
import { ref, watch } from 'vue';
import { formatLength, parseLength, type Unit } from '@debkosh/naksha-core';

/* A length field in the home's unit. Commits on Enter or blur; Enter jumps to the next field. */
const props = defineProps<{ value: number | null | undefined; unit: Unit; placeholder?: string; label: string; tone?: string }>();
const emit = defineEmits<{ commit: [mm: number | null] }>();
const text = ref('');
const bad = ref(false);
/** The last value sent up, until the parent's value catches up: Enter then blur must not commit twice. */
let sent: number | null | undefined = undefined;
const show = () => (text.value = props.value == null ? '' : formatLength(props.value, props.unit));
watch(() => [props.value, props.unit], () => { sent = undefined; show(); }, { immediate: true });
const send = (mm: number | null) => { if (sent !== undefined && sent === mm) return; sent = mm; emit('commit', mm); };

function commit() {
  const t = text.value.trim();
  if (!t) { bad.value = false; if (props.value != null) send(null); return; }
  const mm = parseLength(t.replace('−', '-'), props.unit);
  if (mm === null) { bad.value = true; return; }
  bad.value = false;
  if (mm !== props.value) send(mm);
  else show();
}
function enter(e: KeyboardEvent) {
  commit();
  const all = [...document.querySelectorAll<HTMLInputElement>('input.len')];
  const i = all.indexOf(e.target as HTMLInputElement);
  all[i + 1]?.focus();
}
</script>

<template>
  <label class="len-wrap">
    <input class="len" :class="[tone, { bad }]" v-model="text" :inputmode="unit === 'ftin' ? 'text' : 'decimal'" autocomplete="off" :placeholder="placeholder ?? '?'" :aria-label="label" @blur="commit" @keydown.enter.prevent="enter" />
    <span>{{ unit === 'ftin' ? '' : unit }}</span>
  </label>
</template>

<style scoped>
.len-wrap { display: inline-flex; align-items: center; gap: 4px; }
input { width: 6.6em; min-height: 36px; border: 1px solid var(--line); border-radius: 8px; padding: 0 8px; background: var(--bg); color: var(--ink); text-align: right; font: 600 16px "Barlow Condensed", Inter, sans-serif; }
input::placeholder { color: var(--mut); font-weight: 500; }
input.calculated::placeholder { color: var(--blue); }
input.bad { border-color: var(--red); }
span { color: var(--mut); font-size: 12px; min-width: 1.4em; }
</style>
