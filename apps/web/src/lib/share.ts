import type { Project } from '@debkosh/naksha-core';
import { getKV, setKV } from './db';

/*
 * Share links: the home is gzipped and encrypted (AES-256-GCM) in the browser, uploaded as
 * opaque bytes, and the key travels only in the link's #fragment, which browsers never send
 * to a server. Re-sharing the same home updates the same link.
 */

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function pipe(data: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(t)).arrayBuffer());
}

async function seal(home: Project, rawKey: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const zipped = await pipe(new TextEncoder().encode(JSON.stringify(home)), new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, zipped));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return out;
}

async function open(bytes: Uint8Array, rawKey: Uint8Array): Promise<Project> {
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)));
  return JSON.parse(new TextDecoder().decode(await pipe(plain, new DecompressionStream('gzip')))) as Project;
}

interface Mine { id: string; token: string; key: string }

/** Upload (or update) a home's share link. Returns the link. */
export async function shareHome(home: Project): Promise<string> {
  const shares = (await getKV<Record<string, Mine>>('shares')) ?? {};
  const mine = shares[home.id];
  const rawKey = mine ? unb64u(mine.key) : crypto.getRandomValues(new Uint8Array(32));
  const body = await seal(home, rawKey);
  let entry = mine;
  if (mine) {
    const r = await fetch(`/api/share/${mine.id}`, { method: 'PUT', body, headers: { 'x-share-token': mine.token } });
    if (r.status === 403 || r.status === 404) entry = undefined; // gone or not ours any more: make a new one
    else if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `upload failed (${r.status})`);
  }
  if (!entry) {
    const r = await fetch('/api/share', { method: 'POST', body });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `upload failed (${r.status})`);
    const { id, token } = (await r.json()) as { id: string; token: string };
    entry = { id, token, key: b64u(rawKey) };
    shares[home.id] = entry;
    await setKV('shares', shares);
  }
  return `${location.origin}/?share=${entry.id}#key=${entry.key}`;
}

/** The link for a home shared before from this device, if any. */
export async function existingLink(homeId: string): Promise<string | null> {
  const m = (await getKV<Record<string, Mine>>('shares'))?.[homeId];
  return m ? `${location.origin}/?share=${m.id}#key=${m.key}` : null;
}

/** A home from the page's address: ?share=<id>#key=… (encrypted) or ?home=<url> (a plain naksha/1 file). */
export async function homeFromAddress(): Promise<{ home: Project; source: string } | null> {
  const q = new URLSearchParams(location.search), frag = new URLSearchParams(location.hash.slice(1));
  const share = q.get('share'), url = q.get('home');
  if (share) {
    const key = frag.get('key');
    if (!key) throw new Error('This share link is missing its key (the part after #).');
    const r = await fetch(`/api/share/${encodeURIComponent(share)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 404 ? 'That shared plan no longer exists.' : `Couldn't load the shared plan (${r.status}).`);
    try { return { home: await open(new Uint8Array(await r.arrayBuffer()), unb64u(key)), source: 'share link' }; }
    catch { throw new Error("This link's key doesn't open the plan. Copy the whole link, including the part after #."); }
  }
  if (url) {
    const r = await fetch(new URL(url, location.href), { cache: 'no-store' });
    if (!r.ok) throw new Error(`Couldn't load ${url} (${r.status}).`);
    const home = (await r.json()) as Project;
    if (home?.format !== 'naksha/1') throw new Error('That address is not a naksha home.');
    return { home, source: new URL(url, location.href).host };
  }
  return null;
}
