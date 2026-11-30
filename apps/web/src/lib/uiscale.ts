import { ref } from 'vue';

/*
 * Interface size on phones: the page is laid out wider and shown smaller (or the reverse), the
 * same as the browser's own zoom, so everything, taps included, stays in step. Kept per device.
 * Desktop browsers ignore the viewport tag; there Ctrl − / Ctrl + does the same.
 */
const KEY = 'naksha.uiScale';
export const STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.2];
const read = () => { try { const v = Number(localStorage.getItem(KEY)); return STEPS.includes(v) ? v : 1; } catch { return 1; } };
export const uiScale = ref(read());

export function applyScale(s = uiScale.value) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
  if (!meta) return;
  const land = matchMedia('(orientation: landscape)').matches;
  const w = (land ? Math.max : Math.min)(screen.width, screen.height);
  meta.content = s === 1 ? 'width=device-width,initial-scale=1,viewport-fit=cover' : `width=${Math.round(w / s)},initial-scale=${s},viewport-fit=cover`;
}
export function setScale(s: number) {
  uiScale.value = s;
  try { localStorage.setItem(KEY, String(s)); } catch { /* private mode: this visit only */ }
  applyScale(s);
}
export function stepScale(dir: 1 | -1) {
  const i = STEPS.indexOf(uiScale.value);
  setScale(STEPS[Math.min(STEPS.length - 1, Math.max(0, i + dir))]!);
}
addEventListener('orientationchange', () => setTimeout(() => applyScale(), 300));
