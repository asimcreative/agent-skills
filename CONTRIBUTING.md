# Contributing

This repository holds only the list of plugins. The skills live in each collection's own repository, so a fix to a skill belongs there. Every collection's README links to its repository.

## Report a problem with the list

Open an issue if an install command fails, a link is broken, or a count looks wrong. Include the command you ran and the message you saw.

## Change the list

1. Do not edit `.claude-plugin/marketplace.json`, `README.md`, `index.html`, `sitemap.xml` or `llms.txt` by hand. They are generated.
2. Change `scripts/lib.mjs` or `scripts/build.mjs`, then run `npm run build`. The build reads the local copies of the collection repositories.
3. Run `npm test`. It must report 0 problems.

Contributions are released under the MIT license.
