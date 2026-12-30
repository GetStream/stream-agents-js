#!/usr/bin/env node
// Writes src/tokens/StreamTokens.{ios,android}.ts and its fallback StreamTokens.ts from the
// design-system-tokens repository's React Native build, with only the tokens the views read, as
// plain values: nothing is resolved when the app runs.
//
//   yarn sync-tokens [path to design-system-tokens/build/reactnative]
//
// Without a path, the build of a design-system-tokens checkout beside this repository is read.
// To read another token, add its name to COLORS or PRIMITIVES and run it again.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import ts from 'typescript';

const packageDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = path.resolve(
  process.argv[2] ??
    path.join(packageDir, '../../../design-system-tokens/build/reactnative'),
);
const destination = path.join(packageDir, 'src/tokens');

// The semantic colors the views are drawn in, by their names in the design system.
const COLORS = [
  'textPrimary',
  'textSecondary',
  'textTertiary',
  'textDisabled',
  'textOnAccent',
  'textOnInverse',
  'textLink',
  'accentPrimary',
  'accentPrimarySubtle',
  'accentError',
  'accentSuccess',
  'accentWarning',
  'borderCoreDefault',
  'borderCoreSubtle',
  'borderCoreOpacitySubtle',
  'borderCoreStrong',
  'borderUtilityActive',
  'borderUtilityFocused',
  'backgroundCoreApp',
  'backgroundCoreElevation1',
  'backgroundCoreElevation2',
  'backgroundCoreOnElevation',
  'backgroundCoreSurfaceSubtle',
  'backgroundCoreSurfaceDefault',
  'backgroundCoreInverse',
  'backgroundCoreOverlayLight',
  'backgroundCoreScrim',
  'backgroundUtilityDisabled',
  'backgroundUtilityErrorSubtle',
  'backgroundUtilityPressed',
  'backgroundUtilitySelected',
  'backgroundUtilityWarningSubtle',
  'badgeBgError',
  'badgeBgPrimary',
  'badgeBorder',
  'badgeTextOnAccent',
  'buttonDestructiveBg',
  'buttonDestructiveTextOnAccent',
  'buttonPrimaryBg',
  'buttonPrimaryText',
  'buttonPrimaryTextOnAccent',
  'buttonSecondaryBg',
  'buttonSecondaryBorder',
  'buttonSecondaryText',
  'buttonSecondaryTextOnAccent',
  'controlPlayButtonBg',
  'controlRemoveControlBg',
  'controlRemoveControlBorder',
  'controlRemoveControlIcon',
  'inputTextPlaceholder',
  'messageBubbleBgOutgoing',
  'messageBubbleTextOutgoing',
  'shadowColor',
  'systemCaret',
];

// The sizes the views are laid out in, which differ between iOS and Android.
const PRIMITIVES = [
  'radiusMd',
  'radiusLg',
  'radiusXl',
  'spacingXxs',
  'spacingXs',
  'spacingSm',
  'spacingMd',
  'spacingXl',
  'typographyFontSizeXxs',
  'typographyFontSizeXs',
  'typographyFontSizeSm',
  'typographyFontSizeMd',
  'typographyFontSizeLg',
  'typographyLineHeightTight',
  'typographyLineHeightNormal',
  'typographyLineHeightRelaxed',
];

// One generated file's foundations, primitives and semantics, evaluated as the app would.
const load = (file) => {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    exports: module.exports,
    module,
    require: () => ({}),
  });
  return module.exports;
};

// A semantic token's value, following its `$token` references.
const resolve = (semantics, name, seen = new Set()) => {
  if (seen.has(name)) throw new Error(`A cycle at ${name}`);
  const value = semantics[name];
  if (value === undefined) throw new Error(`No token ${name}`);
  if (typeof value === 'string' && value.startsWith('$')) {
    return resolve(semantics, value.slice(1), new Set(seen).add(name));
  }
  return value;
};

const pick = (names, read) =>
  names.map((name) => `  ${name}: ${JSON.stringify(read(name))},`).join('\n');

const write = (platform, file) => {
  const light = load(path.join(source, `light/StreamTokens.${platform}.ts`));
  const dark = load(path.join(source, `dark/StreamTokens.${platform}.ts`));
  const color = (semantics) => (name) => {
    const value = resolve(semantics, name);
    if (typeof value !== 'string') throw new Error(`${name} isn't a color`);
    return value;
  };
  const size = (name) => {
    const value = light.primitives[name];
    if (typeof value !== 'number') throw new Error(`${name} isn't a size`);
    return value;
  };
  const text = `// Written by scripts/sync-tokens.mjs from the design-system-tokens repository's React Native
// build (${platform}). Don't edit it: run \`yarn sync-tokens\`.

export const lightColors = {
${pick(COLORS, color(light.semantics))}
};

export const darkColors: typeof lightColors = {
${pick(COLORS, color(dark.semantics))}
};

export const primitives = {
${pick(PRIMITIVES, size)}
} as const;
`;
  writeFileSync(path.join(destination, file), text.replaceAll('"', "'"));
};

if (!existsSync(path.join(source, 'light'))) {
  console.error(`No React Native build of the design tokens at ${source}`);
  process.exit(1);
}
mkdirSync(destination, { recursive: true });
write('ios', 'StreamTokens.ios.ts');
write('android', 'StreamTokens.android.ts');
// What type-checking and anything without an iOS or Android file read.
write('web', 'StreamTokens.ts');
execFileSync('yarn', ['prettier', '--write', destination], {
  cwd: path.join(packageDir, '../..'),
  stdio: 'inherit',
});
