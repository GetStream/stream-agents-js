@AGENTS.md

## Changesets (required)

Every PR that changes a package under `packages/` must include a changeset (`yarn changeset`) with the right bump type for each affected package, or `yarn changeset --empty` when no release is needed. Every changeset bumps `patch` by default, breaking changes included; `minor` only when explicitly told to for that change, never `major`. CI fails a PR that changes a package none of its changesets names.
