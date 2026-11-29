import { Client, DataKey, HasKeyError, Replica, create, join, look, type BucketState, type Item, type Local } from 'synckosh';
import { COLLECTIONS, fromRecords, sameRecord, toRecords, type Project, type SyncRecord } from '@debkosh/naksha-core';
import type { Bucket } from './bucket.js';

export type { BucketState };
export interface StoredKey { id: string; bytes: string; } // base64

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const keyToStored = (k: DataKey): StoredKey => ({ id: k.id, bytes: b64(k.bytes()) });
export const keyFromStored = (s: StoredKey): DataKey => DataKey.from(s.id, unb64(s.bytes));

export function client(b: Bucket, fetchImpl?: typeof fetch): Client {
  return new Client({ url: b.url, ...(b.token ? { token: b.token } : {}), ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}

/** What the bucket holds: nothing yet, encrypted items, or plain items. */
export const inspect = (c: Client) => look(c);

export type SetupChoice =
  | { mode: 'plain' }
  | { mode: 'encrypt'; passphrase: string; label: string }
  | { mode: 'join'; passphrase: string };

/**
 * Prepare a device for a bucket. Encrypt makes a new data key (a new bucket only); join opens
 * the key with the passphrase; plain uses no key, and the server can read everything.
 */
export async function setup(c: Client, choice: SetupChoice): Promise<DataKey | undefined> {
  if (choice.mode === 'plain') {
    if ((await look(c)) === 'keyed') throw new Error('this bucket is encrypted: join it with its passphrase');
    return undefined;
  }
  if (choice.mode === 'join') return join(c, choice.passphrase);
  try {
    return await create(c, choice.passphrase, choice.label);
  } catch (e) {
    if (e instanceof HasKeyError) throw new Error('this bucket already holds data: join it instead');
    throw e;
  }
}

export interface SyncResult { homes: Project[]; loose: SyncRecord[]; put: number; deleted: number; }

const asRecord = (it: Item): SyncRecord => ({ collection: it.collection as SyncRecord['collection'], datatype: it.datatype, guid: it.guid, public: it.public as SyncRecord['public'], private: it.private as SyncRecord['private'] });

/**
 * Homes ⇄ a bucket. Every record is one item. To sync, compare each home's records with the
 * replica's copy (what was last synced): put what changed here, delete what was removed here,
 * then push and pull. Remote edits to records this device didn't touch come in untouched.
 */
export class HomeSync {
  private constructor(readonly replica: Replica) {}

  static async open(opts: { client: Client; local: Local; key?: DataKey }): Promise<HomeSync> {
    const replica = await Replica.open({
      client: opts.client, local: opts.local, ...(opts.key ? { key: opts.key } : {}),
      identity: () => undefined, // every record is its own thing, even with equal content
    });
    return new HomeSync(replica);
  }

  async records(): Promise<SyncRecord[]> {
    const out: SyncRecord[] = [];
    for (const c of COLLECTIONS) for (const it of await this.replica.items(c)) out.push(asRecord(it));
    return out;
  }

  /**
   * Record local changes for `homes`. With `scope`, only those home ids are reconciled (the
   * CLI pushing one file); otherwise any synced home missing from `homes` is deleted.
   */
  async stage(homes: Project[], scope?: Set<string>): Promise<{ put: number; deleted: number }> {
    const have = new Map((await this.records()).map((r) => [r.guid, r]));
    const want = new Map(homes.flatMap(toRecords).map((r) => [r.guid, r]));
    const puts = [...want.values()].filter((r) => { const h = have.get(r.guid); return !h || h.collection !== r.collection || !sameRecord(h, r); });
    if (puts.length) await this.replica.put(...puts.map((r) => ({ collection: r.collection, datatype: r.datatype, guid: r.guid, public: r.public, private: r.private })));
    let deleted = 0;
    for (const r of have.values()) {
      if (want.has(r.guid) || (scope && !scope.has(r.public.home))) continue;
      await this.replica.delete(r.collection, r.guid);
      deleted++;
    }
    return { put: puts.length, deleted };
  }

  /** Stage, push, pull, and return the homes as the bucket now has them. */
  async sync(homes: Project[], opts: { scope?: Set<string>; signal?: AbortSignal } = {}): Promise<SyncResult> {
    const st = await this.stage(homes, opts.scope);
    await this.replica.sync(opts.signal);
    return { ...fromRecords(await this.records()), ...st };
  }

  /** Pull only. */
  async pull(signal?: AbortSignal): Promise<SyncResult> {
    await this.replica.sync(signal);
    return { ...fromRecords(await this.records()), put: 0, deleted: 0 };
  }
}
