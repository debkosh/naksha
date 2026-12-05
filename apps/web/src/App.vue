<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from 'vue';
import { setPath, addCove, addLevel, addObject, duplicateObject, setLayer, addRoom, moveObject, redrawRoom, removeLevel, removeObject, removeRoom, updateObject, UNITS, type PlacedObject, type Pt, type Side, type Unit } from '@debkosh/naksha-core';
import { useStore } from './lib/store';
import PlanView from './components/PlanView.vue';
import FloorView from './components/FloorView.vue';
const View3D = defineAsyncComponent(() => import('./components/View3D.vue'));
import WallsPanel from './components/WallsPanel.vue';
import ItemsPanel from './components/ItemsPanel.vue';
import ItemSheet from './components/ItemSheet.vue';
import ItemPicker from './components/ItemPicker.vue';
import { catalogue, registry } from './lib/defs';
import { STEPS, setScale, stepScale, uiScale } from './lib/uiscale';
import { release, reloadNow, updateReady } from './lib/update';
import SnapshotsPanel from './components/SnapshotsPanel.vue';
import SyncDialog from './components/SyncDialog.vue';
import DataDialog from './components/DataDialog.vue';
import NewRoom from './components/NewRoom.vue';

const st = useStore();
onMounted(() => st.init());

const mode = ref<'select' | 'place' | 'draw'>('select');
const selWall = ref<string | null>(null), selObj = ref<string | null>(null);
const placing = ref<{ def: string; preset?: string } | null>(null);
const drawing = ref<{ name: string } | null>(null);
const tab = ref<'walls' | 'items' | 'snaps'>('walls');
/* phones: the panels live in a drawer above the bottom bar; closed, the view has the whole screen */
const drawer = ref(false);
const picking = ref(false);
const allKinds = catalogue.map((c) => c.id);
const dialog = ref<'sync' | 'data' | 'room' | null>(null);
const toast = ref('');
/* coming to 3D from the Floor view shows the whole floor in 3D */
const from3dFloor = ref(false);
watch(() => st.view, (v, old) => { if (v === '3d') from3dFloor.value = old === 'floor'; });
/* phones: an item is edited in a bottom sheet with the view pinned above it, and the page does not scroll */
const mq = matchMedia('(max-width: 999px)');
const phone = ref(mq.matches);
mq.addEventListener('change', () => (phone.value = mq.matches));
const sheet = computed(() => phone.value && !!selObj.value && mode.value === 'select' && st.view !== 'floor');
watch(sheet, (on) => document.documentElement.classList.toggle('sheet-open', on), { immediate: true });
watch(phone, (on) => document.documentElement.classList.toggle('app', on), { immediate: true });
/* typing a length on a phone: the layout ends at the on-screen keyboard, so the field stays in sight */
const kb = ref(0);
const vv = window.visualViewport;
const onVV = () => { if (vv) kb.value = Math.abs(vv.width - innerWidth) < 2 ? Math.max(0, Math.round(innerHeight - vv.height)) : 0; };
vv?.addEventListener('resize', onVV);
function dockTab(t: typeof tab.value) { if (drawer.value && tab.value === t) drawer.value = false; else { tab.value = t; drawer.value = true; } }
/* a tap on the plan that opens the drawer ends as a click where the drawer now is: swallow it (as ItemSheet does) */
let drawerAt = 0;
watch(drawer, (on) => { if (on) drawerAt = Date.now(); });
function guard(e: Event) { if (phone.value && Date.now() - drawerAt < 450) { e.preventDefault(); e.stopPropagation(); } }
const aside = ref<HTMLElement>();
watch([tab, selObj], () => nextTick(() => { if (aside.value && !(tab.value === 'walls' && selWall.value)) aside.value.scrollTop = 0; }));
const UNIT_LABEL: Record<Unit, string> = { mm: 'mm', cm: 'cm', m: 'm', in: 'in', ftin: 'ft · in' };

function closeMenus(e: Event) { (e.currentTarget as HTMLElement).closest('details')?.removeAttribute('open'); }
function say(t: string) { toast.value = t; setTimeout(() => { if (toast.value === t) toast.value = ''; }, 3500); }
const ask = (q: string, d = '') => (window.prompt(q, d) ?? '').trim();

function newHome() { const n = ask('Name of the home', 'My home'); if (n) st.createHome(n); }
function renameHome() { const h = st.home; const n = h && ask('Rename home', h.name); if (n) st.edit((p) => { p.name = n; }); }
async function deleteHome() { const h = st.home; if (h && confirm(`Delete "${h.name}" and everything in it? This can't be undone.`)) await st.removeHome(h.id); }
function newFloor() { const n = ask('Name of the floor', `Floor ${st.levels.length + 1}`); if (!n) return; let id = ''; st.edit((p) => { id = addLevel(p, n).id; }); st.select(st.homeId, id, null); }
function renameFloor() { const l = st.level; const n = l && ask('Rename floor', l.name); if (l && n) st.edit((p) => { const x = p.levels.find((y) => y.id === l.id); if (x) x.name = n; }); }
function deleteFloor() {
  const l = st.level;
  if (!l || st.levels.length < 2) return say('A home needs at least one floor.');
  if (confirm(`Delete floor "${l.name}" and its ${st.rooms.length} rooms?`)) { st.edit((p) => removeLevel(p, l.id)); st.select(st.homeId); }
}
function renameRoom() { const r = st.room; const n = r && ask('Rename room', r.name); if (r && n) st.edit((p) => { const x = p.rooms.find((y) => y.id === r.id); if (x) x.name = n; }); }
function deleteRoom() { const r = st.room; if (r && confirm(`Delete room "${r.name}"?`)) { st.edit((p) => removeRoom(p, r.id)); st.select(st.homeId, st.levelId, null); } }
function setUnit(e: Event) { const u = (e.target as HTMLSelectElement).value as Unit; st.edit((p) => { p.settings.unit = u; }); }

function createRoom(name: string, sides: Side[] | 'draw', measured: boolean) {
  dialog.value = null;
  if (sides === 'draw') { drawing.value = { name }; mode.value = 'draw'; st.view = 'plan'; return; }
  let id = '';
  st.edit((p) => { id = addRoom(p, st.level!.id, name, sides, { measured }).id; });
  st.select(st.homeId, st.levelId, id);
  st.view = 'plan';
}
/* "Layout done": walls are measured once; after that the room is for arranging items */
const locked = computed(() => !!st.room?.locked);
const hasIssue = computed(() => st.findings.some((f) => !f.ok && f.room === st.room?.id));
function setLocked(v: boolean) {
  const r = st.room;
  if (!r) return;
  st.edit((p) => { const x = p.rooms.find((y) => y.id === r.id); if (x) { if (v) x.locked = true; else delete x.locked; } });
  if (v) { selWall.value = null; say('Layout locked. Arrange items freely.'); }
  else tab.value = 'walls';
}
watch(() => st.room?.id, () => { if (st.room?.locked) tab.value = 'items'; });
function redraw() { drawer.value = false; drawing.value = null; mode.value = 'draw'; st.view = 'plan'; }
function drawn(sides: Side[] | null) {
  if (!sides) { say("That didn't read as a closed outline with square corners. Try again, a bit slower."); return; }
  mode.value = 'select';
  if (drawing.value) {
    const name = drawing.value.name;
    let id = '';
    st.edit((p) => { id = addRoom(p, st.level!.id, name, sides).id; });
    st.select(st.homeId, st.levelId, id);
    drawing.value = null;
    say(`${sides.length} walls. Now type the lengths you measured.`);
  } else if (st.room) {
    const r = st.room;
    st.edit((p) => redrawRoom(p, r.id, sides));
    say(`Outline redrawn: ${sides.length} walls. Re-enter their lengths.`);
  }
}
function startPlace(def: string, preset?: string) { picking.value = false; if (!st.room) return say('Add a room first.'); drawer.value = false; placing.value = { def, ...(preset ? { preset } : {}) }; mode.value = 'place'; st.view = 'plan'; }
function place(at: Pt) {
  const pl = placing.value, r = st.room;
  if (!pl || !r) return;
  let id = '';
  try { st.edit((p) => { id = addObject(p, r.id, registry, pl.def, at, pl.preset ? { preset: pl.preset } : {}).id; }); } catch (e) { say((e as Error).message); }
  placing.value = null; mode.value = 'select'; selObj.value = id; tab.value = 'items';
}
function moveItem(id: string, at: Pt) { st.edit((p) => moveObject(p, id, at)); selObj.value = id; }
/* the selected item's quick actions, on the plan itself */
const selItem = computed(() => st.home?.objects.find((o) => o.id === selObj.value) ?? null);
const rotations = computed(() => { const o = selItem.value; if (!o) return []; const id = o.def.split('@')[0]!; return registry.has(id) ? registry.get(id).mount?.rotations ?? [0] : []; });
function rotateSel() {
  const o = selItem.value, rs = rotations.value;
  if (!o || rs.length < 2) return;
  const next = rs[(rs.indexOf(o.rot) + 1) % rs.length] as PlacedObject['rot'];
  st.edit((p) => updateObject(p, o.id, registry, { rot: next }));
}
function itemAct(what: 'rotate' | 'up' | 'down' | 'remove' | 'duplicate') {
  const o = selItem.value;
  if (!o) return;
  if (what === 'rotate') rotateSel();
  else if (what === 'up' || what === 'down') st.edit((p) => setLayer(p, o.id, what === 'up' ? 1 : -1));
  else if (what === 'duplicate') {
    let id = '';
    st.edit((p) => { id = duplicateObject(p, o.id)?.id ?? ''; });
    if (id) { selObj.value = id; say('Copied. Drag it where it goes.'); }
  }
  else removeSel();
}
function addCoveLights() {
  const r = st.room;
  if (!r) return;
  let n = 0;
  st.edit((p) => { n = addCove(p, r.id, registry).length; });
  say(n ? 'Added a cove: one LED strip right round the room, 5 cm in from the walls. Select it to drag its points.' : 'This room needs at least three walls for a cove.');
}
function removeSel() { const o = selItem.value; if (o) { st.edit((p) => removeObject(p, o.id)); selObj.value = null; } }
function cancelMode() { mode.value = 'select'; placing.value = null; drawing.value = null; }
function openRoom(id: string) { st.select(st.homeId, st.levelId, id); st.view = 'plan'; }
function onKey(e: KeyboardEvent) {
  if ((e.target as HTMLElement).closest('input, textarea, select')) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) st.redo(); else st.undo(); }
  if (e.key === 'Escape') cancelMode();
}
addEventListener('keydown', onKey);

const syncDot = computed(() => (!st.syncCfg ? 'off' : st.syncState.error ? 'err' : st.syncState.busy ? 'busy' : 'ok'));
const syncLabel = computed(() => ({ off: 'Sync', err: 'Sync: error', busy: 'Syncing…', ok: 'Synced' })[syncDot.value]);
</script>

<template>
  <div v-if="!st.ready" class="loading">Loading…</div>
  <div v-else class="wrap" :style="phone && kb ? { height: `calc(100dvh - ${kb}px)` } : undefined">
    <header class="top">
      <select class="home" :value="st.homeId ?? ''" aria-label="Home" @change="st.select(($event.target as HTMLSelectElement).value)">
        <option v-for="h in st.homes" :key="h.id" :value="h.id">{{ st.transient[h.id] ? `🔗 ${h.name} (shared)` : h.name }}</option>
      </select>
      <details class="menu">
        <summary class="btn" aria-label="Home menu">⋯</summary>
        <div class="pop" @click="closeMenus">
          <button @click="newHome">New home</button>
          <button :disabled="!st.home" @click="renameHome">Rename home</button>
          <button :disabled="!st.home" class="warn" @click="deleteHome">Delete home</button>
          <button @click="dialog = 'data'">Export / import</button>
          <label class="unitrow" @click.stop><span>Units</span><select class="unit" :value="st.unit" aria-label="Units" @change="setUnit"><option v-for="u in UNITS" :key="u" :value="u">{{ UNIT_LABEL[u] }}</option></select></label>
          <small class="rel">Naksha {{ release }}</small>
          <div class="scale" @click.stop>
            <span>Interface size</span>
            <button aria-label="Smaller" :disabled="uiScale === STEPS[0]" @click="stepScale(-1)">A−</button>
            <button class="pct" title="Back to 100%" @click="setScale(1)">{{ Math.round(uiScale * 100) }}%</button>
            <button aria-label="Bigger" :disabled="uiScale === STEPS[STEPS.length - 1]" @click="stepScale(1)">A+</button>
          </div>
        </div>
      </details>
      <span class="sp"></span>
      <button class="btn" :disabled="!st.canUndo" aria-label="Undo" title="Undo (Ctrl+Z)" @click="st.undo()">↶</button>
      <button class="btn" :disabled="!st.canRedo" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" @click="st.redo()">↷</button>
      <button class="btn sync" :title="st.syncState.error || syncLabel" :aria-label="syncLabel" @click="dialog = 'sync'"><i :class="syncDot"></i><span class="lbl">{{ syncLabel }}</span></button>
    </header>

    <p v-if="st.linkError" class="banner err">{{ st.linkError }} <button class="link" @click="st.linkError = ''">Dismiss</button></p>
    <p v-if="st.home && st.transient[st.home.id]" class="banner">
      <b>Shared plan</b> from {{ st.transient[st.home.id] }}. You can look around and try changes; nothing is saved on this device.
      <button class="btn pri" @click="st.saveCopy(st.home.id)">Save a copy</button>
      <button class="btn" @click="st.closeTransient(st.home.id)">Close</button>
    </p>
    <template v-if="st.home">
      <nav class="where">
        <div class="chips">
          <button v-for="l in st.levels" :key="l.id" class="chip fl" :aria-pressed="l.id === st.level?.id" @click="st.select(st.homeId, l.id)" @dblclick="renameFloor">{{ l.name }}</button>
          <i class="sepv"></i>
          <button v-for="r in st.rooms" :key="r.id" class="chip room" :aria-pressed="r.id === st.room?.id" @click="st.select(st.homeId, st.levelId, r.id); selWall = selObj = null">{{ r.name }}</button>
        </div>
        <details class="menu"><summary class="chip add" aria-label="Add a room or floor">+</summary><div class="pop end" @click="closeMenus"><button @click="dialog = 'room'">New room</button><button @click="newFloor">New floor</button></div></details>
        <details class="menu"><summary class="chip" aria-label="Room and floor menu">⋯</summary><div class="pop end" @click="closeMenus">
          <template v-if="st.room">
            <small>{{ st.room.name }}</small>
            <button @click="renameRoom">Rename room</button>
            <button v-if="!locked" @click="redraw">Redraw outline</button>
            <button @click="setLocked(!locked)">{{ locked ? 'Unlock layout' : 'Layout done (lock walls)' }}</button>
            <button @click="addCoveLights">Add cove lighting</button>
            <button class="warn" @click="deleteRoom">Delete room</button>
          </template>
          <template v-if="st.level">
            <small>{{ st.level.name }}</small>
            <button @click="renameFloor">Rename floor</button>
            <button class="warn" @click="deleteFloor">Delete floor</button>
          </template>
        </div></details>
      </nav>

      <div class="main">
        <section class="left">
          <div class="fig" :class="{ pinned: sheet }">
            <div v-show="!sheet" class="views" role="group" aria-label="View">
              <button :aria-pressed="st.view === 'plan'" @click="st.view = 'plan'">Plan</button>
              <button :aria-pressed="st.view === 'floor'" @click="st.view = 'floor'">Floor</button>
              <button :aria-pressed="st.view === '3d'" @click="st.view = '3d'">3D</button>
            </div>
            <template v-if="st.view === 'plan'">
              <PlanView v-if="st.room || mode === 'draw'" :mode="mode" :sel-wall="selWall" :sel-obj="selObj" :phone="phone" @wall="(id) => { selWall = id; if (id && !locked) { tab = 'walls'; drawer = true; } }" @obj="(id) => { selObj = id; if (id) tab = 'items'; }" @place="place" @move="moveItem" @drawn="drawn" @path="(id, pts) => st.edit((p) => setPath(p, id, registry, pts))" />
              <div v-else class="empty"><p>No rooms on this floor yet.</p><button class="btn pri" @click="dialog = 'room'">+ Add a room</button></div>
            </template>
            <FloorView v-else-if="st.view === 'floor'" @open="openRoom" />
            <View3D v-else :sel-obj="selObj" :whole-floor="from3dFloor" @select="(id) => { selObj = id; if (id) tab = 'items'; }" @move="(id, at) => { moveItem(id, at); }" />
            <div v-if="mode !== 'select'" class="modebar"><b>{{ mode === 'place' ? 'Placing an item' : drawing ? `Drawing ${drawing.name}` : 'Redrawing the outline' }}</b><button class="btn" @click="cancelMode">Cancel</button></div>
          </div>
        </section>
        <aside v-if="st.room" v-show="!phone || drawer" ref="aside" class="right" @click.capture="guard">
          <div class="tabs" role="tablist">
            <button role="tab" :aria-selected="tab === 'walls'" @click="tab = 'walls'"><svg v-if="locked" class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>Walls &amp; openings</button>
            <button role="tab" :aria-selected="tab === 'items'" @click="tab = 'items'">Items <small v-if="hasIssue" class="badge">!</small></button>
            <button role="tab" :aria-selected="tab === 'snaps'" @click="tab = 'snaps'">Snapshots</button>
          </div>
          <button class="grab" aria-label="Close panel" @click="drawer = false"><i></i></button>
          <template v-if="tab === 'walls'">
            <button class="lockrow" role="switch" :aria-checked="locked" @click="setLocked(!locked)">
              <span><b>Layout done</b><small>{{ locked ? 'Walls and openings are locked.' : 'Lock the walls once they are measured.' }}</small></span>
              <i class="switch" :class="{ on: locked }"></i>
            </button>
            <fieldset :disabled="locked" class="plain"><WallsPanel :sel-wall="selWall" @wall="(id) => (selWall = id)" /></fieldset>
          </template>
          <SnapshotsPanel v-else-if="tab === 'snaps'" @say="say" />
          <template v-else>
            <ItemSheet v-if="!phone && selObj" docked :sel-obj="selObj" :can-rotate="rotations.length > 1" @act="itemAct" @obj="(id) => (selObj = id)" />
            <ItemsPanel :sel-obj="selObj" :phone="phone" @obj="(id) => (selObj = id)" @add="picking = true" />
          </template>
          <p class="note store">Saved on this device{{ st.syncCfg ? ' and synced' : '' }}.</p>
        </aside>
      </div>
      <nav v-if="phone && st.room && !kb" class="dock" aria-label="Panels">
        <button :aria-pressed="drawer && tab === 'walls'" @click="dockTab('walls')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V4h10v6h6v10z" /><path d="M9 20v-3M4 12h3" /></svg>
          <span>Walls<svg v-if="locked" class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg></span>
        </button>
        <button :aria-pressed="drawer && tab === 'items'" @click="dockTab('items')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11V8a2 2 0 012-2h10a2 2 0 012 2v3" /><path d="M3 13a2 2 0 014 0v2h10v-2a2 2 0 014 0v4H3z" /><path d="M6 17v2M18 17v2" /></svg>
          <span>Items<i v-if="hasIssue" class="dot"></i></span>
        </button>
        <button :aria-pressed="drawer && tab === 'snaps'" @click="dockTab('snaps')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          <span>Snapshots</span>
        </button>
        <button class="add" @click="picking = true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg><span>Add item</span></button>
      </nav>
    </template>
    <div v-else class="empty"><p>No homes yet.</p><button class="btn pri" @click="newHome">+ New home</button> <button class="btn" @click="st.importSample()">Open the sample</button></div>

    <ItemSheet v-if="sheet" :sel-obj="selObj" :can-rotate="rotations.length > 1" @act="itemAct" @obj="(id) => (selObj = id)" />
    <ItemPicker v-if="picking" title="Add an item" :ids="allKinds" @pick="startPlace" @close="picking = false" />
    <SyncDialog v-if="dialog === 'sync'" @close="dialog = null" />
    <DataDialog v-if="dialog === 'data'" @close="dialog = null" />
    <NewRoom v-if="dialog === 'room'" @close="dialog = null" @create="createRoom" />
    <div v-if="toast" class="toast" role="status">{{ toast }}</div>
    <div v-if="updateReady" class="upd" role="status">New version ready <button @click="reloadNow">Reload now</button></div>
  </div>
</template>

<style scoped>
.loading { padding: 40px; text-align: center; color: var(--mut); }
.wrap { max-width: 1500px; margin: 0 auto; padding: 10px max(3vw, 12px) 40px; }
.top { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.home { font: 600 clamp(20px, 4vw, 26px)/1.1 "Barlow Condensed", Inter, sans-serif; border: 0; background: none; color: var(--ink); min-height: 40px; max-width: 60vw; padding: 0; }
.sp { flex: 1; }
.unit { min-height: 38px; }
.sync i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; background: var(--mut); }
@media (max-width: 599px) { .sync .lbl { display: none; } .sync i { margin: 0; width: 10px; height: 10px; } .top .btn { min-height: 36px; padding: 0 10px; } .top { flex-wrap: nowrap; gap: 6px; } .home { max-width: 52vw; font-size: 20px; } }
.sync i.ok { background: #3f9a3a; } .sync i.busy { background: var(--blue); } .sync i.err { background: var(--red); }
.menu { position: relative; } .menu summary { list-style: none; cursor: pointer; } .menu summary::-webkit-details-marker { display: none; }
.pop { position: absolute; z-index: 10; top: 110%; left: 0; background: var(--paper); border: 1px solid var(--line); border-radius: 10px; padding: 6px; display: grid; min-width: 180px; box-shadow: 0 8px 24px rgba(0,0,0,.15); }
.pop button { text-align: left; border: 0; background: none; color: var(--ink); padding: 8px 10px; border-radius: 8px; cursor: pointer; font: inherit; }
.pop button:hover { background: var(--soft); }
.scale { display: flex; align-items: center; gap: 4px; padding: 4px 4px 4px 10px; border-top: 1px solid var(--line); margin-top: 4px; }
.scale span { flex: 1; font-size: 13px; color: var(--mut); }
.pop .scale button { padding: 6px 8px; border: 1px solid var(--line); text-align: center; min-width: 38px; font-weight: 600; }
.pop .scale .pct { border: 0; font-weight: 500; min-width: 48px; }
.pop .scale button:disabled { opacity: .4; } .pop .warn { color: var(--red); }
.where { display: flex; gap: 6px; align-items: center; margin: 6px 0 0; }
.where .chips { flex: 1; display: flex; gap: 6px; align-items: center; overflow-x: auto; scrollbar-width: none; padding: 2px 0; }
.where .chips::-webkit-scrollbar { display: none; }
.where .chip { flex-shrink: 0; min-height: 32px; padding: 3px 12px; }
.where .menu summary.chip { min-width: 34px; display: inline-flex; align-items: center; justify-content: center; padding: 3px 8px; font-weight: 700; }
.sepv { flex-shrink: 0; width: 1px; height: 20px; background: var(--line); }
.pop.end { left: auto; right: 0; }
.pop small { padding: 6px 10px 2px; color: var(--mut); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
.unitrow { display: flex; align-items: center; gap: 8px; padding: 6px 4px 6px 10px; border-top: 1px solid var(--line); margin-top: 4px; }
.unitrow span { flex: 1; font-size: 13px; color: var(--mut); }
.unitrow select { min-height: 32px; }
.chip { border: 1px solid var(--line); background: var(--paper); color: var(--ink); border-radius: 999px; padding: 5px 12px; min-height: 34px; cursor: pointer; font: inherit; font-size: 14px; }
.chip[aria-pressed=true] { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.chip.room[aria-pressed=true] { background: var(--blue); border-color: var(--blue); }
.chip.add { color: var(--blue); border-style: dashed; }
.where .chip.fl { font-weight: 600; }
.main { margin-top: 10px; }
.views { position: absolute; z-index: 4; top: 8px; left: 8px; display: inline-flex; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
.views button { min-height: 34px; padding: 0 12px; font-size: 13px; border: 0; background: var(--paper); color: var(--ink); cursor: pointer; font-weight: 600; }
.views button[aria-pressed=true] { background: var(--ink); color: var(--paper); }
.fig { position: relative; height: calc(100dvh - 112px); min-height: 320px; margin-top: 8px; }
.modebar { position: absolute; left: 8px; bottom: 44px; display: flex; gap: 8px; align-items: center; background: var(--paper); border: 1px solid var(--blue); border-radius: 10px; padding: 6px 8px; font-size: 13px; }
.banner { margin: 8px 0; padding: 8px 12px; border-radius: 10px; background: var(--soft); font-size: 13px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.banner.err { color: var(--red); }
.ov { position: fixed; inset: 0; background: rgba(10, 12, 16, .7); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 20; }
.ov .card { background: var(--paper); border-radius: 14px; padding: 16px; max-width: 560px; width: 100%; }
.ov .row { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.ov .in { width: 100%; min-height: 40px; border: 1px solid var(--line); border-radius: 9px; padding: 0 10px; background: var(--bg); color: var(--ink); font: 13px ui-monospace, Menlo, monospace; }
.err { color: var(--red); font-size: 13px; }
.lockrow { width: 100%; display: flex; align-items: center; gap: 10px; text-align: left; min-height: 44px; border: 1px solid var(--line); background: var(--paper); border-radius: 11px; padding: 6px 10px; margin: 2px 0 8px; cursor: pointer; }
.lockrow span { flex: 1; display: grid; } .lockrow small { color: var(--mut); font-size: 12px; }
.lock { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2.2; vertical-align: -1px; margin-right: 4px; }
.grab, .dock { display: none; }
.link { border: 0; background: none; color: var(--blue); cursor: pointer; font: inherit; padding: 0; }
.plain { border: 0; padding: 0; margin: 0; min-width: 0; }
.plain:disabled { opacity: .75; }
.acts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin: 8px 0; }
.tabs button { border: 0; background: none; color: var(--mut); padding: 8px 10px; min-height: 38px; cursor: pointer; font: 600 14px Inter, sans-serif; border-bottom: 2px solid transparent; }
.tabs button[aria-selected=true] { color: var(--ink); border-bottom-color: var(--blue); }
.badge { color: var(--red); }
.empty { padding: 40px 16px; text-align: center; color: var(--mut); border: 1px dashed var(--line); border-radius: 14px; height: 100%; }
.note { font-size: 12px; color: var(--mut); }
/* the item sheet comes over the view; the view itself never moves or resizes */
.fig.pinned :deep(.msg) { display: none; }
.upd { position: fixed; z-index: 31; top: calc(8px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; background: var(--ink); color: var(--paper); padding: 6px 6px 6px 14px; border-radius: 12px; font-size: 13px; box-shadow: 0 6px 20px rgba(0,0,0,.25); white-space: nowrap; }
.upd button { min-height: 34px; padding: 0 12px; border: 0; border-radius: 9px; background: var(--blue); color: #fff; font-weight: 600; cursor: pointer; }
.pop .rel { padding: 6px 10px 0; color: var(--mut); font-size: 11px; }
.toast { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); background: var(--ink); color: var(--paper); padding: 10px 16px; border-radius: 10px; font-size: 14px; z-index: 30; max-width: 90vw; }
@media (max-width: 999px) {
  /* a phone is an app: the page never scrolls. Header, the view, then a bottom bar; panels open in a drawer between them */
  .wrap { height: 100dvh; padding: 6px 10px 0; display: flex; flex-direction: column; overflow: hidden; }
  .main { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; margin-top: 6px; }
  .left { flex: 1; min-height: 0; display: flex; }
  .fig { flex: 1; height: auto; min-height: 0; margin: 0; }
  .fig > :deep(*) { min-height: 0; }
  .right { position: absolute; z-index: 5; left: 0; right: 0; bottom: 0; max-height: 52%; overflow-y: auto; overscroll-behavior: contain; margin: 0 -10px; padding: 0 12px 8px; background: var(--bg); border-top: 1px solid var(--line); border-radius: 16px 16px 0 0; box-shadow: 0 -6px 20px rgba(0,0,0,.14); }
  .right .tabs, .right .store { display: none; }
  .grab { display: flex; position: sticky; top: 0; z-index: 2; width: 100%; height: 22px; border: 0; background: var(--bg); align-items: center; justify-content: center; cursor: pointer; }
  .grab i { width: 40px; height: 4px; border-radius: 4px; background: var(--line); }
  .dock { display: grid; grid-template-columns: 1fr 1fr 1fr auto; gap: 4px; align-items: center; margin: 0 -10px; padding: 5px 10px calc(5px + env(safe-area-inset-bottom)); background: var(--paper); border-top: 1px solid var(--line); }
  .dock button { position: relative; min-height: 46px; border: 0; border-radius: 11px; background: none; color: var(--mut); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-size: 11px; font-weight: 600; cursor: pointer; touch-action: manipulation; }
  .dock button > svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .dock button[aria-pressed=true] { color: var(--blue); background: var(--soft); }
  .dock .lock { width: 10px; height: 10px; margin: 0 0 0 3px; }
  .dock .dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--red); margin-left: 4px; vertical-align: 2px; }
  .dock .add { flex-direction: row; gap: 5px; padding: 0 14px; background: var(--ink); color: var(--paper); font-size: 13px; }
  .dock .add > svg { width: 17px; height: 17px; stroke-width: 2.4; }
  .toast { bottom: calc(72px + env(safe-area-inset-bottom)); }
  .modebar { top: 52px; bottom: auto; z-index: 3; }
  .empty { height: auto; flex: 1; }
}
@media (max-width: 999px) and (orientation: landscape) and (max-height: 520px) {
  /* a phone on its side: the drawer and the item sheet stand at the right */
  .main { flex-direction: row; gap: 8px; }
  .right { left: auto; top: 0; width: 46%; max-height: none; margin: 0 -10px 0 0; border-radius: 16px 0 0 0; border-left: 1px solid var(--line); }
}
@media (min-width: 1000px) {
  .main { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(360px, 1fr); gap: 24px; align-items: start; }
  .left { position: sticky; top: 10px; }
  .fig { height: calc(100vh - 140px); }
  .right { max-height: calc(100vh - 140px); overflow: auto; padding-right: 4px; }
}
</style>
