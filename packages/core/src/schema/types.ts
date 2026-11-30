import type { Id } from '../util/ids.js';
import type { Mm, Unit } from '../units/index.js';

export const FORMAT = 'naksha/1' as const;

/**
 * The project file. Records are flat collections, one record per wall, segment,
 * measurement and object, so each maps 1:1 onto a synckosh item. `parent` + `order`
 * are the only structural fields; everything else would be sealed.
 */
export interface Project {
  format: typeof FORMAT;
  id: Id;
  name: string;
  settings: Settings;
  levels: Level[];
  rooms: Room[];
  walls: Wall[];
  segments: Segment[];
  measurements: Measurement[];
  objects: PlacedObject[];
  /** Saved arrangements of a room's items. */
  snapshots?: Snapshot[];
  /** The user's own or imported definitions. Built-ins are not copied in. */
  defs?: unknown[];
}

export interface Settings {
  unit: Unit;
  /** Equations that miss by more than this are conflicts. Default 5 mm. */
  toleranceMm: Mm;
  /** Gap between rooms in the Floor view. */
  wallThicknessMm: Mm;
}

export interface Level { id: Id; order: string; name: string; }

export interface Room {
  id: Id;
  parent: Id; // level
  order: string;
  name: string;
  /** Where the room sits on its level in the Floor view; corner of the first wall. */
  place: { x: Mm; y: Mm; rot: 0 | 90 | 180 | 270 };
  /** "Layout done": walls and openings are locked; the room is for arranging items. */
  locked?: boolean;
}

/**
 * A wall of a room's outline, in drawing order (`order`). Corner letters are labels
 * computed from that order, never stored.
 */
export interface Wall {
  id: Id;
  parent: Id; // room
  order: string;
  /** Direction from its start corner, degrees: 0 = +x (right), 90 = +y (down the screen). */
  dir: number;
  /** Length in the rough sketch, sketch units. Only proportions matter. */
  sketchLen: number;
}

export type SegmentKind = 'wall' | 'door' | 'door2' | 'sliding' | 'window' | 'opening';

/** A piece of a wall, in order from the wall's start corner. Its length is a measurement. */
export interface Segment {
  id: Id;
  parent: Id; // wall
  order: string;
  kind: SegmentKind;
  /** Doors: which side the leaf swings into. */
  swing?: 'in' | 'out';
  /** Single doors: which end of the segment the hinge is on. */
  hinge?: 'start' | 'end';
  /** Top of the opening above the floor. */
  topMm?: Mm;
  /** Windows: sill above the floor. */
  sillMm?: Mm;
}

export type MeasureTarget =
  | { kind: 'wall'; id: Id }
  | { kind: 'segment'; id: Id }
  | { kind: 'ceiling'; id: Id } // room
  | { kind: 'offset'; id: Id; anchor: 0 | 1 } // object anchor
  | { kind: 'diagonal'; room: Id; from: Id; to: Id } // wall start corners (v1.1)
  /** End to end along one straight line made of several walls, e.g. across a nook's mouth. */
  | { kind: 'run'; walls: Id[] };

/** One reading. Several readings of the same target are kept; the newest wins until reconcile lands. */
export interface Measurement {
  id: Id;
  target: MeasureTarget;
  valueMm: Mm;
  source: 'entered' | 'imported';
  /** ISO time. */
  at: string;
  note?: string;
}

/**
 * Distance from a wall to the object, along the wall's inward normal (signed: negative
 * goes behind the wall line). `ref` says what is measured: the object's
 * centre, or its edge nearest the wall.
 */
export interface Anchor {
  wall: Id;
  ref: 'centre' | 'edge';
  /** Where it was dropped or dragged. A measurement on this anchor overrides it. */
  estMm: Mm;
}

export type ParamValue = number | string | boolean;

export interface PlacedObject {
  id: Id;
  parent: Id; // room
  order: string;
  name: string;
  /** "fan.ceiling@1" */
  def: string;
  preset?: string;
  params: Record<string, ParamValue>;
  rot: 0 | 90 | 180 | 270;
  /** Drawing order on the plan where items overlap: higher is on top. Unset: furniture 0, the rest 1. */
  layer?: number;
  /**
   * A line item (an LED strip): its points in room coordinates, mm. When set it decides where
   * the item is; anchors are kept but unused.
   */
  path?: { pts: { x: Mm; y: Mm }[]; closed?: boolean };
  /** Two anchors on non-parallel walls. */
  anchors: [Anchor, Anchor];
  /** The 2D-complete rule: enough to draw and check this object without its definition. */
  snapshot: PlanSnapshot;
}

/** Shapes in object-local mm, centre at the origin, before rotation. */
export type Shape =
  | { circle: { r: Mm; cx?: Mm; cy?: Mm } }
  | { rect: { w: Mm; d: Mm; cx?: Mm; cy?: Mm } }
  | { points: { x: Mm; y: Mm }[] };

export interface PlanSnapshot {
  footprint: Shape;
  zones: Record<string, Shape>;
  tags: string[];
  label: string;
  symbol?: string;
  /** Height of the body and its bottom above the floor, for the 3D fallback box. */
  heightMm: Mm;
  elevMm: Mm;
}

/**
 * A saved arrangement of one room's items: the items as they were, their measured
 * distances, and where each sat (so a restore can still place an item if a wall it was
 * anchored to has since been redrawn). Walls are not part of it.
 */
export interface Snapshot {
  id: Id;
  parent: Id; // room
  order: string;
  name: string;
  /** ISO time it was saved. */
  at: string;
  objects: PlacedObject[];
  /** Offset readings of those items. */
  offsets: Measurement[];
  /** Item id → centre in room mm when saved. */
  centres: Record<Id, { x: Mm; y: Mm }>;
}
