// Shared code for build.mjs and validate.mjs.
// Local data: the collection repos in OSS_DIR (default C:/laragon/www/oss). Generated files are rendered from
// .claude-plugin/marketplace.json alone, so the up-to-date check also works where the local repos are absent (CI).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const OSS = process.env.OSS_DIR ?? 'C:/laragon/www/oss';
export const owner = 'asimcreative';
export const repoName = 'agent-skills';
// "agent-skills" is a reserved marketplace name in Claude Code, so the marketplace itself is named after the owner.
export const marketplaceName = 'asimcreative';
export const gh = `https://github.com/${owner}/${repoName}`;
export const site = `https://${owner}.github.io/${repoName}/`;
export const author = { name: 'Muhammad Asim Saleem', url: 'https://www.asimsaleem.dev' };
export const accent = '#0c6b4e';
export const MARKETPLACE_FILE = '.claude-plugin/marketplace.json';

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const hasLocal = () => existsSync(join(OSS, '_skills-template/PUBLISHED.tsv'));
export const countSkills = (dir) => (existsSync(dir) ? readdirSync(dir).filter((s) => existsSync(join(dir, s, 'SKILL.md'))).length : 0);
export const stripCount = (d) => d.replace(/\s*\d+ skills\.$/, '');
export const statedCount = (d) => Number((d.match(/(\d+) skills\.$/) ?? [])[1]);

// Published collections, in file order, without duplicates.
export function published() {
  const names = readFileSync(join(OSS, '_skills-template/PUBLISHED.tsv'), 'utf8').split(/\r?\n/).map((l) => l.split('\t')[1]?.trim()).filter(Boolean);
  return [...new Set(names)];
}

// Builds the marketplace object from the local repos. Throws on missing data rather than guessing.
export function buildMarketplace() {
  const plugins = [];
  for (const name of published().sort()) {
    const dir = join(OSS, name);
    const pj = join(dir, '.claude-plugin/plugin.json');
    if (!existsSync(pj) || !existsSync(join(dir, 'repo.json'))) throw new Error(`${name}: listed in PUBLISHED.tsv but ${dir} has no repo.json or .claude-plugin/plugin.json`);
    const plugin = readJson(pj);
    const repo = readJson(join(dir, 'repo.json'));
    const skills = countSkills(join(dir, 'skills'));
    plugins.push({
      name: plugin.name,
      displayName: repo.title,
      description: `${stripCount(plugin.description)} ${skills} skills.`,
      source: { source: 'github', repo: `${owner}/${name}` },
      author: plugin.author ?? author,
      homepage: `https://${owner}.github.io/${name}/`,
      repository: `https://github.com/${owner}/${name}`,
      license: plugin.license ?? 'MIT',
      keywords: plugin.keywords ?? [],
      category: repo.category ?? 'productivity',
      metadata: { group: 'collection', skills },
    });
  }
  // web-dev-skills: one plugin per folder under plugins/, fetched with a sparse git-subdir checkout.
  const wd = join(OSS, 'web-dev-skills');
  const titles = Object.fromEntries(readFileSync(join(wd, 'catalog/skills.txt'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('# ')).map((l) => l.slice(2).split(' | ').map((x) => x.trim())).map(([id, title]) => [id, title]));
  for (const entry of readJson(join(wd, MARKETPLACE_FILE)).plugins) {
    const path = entry.source.replace(/^\.\//, '');
    const dir = join(wd, path);
    const plugin = readJson(join(dir, '.claude-plugin/plugin.json'));
    const skills = countSkills(join(dir, 'skills'));
    const page = existsSync(join(wd, '_site', plugin.name, 'index.html')) ? `${plugin.name}/` : '';
    plugins.push({
      name: plugin.name,
      displayName: `Web dev: ${titles[plugin.name] ?? plugin.name}`,
      description: `${stripCount(plugin.description)} ${skills} skills.`,
      source: { source: 'git-subdir', url: `https://github.com/${owner}/web-dev-skills.git`, path },
      author: plugin.author ?? author,
      homepage: `https://${owner}.github.io/web-dev-skills/${page}`,
      repository: `https://github.com/${owner}/web-dev-skills`,
      license: plugin.license ?? 'MIT',
      category: entry.category ?? 'development',
      metadata: { group: 'web-dev', skills },
    });
  }
  const t = totals({ plugins });
  return {
    name: marketplaceName,
    description: `Free agent skill collections by Muhammad Asim Saleem in one place: ${t.plugins} plugins with ${t.skills} skills. Add it once, then install any collection by name.`,
    owner: author,
    plugins,
  };
}

export const totals = (m) => ({ plugins: m.plugins.length, skills: m.plugins.reduce((a, p) => a + (p.metadata?.skills ?? 0), 0) });
export const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cell = (s) => String(s).replace(/\|/g, '\\|');
const install = (p) => `/plugin install ${p.name}@${marketplaceName}`;
const host = (u) => u.replace(/^https:\/\//, '').replace(/\/$/, '');

// Renders README.md, index.html, sitemap.xml and llms.txt from the marketplace object.
export function render(m) {
  const t = totals(m);
  const groups = [
    { id: 'collections', title: 'Subject collections', intro: 'Each collection is its own GitHub repository with its own website.', items: m.plugins.filter((p) => p.metadata?.group === 'collection') },
    { id: 'web-dev', title: 'Web development', intro: 'These plugins come from the web-dev-skills repository, one plugin per topic.', items: m.plugins.filter((p) => p.metadata?.group === 'web-dev') },
  ].filter((g) => g.items.length);
  const first = m.plugins.some((p) => p.name === 'seo-skills') ? 'seo-skills' : m.plugins[0]?.name;
  const lead = `Agent Skills is one Claude Code plugin marketplace for every free skill collection by Muhammad Asim Saleem: ${t.plugins} plugins with ${t.skills} skills. Add the marketplace once, then install any collection by name.`;

  const table = (g) => `## ${g.title} (${g.items.length})

${g.intro}

| Plugin | Skills | What it covers | Install | Website |
| --- | --- | --- | --- | --- |
${g.items.map((p) => `| [${p.name}](${p.repository}${g.id === 'web-dev' ? `/tree/main/${p.source.path}` : ''}) | ${p.metadata.skills} | ${cell(stripCount(p.description))} | \`${install(p)}\` | [${host(p.homepage)}](${p.homepage}) |`).join('\n')}
`;

  const readme = `# Agent Skills: one Claude Code marketplace with ${t.skills} free skills in ${t.plugins} plugins

**${lead}**

[![CI](${gh}/actions/workflows/ci.yml/badge.svg)](${gh}/actions/workflows/ci.yml) [![Plugins: ${t.plugins}](https://img.shields.io/badge/plugins-${t.plugins}-0c6b4e.svg)](#subject-collections-${groups[0]?.items.length ?? 0}) [![Skills: ${t.skills}](https://img.shields.io/badge/skills-${t.skills}-0c6b4e.svg)](#install) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Browse the collections on the website](${site})**

[![Watch the demo video](docs/poster.png)](${site}docs/demo.mp4)

**[Watch the demo video](${site}docs/demo.mp4)** (47 seconds, no sound, with subtitles)

If these skills save you time, a ⭐ star on GitHub helps other people find them.

## Install

In Claude Code, add the marketplace once:

\`\`\`text
/plugin marketplace add ${owner}/${repoName}
\`\`\`

Then install any plugin from the tables below by its name. The marketplace is named \`${marketplaceName}\`, so every install name ends in \`@${marketplaceName}\`:

\`\`\`text
/plugin install ${first}@${marketplaceName}
\`\`\`

On Claude Code v2.1.275 or later you can also add the marketplace and install a plugin in one command:

\`\`\`text
/plugin install ${first} --marketplace ${owner}/${repoName}
\`\`\`

From your shell, the same two steps are:

\`\`\`bash
claude plugin marketplace add ${owner}/${repoName}
claude plugin install ${first}@${marketplaceName}
\`\`\`

To see new collections after they are added here, refresh the marketplace with \`/plugin marketplace update ${marketplaceName}\`.

For other agents that support Agent Skills, install a collection straight from its own repository, for example \`npx skills add ${owner}/${first}\`.

${groups.map(table).join('\n')}
## How it works

This repository holds only the list in [\`${MARKETPLACE_FILE}\`](${MARKETPLACE_FILE}). Each subject collection entry points to that collection's own GitHub repository, and each web development entry points to one folder inside web-dev-skills. Claude Code downloads the skills from there when you install a plugin.

A collection is listed here once it is public. New collections are added as they are published.

## Build and test

The list is built from the local copies of the collection repositories. \`npm run build\` reads the published list and each collection's plugin files, counts the skills, and writes \`marketplace.json\`, this README, the website, \`sitemap.xml\` and \`llms.txt\`. \`npm test\` checks \`marketplace.json\` against the documented fields, checks that the generated files are up to date, and runs \`claude plugin validate .\` when the Claude Code CLI is installed.

## License

[MIT](LICENSE). Made by [Muhammad Asim Saleem](https://www.asimsaleem.dev). See also [every skill in one list](https://${owner}.github.io/skills/).
`;

  const title = `Agent Skills: a Claude Code plugin marketplace with ${t.skills} free skills in ${t.plugins} plugins`;
  const card = (p) => `<article class="card" data-text="${esc(`${p.name} ${p.displayName} ${p.description}`.toLowerCase())}"><h3><a href="${p.homepage}">${esc(p.displayName)}</a></h3><div class="name">${p.name} · ${p.metadata.skills} skills</div><p>${esc(stripCount(p.description))}</p><pre><code>${install(p)}</code></pre><div class="links"><a href="${p.homepage}">Website</a> · <a href="${p.repository}${p.metadata.group === 'web-dev' ? `/tree/main/${p.source.path}` : ''}">Code</a></div></article>`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'SoftwareSourceCode', name: 'Agent Skills', description: lead, codeRepository: gh, url: site, license: 'https://opensource.org/licenses/MIT', author: { '@type': 'Person', ...author }, isAccessibleForFree: true },
    { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Agent Skills: all plugins', numberOfItems: t.plugins, itemListElement: m.plugins.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: p.homepage, name: p.displayName })) },
  ];
  const favicon = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23${accent.slice(1)}'/%3E%3Cpath d='M9 17l5 5 9-12' stroke='white' stroke-width='3.5' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(lead)}">
<meta name="author" content="${author.name}">
<link rel="canonical" href="${site}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Agent Skills">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(lead)}">
<meta property="og:url" content="${site}">
<meta property="og:image" content="${site}social.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Agent Skills: ${t.skills} skills in ${t.plugins} plugins">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${site}social.png">
<link rel="icon" href="${favicon}">
<link rel="sitemap" type="application/xml" href="${site}sitemap.xml">
<link rel="stylesheet" href="style.css">
<script type="application/ld+json">${JSON.stringify(ld).replaceAll('<', '\\u003c')}</script>
</head>
<body>
<header class="hero"><div class="wrap">
<h1>${esc(title)}</h1>
<p>${esc(lead)}</p>
<div class="actions"><a class="btn" href="${gh}">View on GitHub</a><a class="btn ghost" href="#plugins">Browse the plugins</a></div>
</div></header>
<main class="wrap">
<section>
<h2>Install</h2>
<div class="install">
<div><p>In Claude Code, add the marketplace once:</p><pre><code>/plugin marketplace add ${owner}/${repoName}</code></pre></div>
<div><p>Then install any plugin by name:</p><pre><code>/plugin install ${first}@${marketplaceName}</code></pre></div>
</div>
<p>From your shell: <code>claude plugin marketplace add ${owner}/${repoName}</code>, then <code>claude plugin install ${first}@${marketplaceName}</code>. To see new collections later, run <code>/plugin marketplace update ${marketplaceName}</code>.</p>
</section>
<section id="plugins">
<h2>All ${t.plugins} plugins</h2>
<input class="search" type="search" placeholder="Search the plugins" aria-label="Search the plugins">
${groups.map((g) => `<h3 class="group" id="${g.id}">${g.title} (${g.items.length})</h3>
<p>${esc(g.intro)}</p>
<div class="grid">
${g.items.map(card).join('\n')}
</div>`).join('\n')}
</section>
<section>
<h2>How it works</h2>
<p>This repository holds only the list. Each subject collection entry points to that collection's own GitHub repository, and each web development entry points to one folder inside web-dev-skills. Claude Code downloads the skills from there when you install a plugin. A collection is listed here once it is public.</p>
</section>
</main>
<footer class="wrap">MIT license. Made by <a href="${author.url}">${author.name}</a>. More: <a href="https://${owner}.github.io/skills/">every agent skill in one list</a>, <a href="https://${owner}.github.io/">all projects</a>.</footer>
<script>
const q=document.querySelector('.search'),cards=[...document.querySelectorAll('.card')];
q.addEventListener('input',()=>{const v=q.value.trim().toLowerCase();for(const c of cards)c.hidden=v&&!c.dataset.text.includes(v);});
</script>
</body>
</html>
`;

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${site}</loc></url>
</urlset>
`;

  const llms = `# Agent Skills

> ${lead}

Source: ${gh}
Website: ${site}
License: MIT
Author: ${author.name} (${author.url})

## Install

In Claude Code: \`/plugin marketplace add ${owner}/${repoName}\`, then \`/plugin install <plugin>@${marketplaceName}\`.

${groups.map((g) => `## ${g.title}

${g.items.map((p) => `- [${p.displayName}](${p.homepage}): ${p.description} Install: \`${install(p)}\`. Source: ${p.repository}${g.id === 'web-dev' ? `/tree/main/${p.source.path}` : ''}`).join('\n')}
`).join('\n')}`;

  return { 'README.md': readme, 'index.html': html, 'sitemap.xml': sitemap, 'llms.txt': llms };
}
