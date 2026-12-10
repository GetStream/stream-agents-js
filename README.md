# Stream Agents JS SDKs

The official JavaScript, React and React Native SDKs for [Stream Agents](https://getstream.io/agents/): text and voice AI agents built on Stream.

## Packages

| Package                                 | Folder                      | Description                                        |
| --------------------------------------- | --------------------------- | -------------------------------------------------- |
| `@stream-io/stream-agents`              | `packages/core`             | Core client for browsers, Node.js and React Native |
| `@stream-io/stream-agents-react`        | `packages/react-sdk`        | React components and hooks                         |
| `@stream-io/stream-agents-react-native` | `packages/react-native-sdk` | React Native components, hooks and native modules  |

## Sample apps

| App                      | Folder                                            | Shows                                         |
| ------------------------ | ------------------------------------------------- | --------------------------------------------- |
| `travel-support-js`      | `sample-apps/node/travel-support-js`              | A text agent from Node.js, with the core      |
| `react-assistant`        | `sample-apps/react/react-assistant`               | The web assistant, with the React SDK         |
| `react-native-assistant` | `sample-apps/react-native/react-native-assistant` | The same assistant, with the React Native SDK |
| `crew-assistant`         | `sample-apps/react-native/crew-assistant`         | A shift assistant for restaurant crews        |

The agents and backends these apps talk to live in [GetStream/Agents](https://github.com/GetStream/Agents); each app's README says how to run them.

## Repository layout

```
packages/      the SDKs, plus shared private tooling (typescript-config)
sample-apps/   example apps, grouped by platform: sample-apps/<platform>/<app>
scripts/       repository scripts (release guards, API snapshots)
.changeset/    pending changesets and the Changesets config
```

## Development

Requires the Node version in `.nvmrc` and any `yarn` binary on your `PATH`: the Yarn release committed under `.yarn/releases` is picked up automatically.

```bash
nvm use
yarn install
```

| Command              | What it does                                       |
| -------------------- | -------------------------------------------------- |
| `yarn build:all`     | Builds every workspace in dependency order         |
| `yarn typecheck:all` | Typechecks every workspace                         |
| `yarn test:ci:all`   | Runs every workspace's tests                       |
| `yarn lint:all`      | ESLint `--fix` and Prettier `--write`              |
| `yarn lint:ci:all`   | ESLint and Prettier in check mode, as CI runs them |
| `yarn changeset`     | Adds a changeset for your change                   |

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the changeset and release workflow.

## License

[Apache-2.0](./LICENSE)
