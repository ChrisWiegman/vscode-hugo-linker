# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run compile          # TypeScript compile (output to out/)
npm run watch            # Watch mode
npm run lint             # ESLint
npm test                 # Compile + unit tests (Mocha, no VS Code host)
npm run test:extension   # Integration tests (requires VS Code host)
make package             # Build .vsix for distribution
```

To run a single unit test, use Mocha's `--grep` flag:

```bash
npx mocha --grep "parsePages"
```

`npm run test:extension` builds a throwaway site in `.vscode-test/workspace` with a fake `hugo` script, so Hugo isn't needed. One test types into the editor and is skipped when the VS Code window loses focus.

## Architecture

The extension is a completion provider for the target of inline markdown links. Files that import `vscode` are kept apart from those that don't, so the logic can be unit tested.

- `hugoSite.ts` (no `vscode`): finds the site root and parses the CSV of `hugo list all` into pages. Also reads descriptions from frontmatter.
- `linkContext.ts` (no `vscode`): decides whether the cursor is in an internal link target and which text to replace.
- `pageIndex.ts`: runs Hugo and caches the pages of each site. A file watcher only marks a site stale. Hugo runs again the next time a link is started.
- `manager.ts`: uses the pages of Hugo Manager when it's installed. Only its `getApi(1)` may be used.
- `linkProvider.ts`: turns pages into completion items. Descriptions are read from disk only for the selected item.

**Permalinks always come from Hugo.** Don't work them out from filenames or frontmatter, as sites can configure them in too many ways.

**Space is a trigger character on purpose.** It keeps suggestions available while typing a title of several words. The provider must stay cheap when the cursor isn't in a link, as it is called for every space typed.

## Commits

- Commit directly to `main`. Commit or push only when asked.
- One logical change per commit, with its tests, README updates and changelog entry included.
- Subject: a short imperative sentence in sentence case with no prefix, such as "Detect every Hugo config file name". Add a body only when the reason isn't obvious.
- End AI-assisted commits with a `Co-Authored-By` trailer naming the model.
- `npm run lint`, `npm test` and `npm run test:extension` must pass first.

## Changelog

Every change a user would notice needs a [Changie](https://changie.dev) entry. Never edit `CHANGELOG.md` or released files in `.changes/` by hand.

```bash
npx changie new --interactive=false --kind "Features" --body "Describe the change for users"
```

Kinds are listed in `.changie.yaml`: Breaking Changes, Security Fixes, Features, Bug Fixes and Chores.

## Releases

Only release when asked.

1. `make changelog <version>` batches the entries and updates `CHANGELOG.md`.
2. Set the same version in `package.json` and `package-lock.json`.
3. Commit as "Preparing release <version>".
4. Tag the commit with the bare version, with no leading `v`. Pushing the tag runs the tests, creates the GitHub release and publishes to the Marketplace, which trusts `release.yml` through a trusted publishing policy, so no token is needed.

## Dependencies

Keep dependencies and `engines.vscode` current for security. Don't lower the minimum VS Code version for wider compatibility.
