import { defs as rawDefs, rules as rawRules } from '@debkosh/naksha-defs';
import { Registry, type ItemDef, type Rule } from '../src/index.js';
export const registry = () => new Registry(rawDefs as ItemDef[]);
export const rules = rawRules as Rule[];
