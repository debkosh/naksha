import type { Entry, Local } from 'synckosh';

/** A synckosh Local in IndexedDB: the device's synced copy, one database per bucket. */
export class IdbLocal implements Local {
  private constructor(private readonly db: IDBDatabase) {}

  static open(name: string): Promise<IdbLocal> {
    return new Promise((res, rej) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('entries'); r.result.createObjectStore('meta'); };
      r.onsuccess = () => res(new IdbLocal(r.result));
      r.onerror = () => rej(r.error);
    });
  }

  static drop(name: string): Promise<void> {
    return new Promise((res, rej) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = () => res(); r.onerror = () => rej(r.error); r.onblocked = () => res(); });
  }

  close() { this.db.close(); }

  private tx<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const req = f(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }

  private static k = (c: string, g: string) => `${c}\u0000${g}`;

  async get(collection: string, guid: string) { return (await this.tx<Entry>('entries', 'readonly', (s) => s.get(IdbLocal.k(collection, guid)))) ?? undefined; }
  async put(entries: Entry[]) { await this.tx('entries', 'readwrite', (s) => { for (const e of entries) s.put(e, IdbLocal.k(e.item.collection, e.item.guid)); }); }
  async remove(collection: string, guids: string[]) { await this.tx('entries', 'readwrite', (s) => { for (const g of guids) s.delete(IdbLocal.k(collection, g)); }); }
  async entries(collection: string) {
    const all = ((await this.tx<Entry[]>('entries', 'readonly', (s) => s.getAll())) ?? []) as Entry[];
    return all.filter((e) => !collection || e.item.collection === collection).sort((a, b) => (a.item.guid < b.item.guid ? -1 : a.item.guid > b.item.guid ? 1 : 0));
  }
  async pending() { return (await this.entries('')).filter((e) => e.pending); }
  async meta(key: string) { return (await this.tx<string>('meta', 'readonly', (s) => s.get(key))) ?? undefined; }
  async setMeta(key: string, value: string | undefined) { await this.tx('meta', 'readwrite', (s) => { if (value === undefined) s.delete(key); else s.put(value, key); }); }
}
