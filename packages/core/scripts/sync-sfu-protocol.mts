// Copies the SFU protocol code into src/generated/sfu from GetStream/stream-video-js, at the
// commit pinned below. The slim call client behind `./voice` speaks the same protocol as
// stream-video-js, so it uses the very files stream-video-js generated with protobuf-ts rather
// than generating its own from GetStream/protocol: stream-video-js does not record which
// protocol commit its files came from, and a copy cannot drift from what it sends the SFU.
//
// The files are copied as they are, except that relative imports get the `.js` extension this
// package's module resolution needs, and each file gets a header naming where it came from.
// The header includes `@ts-nocheck`: protobuf-ts does not write code that passes this package's
// `noImplicitOverride` and `noUncheckedIndexedAccess`, which stream-video-js does not turn on.
// The types the files export are still checked wherever the call client uses them. Like the
// other generated files, they are left out of ESLint and Prettier.
//
// The files are read from the stream-video-js checkout that `--from <dir>` or
// `STREAM_VIDEO_JS_DIR` names, else `../../stream-video/stream-video-js` beside this repository,
// else from GitHub. `--check` fails when the committed files differ from what the pinned commit
// gives. When bumping the commit, bump it in the plan too: everything in `src/call` is ported
// from that same commit.
//
//     yarn workspace @stream-io/stream-agents run sfu:sync
//     yarn workspace @stream-io/stream-agents run sfu:sync --check
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** stream-video-js `main` (2.0.0-beta line), 2026-12-16. */
export const STREAM_VIDEO_JS_COMMIT =
  '87866c1d906731e1f6b74b5191ecf34403b5589b';

const SOURCE_ROOT = 'packages/client/src/gen';
const FILES = [
  'google/protobuf/struct.ts',
  'google/protobuf/timestamp.ts',
  'video/sfu/models/models.ts',
  'video/sfu/event/events.ts',
  'video/sfu/signal_rpc/signal.ts',
  'video/sfu/signal_rpc/signal.client.ts',
];

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..');
const repo = join(pkg, '..', '..');
const output = join(pkg, 'src', 'generated', 'sfu');
const check = process.argv.includes('--check');

function checkout(): string | undefined {
  const flag = process.argv.indexOf('--from');
  const named =
    flag === -1 ? process.env['STREAM_VIDEO_JS_DIR'] : process.argv[flag + 1];
  if (flag !== -1 && (!named || named.startsWith('--'))) {
    console.error(
      '--from requires the path of a GetStream/stream-video-js checkout',
    );
    process.exit(1);
  }
  const candidates = named
    ? [resolve(named)]
    : [join(repo, '..', '..', 'stream-video', 'stream-video-js')];
  return candidates.find((dir) => existsSync(join(dir, '.git')));
}

async function read(dir: string | undefined, file: string): Promise<string> {
  const path = `${SOURCE_ROOT}/${file}`;
  if (dir) {
    try {
      return execFileSync(
        'git',
        ['show', `${STREAM_VIDEO_JS_COMMIT}:${path}`],
        {
          cwd: dir,
          encoding: 'utf8',
          maxBuffer: 16 * 1024 * 1024,
        },
      );
    } catch {
      console.error(
        `${dir} does not have ${STREAM_VIDEO_JS_COMMIT}: run \`git fetch origin main\` there, or drop --from to read from GitHub`,
      );
      process.exit(1);
    }
  }
  const url = `https://raw.githubusercontent.com/GetStream/stream-video-js/${STREAM_VIDEO_JS_COMMIT}/${path}`;
  const response = await fetch(url);
  if (!response.ok) {
    console.error(`GET ${url}: ${response.status}`);
    process.exit(1);
  }
  return response.text();
}

function vendor(file: string, source: string): string {
  const header =
    `// Copied from GetStream/stream-video-js@${STREAM_VIDEO_JS_COMMIT}\n` +
    `// ${SOURCE_ROOT}/${file} by scripts/sync-sfu-protocol.mts. Do not edit.\n` +
    '// @ts-nocheck\n';
  const body = source.replace(
    /(from\s+')(\.{1,2}\/[^']+?)(?<!\.js)(')/g,
    (_match, open: string, path: string, close: string) =>
      `${open}${path}.js${close}`,
  );
  return header + body;
}

const dir = checkout();
const stale: string[] = [];
for (const file of FILES) {
  const target = join(output, file);
  const text = vendor(file, await read(dir, file));
  if (check) {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== text)
      stale.push(file);
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}

if (check && stale.length > 0) {
  console.error(
    `src/generated/sfu differs from stream-video-js@${STREAM_VIDEO_JS_COMMIT} in:\n  ${stale.join('\n  ')}\nRun \`yarn workspace @stream-io/stream-agents run sfu:sync\`.`,
  );
  process.exit(1);
}
console.log(
  `${check ? 'checked' : 'wrote'} ${FILES.length} files from stream-video-js@${STREAM_VIDEO_JS_COMMIT.slice(0, 9)} (${dir ?? 'GitHub'})`,
);
