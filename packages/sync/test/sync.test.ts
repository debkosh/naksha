import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { MemoryLocal } from 'synckosh';
import { addRoom, counterIds, importRoomSketch, newHome, rectSides, Registry, setReading, roomView, type ItemDef, type Project, type RSFile } from '@debkosh/naksha-core';
import { defs } from '@debkosh/naksha-defs';
import { HomeSync, client, inspect, setup, parseBucket } from '../src/index.js';

// A real synckosh server: $SYNCKOSH_TEST_SERVER, or `synckosh-test-server` on PATH (CI installs it).
const bin = process.env.SYNCKOSH_TEST_SERVER ?? 'synckosh-test-server';
const have = (() => { try { return existsSync(bin) || !!execFileSync('which', [bin]).toString().trim(); } catch { return false; } })();

let srv: ChildProcess, base = '';
beforeAll(async () => {
  if (!have) return;
  srv = spawn(bin, [], { stdio: ['ignore', 'pipe', 'inherit'] });
  const first = await new Promise<string>((res) => createInterface({ input: srv.stdout! }).once('line', res));
  base = first.trim().startsWith('http') ? first.trim() : `http://${first.trim()}`;
});
afterAll(() => srv?.kill());

const R = new Registry(defs as ItemDef[]);
const sample = (): Project => importRoomSketch(JSON.parse(readFileSync(new URL('../../defs/samples/home.roomsketch.json', import.meta.url), 'utf8')) as RSFile, R, { ids: counterIds(`s${Math.random().toString(36).slice(2, 6)}`) });
const device = async (bucket: string, key?: Awaited<ReturnType<typeof setup>>) => HomeSync.open({ client: client({ url: base, token: bucket }), local: new MemoryLocal(), ...(key ? { key } : {}) });
const wallReading = (h: Project, room: string, i: number) => { const v = roomView(h, room); return v.readings.get(`wall:${v.walls[i]!.id}`)?.valueMm; };

// passphrase keys (Argon2id) are slow on purpose; CI machines need more than the 5 s default
describe.skipIf(!have)('sync through a real synckosh server', { timeout: 30_000 }, () => {
  it('plain bucket: two devices share homes, concurrent edits to different records both survive, deletes travel', async () => {
    const c = client({ url: base, token: 'plain1' });
    expect(await inspect(c)).toBe('new');
    expect(await setup(c, { mode: 'plain' })).toBeUndefined();
    const A = await device('plain1'), B = await device('plain1');
    const home = sample(), flat = newHome('Flat 2');
    addRoom(flat, flat.levels[0]!.id, 'Study', rectSides(3000, 2500), { measured: true });
    const a1 = await A.sync([home, flat]);
    expect(a1.homes).toHaveLength(2);
    expect(await inspect(c)).toBe('plain');

    const b1 = await B.pull();
    expect(b1.homes.map((h) => h.name).sort()).toEqual(['Flat 2', 'Home']);
    const bHome = b1.homes.find((h) => h.name === 'Home')!, aHome = a1.homes.find((h) => h.name === 'Home')!;
    const living = bHome.rooms.find((r) => r.name === 'Living room')!.id;

    // A renames the home; B corrects a wall reading. Different records.
    aHome.name = 'Our flat';
    setReading(bHome, { kind: 'wall', id: roomView(bHome, living).walls[1]!.id }, 1225, undefined, new Date(Date.now() + 3600_000));
    await A.sync(a1.homes);
    const b2 = await B.sync(b1.homes);
    const a3 = await A.sync((await A.pull()).homes);
    for (const homes of [b2.homes, a3.homes]) {
      const h = homes.find((x) => x.id === aHome.id)!;
      expect(h.name).toBe('Our flat');
      expect(wallReading(h, living, 1)).toBe(1225);
    }

    // B deletes Flat 2
    await B.sync(b2.homes.filter((h) => h.name !== 'Flat 2'));
    expect((await A.pull()).homes.map((h) => h.name)).toEqual(['Our flat']);
  });

  it('encrypted bucket: join needs the passphrase, and the server never sees the data', async () => {
    const c = client({ url: base, token: 'sealed1' });
    const key = await setup(c, { mode: 'encrypt', passphrase: 'correct horse battery', label: 'test' });
    expect(key).toBeDefined();
    const A = await device('sealed1', key);
    const home = sample();
    await A.sync([home]);
    expect(await inspect(c)).toBe('keyed');
    await expect(setup(c, { mode: 'plain' })).rejects.toThrow(/encrypted/);
    await expect(setup(c, { mode: 'join', passphrase: 'wrong' })).rejects.toThrow();

    const keyB = await setup(c, { mode: 'join', passphrase: 'correct horse battery' });
    const B = await device('sealed1', keyB);
    const got = (await B.pull()).homes;
    expect(got).toHaveLength(1);
    expect(got[0]!.walls).toHaveLength(home.walls.length);

    // what the server holds: no names, no lengths
    const raw = JSON.stringify((await c.pull({}, 0)).items);
    expect(raw).not.toContain('Living room');
    expect(raw).not.toContain('Dining pendant');
  });

  it('CLI pulls and pushes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'naksha-cli-'));
    const cli = new URL('../dist/cli.js', import.meta.url).pathname;
    const run = (...a: string[]) => execFileSync('node', [cli, ...a], { encoding: 'utf8', env: { ...process.env, NAKSHA_PASSPHRASE: 'pw pw pw' } });
    const home = sample();
    writeFileSync(join(dir, 'in.naksha.json'), JSON.stringify(home));
    expect(run('push', base, join(dir, 'in.naksha.json'), '--token', 'cli1', '--encrypt')).toMatch(/1 home/);
    expect(run('look', base, '--token', 'cli1')).toMatch(/encrypted/);
    expect(run('pull', base, '--token', 'cli1', '--out', join(dir, 'out'))).toMatch(/home\.naksha\.json\s+1 floors · 2 rooms · 18 items/);
    const back = JSON.parse(readFileSync(join(dir, 'out', readdirSync(join(dir, 'out'))[0]!), 'utf8')) as Project;
    expect(back.id).toBe(home.id);
    expect(back.measurements).toHaveLength(home.measurements.length);
    expect(parseBucket('https://memd.debkosh.com/sync/abc').url).toBe('https://memd.debkosh.com/sync/abc');
  });
});
