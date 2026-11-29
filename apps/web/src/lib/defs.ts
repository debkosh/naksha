import { Registry, type ItemDef, type Rule } from '@debkosh/naksha-core';
import { defs, rules as rawRules } from '@debkosh/naksha-defs';

export const registry = new Registry(defs as ItemDef[]);
export const rules = rawRules as Rule[];

/** What the "add item" menu offers: every placeable definition, then its presets. */
export const catalogue = registry.ids()
  .map((id) => registry.get(id))
  .filter((d) => !d.abstract)
  .map((d) => ({ id: d.id, name: d.name, category: d.category, presets: Object.entries(d.presets).map(([k, p]) => ({ key: k, label: p.label ?? k })) }));
