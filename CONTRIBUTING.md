# Contributing

## Setup

1. Install the Node version in `.nvmrc` (`nvm use`).
2. Have any `yarn` binary on your `PATH` (`npm i -g yarn` or Homebrew). Node 25+ no longer ships Corepack; `.yarnrc.yml`'s `yarnPath` makes whatever `yarn` you run delegate to the Yarn release committed in `.yarn/releases`.
3. `yarn install`.

Dependency install scripts are disabled (`enableScripts: false`). If a new dependency really needs its build step, allow it explicitly in the root `package.json` under `dependenciesMeta.<name>.built: true`. New versions must be 2 days old before Yarn installs them (`npmMinimalAgeGate`).

## Scripts

Run everything from the repository root:

| Command              | What it does                                                       |
| -------------------- | ------------------------------------------------------------------ |
| `yarn build:all`     | Builds every workspace in dependency order                         |
| `yarn build:libs`    | Builds only the publishable packages                               |
| `yarn typecheck:all` | Typechecks every workspace                                         |
| `yarn test:ci:all`   | Runs every workspace's `test-ci` script                            |
| `yarn test:scripts`  | Tests the repository scripts under `scripts/`                      |
| `yarn api:check`     | Checks each package's public API against its `api.snapshot.txt`    |
| `yarn api:snapshot`  | Records each package's public API after a deliberate change        |
| `yarn check:cycles`  | Fails on a runtime import cycle inside a package's `src`           |
| `yarn lint:all`      | ESLint `--fix`, Prettier `--write`, then the import-cycle guard    |
| `yarn lint:ci:all`   | ESLint and Prettier in check mode, then the guard, as CI runs them |
| `yarn changeset`     | Adds a changeset                                                   |

To run a script in one workspace: `yarn workspace <package-name> run <script>`.

A package that wants to take part in the bulk scripts defines `build`, `typecheck`, `test-ci` and `clean` scripts.

## Pull requests

- Branch from `main` and open the PR against `main`.
- CI runs lint, typecheck, tests and the build, and checks for a changeset.

### Changesets

Every PR that changes a package under `packages/` must include a changeset:

```bash
yarn changeset
```

Pick each changed package and its bump type, and write the summary as it should read in the changelog. Commit the generated `.changeset/*.md` file with your change.

If the change needs no release (tests, internal refactors, tooling inside a package), add an empty changeset instead:

```bash
yarn changeset --empty
```

PRs that touch no package (CI, docs, root config) need no changeset.

CI (`yarn changeset:check`) fails a PR that changes a public package none of its changesets names. A changeset for one package does not cover changes to another; an empty changeset opts the whole PR out of releasing.

### Versioning: everything stays on 0.x

The packages are versioned independently and all stay on `0.x.y`:

| Change                          | Bump    |
| ------------------------------- | ------- |
| Breaking change                 | `minor` |
| New feature, fix, anything else | `patch` |

Never pick `major`: it would move the package to `1.0.0`. CI (`yarn changeset:check`) and the release workflow both reject it.

The React and React Native SDKs depend on an exact version of the core (`workspace:*`), so every core release also releases both of them: Changesets gives each a `patch` bump automatically.

## Releasing

Releases are cut by hand with the **Release** workflow (`.github/workflows/release.yml`), from `main`:

1. Run it with **dry run** on (the default). It shows the pending release plan and the version and changelog changes, and publishes nothing.
2. Run it again with **dry run** off. It:
   1. runs `changeset version` (bumps versions, writes changelogs, deletes the consumed changesets) and the 0.x guard. Each changelog entry is filed by its pull request's Conventional Commits title: `feat` under Features, `fix` under Bug Fixes, `perf` under Performance Improvements, anything else under Other Changes, and a `minor` changeset under BREAKING CHANGES,
   2. commits `chore(release): version packages` to `main`,
   3. publishes the bumped packages to npm with `changeset publish` (Yarn rewrites `workspace:` ranges; npm trusted publishing with provenance, no token),
   4. pushes a `<package>@<version>` tag for each published package. A second job, `announce`, then creates a GitHub release per tag and comments on the pull requests the release includes and the issues they closed, labelling them `released`. If it fails, **Re-run failed jobs** repeats only `announce`, which posts only what is missing.

The workflow needs the `npm-release` environment, an npm trusted-publisher entry for `release.yml` on each package, and permission to push to `main`.
