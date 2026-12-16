import type {
  AIToolApproval,
  AIToolAuthorization,
} from '../../agent-session/types.js';
import type { CoreTFunction } from '../i18n/types.js';

/**
 * A call's arguments as a person reads them (`AIToolApproval.arguments`): JSON, indented two
 * spaces, or undefined when there are none. A string is read as JSON, and shown as it is when it
 * isn't JSON.
 */
export function toolArgumentsText(args: unknown): string | undefined {
  if (args === undefined || args === null || args === '') {
    return undefined;
  }
  if (typeof args === 'string') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(args);
    } catch {
      return args;
    }
    return toolArgumentsText(parsed);
  }
  if (typeof args === 'object' && Object.keys(args).length === 0) {
    return undefined;
  }
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
}

/**
 * Whether a call's arguments, as `toolArgumentsText` shows them, are long enough that a card
 * starts with them folded away: over 280 characters or 6 lines.
 */
export function isLongToolArguments(text: string): boolean {
  return text.length > 280 || text.split('\n').length > 6;
}

/** What an approval card says under its title: the agent's reason, as a sentence, then what allowing the call shares. */
export function approvalLines(approval: AIToolApproval): string[] {
  const lines: string[] = [];
  const reason = approval.reason?.trim();
  if (reason) {
    const sentence = reason.charAt(0).toUpperCase() + reason.slice(1);
    lines.push(/[.!?…]$/.test(sentence) ? sentence : `${sentence}.`);
  }
  if (approval.message) {
    lines.push(approval.message);
  }
  return lines;
}

/**
 * What a sign-in card says once the sign-in is over: connected, declined, expired, or that it
 * didn't complete. Undefined while it is still open.
 */
export function toolAuthorizationOutcome(
  authorization: AIToolAuthorization,
  t: CoreTFunction,
): string | undefined {
  switch (authorization.status) {
    case undefined:
      return undefined;
    case 'connected':
      return t(
        'toolCall.authorization.connectedTo.label',
        'Connected to {{ provider }}',
        {
          provider: authorization.providerName ?? authorization.title,
        },
      );
    case 'declined':
      return t('toolCall.authorization.notConnected.label', 'Not connected');
    case 'expired':
      return t(
        'toolCall.authorization.expired.text',
        'This sign-in has expired.',
      );
    default:
      return t(
        'toolCall.authorization.didntComplete.text',
        "The sign-in didn't complete.",
      );
  }
}
