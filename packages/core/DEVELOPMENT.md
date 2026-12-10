# Working on @stream-io/stream-agents

How to build, test and release this package. For using it, see the [README](./README.md).

The package is a workspace of the repository's Yarn workspace, with the sample apps that use
it (`package.json` and `yarn.lock` at the repository root, the apps in `sample-apps/`). Install from anywhere in the
repository with `yarn install`; the `yarn` you already have runs the release committed under
`.yarn/releases`, so Corepack is not needed. Then, here:

```bash
yarn test                           # typecheck, then the suite
yarn test:local                     # against a router running on this machine
yarn test:qa                        # against the hosted deployments
yarn test:integration               # device posture and one Stream connection, see below
yarn build                          # dist/, what gets published
yarn dev                            # build, then rebuild dist/ and its types on every change
yarn example build/examples/voice.js
```

The sample apps depend on this package as `workspace:*`, so they run its `dist/`, not a
release: `yarn dev` here next to an app's own dev server is
the loop for a change that spans both. Yarn does not install a package version published less
than two days ago (`npmMinimalAgeGate` in `.yarnrc.yml`).

The generated types (`src/generated/`) are committed, so installing the package needs no code
generation. Their sources live in the [GetStream/Agents](https://github.com/GetStream/Agents)
repository: `src/generated/api.ts` is written from `acceleration/api/openapi.yaml` and
`src/generated/a2ui.ts` from `sdks/go/agents/a2ui`. Regenerating them from this repository is
not set up yet.

The tests run against a real HTTP server and a real WebSocket upgrade rather than a stubbed
`fetch`, so what they exercise is the request this SDK actually puts on the wire.

`yarn test` is hermetic and is what CI runs, once with the `stream-chat` 10 the lockfile has,
once with the newest 9 and once with the newest 10. To run it against 9 here:
`yarn add -D 'stream-chat@^9'`, then `yarn test`, then `git checkout package.json ../../yarn.lock`
and `yarn install` to go back. The two
live suites are not part of it and are not in CI: they talk to a deployment, and they skip
rather than fail when there is none to
talk to — a laptop with no router up, or a checkout with no credentials, is not a broken
build. `test:local` wants a router on `LOCAL_ACCELERATION_URL`, default
`http://127.0.0.1:8098`. `test:qa` wants `STREAM_API_KEY` and `STREAM_API_SECRET`, and
reaches `QA_ACCELERATION_URL`, which it skips without, and `QA_DOCS_SEARCH_URL`. They are the only place
the claims above are checked against a real backend rather than against a test one, which
is worth running before trusting any of them: three of them are `todo` there today, each
naming what the deployment does instead.

`test:integration` checks the two promises a client SDK makes. A device holding a user's token
is refused every server-side operation (minting a call or chat token, claiming a guest,
configs, sync, simulations, memories, the dispatch socket) with a 403 `server_side_only`. And
however many sessions ask, there is one Stream Chat and one Stream Video socket for the user,
none at all beside a `StreamChat` the app handed over with `client.use`, nobody left online
after `client.disconnect()`, and no push device but the app's own. Sockets are counted off
Node's diagnostics channels, so they are the connections that actually left the process.

The posture half needs a router that verifies credentials, which the Docker one in proxy mode
does not. Mint a key against its Postgres and run a second router in `api_key` mode beside it,
from a [GetStream/Agents](https://github.com/GetStream/Agents) checkout:

```bash
cd acceleration && set -a && source ../.env && set +a
export ROUTER_POSTGRES_DSN='postgres://postgres:postgres@localhost:55432/model_router?sslmode=disable' ROUTER_REDIS_ADDR=localhost:56379
go run ./cmd/router keys create --app-name sdk-suite      # prints the key and secret once
ROUTER_ADDR=:8099 ROUTER_AUTH_MODE=api_key ROUTER_PUBLIC_URL=http://localhost:8099 go run ./cmd/router
```

Then `INTEGRATION_ROUTER_KEY=vak_live_… INTEGRATION_ROUTER_SECRET=vas_live_… yarn
test:integration` (`INTEGRATION_ROUTER_URL` defaults to `http://localhost:8099`). The Stream
half wants the Docker router on `STREAM_ACCELERATION_URL` with `STREAM_ACCELERATION_CUSTOMER_ID`,
`STREAM_API_KEY` and `STREAM_API_SECRET`, all read from `.env`. Each half skips without its own.
Run it from a shell without `.env` sourced, or `yarn test` reads the same variables and fails.

They hold real conversations, so they spend the app's daily token allowance, and run often
enough they will spend all of it. A test that finds it gone skips saying so rather than
reporting the deployment broken — worth recognising in the output, because everything else
still passes and only the one test that needed an answer steps aside.

## Releasing

Releases are cut with [Changesets](https://github.com/changesets/changesets): every pull request
that changes this package adds a changeset (`yarn changeset` at the repository root), and the
**Release** workflow, run by hand from `main`, versions, publishes and tags the packages that have
pending changesets. The package is released only as 0.x.y: a breaking change is a `minor`,
everything else a `patch`. See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the details.

It publishes with npm trusted publishing, so there is no token: npmjs.com trusts GitHub Actions
for `GetStream/stream-agents-js`, workflow `release.yml`.

The Release workflow builds the packages after `changeset version` has set their versions, then
publishes them (Yarn runs no `prepublishOnly`). Vite (`vite.config.ts`) builds `dist/`, one
module per source file, and `tsc` writes the declarations beside them. The build writes the
version in `package.json` into `VERSION`, the release every request from Node names in its
`User-Agent`. The source names it `__SDK_VERSION__`; run through `tsc` alone, as the tests and
examples are, `VERSION` is `0.0.0-development`.
