import type { Project } from '@debkosh/naksha-core';

/* The app's own store: every home as one record, plus a few settings. IndexedDB, on this device. */

const NAME = 'naksha';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('homes', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}

async function run<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = f(t.objectStore(store));
    t.oncomplete = () => res((req ? req.result : undefined) as T);
    t.onerror = () => rej(t.error);
  });
}

export const loadHomes = () => run<Project[]>('homes', 'readonly', (s) => s.getAll());
export const saveHome = (p: Project) => run<void>('homes', 'readwrite', (s) => { s.put(p); });
export const saveHomes = (ps: Project[]) => run<void>('homes', 'readwrite', (s) => { ps.forEach((p) => s.put(p)); });
export const deleteHome = (id: string) => run<void>('homes', 'readwrite', (s) => { s.delete(id); });
export const getKV = <T>(k: string) => run<T | undefined>('kv', 'readonly', (s) => s.get(k));
export const setKV = (k: string, v: unknown) => run<void>('kv', 'readwrite', (s) => { if (v === undefined) s.delete(k); else s.put(v, k); });

/** Ask the browser not to evict our data under storage pressure. */
export async function persist(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
