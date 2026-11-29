import fan from './defs/fan.ceiling.json' with { type: 'json' };
import pendantBase from './defs/pendant.base.json' with { type: 'json' };
import pendantLinear from './defs/pendant.linear.json' with { type: 'json' };
import light from './defs/light.ceiling.json' with { type: 'json' };
import point from './defs/point.ceiling.json' with { type: 'json' };
import strip from './defs/light.strip.json' with { type: 'json' };
import lamp from './defs/light.lamp.json' with { type: 'json' };
import box from './defs/furniture.box.json' with { type: 'json' };
import tv from './defs/tv.wall.json' with { type: 'json' };
import plant from './defs/decor.plant.json' with { type: 'json' };
import sofa from './defs/sofa.modern.json' with { type: 'json' };
import rocker from './defs/chair.rocking.json' with { type: 'json' };
import tvunit from './defs/storage.tvunit.json' with { type: 'json' };
import shoes from './defs/storage.shoecabinet.json' with { type: 'json' };
import clearance from './rules/clearance.json' with { type: 'json' };

export const defs = [fan, pendantBase, pendantLinear, light, point, strip, lamp, box, tv, plant, sofa, rocker, tvunit, shoes];
export const rules = [...clearance];
