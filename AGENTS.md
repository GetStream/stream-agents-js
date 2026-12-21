# AGENTS.md

Yarn 4 monorepo for the Stream Agents JS SDKs: `@stream-io/stream-agents` (`packages/core`), `@stream-io/stream-agents-react` (`packages/react-sdk`) and `@stream-io/stream-agents-react-native` (`packages/react-native-sdk`). Example apps live in `sample-apps/<platform>/<app>`. See `CONTRIBUTING.md` for the full workflow.

## Changesets (required)

- **Every PR that changes a package under `packages/` must include a changeset**, with the right bump type for each affected package: run `yarn changeset` and commit the `.changeset/*.md` file with the change.
- When the change needs no release (tests, internal refactors), add `yarn changeset --empty` instead.
- PRs that touch no package (CI, docs, root config) need none.
- Write the summary for the changelog reader: what changed for the user of the SDK, not how.
- CI enforces this (`yarn changeset:check`): a PR fails if it changes a public package that none of its changesets names, unless it adds an empty changeset.

## Versioning: stay on 0.x

- All packages are versioned independently and stay on `0.x.y`.
- **Every changeset bumps `patch` by default, breaking changes included.** Use `minor` only when explicitly told to for that change, and never `major`. Say in the summary when a change breaks something; the bump type stays `patch`. CI and the release workflow also reject any version `>= 1.0.0`.
- Never edit `version` fields or `CHANGELOG.md` by hand; the Release workflow does that from the changesets.

## Commands (same as CI)

```bash
yarn install --immutable
yarn lint:ci:all      # ESLint + Prettier, check mode, then the import-cycle guard
yarn build:all        # before typecheck/tests: the views and samples read the core's dist/
yarn typecheck:all
yarn test:scripts
yarn test:ci:all
yarn api:check        # each package's public API vs its api.snapshot.txt (yarn api:snapshot updates it)
yarn changeset:check  # changeset present, no 1.0.0
```

Fix lint and formatting with `yarn lint:all`. Run one workspace's script with `yarn workspace <name> run <script>`.

## Rules

- Node version comes from `.nvmrc` only; don't add `engines` fields.
- Never edit `dist/`, `build/` or generated files by hand.
- Don't add dependencies with install scripts without allowing them in `dependenciesMeta`; don't weaken `.yarnrc.yml` (`enableScripts`, `npmMinimalAgeGate`).
- Shared TypeScript, ESLint and Prettier settings come from `@stream-io/js-config`: tsconfigs `extends` its presets and `eslint.config.mjs` composes its layers; keep only repository-specific overrides here.
- No new warnings: `lint:ci:all` runs with `--max-warnings=0`.
- No new runtime import cycles: `yarn check:cycles` (part of `lint:ci:all`) fails on one, and on an entry of its `ALLOWED` list that a change untied; delete that entry in the same change.
- Never commit to `main` directly; open a PR.
