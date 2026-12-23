import { RouterError } from '../errors/index.js';
import { text } from '../socket/fields.js';
import type { Frame } from '../socket/socket.js';

/**
 * What confirms a connector's sign-in the router holds until the app confirms it, as the return
 * URL carries it: `authorization_id` and `confirmation_code`, beside the status
 * `awaiting_confirmation`. The code is good once. Keep it out of logs.
 */
export interface ConsentConfirmation {
  readonly authorizationId: string;
  readonly confirmationCode: string;
}

/** How a consent that was confirmed ended. Only `connected` stored the person's account. */
export type ConsentStatus = 'connected' | 'account_mismatch' | 'failed';

/**
 * Whether `launchUrl`, the router's page a sign-in opened at, is the one of `authorizationId`: the
 * id is the last segment of its path. Read without `URL`, whose parts throw on React Native
 * before 0.80.
 */
export function isConsentOf(
  launchUrl: string,
  authorizationId: string,
): boolean {
  const path = launchUrl.split(/[?#]/)[0] ?? '';
  return (
    authorizationId !== '' &&
    path.slice(path.lastIndexOf('/') + 1) === authorizationId
  );
}

/** Whether `frame` says the router refused a confirmation, which is no failure of the conversation. */
export function isConsentRefusal(frame: Frame): boolean {
  return frame.type === 'error' && text(frame, 'context') === 'consent';
}

/** As much of the session's socket as a confirmation is written into. */
interface ConsentSocket {
  readonly open: boolean;
  send(frame: Frame): void;
}

/**
 * How long a refusal that may not be the last word waits for the `consent_confirmed` that would
 * overrule it, in milliseconds. The router only has the account to save by then.
 */
const REFUSAL_SETTLES_MS = 10_000;

/** A confirmation on its way. */
interface Confirming {
  readonly confirmation: ConsentConfirmation;
  readonly outcome: Promise<ConsentStatus>;
  readonly resolve: (status: ConsentStatus) => void;
  readonly reject: (cause: Error) => void;
  /** The socket it was last written into. */
  sentOn: ConsentSocket | undefined;
  /** Whether an earlier socket carried it too, so the router may have used its code already. */
  isRepeat: boolean;
  /** The socket it was last refused on. */
  refusedOn: ConsentSocket | undefined;
  /** Fails it once a refusal that may be of another copy has stood for long enough. */
  refusal: ReturnType<typeof setTimeout> | undefined;
}

/**
 * The consents a session confirms, one at a time: the router's refusal names none, so it is of the
 * one that was sent. One written into a socket that dropped is sent again on the next, since it
 * may never have arrived. When it had, the router refuses the second copy, whose code is used,
 * while the first still ends as it would have: such a refusal is held until that had time to come.
 */
export class Consents {
  private readonly waiting: Confirming[] = [];
  /** The consents that ended, which nothing waits for any more. */
  private readonly over = new Set<string>();
  /** The socket on which the refusal of a second copy may still come, its consent having ended. */
  private refusesLate: ConsentSocket | undefined;

  /** Whether the consent `authorizationId` was confirmed already, here or by another client. */
  isOver(authorizationId: string): boolean {
    return this.over.has(authorizationId);
  }

  /**
   * Confirms a consent on `socket`, or on the one after it when it is away, and says how it ended.
   * One on its way already is not sent twice, which would use its code twice.
   */
  confirm(
    confirmation: ConsentConfirmation,
    socket: ConsentSocket,
  ): Promise<ConsentStatus> {
    const same = this.waiting.find(
      (one) =>
        one.confirmation.authorizationId === confirmation.authorizationId &&
        one.confirmation.confirmationCode === confirmation.confirmationCode,
    );
    if (same) {
      return same.outcome;
    }
    let resolve: Confirming['resolve'] = () => {};
    let reject: Confirming['reject'] = () => {};
    const outcome = new Promise<ConsentStatus>((resolved, rejected) => {
      resolve = resolved;
      reject = rejected;
    });
    this.waiting.push({
      confirmation,
      outcome,
      resolve,
      reject,
      sentOn: undefined,
      isRepeat: false,
      refusedOn: undefined,
      refusal: undefined,
    });
    this.send(socket);
    return outcome;
  }

  /** Sends the next confirmation on `socket`, unless it went on it already. */
  send(socket: ConsentSocket): void {
    const next = this.waiting[0];
    if (!next || !socket.open || next.sentOn === socket) {
      return;
    }
    try {
      socket.send({
        type: 'confirm_consent',
        authorization_id: next.confirmation.authorizationId,
        confirmation_code: next.confirmation.confirmationCode,
      });
    } catch {
      // Closing, though it still says it is open: it goes on the socket after this one.
      return;
    }
    next.isRepeat = next.sentOn !== undefined;
    next.sentOn = socket;
  }

  /** Settles the confirmation that `frame`, read on `socket`, answers, and sends the next one. */
  take(frame: Frame, socket: ConsentSocket): void {
    if (frame.type === 'consent_confirmed') {
      this.confirmed(text(frame, 'authorization_id'), statusOf(frame), socket);
    } else if (isConsentRefusal(frame)) {
      this.refused(frame, socket);
    } else {
      return;
    }
    this.send(socket);
  }

  /** Fails every confirmation under way, as the session ended. */
  end(cause: Error): void {
    for (const one of [...this.waiting]) {
      this.remove(one);
      one.reject(cause);
    }
  }

  private confirmed(
    id: string,
    status: ConsentStatus,
    socket: ConsentSocket,
  ): void {
    this.over.add(id);
    for (const one of this.waiting.filter(
      ({ confirmation }) => confirmation.authorizationId === id,
    )) {
      if (one.isRepeat && one.sentOn === socket && one.refusedOn !== socket) {
        this.refusesLate = socket;
      }
      this.remove(one);
      one.resolve(status);
    }
  }

  private refused(frame: Frame, socket: ConsentSocket): void {
    const mayBeLate = this.refusesLate === socket;
    this.refusesLate = undefined;
    const sent = this.waiting[0];
    if (sent?.sentOn !== socket) {
      return;
    }
    const fail = () => {
      this.remove(sent);
      sent.reject(refusalOf(frame));
    };
    if (!mayBeLate && !sent.isRepeat) {
      fail();
      return;
    }
    sent.refusedOn = socket;
    sent.refusal ??= setTimeout(() => {
      fail();
      if (sent.sentOn !== sent.refusedOn) {
        // The copy this socket carried is unanswered: its refusal is not of the next one.
        this.refusesLate = sent.sentOn;
      }
      // On the socket of now: one that came back since has carried it too.
      if (sent.sentOn) {
        this.send(sent.sentOn);
      }
    }, REFUSAL_SETTLES_MS);
  }

  private remove(one: Confirming): void {
    clearTimeout(one.refusal);
    this.waiting.splice(this.waiting.indexOf(one), 1);
  }
}

function refusalOf(frame: Frame): RouterError {
  return new RouterError(
    0,
    'confirm_consent',
    text(frame, 'error') || 'the router refused the confirmation',
    {
      code: text(frame, 'code') || undefined,
      type: text(frame, 'error_type') || undefined,
      docUrl: text(frame, 'doc_url') || undefined,
    },
  );
}

function statusOf(frame: Frame): ConsentStatus {
  const status = text(frame, 'status');
  return status === 'connected' || status === 'account_mismatch'
    ? status
    : 'failed';
}
