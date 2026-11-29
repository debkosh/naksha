<script setup lang="ts">
import { computed, ref } from 'vue';
import { importRoomSketch, reid, type Project, type RSFile } from '@debkosh/naksha-core';
import { useStore } from '../lib/store';
import { registry } from '../lib/defs';

const emit = defineEmits<{ close: [] }>();
const st = useStore();
const text = ref(''), msg = ref(''), bad = ref(false);
const json = computed(() => (st.home ? JSON.stringify(st.home, null, 1) : ''));

function download() {
  const h = st.home;
  if (!h) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json.value], { type: 'application/json' }));
  a.download = `${h.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'home'}.naksha.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function copy() { await navigator.clipboard.writeText(json.value); msg.value = 'Copied.'; bad.value = false; }

/** A naksha/1 home, or a Room Sketch export. A home whose id is taken comes in as a copy. */
function load(src: string) {
  let d: unknown;
  try { d = JSON.parse(src); } catch { bad.value = true; msg.value = "That isn't JSON."; return; }
  let p: Project;
  const o = d as { format?: string; app?: string };
  if (o.format === 'naksha/1') p = d as Project;
  else if (o.app === 'roomsketch') p = importRoomSketch(d as RSFile, registry, { projectName: 'Imported home' });
  else { bad.value = true; msg.value = 'Not a naksha home or a Room Sketch export.'; return; }
  // a home this device already has comes in as a copy, with every record given a new id
  if (st.homes.some((h) => h.id === p.id)) p = { ...reid(p), name: `${p.name} (copy)` };
  st.addHome(p);
  bad.value = false;
  msg.value = `Added "${p.name}".`;
  text.value = '';
}
async function file(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) load(await f.text());
}
</script>

<template>
  <div class="ov" role="dialog" aria-modal="true" aria-label="Export and import" @click.self="emit('close')">
    <div class="card">
      <div class="hd"><b>Export / import</b><button class="btn" @click="emit('close')">Close</button></div>
      <h3>Export this home</h3>
      <div class="row"><button class="btn pri" @click="download">Download file</button><button class="btn" @click="copy">Copy JSON</button></div>
      <p class="note">The file is the whole home, every reading included (naksha/1). Keep it anywhere; import it on any device.</p>
      <p class="note"><b>To share a plan:</b> a home file placed at <code>naksha.debkosh.com/shared/&lt;name&gt;.naksha.json</code> opens for anyone at <code>naksha.debkosh.com/?home=&lt;name&gt;</code>, as a shared plan they can look round or save a copy of. Reloading fetches the file again. Any web address works too: <code>?home=https://…</code></p>
      <h3>Import</h3>
      <input type="file" accept=".json,application/json" aria-label="Import a file" @change="file" />
      <textarea v-model="text" placeholder="…or paste a naksha home or a Room Sketch export" aria-label="Paste data"></textarea>
      <div class="row"><button class="btn pri" :disabled="!text.trim()" @click="load(text)">Add as a home</button><button class="btn" @click="st.importSample().then(() => (msg = 'Added the sample home.')).catch((e) => { bad = true; msg = e.message; })">Add the sample home</button></div>
      <p v-if="msg" :class="bad ? 'err' : 'ok'">{{ msg }}</p>
    </div>
  </div>
</template>

<style scoped>
.ov { position: fixed; inset: 0; background: rgba(10, 12, 16, .7); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 20; }
.card { background: var(--paper); border-radius: 14px; padding: 16px; max-width: 620px; width: 100%; max-height: 92vh; overflow: auto; }
.hd { display: flex; justify-content: space-between; align-items: center; }
h3 { font: 600 17px "Barlow Condensed", sans-serif; margin: 14px 0 6px; }
.row { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
textarea { width: 100%; min-height: 110px; font: 13px/1.4 ui-monospace, Menlo, monospace; border: 1px solid var(--line); border-radius: 9px; padding: 8px; background: var(--bg); color: var(--ink); margin-top: 8px; }
.note { font-size: 12px; color: var(--mut); } .ok { color: var(--blue); font-size: 13px; } .err { color: var(--red); font-size: 13px; }
</style>
