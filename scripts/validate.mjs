#!/usr/bin/env node
// Checks .claude-plugin/marketplace.json against the fields documented in the Claude Code marketplace reference
// (https://code.claude.com/docs/en/plugins/marketplace-reference), checks each source against the local repos when they
// are present, checks that the generated files are up to date, and runs `claude plugin validate .` if the CLI is on PATH
// (or at CLAUDE_BIN).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { MARKETPLACE_FILE, OSS, buildMarketplace, countSkills, hasLocal, json, owner, published, readJson, render, root, statedCount } from './lib.mjs';

const problems = [];
const warnings = [];
const bad = (m) => problems.push(m);
const warn = (m) => warnings.push(m);

// From the marketplace reference: allowed characters, reserved names and known keys.
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const RESERVED_MARKETPLACES = ['claude-code-marketplace', 'claude-code-plugins', 'claude-plugins-official', 'anthropic-marketplace', 'anthropic-plugins', 'agent-skills', 'anthropic-agent-skills', 'life-sciences', 'knowledge-work-plugins', 'claude-for-legal', 'claude-for-financial-services', 'financial-services-plugins', 'first-party-plugins', 'claude-tag-plugins', 'claude-community', 'claude-plugins-community', 'healthcare', 'anthropic-plugin-directory', 'claude-plugin-directory', 'inline', 'builtin', 'skills-dir', 'synced', 'claude-plugin-test', 'constructor', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf'];
const spelling = (s) => s.toLowerCase().replace(/\.$/, '').replace(/[^a-z0-9_]+/g, '-');
const TOP_KEYS = new Set(['$schema', 'name', 'owner', 'plugins', 'description', 'version', 'metadata', 'forceRemoveDeletedPlugins', 'allowCrossMarketplaceDependenciesOn', 'renames']);
const ENTRY_KEYS = new Set(['name', 'source', 'description', 'version', 'category', 'tags', 'strict', 'relevance', 'dependencies', 'engines', 'defaultEnabled', 'displayName', 'metadata', 'headers', 'headersHelper',
  '$schema', 'author', 'homepage', 'repository', 'license', 'keywords', 'network', 'userConfig', 'types', 'channels', 'skills', 'commands', 'agents', 'hooks', 'mcpServers', 'lspServers', 'outputStyles', 'workflows', 'experimental', 'themes']);
const SOURCE_FIELDS = { github: ['repo', 'ref', 'sha'], url: ['url', 'ref', 'sha'], 'git-subdir': ['url', 'path', 'ref', 'sha'], npm: ['package', 'version', 'registry'], archive: ['url', 'sha256'], command: ['command', 'timeout', 'mode'] };
const SOURCE_REQUIRED = { github: ['repo'], url: ['url'], 'git-subdir': ['url', 'path'], npm: ['package'], archive: ['url'], command: ['command'] };
const isUrl = (s) => { try { new URL(s); return true; } catch { return false; } };
const str = (v) => typeof v === 'string' && v.trim() !== '';

const mfile = join(root, MARKETPLACE_FILE);
let m;
try { m = readJson(mfile); } catch (e) { console.log(`${MARKETPLACE_FILE}: ${e.message}`); console.log('1 problem'); process.exit(1); }

// Top level
for (const k of Object.keys(m)) if (!TOP_KEYS.has(k)) warn(`unknown top-level field "${k}"`);
if (!str(m.name)) bad('name: required');
else {
  if (!ID.test(m.name) || m.name.includes('..')) bad(`name "${m.name}": use letters, digits, ".", "_" and "-", starting with a letter or digit, no ".."`);
  if (RESERVED_MARKETPLACES.includes(m.name) || RESERVED_MARKETPLACES.includes(spelling(m.name))) bad(`name "${m.name}" is reserved by Claude Code`);
  if (/^claudeai-/i.test(m.name)) bad(`name "${m.name}": names starting with "claudeai-" are reserved`);
  if (/official/i.test(m.name) && /claude|anthropic/i.test(m.name)) bad(`name "${m.name}" impersonates an official marketplace`);
}
if (!m.owner || typeof m.owner !== 'object' || !str(m.owner.name)) bad('owner.name: required');
if (!str(m.description)) warn('description: missing');
if (!Array.isArray(m.plugins)) bad('plugins: must be an array');
const plugins = Array.isArray(m.plugins) ? m.plugins : [];
if (!plugins.length) bad('plugins: empty');

// Plugin entries
const seen = new Set();
const pub = hasLocal() ? new Set(published()) : null;
plugins.forEach((p, i) => {
  const at = `plugins[${i}]${p?.name ? ` (${p.name})` : ''}`;
  if (!p || typeof p !== 'object') return bad(`${at}: must be an object`);
  for (const k of Object.keys(p)) if (!ENTRY_KEYS.has(k)) warn(`${at}: unknown field "${k}"`);
  if (!str(p.name)) bad(`${at}: name required`);
  else {
    if (!ID.test(p.name)) bad(`${at}: name may use only letters, digits, ".", "_" and "-", starting with a letter or digit`);
    if (/^(claude|anthropic|anthropics|cc-plugin)-/i.test(p.name) || ['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods'].includes(p.name.toLowerCase())) bad(`${at}: name is reserved`);
    else if (/(^|[-_.])(claude|anthropics?)([-_.]|$)/i.test(p.name)) warn(`${at}: name reads as one of Anthropic's own`);
    if (seen.has(p.name)) bad(`${at}: duplicate plugin name`);
    seen.add(p.name);
  }
  if (!str(p.description)) warn(`${at}: description missing`);
  if (p.version !== undefined) warn(`${at}: version set on the entry; plugin.json version takes precedence`);
  if (p.homepage !== undefined && !isUrl(p.homepage)) bad(`${at}: homepage must parse as a URL`);
  if (p.author !== undefined && !str(p.author?.name)) bad(`${at}: author.name required when author is set`);
  if (p.keywords !== undefined && !(Array.isArray(p.keywords) && p.keywords.every((k) => typeof k === 'string'))) bad(`${at}: keywords must be an array of strings`);
  if (p.engines !== undefined) warn(`${at}: engines makes Claude Code v2.0.15 to v2.1.75 reject the whole marketplace`);

  // Source
  const s = p.source;
  if (typeof s === 'string') {
    if (!(s === '.' || s.startsWith('./'))) bad(`${at}: relative source must start with "./"`);
    if (s.includes('..')) bad(`${at}: source path contains ".."`);
    if (s.includes('\\')) bad(`${at}: source path must use forward slashes`);
    if (!existsSync(join(root, s))) bad(`${at}: source path ${s} does not exist`);
  } else if (s && typeof s === 'object' && SOURCE_FIELDS[s.source]) {
    for (const k of Object.keys(s)) if (k !== 'source' && !SOURCE_FIELDS[s.source].includes(k)) bad(`${at}: source field "${k}" is not valid for type ${s.source}`);
    for (const k of SOURCE_REQUIRED[s.source]) if (!str(s[k])) bad(`${at}: source.${k} required for type ${s.source}`);
    if (s.sha !== undefined && !/^[0-9a-f]{40}$/.test(s.sha)) bad(`${at}: source.sha must be a full 40-character lowercase SHA`);
    if (s.source === 'github' && !/^[\w.-]+\/[\w.-]+$/.test(s.repo ?? '')) bad(`${at}: source.repo must be owner/repo`);
    if (s.source === 'git-subdir' && (s.path ?? '').includes('..')) bad(`${at}: source.path contains ".."`);
  } else bad(`${at}: source matches no documented type`);

  // Local repos: the source must exist as a repo with a matching plugin.
  if (!hasLocal() || !s || typeof s !== 'object') return;
  let dir;
  if (s.source === 'github') {
    const [o, r] = s.repo.split('/');
    if (o !== owner) return warn(`${at}: source is outside ${owner}, not checked locally`);
    dir = join(OSS, r);
    if (!existsSync(join(dir, '.git'))) return bad(`${at}: no local git repo at ${dir}`);
    if (!pub.has(r)) bad(`${at}: ${r} is not in PUBLISHED.tsv`);
    const remote = spawnSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).stdout.trim();
    if (!remote.includes(`github.com/${s.repo}`)) bad(`${at}: local repo origin is "${remote}", expected github.com/${s.repo}`);
  } else if (s.source === 'git-subdir') {
    const r = (s.url.match(/github\.com\/[\w.-]+\/([\w.-]+?)(\.git)?$/) ?? [, s.url.split('/').pop()])[1];
    if (!existsSync(join(OSS, r, '.git'))) return bad(`${at}: no local git repo at ${join(OSS, r)}`);
    dir = join(OSS, r, s.path);
  } else return;
  const pj = join(dir, '.claude-plugin/plugin.json');
  if (!existsSync(pj)) return bad(`${at}: ${pj} missing`);
  const plugin = readJson(pj);
  if (plugin.name !== p.name) bad(`${at}: entry name differs from plugin.json name "${plugin.name}"`);
  const n = countSkills(join(dir, 'skills'));
  if (!n) bad(`${at}: no skills in ${join(dir, 'skills')}`);
  if (p.metadata?.skills !== n) bad(`${at}: metadata.skills is ${p.metadata?.skills}, the repo has ${n}`);
  if (statedCount(p.description) !== n) bad(`${at}: description says ${statedCount(p.description)} skills, the repo has ${n}`);
  if (statedCount(plugin.description) && statedCount(plugin.description) !== n) warn(`${at}: its own plugin.json says ${statedCount(plugin.description)} skills, it has ${n}`);
});

// Every published collection is listed, and the file matches what the build would write.
if (hasLocal()) {
  for (const r of pub) if (!seen.has(r)) bad(`${r} is in PUBLISHED.tsv but not in ${MARKETPLACE_FILE}`);
  try { if (json(buildMarketplace()) !== readFileSync(mfile, 'utf8')) bad(`${MARKETPLACE_FILE} is out of date; run npm run build`); } catch (e) { bad(e.message); }
} else console.log(`Local repos not found in ${OSS}; local source checks skipped.`);

// Generated files are up to date with marketplace.json.
for (const [path, text] of Object.entries(render(m))) {
  const file = join(root, path);
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) bad(`${path} is out of date; run npm run build`);
}
for (const f of ['LICENSE', 'CHANGELOG.md', 'CONTRIBUTING.md', 'social.png', 'style.css']) if (!existsSync(join(root, f))) bad(`${f} missing`);
const readme = readFileSync(join(root, 'README.md'), 'utf8');
if (/claude-plugin\/marketplace\.json/.test(readme) === false) warn('README does not mention marketplace.json');

for (const w of warnings) console.log(`warning: ${w}`);
for (const p of problems) console.log(`problem: ${p}`);

// Claude Code's own validator, when installed.
const cli = spawnSync(process.env.CLAUDE_BIN ?? 'claude', ['plugin', 'validate', '.'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' });
if (cli.error || (cli.status !== 0 && /not recognized|not found/i.test(`${cli.stderr}`) && !cli.stdout)) console.log('claude CLI not found on PATH; skipped `claude plugin validate .`');
else {
  console.log(`claude plugin validate . (exit ${cli.status}):`);
  console.log(`${cli.stdout}${cli.stderr}`.trim());
  if (cli.status !== 0) { bad('claude plugin validate failed'); console.log('problem: claude plugin validate failed'); }
}

const counts = { plugins: plugins.length, skills: plugins.reduce((a, p) => a + (p.metadata?.skills ?? 0), 0) };
console.log(`${problems.length} problems, ${warnings.length} warnings, ${counts.plugins} plugins with ${counts.skills} skills checked.`);
process.exit(problems.length ? 1 : 0);
