#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defs as builtin } from '@debkosh/naksha-defs';
import type { ItemDef } from '@debkosh/naksha-core';
import { checkAll } from './check.js';
import { indexHtml } from './svg.js';

// usage: naksha-defcheck [--out dir] [extra-def.json ...]
const args = process.argv.slice(2);
let out = 'out/defcheck';
const files: string[] = [];
for (let i = 0; i < args.length; i++) { if (args[i] === '--') continue; if (args[i] === '--out') out = args[++i]!; else files.push(args[i]!); }
const extra = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as ItemDef);
const { errors, warnings, cases } = checkAll([...(builtin as ItemDef[]), ...extra]);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), indexHtml(cases, errors, warnings));
console.log(`${cases.length} cases drawn · ${warnings.length} notes at range limits · ${errors.length} errors`);
for (const e of errors) console.error(`ERROR ${e}`);
console.log(`report: ${resolve(out, 'index.html')}`);
process.exit(errors.length ? 1 : 0);
