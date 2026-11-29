<script setup lang="ts">
import { computed, ref } from 'vue';
import type { BucketState } from '@debkosh/naksha-sync';
import { useStore } from '../lib/store';
import { connect, describe, disconnect, look } from '../lib/sync';

const emit = defineEmits<{ close: [] }>();
const st = useStore();
const address = ref(''), token = ref(''), pass = ref(''), pass2 = ref('');
const state = ref<BucketState | null>(null);
const encrypt = ref(true);
const busy = ref(false), err = ref('');

const cfg = computed(() => st.syncCfg);
const when = computed(() => (st.syncState.at ? new Date(st.syncState.at).toLocaleTimeString() : 'not yet'));

async function check() {
  err.value = ''; state.value = null; busy.value = true;
  try { state.value = await look(address.value, token.value || undefined); }
  catch (e) { err.value = msg(e); }
  finally { busy.value = false; }
}
async function go() {
  err.value = '';
  if (state.value === 'new' && encrypt.value) {
    if (pass.value.length < 10) { err.value = 'Use a passphrase of at least 10 characters.'; return; }
    if (pass.value !== pass2.value) { err.value = "The passphrases don't match."; return; }
  }
  busy.value = true;
  try {
    const choice = state.value === 'keyed' ? { mode: 'join' as const, passphrase: pass.value }
      : state.value === 'new' && encrypt.value ? { mode: 'encrypt' as const, passphrase: pass.value, label: 'naksha' }
      : { mode: 'plain' as const };
    const c = await connect(address.value, token.value || undefined, choice);
    await st.setSync(c);
    pass.value = pass2.value = '';
    if (!st.syncState.error) emit('close');
  } catch (e) { err.value = msg(e); }
  finally { busy.value = false; }
}
async function stop() { await disconnect(); await st.setSync(null); }
function msg(e: unknown) {
  const m = (e as Error).message ?? String(e);
  if (/401/.test(m)) return 'The server refused the token. Copy the address again from your Sync buckets page.';
  if (/passphrase|open|decrypt|authentic/i.test(m)) return "That passphrase doesn't open this bucket.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Can't reach the server. Check the address and your connection.";
  return m;
}
</script>

<template>
  <div class="ov" role="dialog" aria-modal="true" aria-label="Sync" @click.self="emit('close')">
    <div class="card">
      <div class="hd"><b>Sync</b><button class="btn" @click="emit('close')">Close</button></div>
      <template v-if="cfg">
        <p>Syncing every home on this device with <b>{{ describe(cfg) }}</b>, {{ cfg.encrypted ? 'end-to-end encrypted' : 'without encryption (the server can read it)' }}.</p>
        <p class="note">Last sync: {{ when }}<span v-if="st.syncState.error" class="err"> · {{ st.syncState.error }}</span></p>
        <div class="row"><button class="btn pri" :disabled="st.syncState.busy" @click="st.runSync()">{{ st.syncState.busy ? 'Syncing…' : 'Sync now' }}</button><button class="btn warn" @click="stop">Stop syncing</button></div>
        <p class="note">Stopping keeps your homes on this device and leaves the bucket as it is.</p>
      </template>
      <template v-else>
        <p>Paste a sync bucket address, such as the one on memd's <b>Sync buckets</b> page. Every home on this device syncs to it.</p>
        <input v-model="address" class="in" placeholder="https://memd.debkosh.com/sync/…" aria-label="Bucket address" autocomplete="off" spellcheck="false" @change="state = null" />
        <details><summary class="note">Server and token apart</summary><input v-model="token" class="in" placeholder="Bearer token (optional)" aria-label="Token" autocomplete="off" /></details>
        <div class="row"><button class="btn" :disabled="!address || busy" @click="check">{{ busy && !state ? 'Checking…' : 'Check bucket' }}</button></div>
        <template v-if="state === 'new'">
          <p>This bucket is empty.</p>
          <label class="opt"><input v-model="encrypt" type="radio" :value="true" /> <span><b>Encrypt end to end.</b> Only devices with the passphrase can read your homes.</span></label>
          <label class="opt"><input v-model="encrypt" type="radio" :value="false" /> <span><b>Don't encrypt.</b> The server, and anyone with the address, can read them. Handy for tools that read your data.</span></label>
          <template v-if="encrypt">
            <input v-model="pass" class="in" type="password" placeholder="New passphrase" aria-label="New passphrase" autocomplete="new-password" />
            <input v-model="pass2" class="in" type="password" placeholder="Passphrase again" aria-label="Passphrase again" autocomplete="new-password" />
            <p class="note">There is no reset: without the passphrase, nobody can read the data, us included.</p>
          </template>
        </template>
        <template v-else-if="state === 'keyed'">
          <p>This bucket is <b>encrypted</b>. Enter its passphrase or a backup code.</p>
          <input v-model="pass" class="in" type="password" placeholder="Passphrase" aria-label="Passphrase" autocomplete="current-password" />
        </template>
        <p v-else-if="state === 'plain'">This bucket holds data <b>without encryption</b>. Your homes will sync to it the same way.</p>
        <div v-if="state" class="row"><button class="btn pri" :disabled="busy || ((state === 'keyed' || (state === 'new' && encrypt)) && !pass)" @click="go">{{ busy ? 'Connecting…' : state === 'keyed' ? 'Join and sync' : 'Start syncing' }}</button></div>
      </template>
      <p v-if="err" class="err">{{ err }}</p>
    </div>
  </div>
</template>

<style scoped>
.ov { position: fixed; inset: 0; background: rgba(10, 12, 16, .7); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 20; }
.card { background: var(--paper); border-radius: 14px; padding: 16px; max-width: 520px; width: 100%; max-height: 92vh; overflow: auto; }
.hd { display: flex; justify-content: space-between; align-items: center; }
.in { width: 100%; min-height: 40px; border: 1px solid var(--line); border-radius: 9px; padding: 0 10px; background: var(--bg); color: var(--ink); font: inherit; margin: 6px 0; }
.row { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.opt { display: flex; gap: 8px; align-items: flex-start; margin: 8px 0; font-size: 14px; }
.note { font-size: 12px; color: var(--mut); }
.err { color: var(--red); font-size: 13px; }
</style>
