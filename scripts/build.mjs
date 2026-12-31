#!/usr/bin/env node
// Builds .claude-plugin/marketplace.json from the local collection repos (only collections in PUBLISHED.tsv, plus the
// web-dev-skills plugins), then README.md, index.html, sitemap.xml, llms.txt and, when the totals change, social.png.
// Usage: node scripts/build.mjs [--check] [--social]
//   --check   write nothing; exit 1 if any generated file is out of date
//   --social  render social.png even if the totals did not change
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { MARKETPLACE_FILE, OSS, buildMarketplace, hasLocal, json, readJson, render, root, totals } from './lib.mjs';

const check = process.argv.includes('--check');
const stale = [];
function write(path, text) {
  const file = join(root, path);
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
  stale.push(path);
  if (check) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const mfile = join(root, MARKETPLACE_FILE);
const before = existsSync(mfile) ? totals(readJson(mfile)) : null;
let marketplace;
if (hasLocal()) {
  marketplace = buildMarketplace();
  write(MARKETPLACE_FILE, json(marketplace));
} else {
  console.log(`Local repos not found in ${OSS}; rendering from the committed ${MARKETPLACE_FILE}.`);
  marketplace = readJson(mfile);
}
for (const [path, text] of Object.entries(render(marketplace))) write(path, text);

const t = totals(marketplace);
const og = join(OSS, '_tools/og-skills.mjs');
if (!check && existsSync(og) && (process.argv.includes('--social') || !existsSync(join(root, 'social.png')) || !before || before.plugins !== t.plugins || before.skills !== t.skills)) {
  const r = spawnSync(process.execPath, [og, '--marketplace', join(root, 'social.png'), String(t.skills), String(t.plugins)], { encoding: 'utf8' });
  if (r.status === 0) stale.push('social.png'); else console.log(`social.png not rendered: ${(r.stderr || r.stdout).trim().split('\n').pop()}`);
}

if (check) {
  if (stale.length) { console.log(`Out of date: ${stale.join(', ')}. Run npm run build.`); process.exit(1); }
  console.log('All generated files are up to date.');
} else {
  console.log(`${t.plugins} plugins, ${t.skills} skills. ${stale.length ? `Wrote ${stale.join(', ')}.` : 'Nothing changed.'}`);
}
