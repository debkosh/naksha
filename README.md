# Naksha

A free, open-source, local-first room planner that starts from a tape or laser measure.

Sketch a rough outline, type the measurements you have, and the solver fills in the rest,
flags readings that don't add up, and builds an accurate plan. Clearance checks (fan sweep
vs pendant supports, door swings, fridge access) are built in.

**Status:** Phase 0 — the core library. The app at naksha.debkosh.com is a stub.

## Layout

| Path | What |
| --- | --- |
| `packages/core` | `@debkosh/naksha-core`: units, schema, solver, formula language, item definitions, rules, Room Sketch import. No runtime dependencies. |
| `packages/defs` | `@debkosh/naksha-defs`: built-in definitions, presets, rules and the sample home (CC0). |
| `packages/defcheck` | Checks every definition at defaults, presets, options and range limits, and draws each in 2D. |
| `apps/web` | Vue 3 app (PWA later). Deployed to Cloudflare Pages on every push to `main`. |
| `docs/rfc` | File format and other public promises. |

## Develop

```sh
pnpm install
pnpm build      # core, defcheck, web
pnpm test       # unit, property and fixture tests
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
