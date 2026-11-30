import { defineStore } from 'pinia';
import { computed, ref, shallowRef, toRaw, watch } from 'vue';
import { canonicalJSON, check, importRoomSketch, reid, sampleHome, unfoldNooks, mergeStrips, layout, newHome, roomView, solve, type Id, type Project, type RSFile, type Unit } from '@debkosh/naksha-core';
import { deleteHome, getKV, loadHomes, persist, saveHome, setKV } from './db';
import { registry, rules } from './defs';
import { loadConfig, syncHomes, type SyncConfig } from './sync';
import { fetchSample, homeFromAddress } from './share';

/** A plain copy. JSON, not structuredClone: edits can leave reactive proxies inside arrays. */
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(toRaw(x))) as T;
const UNDO_MAX = 100;

export type View = 'plan' | 'floor' | '3d';

/** Bring older data up to date: nooks become outline walls, per-wall strips become one line. */
const upgrade = (h: Project) => unfoldNooks(h) + mergeStrips(h, registry);

export const useStore = defineStore('naksha', () => {
  const homes = ref<Project[]>([]);
  const homeId = ref<Id | null>(null);
  const levelId = ref<Id | null>(null);
  const roomId = ref<Id | null>(null);
  const view = ref<View>('plan');
  const ready = ref(false);
  /** Bumps on every local edit; sync uses it to tell if edits happened while it ran. */
  const version = ref(0);
  const undoStack = new Map<Id, Project[]>(), redoStack = new Map<Id, Project[]>();
  const canUndo = ref(false), canRedo = ref(false);

  const home = computed(() => homes.value.find((h) => h.id === homeId.value) ?? null);
  const levels = computed(() => [...(home.value?.levels ?? [])].sort((a, b) => (a.order < b.order ? -1 : 1)));
  const level = computed(() => levels.value.find((l) => l.id === levelId.value) ?? levels.value[0] ?? null);
  const rooms = computed(() => (home.value?.rooms ?? []).filter((r) => r.parent === level.value?.id).sort((a, b) => (a.order < b.order ? -1 : 1)));
  const room = computed(() => rooms.value.find((r) => r.id === roomId.value) ?? null);
  const unit = computed<Unit>(() => home.value?.settings.unit ?? 'cm');

  /** Everything derived for the current room: solved values, geometry, checks. */
  const solved = computed(() => {
    const h = home.value, r = room.value;
    if (!h || !r) return null;
    const v = roomView(h, r.id), s = solve(v, h.settings.toleranceMm);
    return { v, s, L: layout(v, s) };
  });
  const findings = computed(() => (home.value ? check(home.value, rules) : []));

  function select(h: Id | null, l?: Id | null, r?: Id | null) {
    homeId.value = h;
    const hh = homes.value.find((x) => x.id === h);
    const lv = l ?? [...(hh?.levels ?? [])].sort((a, b) => (a.order < b.order ? -1 : 1))[0]?.id ?? null;
    levelId.value = lv;
    roomId.value = r !== undefined ? r : hh?.rooms.find((x) => x.parent === lv)?.id ?? null;
    refreshUndo();
    void setKV('selection', { home: homeId.value, level: levelId.value, room: roomId.value });
  }

  function refreshUndo() {
    canUndo.value = !!undoStack.get(homeId.value ?? '')?.length;
    canRedo.value = !!redoStack.get(homeId.value ?? '')?.length;
  }

  /** Change the current home. Every edit goes through here: undo, save, sync. */
  function edit(fn: (p: Project) => void) {
    const h = home.value;
    if (!h) return;
    const before = clone(h);
    fn(h);
    const u = undoStack.get(h.id) ?? [];
    u.push(before);
    if (u.length > UNDO_MAX) u.shift();
    undoStack.set(h.id, u);
    redoStack.set(h.id, []);
    changed(h);
  }

  function changed(h: Project) {
    version.value++;
    refreshUndo();
    if (transient.value[h.id]) return; // a shared plan opened from a link: never saved or synced
    void saveHome(clone(h));
    scheduleSync();
  }

  /* ---------- shared plans opened from a link: shown, not saved, not synced ---------- */
  /** Home id → where it came from. */
  const transient = ref<Record<Id, string>>({});
  const linkError = ref('');
  const keepTransient = () => homes.value.filter((h) => transient.value[h.id]);
  function openTransient(p: Project, source: string) {
    // opening a link to a home this device already has: show it alongside, under new ids
    if (homes.value.some((h) => h.id === p.id)) p = reid(p);
    upgrade(p);
    homes.value.push(p);
    transient.value = { ...transient.value, [p.id]: source };
    select(p.id);
  }
  /** Keep a shared plan: a copy with new ids, saved and synced like any home. */
  function saveCopy(id: Id) {
    const h = homes.value.find((x) => x.id === id);
    if (!h) return;
    const copy = reid(clone(h));
    closeTransient(id);
    addHome(copy);
  }
  function closeTransient(id: Id) {
    homes.value = homes.value.filter((h) => h.id !== id);
    const { [id]: _gone, ...rest } = transient.value;
    transient.value = rest;
    if (homeId.value === id) select(homes.value[0]?.id ?? null);
  }

  function swapHome(to: Project) {
    const i = homes.value.findIndex((x) => x.id === to.id);
    if (i >= 0) homes.value[i] = to;
  }

  function undo() {
    const h = home.value, u = h && undoStack.get(h.id);
    if (!h || !u?.length) return;
    const prev = u.pop()!;
    redoStack.set(h.id, [...(redoStack.get(h.id) ?? []), clone(h)]);
    swapHome(prev);
    changed(prev);
  }
  function redo() {
    const h = home.value, r = h && redoStack.get(h.id);
    if (!h || !r?.length) return;
    const next = r.pop()!;
    undoStack.get(h.id)?.push(clone(h));
    swapHome(next);
    changed(next);
  }

  function addHome(p: Project) {
    upgrade(p);
    homes.value.push(p);
    void saveHome(clone(p));
    select(p.id);
    version.value++;
    scheduleSync();
  }
  function createHome(name: string) { addHome(newHome(name)); }
  async function removeHome(id: Id) {
    if (transient.value[id]) { closeTransient(id); return; }
    homes.value = homes.value.filter((h) => h.id !== id);
    await deleteHome(id);
    undoStack.delete(id); redoStack.delete(id);
    select(homes.value[0]?.id ?? null);
    version.value++;
    scheduleSync();
  }
  /** Add the sample home, fetched from naksha.debkosh.com/shared/sample.naksha.json. */
  async function importSample() {
    addHome(sampleHome(await fetchSample()));
  }

  /* ---------- sync ---------- */
  const syncCfg = shallowRef<SyncConfig | null>(null);
  const syncState = ref<{ busy: boolean; at?: number; error?: string }>({ busy: false });
  let timer: ReturnType<typeof setTimeout> | undefined;

  function scheduleSync(ms = 4000) {
    if (!syncCfg.value) return;
    clearTimeout(timer);
    timer = setTimeout(() => void runSync(), ms);
  }

  async function runSync() {
    const cfg = syncCfg.value;
    if (!cfg || syncState.value.busy) return;
    syncState.value = { ...syncState.value, busy: true };
    const v0 = version.value;
    try {
      const res = await syncHomes(cfg, homes.value.filter((h) => !transient.value[h.id]).map(clone));
      for (const h of res.homes) if (upgrade(h)) version.value++; // older devices may still send older data
      if (version.value === v0) {
        homes.value = [...res.homes, ...keepTransient()];
        for (const h of res.homes) await saveHome(h);
        const ids = new Set(res.homes.map((h) => h.id));
        for (const old of await loadHomes()) if (!ids.has(old.id)) await deleteHome(old.id);
        if (!homes.value.some((h) => h.id === homeId.value)) select(homes.value[0]?.id ?? null);
        else select(homeId.value, levelId.value, roomId.value);
      } else scheduleSync(500); // edits came in meanwhile: their turn next
      syncState.value = { busy: false, at: Date.now() };
    } catch (e) {
      syncState.value = { busy: false, error: (e as Error).message };
    }
  }

  /**
   * Turn sync on or off. On first connect, the starter sample this device made is left out if
   * nobody changed it, so joining devices don't each push their own copy.
   */
  async function setSync(cfg: SyncConfig | null) {
    if (cfg) {
      const seeded = await getKV<{ id: Id; sig: string }>('seeded');
      const s = seeded && homes.value.find((h) => h.id === seeded.id);
      if (s && canonicalJSON(clone(s)) === seeded.sig) {
        homes.value = homes.value.filter((h) => h.id !== s.id);
        await deleteHome(s.id);
        if (homeId.value === s.id) select(homes.value[0]?.id ?? null);
      }
      await setKV('seeded', undefined);
    }
    syncCfg.value = cfg;
    if (cfg) await runSync();
  }

  /* ---------- start ---------- */
  async function init() {
    void persist();
    homes.value = await loadHomes();
    for (const h of homes.value) if (upgrade(h)) await saveHome(clone(h));
    let shared: Awaited<ReturnType<typeof homeFromAddress>> = null;
    try { shared = await homeFromAddress(); } catch (e) { linkError.value = (e as Error).message; }
    if (!homes.value.length && !shared) {
      // first run: the sample from the site (or an empty home when offline)
      const p = await fetchSample().then((s) => sampleHome(s)).catch(() => newHome('My home'));
      upgrade(p);
      homes.value = [p];
      await saveHome(clone(p));
      await setKV('seeded', { id: p.id, sig: canonicalJSON(p) });
    }
    const sel = await getKV<{ home: Id; level: Id; room: Id }>('selection');
    const v = (await getKV<View>('view')) ?? 'plan';
    view.value = v;
    if (sel && homes.value.some((h) => h.id === sel.home)) select(sel.home, sel.level, sel.room);
    else select(homes.value[0]?.id ?? null);
    if (shared) openTransient(shared.home, shared.source);
    syncCfg.value = (await loadConfig()) ?? null;
    ready.value = true;
    if (syncCfg.value) void runSync();
    addEventListener('online', () => scheduleSync(500));
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(500); });
  }
  watch(view, (v) => void setKV('view', v));

  return {
    homes, homeId, levelId, roomId, view, ready, version, home, levels, level, rooms, room, unit, solved, findings, canUndo, canRedo,
    syncCfg, syncState, transient, linkError, saveCopy, closeTransient, select, edit, undo, redo, createHome, addHome, removeHome, importSample, runSync, setSync, init, registry,
  };
});
