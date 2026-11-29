# RFC 0001: the naksha/1 file format

Status: draft (Phase 0). Source of truth for types: `packages/core/src/schema/types.ts`.

## Shape

A project is flat collections, one record per thing, so each maps 1:1 onto a synckosh item:
`levels`, `rooms`, `walls`, `segments`, `measurements`, `objects`, and optional `defs`.

- Every record has a stable `id` (UUIDv7 when minted by the app).
- Structure is only `parent` (level → room → wall → segment; room → object) and `order`,
  a string key that sorts with `<` and always leaves room for an insert (same contract as
  synckosh `Between`).
- Lengths are whole millimetres.
- Corner letters (A, B, …) are display labels computed from wall order. Never stored.

## Walls

A wall stores its sketch direction `dir` in degrees (0 = +x, 90 = +y, screen coordinates)
and its `sketchLen`. v1 accepts multiples of 90° only; the field is an angle so 45° walls
need no migration later.

## Measurements

Readings are records, not fields. Each targets a wall, segment, ceiling, object anchor offset,
a **run** (end to end along one line across several walls, e.g. past a nook) or (v1.1) a diagonal, with `valueMm`, `source`, time `at` and an optional note. Several readings
of one target are all kept; until reconcile lands (v1.1), the newest wins.

## Objects

An object stores its definition reference `id@version`, parameter values, rotation, two
anchors (wall id + reference `centre` | `edge` + estimate) and a **plan snapshot**:
footprint, zones, tags, label, height and elevation, computed when saved. A device without
the definition still draws and checks the object from the snapshot (the 2D-complete rule).

Anchor distances run along the wall's inward normal and are signed: negative is behind the
wall line.

## Nooks

A nook (recess) is part of the outline: walls going in, across and back out. There is no nook
piece type. Older data that has one is converted on import and on load (`unfoldNooks`): the
wall splits around the nook, its width and depth become wall readings, and an end-to-end
reading of the old wall becomes a run over the walls on that line.

## Snapshots and the layout lock

A room can be marked `locked` ("layout done"): walls and openings are measured once, and
from then on the room is for arranging items. A **snapshot** saves one room's items only:
copies of the items, their measured distances, and each item's centre when saved, so a restore
can still place an item whose wall was redrawn since. Restoring replaces the room's items.

## Derived data

Solved lengths, coordinates and check results are computed, never stored as truth.

## Migration

Room Sketch v1 imports through `importRoomSketch`: cm → mm, wall indexes → ids, corner
index + world sign anchors → wall id + inward distance, nooks → outline walls. A nook's
header height (the top of its mouth) has no place yet and is dropped. The sample home in
`packages/defs/samples` must import with nothing lost (tested).

## Sync records

`toRecords` / `fromRecords` (core) map homes to synckosh items, one per record:

| collection | datatype | guid | public | private |
| --- | --- | --- | --- | --- |
| homes | `home` | home id | `{home}` | format, name, settings |
| levels, rooms, walls | `level`, `room`, `wall` | record id | `{home, parent?, order}` | the rest |
| segments | segment kind | segment id | `{home, parent, order}` | the rest |
| measurements | target kind | reading id | `{home}` | target, value, source, time, note |
| objects | definition id | object id | `{home, parent, order}` | the rest, snapshot included |
| snapshots | `snapshot` | snapshot id | `{home, parent, order}` | name, time, items, distances, centres |

A device syncs by comparing each record with its replica's copy (what it last synced): it puts
what changed locally, deletes what was removed locally, then pushes and pulls. Newest wins per
record. Records whose home is gone are reported as loose and not shown.
