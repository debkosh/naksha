#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join as pjoin } from 'node:path';
import { MemoryLocal } from 'synckosh';
import type { Project } from '@debkosh/naksha-core';
import { parseBucket, redact } from './bucket.js';
import { HomeSync, client, inspect, setup } from './engine.js';

const USAGE = `naksha: read and write naksha homes in a synckosh bucket

  naksha look <bucket-address>                      what the bucket holds: new, plain or encrypted
  naksha pull <bucket-address> [--out dir]          write each home as <dir>/<name>.naksha.json
  naksha push <bucket-address> <home.naksha.json>…  put these homes into the bucket (others untouched)

options
  --token <t>        bearer token, when the address doesn't carry it
  --passphrase <p>   for an encrypted bucket (or set NAKSHA_PASSPHRASE)
  --encrypt          push to a new bucket with end-to-end encryption (needs --passphrase)

The address is the bucket's from memd's Sync buckets page: https://<host>/sync/<token>.`;

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(n); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const bool = (n: string) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };
const token = flag('--token'), out = flag('--out') ?? '.', encrypt = bool('--encrypt');
const passphrase = flag('--passphrase') ?? process.env.NAKSHA_PASSPHRASE;
const [cmd, address, ...files] = argv;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home';

async function main() {
  if (!cmd || !address || cmd === 'help' || cmd === '--help') { console.log(USAGE); return; }
  const b = parseBucket(address, token);
  const c = client(b);
  const state = await inspect(c);
  if (cmd === 'look') { console.log(`${redact(b)}: ${state === 'keyed' ? 'encrypted' : state}`); return; }

  let key;
  if (state === 'keyed') {
    if (!passphrase) throw new Error('the bucket is encrypted: pass --passphrase or set NAKSHA_PASSPHRASE');
    key = await setup(c, { mode: 'join', passphrase });
  } else if (state === 'new' && encrypt && cmd === 'push') {
    if (!passphrase) throw new Error('--encrypt needs --passphrase');
    key = await setup(c, { mode: 'encrypt', passphrase, label: 'naksha CLI' });
  }
  const hs = await HomeSync.open({ client: c, local: new MemoryLocal(), ...(key ? { key } : {}) });

  if (cmd === 'pull') {
    const { homes, loose } = await hs.pull();
    mkdirSync(out, { recursive: true });
    const used = new Set<string>();
    for (const h of homes) {
      let name = slug(h.name);
      while (used.has(name)) name += '-' + h.id.slice(-4);
      used.add(name);
      const f = pjoin(out, `${name}.naksha.json`);
      writeFileSync(f, JSON.stringify(h, null, 1) + '\n');
      console.log(`${f}  ${h.levels.length} floors · ${h.rooms.length} rooms · ${h.objects.length} items`);
    }
    if (!homes.length) console.log('the bucket holds no homes');
    if (loose.length) console.log(`${loose.length} records belong to no home`);
    return;
  }
  if (cmd === 'push') {
    if (!files.length) throw new Error('push needs at least one .naksha.json file');
    await hs.pull();
    const homes = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as Project);
    for (const h of homes) if (h.format !== 'naksha/1') throw new Error(`not a naksha/1 home: ${h.name ?? '?'}`);
    const r = await hs.sync(homes, { scope: new Set(homes.map((h) => h.id)) });
    console.log(`${redact(b)}: ${r.put} records written, ${r.deleted} removed; the bucket now has ${r.homes.length} home(s)`);
    return;
  }
  throw new Error(`unknown command "${cmd}"\n\n${USAGE}`);
}

main().catch((e) => { console.error(`naksha: ${(e as Error).message}`); process.exit(1); });
