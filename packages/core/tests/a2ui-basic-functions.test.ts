import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  type ComponentApi,
  DataContext,
  getValue,
  MessageProcessor,
} from '@a2ui/web_core';

import { A2UI_DEFAULT_CATALOG_ID } from '../src/react/a2ui.js';
import { a2uiCatalogsOf } from '../src/react/a2ui/catalogs.js';

// What the expression `value` resolves to on a surface of the renderer's catalog with `data` as its
// data model, and the errors the surface reported on the way.
const shown = (value: unknown, data: Record<string, unknown> = {}) => {
  const errors: unknown[] = [];
  const catalogs = a2uiCatalogsOf({
    catalogId: A2UI_DEFAULT_CATALOG_ID,
    components: [],
    onComponentError: (_component, error) => errors.push(error),
    openUrl: () => undefined,
  });
  const processor = new MessageProcessor<ComponentApi>(
    catalogs as never,
    () => undefined,
  );
  errors.push(
    ...processor.processMessagesWithErrors({
      createSurface: {
        catalogId: A2UI_DEFAULT_CATALOG_ID,
        dataModel: data,
        surfaceId: 's',
      },
      version: '1.0',
    } as never),
  );
  const surface = processor.model.getSurface('s')!;
  surface.onError.subscribe((error: unknown) => {
    errors.push(error);
  });
  let text: unknown;
  try {
    text = getValue(new DataContext(surface, '/').resolveSignal(value));
  } catch (error) {
    errors.push(error);
  }
  return { errors, text };
};

const call = (name: string, args: Record<string, unknown>) => ({
  '@call': name,
  args,
});

describe("the basic catalog's functions, as A2UI 0.18 runs them", () => {
  it('formats a number the person typed, which a TextField of numbers keeps as text', () => {
    const formatted = (
      name: string,
      args: Record<string, unknown>,
      n: unknown,
    ) => shown(call(name, { ...args, value: { '@path': '/n' } }), { n }).text;
    assert.equal(formatted('formatNumber', {}, '1500'), '1,500');
    assert.equal(formatted('formatNumber', {}, ' -2.5e3 '), '-2,500');
    assert.equal(
      formatted('formatCurrency', { currency: 'EUR' }, '12.5'),
      '€12.50',
    );
    assert.equal(
      formatted('pluralize', { one: 'one night', other: 'nights' }, '1'),
      'one night',
    );
    assert.equal(
      formatted('pluralize', { one: 'one night', other: 'nights' }, '3'),
      'nights',
    );
  });

  it('shows no number for a value that is empty, missing or not a decimal number, rather than 0', () => {
    const formatted = (n: unknown, data: Record<string, unknown> = { n }) =>
      shown(call('formatNumber', { value: { '@path': '/n' } }), data);
    for (const n of ['', '   ', null, '0x10', '1_000', 'twelve']) {
      const { errors, text } = formatted(n);
      assert.equal(text, '', JSON.stringify(n));
      assert.deepEqual(errors, [], JSON.stringify(n));
    }
    assert.equal(formatted(undefined, {}).text, '');
    assert.equal(
      shown(
        call('pluralize', {
          one: 'one night',
          other: 'nights',
          value: { '@path': '/n' },
        }),
        { n: '' },
      ).text,
      'nights',
    );
  });

  it('checks a number the person typed, and finds an empty one no number', () => {
    const valid = (n: unknown) =>
      (
        shown(call('numeric', { min: 1, value: { '@path': '/n' } }), { n })
          .text as { valid?: unknown } | undefined
      )?.valid;
    assert.equal(valid('3'), true);
    assert.equal(valid('0'), false);
    assert.equal(valid(''), false);
    assert.equal(valid(null), false);
  });

  it('still refuses a number function called without a value', () => {
    const { errors, text } = shown(call('formatNumber', { decimals: 2 }));
    assert.equal(text, undefined);
    assert.ok(
      JSON.stringify(errors).includes('formatNumber'),
      JSON.stringify(errors),
    );
  });

  it('matches a pattern in the portable dialect, in Unicode mode', () => {
    const regex = (pattern: string, value: string) =>
      (
        shown(call('regex', { pattern, value: { '@path': '/v' } }), {
          v: value,
        }).text as { valid?: unknown } | undefined
      )?.valid;
    assert.equal(regex('^\\u{1F600}$', '😀'), true);
    assert.equal(regex('^[a-z]+$', 'ohrid'), true);
    assert.equal(regex('^[a-z]+$', 'Ohrid'), false);
  });

  it('refuses a pattern outside the portable dialect, and a value too long to match', () => {
    const refused = shown(
      call('regex', { pattern: '(?<=a)b', value: { '@path': '/v' } }),
      { v: 'ab' },
    );
    assert.equal(refused.text, undefined);
    assert.ok(
      JSON.stringify(refused.errors).includes(
        'Invalid or unsafe regex pattern',
      ),
      JSON.stringify(refused.errors),
    );
    const long = shown(
      call('regex', { pattern: '^a*$', value: { '@path': '/v' } }),
      { v: 'a'.repeat(5000) },
    ).text as { message?: unknown; valid?: unknown };
    assert.equal(long.valid, false);
  });

  it('reads values in and, or and not as A2UI 1.0 coerces booleans', () => {
    const not = (value: unknown) =>
      shown(call('not', { value: { '@path': '/v' } }), { v: value }).text;
    assert.equal(not('yes'), true);
    assert.equal(not('TRUE'), false);
    assert.equal(not(0), true);
    assert.equal(not(2), false);
    assert.equal(not(null), true);
    assert.equal(not({ valid: true }), false);
    assert.equal(not([1]), true);
  });
});
