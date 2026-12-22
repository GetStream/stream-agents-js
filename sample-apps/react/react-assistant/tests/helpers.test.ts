import { Streami18n } from '@stream-io/stream-agents-react';
import { troubleText } from '@stream-io/stream-agents-react/voice';
import { describe, expect, it } from 'vitest';

import { isoDay, parseDay } from '../src/dates';
import { seenNow } from '../src/openConversation';
import coreCatalog from '../../../../packages/core/tests/i18n/catalog.fixture.json';
import viewsCatalog from '../../../../packages/react-sdk/tests/i18n/catalog.fixture.json';
import { JUNO_ENGLISH, JUNO_ITALIAN, pageLanguage } from '../src/strings';

describe("Juno's words in Stream's views", () => {
  it('names the part of Juno that failed on a call, in words the person needs', async () => {
    const i18n = new Streami18n();
    i18n.registerTranslation('en', JUNO_ENGLISH);
    await i18n.init();
    const { t } = i18n;

    expect(troubleText('stt', t)).toBe(
      "Juno can't hear you right now: speech recognition isn't working.",
    );
    expect(troubleText('tts', t)).toContain("Juno can't speak");
    expect(troubleText('sts', t)).toBe(troubleText('llm', t));
    expect(troubleText('llm', t)).toContain("Juno can't answer");
    expect(troubleText('', t)).toBe("Something went wrong on Juno's side.");
  });
});

describe("Juno's Italian", () => {
  it("has every word of Stream's views, with each one's placeholders", () => {
    const english: Record<string, string> = { ...coreCatalog, ...viewsCatalog };
    const italian: Record<string, string> = JUNO_ITALIAN;
    const placeholders = (copy: string) =>
      [...copy.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(([, name]) => name).sort();

    expect(Object.keys(english).filter((key) => !(key in italian))).toEqual([]);
    expect(Object.keys(italian).filter((key) => !(key in english))).toEqual([]);
    for (const [key, copy] of Object.entries(english)) {
      // A plural's `_one` may say "una" rather than the count.
      if (key.endsWith('_one')) continue;
      expect([key, placeholders(italian[key]!)]).toEqual([
        key,
        placeholders(copy),
      ]);
    }
  });

  it('is shown for ?lang=it, or a browser that prefers Italian', () => {
    expect(pageLanguage('?lang=it', ['en-US'])).toBe('it');
    expect(pageLanguage('', ['it-IT', 'en'])).toBe('it');
    expect(pageLanguage('?lang=en', ['it-IT'])).toBe('en');
    expect(pageLanguage('?lang=xx', ['fr-FR'])).toBe('en');
  });

  it("shows Italian in Stream's views", async () => {
    const i18n = new Streami18n({ language: 'it' });
    i18n.registerTranslation('it', JUNO_ITALIAN);
    await i18n.init();
    const { t } = i18n;

    expect(troubleText('stt', t)).toBe(
      'Juno non riesce a sentirti: il riconoscimento vocale non funziona.',
    );
    expect(
      t('composer.photos.attached.accessibilityLabel', {
        count: 1,
        defaultValue_one: '{{ count }} photo attached',
        defaultValue_other: '{{ count }} photos attached',
      }),
    ).toBe('1 foto allegata');
    expect(
      t('composer.photos.attached.accessibilityLabel', {
        count: 3,
        defaultValue_one: '{{ count }} photo attached',
        defaultValue_other: '{{ count }} photos attached',
      }),
    ).toBe('3 foto allegate');
  });
});

describe('days', () => {
  it('reads a day the model names, and refuses one that is not a real date', () => {
    expect(isoDay(parseDay('2026-10-16')!)).toBe('2026-10-16');
    expect(parseDay('2026-02-30')).toBeUndefined();
    expect(parseDay('tomorrow')).toBeUndefined();
  });
});

describe('the open conversation, as the history lists it', () => {
  const item = {
    id: 'dinner',
    title: 'Dinner ideas',
    isPinned: false,
    lastActiveAt: new Date(2026, 11, 22),
  };
  const all = { items: [item], searched: '' };
  const seen = seenNow(undefined, 'dinner', all);

  it('is gone once the list it was in has it no more, not as a search leaves it out', () => {
    expect(seenNow(seen, 'dinner', all)).toBe(seen);
    const searched = { items: [], searched: 'Lisbon' };
    expect(seenNow(seen, 'dinner', searched)).toBe(seen);

    const gone = seenNow(seen, 'dinner', { items: [], searched: '' });
    expect(gone).toMatchObject({ item, isGone: true });
    // Still so once something else is searched for, until a refused delete brings it back.
    expect(seenNow(gone, 'dinner', searched)).toBe(gone);
    expect(seenNow(gone, 'dinner', all)?.isGone).toBe(false);
  });

  it('is not known until it is listed, nor taken for the one before', () => {
    expect(seenNow(undefined, 'lisbon', all)).toBeUndefined();
    expect(seenNow(seen, 'lisbon', all)).toBeUndefined();
    expect(seenNow(seen, undefined, all)).toBeUndefined();
  });
});
