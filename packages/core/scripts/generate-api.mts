// Regenerates src/generated/api.ts: the router's HTTP types, read from the OpenAPI spec in a
// checkout of GetStream/Agents (`acceleration/api/openapi.yaml`).
//
// The output is types only: openapi-typescript emits a `paths` map and a `components` map and
// no runtime, so the request code stays hand-written in `src/client` and is typed against the
// spec. WebSockets are not generated either, because OpenAPI stops at the upgrade. Operations
// tagged Staff are left out (`scripts/redocly.yaml`): they are Stream's own, and no customer's
// app can call them.
//
// The Agents checkout is the one `--agents <dir>` or `AGENTS_DIR` names, else `../Agents` or
// `../Vision-Agents` beside this repository. `--check` fails when the committed file differs
// from what the spec generates. After regenerating, write the ids of what the SDK now matches
// to `.sdk_update_log` (see «SDK updates» in Agents' `.claude/skills/sdk/SKILL.md`).
//
//     yarn workspace @stream-io/stream-agents run types:generate
//     yarn workspace @stream-io/stream-agents run types:generate --check
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..');
const repo = join(pkg, '..', '..');
const output = join(pkg, 'src', 'generated', 'api.ts');
const redocly = join(here, 'redocly.yaml');
const specPath = join('acceleration', 'api', 'openapi.yaml');

function agentsDir(): string {
  const flag = process.argv.indexOf('--agents');
  const named =
    flag === -1 ? process.env['AGENTS_DIR'] : process.argv[flag + 1];
  if (flag !== -1 && (!named || named.startsWith('--'))) {
    console.error('--agents requires the path of a GetStream/Agents checkout');
    process.exit(1);
  }
  const candidates = named
    ? [resolve(named)]
    : [join(repo, '..', 'Agents'), join(repo, '..', 'Vision-Agents')];
  const found = candidates.find((dir) => existsSync(join(dir, specPath)));
  if (!found) {
    console.error(
      `no ${specPath} in ${candidates.join(' or ')}: pass --agents <dir> or set AGENTS_DIR`,
    );
    process.exit(1);
  }
  return found;
}

const spec = join(agentsDir(), specPath);

// The CLI is run with this Node rather than through `yarn`, which needs a shell on Windows.
const manifest = createRequire(import.meta.url).resolve(
  'openapi-typescript/package.json',
);
const cli = join(
  dirname(manifest),
  (
    JSON.parse(readFileSync(manifest, 'utf8')) as {
      bin: Record<string, string>;
    }
  ).bin['openapi-typescript'] as string,
);

const header = `/**
 * Generated from GetStream/Agents acceleration/api/openapi.yaml. Do not edit.
 *
 * Regenerate with \`yarn workspace @stream-io/stream-agents run types:generate\`.
 */

`;

const generated =
  header +
  execFileSync(
    process.execPath,
    [
      cli,
      spec,
      '--redocly',
      redocly,
      '--export-type',
      '--immutable',
      '--alphabetize',
      // A field the spec gives a default is one the caller may leave out, and the router fills
      // it in. Generated non-nullable it would be required on the way in, so every session
      // request would have to spell out the defaults it wanted.
      '--default-non-nullable',
      'false',
    ],
    // The types outgrew execFileSync's 1 MiB default buffer.
    {
      cwd: pkg,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: 64 * 1024 * 1024,
    },
  );

const shown = relative(repo, output);

if (process.argv.includes('--check')) {
  const stored = readFileSync(output, 'utf8');
  if (stored !== generated) {
    console.error(`${shown} is out of step with ${spec}; run types:generate`);
    process.exit(1);
  }
  console.log(`${shown} is in step with ${spec}`);
} else {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, generated);
  console.log(`regenerated ${shown} from ${spec}`);
}
