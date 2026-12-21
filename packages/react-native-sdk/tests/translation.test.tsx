import { render, renderHook, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { AgentTranslationProvider, useAgentTranslation } from '../src/i18n';
import { AIBranchSwitcher } from '../src/message/AIBranchSwitcher';
import { StreamingReasoningView } from '../src/reasoning/StreamingReasoningView';
import { AIToolCallView } from '../src/tools/AIToolCallView';
import { ToolApprovalCard } from '../src/tools/ToolApprovalCard';
import { ToolAuthorizationCard } from '../src/tools/ToolAuthorizationCard';
import { approval, toolCall } from './fixtures';

// On Jest's fake clock: the waits these tests make (animations, debounces, `waitFor`'s
// polling) pass as the clock moves rather than in real time.
jest.useFakeTimers();

const ignore = () => undefined;

describe('AgentTranslationProvider', () => {
  it("is English without a provider, formatted in the device's locale", () => {
    const { result } = renderHook(() => useAgentTranslation());
    expect(result.current.language).toBe(
      Intl.DateTimeFormat().resolvedOptions().locale,
    );
    expect(result.current.t('composer.send.accessibilityLabel', 'Send')).toBe(
      'Send',
    );

    render(<ToolApprovalCard approval={approval()} onDecide={ignore} />);
    expect(screen.getByRole('button', { name: 'Allow' })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Don't Allow" })).toBeTruthy();
  });

  it('keeps a language set before the translations have started', async () => {
    const translations = {
      fr: { 'toolCall.approval.allow.label': 'Autoriser' },
    };
    const card = <ToolApprovalCard approval={approval()} onDecide={ignore} />;
    const { rerender } = render(
      <AgentTranslationProvider language="en" translations={translations}>
        {card}
      </AgentTranslationProvider>,
    );
    // At once, as an app does with a language it reads from storage on mount.
    rerender(
      <AgentTranslationProvider language="fr" translations={translations}>
        {card}
      </AgentTranslationProvider>,
    );

    expect(
      await screen.findByRole('button', { name: 'Autoriser' }),
    ).toBeTruthy();
  });

  it("shows an app's own words in the tool views, and no English", async () => {
    render(
      <AgentTranslationProvider
        language="hr"
        translations={{
          hr: {
            'toolCall.approval.allow.label': 'Dozvoli',
            'toolCall.approval.dontAllow.label': 'Ne dozvoljavaj',
            'toolCall.authorization.connect.label': 'Poveži',
            'toolCall.authorization.notNow.label': 'Ne sada',
            'toolCall.status.failed.label': 'Nije uspjelo',
          },
        }}
      >
        <ToolApprovalCard approval={approval()} onDecide={ignore} />
        <ToolAuthorizationCard
          authorization={{
            id: 'call-2',
            title: 'Connect GitHub',
            providerName: 'GitHub',
            message: 'Sign in to read your issues.',
            url: 'https://github.com/login',
            connectTitle: undefined,
            declineTitle: undefined,
            status: undefined,
            isSending: false,
            failed: false,
            canRetry: false,
          }}
          onConnect={ignore}
          onDecline={ignore}
        />
        <AIToolCallView part={toolCall({ status: 'failed' })} />
      </AgentTranslationProvider>,
    );

    expect(await screen.findByRole('button', { name: 'Dozvoli' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ne dozvoljavaj' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poveži' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ne sada' })).toBeTruthy();
    expect(screen.getByText('Nije uspjelo')).toBeTruthy();
    expect(
      screen.queryByText(
        /^(Allow|Don't Allow|Connect|Not now|Didn't complete)$/,
      ),
    ).toBeNull();
  });

  it("fills the placeholders of the app's own copy", async () => {
    render(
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

    // The seconds are written in the views' language too.
    expect(await screen.findByText('Razmišlja… 4 s')).toBeTruthy();
    expect(
      screen.getByTestId('ai-branch-switcher').props.accessibilityLabel,
    ).toBe('Verzija 2 od 3');
  });

  it('shows the English of the keys a dictionary leaves out', async () => {
    const Shown = () => {
      const { t } = useAgentTranslation();
      return (
        <Text>
          {[
            t('composer.send.accessibilityLabel', 'Send'),
            t('composer.input.placeholder', 'Ask anything'),
            t('common.copy.label', 'Copy'),
            t('common.share.label', 'Share'),
          ].join('|')}
        </Text>
      );
    };
    render(
      <AgentTranslationProvider
        language="fr"
        translations={{
          fr: {
            'composer.send.accessibilityLabel': 'Envoyer',
            'common.copy.label': 'Copier',
          },
        }}
      >
        <Shown />
      </AgentTranslationProvider>,
    );

    expect(
      await screen.findByText('Envoyer|Ask anything|Copier|Share'),
    ).toBeTruthy();
  });
});
