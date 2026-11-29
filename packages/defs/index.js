import fan from './defs/fan.ceiling.json' with { type: 'json' };
import pendantBase from './defs/pendant.base.json' with { type: 'json' };
import pendantLinear from './defs/pendant.linear.json' with { type: 'json' };
import light from './defs/light.ceiling.json' with { type: 'json' };
import point from './defs/point.ceiling.json' with { type: 'json' };
import box from './defs/furniture.box.json' with { type: 'json' };
import clearance from './rules/clearance.json' with { type: 'json' };

export const defs = [fan, pendantBase, pendantLinear, light, point, box];
export const rules = [...clearance];
