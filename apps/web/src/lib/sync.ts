import { HomeSync, client, inspect, keyFromStored, keyToStored, parseBucket, redact, relayFetch, setup, type BucketState, type SetupChoice, type StoredKey } from '@debkosh/naksha-sync';
import { IdbLocal } from '@debkosh/naksha-sync/idb';
import type { Project } from '@debkosh/naksha-core';
import { getKV, setKV } from './db';

/** Sync servers the browser reaches through this site's /relay (they don't allow CORS). */
export const RELAY_HOSTS = ['memd.debkosh.com'];

export interface SyncConfig { address: string; token?: string; encrypted: boolean; key?: StoredKey; }

const LOCAL_DB = 'naksha-sync';
const fetchImpl = () => relayFetch(location.origin, RELAY_HOSTS);
const clientFor = (cfg: { address: string; token?: string }) => client(parseBucket(cfg.address, cfg.token), fetchImpl());

export const loadConfig = () => getKV<SyncConfig>('sync');
export const describe = (cfg: SyncConfig) => redact(parseBucket(cfg.address, cfg.token));

export async function look(address: string, token?: string): Promise<BucketState> {
  return inspect(clientFor({ address, ...(token ? { token } : {}) }));
}

/** Connect this device to a bucket. Returns the saved config. */
export async function connect(address: string, token: string | undefined, choice: SetupChoice): Promise<SyncConfig> {
  const c = clientFor({ address, ...(token ? { token } : {}) });
  const key = await setup(c, choice);
  await IdbLocal.drop(LOCAL_DB); // a fresh synced copy for the new bucket
  const cfg: SyncConfig = { address, ...(token ? { token } : {}), encrypted: !!key, ...(key ? { key: keyToStored(key) } : {}) };
  await setKV('sync', cfg);
  return cfg;
}

export async function disconnect() {
  await setKV('sync', undefined);
  await IdbLocal.drop(LOCAL_DB);
}

let open: { cfg: SyncConfig; hs: HomeSync; local: IdbLocal } | null = null;

async function session(cfg: SyncConfig) {
  if (open && open.cfg === cfg) return open.hs;
  open?.local.close();
  const local = await IdbLocal.open(LOCAL_DB);
  const hs = await HomeSync.open({ client: clientFor(cfg), local, ...(cfg.key ? { key: keyFromStored(cfg.key) } : {}) });
  open = { cfg, hs, local };
  return hs;
}

/** Push local changes for all homes and pull everyone else's. */
export async function syncHomes(cfg: SyncConfig, homes: Project[]) {
  const hs = await session(cfg);
  return hs.sync(homes);
}
