import { ref } from 'vue';

/*
 * Auto-update. The service worker changes with every release (its cache name carries the release id),
 * so the browser installs the new one when it checks: on open, on coming back to the app, and every
 * 30 minutes. The new worker takes over at once; the page then reloads itself when that can't get in
 * the way: while the app is in the background, or after 15 s without a touch. Until then a small bar
 * offers "Reload now". Everything is saved on the device as you go, so a reload loses nothing.
 */
declare const __RELEASE__: string;
export const release = typeof __RELEASE__ === 'string' ? __RELEASE__ : 'dev';
export const updateReady = ref(false);

let idle: ReturnType<typeof setTimeout> | undefined;
export function reloadNow() { location.reload(); }
function armIdle() {
  clearTimeout(idle);
  idle = setTimeout(() => { if (!document.querySelector('input:focus, textarea:focus, select:focus')) reloadNow(); else armIdle(); }, 15000);
}

export async function watchForUpdates() {
  let reg: ServiceWorkerRegistration;
  try { reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }); } catch { return; }
  const hadController = !!navigator.serviceWorker.controller; // first install: nothing to reload
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    updateReady.value = true;
    if (document.visibilityState === 'hidden') return reloadNow();
    armIdle();
    for (const ev of ['pointerdown', 'keydown', 'wheel'] as const) addEventListener(ev, armIdle, { passive: true });
  });
  const check = () => { reg.update().catch(() => {}); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (updateReady.value) reloadNow(); }
    else check();
  });
  addEventListener('online', check);
  setInterval(check, 30 * 60 * 1000);
}
