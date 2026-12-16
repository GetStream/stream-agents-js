import { AgentSessionState } from '@stream-io/stream-agents/chat';
import { describe, expect, it } from 'vitest';

import {
  AgentTranslationProvider,
  AIBranchSwitcher,
  MessageComposer,
  MessageComposerState,
  StreamingReasoningView,
  thinkHarderChatOption,
  useAgentTranslation,
} from '../src/index.js';
import { byLabel, click, queryByLabel, render, waitFor } from './render.js';
import { english } from './translate.js';

const composer = () => (
  <MessageComposer
    state={AgentSessionState.preview({ messages: [], reply: null })}
  />
);

describe('AgentTranslationProvider', () => {
  it('shows English without a provider', () => {
    const { container } = render(composer());

    expect(container.querySelector('textarea')?.placeholder).toBe(
      'Ask anything',
    );
    expect(byLabel(container, 'Send')).toBeDefined();
    expect(byLabel(container, 'Add attachments')).toBeDefined();
  });

  it("shows an app's own words for the composer's placeholder and buttons", async () => {
    const { container } = render(
      <AgentTranslationProvider
        language="hr"
        translations={{
          hr: {
            'composer.input.placeholder': 'Pitaj bilo što',
            'composer.send.accessibilityLabel': 'Pošalji',
            'composer.addAttachments.accessibilityLabel': 'Dodaj privitke',
          },
        }}
      >
        {composer()}
      </AgentTranslationProvider>,
    );

    await waitFor(() =>
      expect(container.querySelector('textarea')?.placeholder).toBe(
        'Pitaj bilo što',
      ),
    );
    expect(byLabel(container, 'Pošalji')).toBeDefined();
    expect(byLabel(container, 'Dodaj privitke')).toBeDefined();
    expect(queryByLabel(container, 'Send')).toBeUndefined();
  });

  it('fills the values of words that take them into their placeholders', async () => {
    const { container } = render(
      <AgentTranslationProvider
        language="hr"
        translations={{
          hr: {
            'message.branchSwitcher.versionOf.accessibilityLabel':
              'Verzija {{ index }} od {{ total }}',
            'reasoning.thinkingFor.label': 'Razmišlja… {{ duration }}',
          },
        }}
      >
        <AIBranchSwitcher
          count={3}
          index={2}
          onNext={undefined}
          onPrevious={undefined}
        />
        <StreamingReasoningView isThinking since={Date.now() - 4_000} text="" />
      </AgentTranslationProvider>,
    );

    await waitFor(() =>
      expect(
        container.querySelector('[role="group"]')?.getAttribute('aria-label'),
      ).toBe('Verzija 2 od 3'),
    );
    expect(
      container.querySelector('.str-agents__reasoning__title')?.textContent,
    ).toMatch(/^Razmišlja… 4/);
  });

  it("names the chat options and the chips in the app's words", async () => {
    const state = new MessageComposerState({
      chatOptions: [{ id: 'web', title: 'Search the web' }],
    });
    const { container } = render(
      <AgentTranslationProvider
        language="hr"
        translations={{
          hr: {
            'composer.chatOptions.accessibilityLabel': 'Načini',
            'composer.chatOptions.remove.accessibilityLabel':
              'Ukloni {{ title }}',
          },
        }}
      >
        <MessageComposer
          composerState={state}
          state={AgentSessionState.preview({ messages: [], reply: null })}
        />
      </AgentTranslationProvider>,
    );
    click(byLabel(container, 'Add attachments'));
    await waitFor(() =>
      expect(
        container.querySelector('[role="menu"]')?.getAttribute('aria-label'),
      ).toBe('Načini'),
    );
    click(container.querySelector('[role="menuitemradio"]')!);

    expect(byLabel(container, 'Ukloni Search the web')).toBeDefined();
  });

  it('words "Think harder" in the language shown, though it was made in English', async () => {
    const state = new MessageComposerState({
      chatOptions: [thinkHarderChatOption(english)],
    });
    const { container } = render(
      <AgentTranslationProvider
        language="hr"
        translations={{
          hr: {
            'composer.chatOptions.thinkHarder.title': 'Razmisli bolje',
            'composer.chatOptions.remove.accessibilityLabel':
              'Ukloni {{ title }}',
          },
        }}
      >
        <MessageComposer
          composerState={state}
          state={AgentSessionState.preview({ messages: [], reply: null })}
        />
      </AgentTranslationProvider>,
    );
    click(byLabel(container, 'Add attachments'));
    await waitFor(() =>
      expect(
        container.querySelector('[role="menuitemradio"]')?.textContent,
      ).toContain('Razmisli bolje'),
    );
    click(container.querySelector('[role="menuitemradio"]')!);

    expect(byLabel(container, 'Ukloni Razmisli bolje')).toBeDefined();
  });

  it('shows English for the words a dictionary leaves out, and plurals by count', async () => {
    const Shown = () => {
      const { t } = useAgentTranslation();
      return (
        <output>
          {[
            t('composer.send.accessibilityLabel', 'Send'),
            t('common.copy.label', 'Copy'),
            t('composer.photos.attached.accessibilityLabel', {
              count: 1,
              defaultValue_one: '{{ count }} photo attached',
              defaultValue_other: '{{ count }} photos attached',
            }),
            t('composer.photos.attached.accessibilityLabel', {
              count: 3,
              defaultValue_one: '{{ count }} photo attached',
              defaultValue_other: '{{ count }} photos attached',
            }),
          ].join('|')}
        </output>
      );
    };
    const { container } = render(
      <AgentTranslationProvider
        language="fr"
        translations={{
          fr: {
            'composer.send.accessibilityLabel': 'Envoyer',
            'composer.photos.attached.accessibilityLabel_one':
              '{{ count }} photo jointe',
            'composer.photos.attached.accessibilityLabel_other':
              '{{ count }} photos jointes',
          },
        }}
      >
        <Shown />
      </AgentTranslationProvider>,
    );

    await waitFor(() =>
      expect(container.querySelector('output')?.textContent).toBe(
        'Envoyer|Copy|1 photo jointe|3 photos jointes',
      ),
    );
  });

  it('keeps a language set before the translations have started', async () => {
    const translations = {
      fr: { 'composer.send.accessibilityLabel': 'Envoyer' },
    };
    const { container, rerender } = render(
      <AgentTranslationProvider language="en" translations={translations}>
        {composer()}
      </AgentTranslationProvider>,
    );
    // At once, as an app does with a language it reads from storage on mount.
    rerender(
      <AgentTranslationProvider language="fr" translations={translations}>
        {composer()}
      </AgentTranslationProvider>,
    );

    await waitFor(() => expect(byLabel(container, 'Envoyer')).toBeDefined());
  });

  it('switches the views to another language in place', async () => {
    const translations = {
      de: { 'composer.send.accessibilityLabel': 'Senden' },
      fr: { 'composer.send.accessibilityLabel': 'Envoyer' },
    };
    const { container, rerender } = render(
      <AgentTranslationProvider language="de" translations={translations}>
        {composer()}
      </AgentTranslationProvider>,
    );
    await waitFor(() => expect(byLabel(container, 'Senden')).toBeDefined());

    rerender(
      <AgentTranslationProvider language="fr" translations={translations}>
        {composer()}
      </AgentTranslationProvider>,
    );

    await waitFor(() => expect(byLabel(container, 'Envoyer')).toBeDefined());
  });
});
