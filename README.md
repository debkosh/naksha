# Naksha

A free, open-source, local-first room planner that starts from a tape or laser measure.

Sketch a rough outline, type the measurements you have, and the solver fills in the rest,
flags readings that don't add up, and builds an accurate plan. Clearance checks (fan sweep
vs pendant supports, door swings, fridge access) are built in.

**Status:** early. The app runs at naksha.debkosh.com: several homes per device, each with
floors and rooms; plan, floor and 3D views; walls, doors, windows, nooks; fans, lights,
pendants and furniture with clearance checks; undo; export and import; offline (PWA).

## Sync

Optional. Paste a [synckosh](https://github.com/debkosh/synckosh) bucket address (memd's
**Sync buckets** page gives one: `https://memd.debkosh.com/sync/<token>`). An empty bucket can be
set up **encrypted end to end** (a passphrase; the server sees only ids and order) or **plain**
(the server, and anyone with the address, can read it). Every home on the device syncs; each
wall, segment, reading and item is its own record, so edits on two devices to different things
both survive. The browser reaches memd through this site's `/relay/` (memd sends no CORS
headers); the relay forwards only allowlisted hosts' `/sync` paths.

## Sharing a plan

Shared homes are plain `naksha/1` files on the site, in `apps/web/public/shared/`:
`naksha.debkosh.com/?home=<name>` opens `/shared/<name>.naksha.json` as a shared plan (shown,
not saved or synced; a reload fetches the file again). `?home=<any address>` works for files
elsewhere. The sample home is `/shared/sample.naksha.json`.

## CLI

```sh
pnpm build
node packages/sync/dist/cli.js look https://memd.debkosh.com/sync/<token>
node packages/sync/dist/cli.js pull https://memd.debkosh.com/sync/<token> --out homes/
node packages/sync/dist/cli.js push https://memd.debkosh.com/sync/<token> homes/flat.naksha.json
# encrypted bucket: add --passphrase … or set NAKSHA_PASSPHRASE
```

`pull` writes each home as a `naksha/1` JSON file; `push` puts the given homes back and leaves
the bucket's other homes alone.

## Layout

| Path | What |
| --- | --- |
| `packages/core` | `@debkosh/naksha-core`: units, schema, solver, formula language, item definitions, rules, Room Sketch import. No runtime dependencies. |
| `packages/defs` | `@debkosh/naksha-defs`: built-in definitions, presets, rules and the sample home (CC0). |
| `packages/sync` | `@debkosh/naksha-sync`: homes ⇄ a synckosh bucket, plain or encrypted; IndexedDB store; the `naksha` CLI. |
| `packages/defcheck` | Checks every definition at defaults, presets, options and range limits, and draws each in 2D. |
| `apps/web` | Vue 3 + Pinia PWA, three.js for 3D, `functions/relay` for sync. Deployed to Cloudflare Pages on every push to `main`. |
| `docs/rfc` | File format and other public promises. |

## Develop

```sh
pnpm install
pnpm build      # core, defcheck, web
pnpm test       # unit, property, fixture and sync tests (sync needs SYNCKOSH_TEST_SERVER,
                # e.g. go install github.com/debkosh/synckosh/js/test/server@v0.3.1)
pnpm defcheck   # writes out/defcheck/index.html
pnpm dev        # web app on localhost:5173
```

## Principles

- Measurements are the source of truth; geometry is computed from them.
- Every number shows where it came from: entered, calculated, estimated or in conflict.
- An unknown stays unknown. The app never invents a number to make a drawing close.
- Data stays on the device. Sync, when it comes, is opt-in and end-to-end encrypted (synckosh).

## Licence

Code: Apache-2.0. Definitions, presets and sample data in `packages/defs`: CC0-1.0.
File-format interop with Sweet Home 3D is written from its published DTD only; no code is taken from it.
