import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* Each build is a release: its id goes into sw.js (so the service worker changes and the app updates) and version.json. */
function release(): Plugin {
  let sha = 'dev';
  try { sha = execSync('git rev-parse --short HEAD').toString().trim(); } catch { /* not a git checkout */ }
  const id = `${sha}-${Date.now().toString(36)}`;
  let out = 'dist';
  return {
    name: 'naksha-release',
    configResolved(c) { out = resolve(c.root, c.build.outDir); },
    config: () => ({ define: { __RELEASE__: JSON.stringify(id) } }),
    closeBundle() {
      const f = resolve(out, 'sw.js');
      try { writeFileSync(f, readFileSync(f, 'utf8').replace(/__BUILD__/g, id)); } catch { /* no sw.js */ }
      writeFileSync(resolve(out, 'version.json'), JSON.stringify({ release: id }) + '\n');
    },
  } as Plugin;
}

export default defineConfig({ plugins: [vue(), release()] });
