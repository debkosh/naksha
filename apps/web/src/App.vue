<script setup lang="ts">
// Phase 0 stub: proves the core runs in the browser on the sample home. The real app comes in Phase 1.
import { check, formatLength, importRoomSketch, Registry, roomView, solve, wallLabel, type ItemDef, type Rule, type RSFile } from '@debkosh/naksha-core';
import { defs, rules } from '@debkosh/naksha-defs';
import sample from '@debkosh/naksha-defs/samples/home.roomsketch.json';

const project = importRoomSketch(sample as RSFile, new Registry(defs as ItemDef[]));
const findings = check(project, rules as Rule[]);
const rooms = project.rooms.map((r) => {
  const v = roomView(project, r.id), s = solve(v);
  return {
    name: r.name,
    issues: s.issues.length,
    walls: v.walls.map((w, i) => ({ label: wallLabel(i, v.walls.length), ...s.values.get(w.id)! })),
  };
});
const cm = (mm: number | null) => (mm == null ? '?' : formatLength(mm, 'cm'));
</script>

<template>
  <main>
    <h1>Naksha</h1>
    <p class="sub">Measure-first room planner. Work in progress: this page runs the solver on the sample home.</p>
    <section v-for="r in rooms" :key="r.name">
      <h2>{{ r.name }} <small>{{ r.issues ? `${r.issues} issue(s)` : 'closes' }}</small></h2>
      <table>
        <tr v-for="w in r.walls" :key="w.label">
          <td>{{ w.label }}</td><td class="n" :class="w.source">{{ cm(w.mm) }}</td><td class="s">{{ w.source }}</td>
        </tr>
      </table>
    </section>
    <section>
      <h2>Clearance checks</h2>
      <ul><li v-for="f in findings" :key="f.subject + f.other" :class="{ bad: !f.ok }">{{ f.ok ? '✓' : '✗' }} {{ f.message }}</li></ul>
    </section>
    <footer><a href="https://github.com/debkosh/naksha">Source</a> · Apache-2.0</footer>
  </main>
</template>

<style>
:root { color-scheme: light dark; --ink: light-dark(#1c2026, #e7e9ec); --mut: light-dark(#6b7380, #98a1ac); --blue: light-dark(#1b5fd0, #86b4ff); --red: light-dark(#c8371f, #ff7d66); --bg: light-dark(#f6f6f3, #101317); }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 720px; margin: 0 auto; padding: 16px; }
.sub, small, .s, footer { color: var(--mut); }
table { border-collapse: collapse; } td { padding: 2px 12px 2px 0; }
.n { text-align: right; font-variant-numeric: tabular-nums; } .calculated { color: var(--blue); } .unknown { color: var(--mut); }
li.bad { color: var(--red); } ul { padding-left: 18px; }
</style>
