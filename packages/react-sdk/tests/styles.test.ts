// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { SET_BY_THE_VIEWS } from './glowProperties.js';

// Set on the elements by the composer's views: each card's or thumbnail's place in its stagger,
// and how far a scroll has flown the starters out; and a photo's or a video's ratio, by its message.
const SET_BY_THE_COMPOSER: ReadonlySet<string> = new Set([
  '--str-agents__fan-t',
  '--str-agents__index',
  '--str-agents__media-ratio',
]);

const STYLES = new URL('../src/styles/', import.meta.url);
const css = readdirSync(STYLES)
  .filter((file) => file.endsWith('.css'))
  .sort()
  .map((file) => readFileSync(new URL(file, STYLES), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

describe('the stylesheet', () => {
  it('defines every custom property it reads, but those the views set', () => {
    const defined = new Set(
      [...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1] ?? ''),
    );
    const read = new Set(
      [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1] ?? ''),
    );

    // A token read but defined nowhere leaves its property unset, which a view shows as
    // transparent or the browser's default: the missing piece of a theme.
    const undefinedTokens = [...read].filter(
      (name) =>
        !defined.has(name) &&
        !SET_BY_THE_VIEWS.has(name) &&
        !SET_BY_THE_COMPOSER.has(name),
    );
    expect(undefinedTokens).toEqual([]);
  });

  it('keeps the history layout to the width it is given, and centers what an app centers in it', () => {
    const rulesOf = (selector: string) =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter((match) => (match[1] ?? '').trim() === selector)
        .map((match) => match[2] ?? '')
        .join('');

    // Without it, a long line of code widens the layout, which then takes itself for a wide one.
    expect(rulesOf('.str-agents__history-layout')).toMatch(/min-width: 0;/);
    // A child with auto margins is as narrow as its text in a flex column.
    const content = rulesOf('.str-agents__history-layout__content');
    expect(content).toMatch(/min-width: 0;/);
    expect(content).not.toMatch(/display:/);
  });

  // Defect: replies running the width of a wide window, beside a composer that stops at its own.
  it('keeps the messages in a column down the middle, as wide as the composer', () => {
    const column = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((match) =>
        (match[1] ?? '').includes('.str-agents__message-list__turns'),
      )
      .map((match) => match[2] ?? '')
      .join('');
    expect(column).toMatch(
      /max-width: var\(--str-agents__message-list-max-width\);/,
    );
    expect(column).toMatch(/margin-inline: auto;/);
    expect(css).toMatch(
      /--str-agents__message-list-max-width: var\(\s*--str-agents__composer-max-width\s*\);/,
    );
  });

  it("names only its own classes and tokens, none of stream-chat-react's", () => {
    expect(css.match(/str-chat/g) ?? []).toEqual([]);
  });

  it('resolves the main colors to other values in the dark theme than in the light one', () => {
    const declarationsOf = (selector: string) => {
      const start = css.indexOf(`${selector} {`);
      const body = css.slice(start, css.indexOf('}', start));
      return new Map(
        [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((match) => [
          match[1] ?? '',
          (match[2] ?? '').trim(),
        ]),
      );
    };
    const light = declarationsOf(':where(:root)');
    const dark = declarationsOf(':where(.str-agents__theme-dark)');
    // What a token is inside an element of a theme: the theme's declaration, else that of :root.
    const resolve = (token: string, theme: Map<string, string>): string =>
      (theme.get(token) ?? light.get(token) ?? '').replace(
        /var\(\s*(--[\w-]+)\s*\)/g,
        (_, name: string) => resolve(name, theme),
      );

    // A dark block that redeclared the tokens to the same palette would leave the views light.
    for (const token of [
      '--str-agents__text-primary',
      '--str-agents__background-core-app',
      '--str-agents__border-core-default',
    ]) {
      expect(resolve(token, light)).toMatch(/^(#|rgb)/);
      expect(resolve(token, dark)).toMatch(/^(#|rgb)/);
      expect(resolve(token, dark)).not.toBe(resolve(token, light));
    }
  });
});
