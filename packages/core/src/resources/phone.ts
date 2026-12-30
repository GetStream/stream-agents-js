import type { StreamAgents } from '../client/client.js';
import type { Schemas } from '../client/client.js';
import { ConfigurationError } from '../errors/index.js';
import { agentsLoggerSystem } from '../logger.js';
import type { Session } from '../session/session.js';

const logger = agentsLoggerSystem.getLogger('agents:router');

const MAX_VOICEMAIL_MESSAGE = 1000;

/**
 * What the agent does when an answering machine answers a call that it placed. With
 * `hang_up`, the agent ends the call and says nothing. With `leave_message`, the agent says
 * `message` after the greeting of the machine, then ends the call.
 *
 * The router refuses `leave_message` for a speech-to-speech agent, because the model does not
 * say the message word for word.
 */
export type Voicemail =
  | { readonly action: 'hang_up' }
  | { readonly action: 'leave_message'; readonly message: string };

/** The options for placing an outbound call. */
export interface PlaceCallOptions {
  /** One of your numbers, in E.164. The person sees it as the caller ID. */
  readonly from: string;
  /** The number to call, in E.164. */
  readonly to: string;
  /** The session that holds the call. Empty lets the router choose one. */
  readonly sessionId?: string | undefined;
  /**
   * How long the phone rings before the call stops, in seconds. Empty keeps the default of the
   * vendor, which is long enough to reach voicemail.
   */
  readonly ringTimeout?: number | undefined;
  /** Keys to press after the person answers, for example `"ww1234#"`. */
  readonly initialDigits?: string | undefined;
  /**
   * Custom data for the Stream call, as string pairs. The agent in the call can read it. Do not
   * use the key `phone_number`.
   */
  readonly custom?: Readonly<Record<string, string>> | undefined;
  /**
   * With `true`, the vendor reports whether an answering machine answers. The agent then does
   * the `voicemail` action of its session. `agent.startCall` sets this option and that action
   * when you pass `voicemail`.
   */
  readonly detectVoicemail?: boolean | undefined;
  /** Your cost labels for the call, as key-value pairs. */
  readonly tags?: Readonly<Record<string, string>> | undefined;
}

/** What to look for. Only `country` is required. The other fields narrow the search. */
export interface NumberSearch {
  readonly country: string;
  /** Ask only this vendor. Empty asks every vendor that has credentials. */
  readonly vendor?: string;
  readonly areaCode?: string;
  readonly contains?: string;
  readonly prefix?: string;
  readonly locality?: string;
  readonly administrativeArea?: string;
  readonly numberType?: Schemas['PhoneNumberType'];
  readonly features?: readonly Schemas['PhoneCapability'][];
  readonly limit?: number;
}

/** A number to buy, from a search result. */
export interface BuyNumber {
  readonly vendor: string;
  readonly e164: string;
  /**
   * The country from the search result, such as `"US"`. Some vendors need it to buy the number.
   */
  readonly country?: string;
  /** Your cost labels for the purchase, as key-value pairs. */
  readonly tags?: Readonly<Record<string, string>>;
}

/**
 * A phone call placed through the router, or the second call of a transfer.
 *
 * The router connects the answered call to the Stream call `agent:<sessionId>`. An agent must
 * join that Stream call, or the person hears nothing.
 */
export class PhoneCall {
  /** The ID of the call at the vendor. */
  readonly vendorCallId: string;
  /** The status that the vendor reports, for example `"queued"`. */
  readonly status: string;
  /**
   * The vendor that carries the call. It is empty for the second call of a transfer, because
   * the router does not report it. The router then finds the call by its id alone.
   */
  readonly vendor: string;
  /** The session that holds the call. */
  readonly sessionId: string;
  readonly from: string;
  readonly to: string;

  private readonly client: StreamAgents;

  /** @internal */
  constructor(
    client: StreamAgents,
    placed: Schemas['PlacedCall'],
    from: string,
    to: string,
    sessionId = '',
  ) {
    this.client = client;
    this.vendorCallId = placed.vendor_call_id;
    this.status = placed.status;
    this.vendor = placed.vendor ?? '';
    this.sessionId = placed.session_id || sessionId;
    this.from = from;
    this.to = to;
  }

  /**
   * Rings `to`. Whoever answers joins the Stream call of this phone call.
   *
   * The vendor calls `to` from `from`. This returns when the vendor accepts the request,
   * before `to` rings. The person on this phone call stays on it. If nobody at `to` answers,
   * this phone call continues.
   *
   * @param target.from One of your numbers. The person at `to` sees it as the caller ID.
   * @param target.to The number to transfer to.
   * @returns The second call.
   */
  async transfer(target: {
    readonly from: string;
    readonly to: string;
    readonly tags?: Readonly<Record<string, string>>;
  }): Promise<PhoneCall> {
    if (!this.sessionId) {
      throw new ConfigurationError(
        'this call has no session id, so it cannot be transferred: pass sessionId to calls.create, or transfer the call that agent.startCall returned',
      );
    }
    if (!target.from || !target.to) {
      throw new ConfigurationError(
        'transfer needs from and to: pass both numbers in E.164 format',
      );
    }
    const placed = await this.client.post('/v1/phone/calls/transfer', {
      body: {
        from: target.from,
        to: target.to,
        session_id: this.sessionId,
        ...(target.tags ? { tags: target.tags } : {}),
      },
    });
    logger.info(`transferring, vendor call ${placed.vendor_call_id}`);
    return new PhoneCall(
      this.client,
      placed,
      target.from,
      target.to,
      this.sessionId,
    );
  }

  /**
   * Presses keys on the call, for example to get through a phone menu.
   *
   * @param digits The keys: `0-9`, `A-D`, `*` and `#`. `w` is a short pause and `W` a long
   *   one, for example `"ww1#"`.
   */
  async pressDigits(digits: string): Promise<void> {
    if (!digits) {
      throw new ConfigurationError(
        'digits is empty: pass the keys to press, for example ww1#',
      );
    }
    await this.client.post('/v1/phone/calls/{vendor_call_id}/digits', {
      path: { vendor_call_id: this.vendorCallId },
      // With an empty vendor, the router finds the vendor from the call. The second call of a
      // transfer has no vendor.
      body: { digits, vendor: this.vendor },
    });
    // the log line leaves out the digits, since they can be a PIN
    logger.info(`pressed keys on vendor call ${this.vendorCallId}`);
  }
}

/**
 * A call that `agent.startCall` placed, with the session of the agent that holds it.
 *
 * ```ts
 * const call = await agent.startCall('+15125550100', '+15125550123');
 * await call.pressDigits('ww1#');
 * await call.session.wait();
 * ```
 */
export class OutboundCall extends PhoneCall {
  /** The session of the agent on the call. */
  readonly session: Session;

  private readonly costTracking: Readonly<Record<string, string>> | undefined;

  /** @internal */
  constructor(
    client: StreamAgents,
    call: PhoneCall,
    session: Session,
    costTracking?: Readonly<Record<string, string>>,
  ) {
    super(
      client,
      {
        vendor_call_id: call.vendorCallId,
        status: call.status,
        ...(call.vendor ? { vendor: call.vendor } : {}),
        session_id: call.sessionId,
      },
      call.from,
      call.to,
    );
    this.session = session;
    this.costTracking = costTracking;
  }

  /**
   * Does what `PhoneCall.transfer` does. When `tags` is not set, it puts the agent's
   * `costTracking` labels on the second call.
   */
  override transfer(target: {
    readonly from: string;
    readonly to: string;
    readonly tags?: Readonly<Record<string, string>>;
  }): Promise<PhoneCall> {
    const tags = target.tags ?? this.costTracking;
    return super.transfer(
      tags && Object.keys(tags).length ? { ...target, tags } : target,
    );
  }
}

/** Places outbound calls. */
export class PhoneCalls {
  private readonly client: StreamAgents;

  /** @internal */
  constructor(client: StreamAgents) {
    this.client = client;
  }

  /**
   * Places a call. The vendor calls `to` from `from`, and the router connects the answered call
   * to the Stream call `agent:<session id>`.
   *
   * This returns when the vendor accepts the call, before the phone rings. An agent must join
   * that Stream call, or the person hears nothing. `agent.startCall` places the call and opens
   * the session in one step.
   */
  async create(options: PlaceCallOptions): Promise<PhoneCall> {
    if (!options.from || !options.to) {
      throw new ConfigurationError(
        'a call needs from and to: pass both numbers in E.164 format',
      );
    }
    const placed = await this.client.post('/v1/phone/calls', {
      body: placeCallBody(options),
    });
    return new PhoneCall(this.client, placed, options.from, options.to);
  }
}

/**
 * Your phone numbers and the calls placed from them. Server side only.
 *
 * ```ts
 * const call = await api.phone.calls.create({ from: '+15125550100', to: '+15125550123' });
 * await call.pressDigits('ww1#');
 * ```
 */
export class Phone {
  readonly calls: PhoneCalls;

  private readonly client: StreamAgents;

  /** @internal */
  constructor(client: StreamAgents) {
    this.client = client;
    this.calls = new PhoneCalls(client);
  }

  /** Your numbers. Outbound calls use one of them as `from`. */
  numbers(
    options: { readonly includeReleased?: boolean } = {},
  ): Promise<readonly Schemas['PhoneNumber'][]> {
    return this.client.get('/v1/phone/numbers', {
      query: options.includeReleased ? { include_released: true } : {},
    });
  }

  /**
   * Numbers to buy, cheapest first. A vendor that cannot use one of the filters is in
   * `skipped`, with the reason.
   */
  async search(query: NumberSearch): Promise<Schemas['NumberSearchResult']> {
    if (!query.country) {
      throw new ConfigurationError(
        'search needs country: pass a country code, for example US',
      );
    }
    return this.client.get('/v1/phone/numbers/available', {
      query: {
        country: query.country,
        vendor: query.vendor || undefined,
        area_code: query.areaCode || undefined,
        contains: query.contains || undefined,
        prefix: query.prefix || undefined,
        locality: query.locality || undefined,
        administrative_area: query.administrativeArea || undefined,
        number_type: query.numberType,
        features: query.features,
        limit: query.limit,
      },
    });
  }

  /** Buys a number. Its monthly charge starts now. */
  async buy(number: BuyNumber): Promise<Schemas['PhoneNumber']> {
    if (!number.vendor || !number.e164) {
      throw new ConfigurationError(
        'buy needs vendor and e164: pass both from a search result',
      );
    }
    return this.client.post('/v1/phone/numbers', {
      body: {
        vendor: number.vendor,
        e164: number.e164,
        ...(number.country ? { country: number.country } : {}),
        ...(number.tags ? { tags: number.tags } : {}),
      },
    });
  }

  /**
   * Gives a number back to its vendor. Its monthly charge stops.
   *
   * The client retries a `DELETE` that got no answer. If the first try released the number, the
   * retry gets a 404. After a lost connection, a 404 can therefore mean that the number is
   * released.
   */
  async release(e164: string): Promise<void> {
    await this.client.delete('/v1/phone/numbers/{e164}', {
      path: { e164 },
    });
  }

  /**
   * Lets the number receive calls. Each caller reaches your dispatch worker as an `InboundCall`.
   * A number on your own SIP trunk gets a SIP login. The result has the password only the
   * first time you attach the number.
   *
   * @param options.allowedIps The signalling addresses of the vendor, as IPs or CIDR blocks.
   */
  async attach(
    e164: string,
    options: { readonly allowedIps?: readonly string[] } = {},
  ): Promise<Schemas['AttachedNumber']> {
    return this.client.post('/v1/phone/numbers/{e164}/attach', {
      path: { e164 },
      body: options.allowedIps ? { allowed_ips: options.allowedIps } : {},
    });
  }

  /** Stops calls to the number. You keep the number, and you can still call from it. */
  async detach(e164: string): Promise<void> {
    await this.client.delete('/v1/phone/numbers/{e164}/attach', {
      path: { e164 },
    });
  }

  /** Makes `agent` answer the calls to the number. */
  async setAgent(e164: string, agent: string): Promise<Schemas['PhoneNumber']> {
    if (!agent) {
      throw new ConfigurationError(
        'setAgent needs agent: pass the name of an agent, for example support',
      );
    }
    return this.client.put('/v1/phone/numbers/{e164}/agent', {
      path: { e164 },
      body: { agent },
    });
  }

  /** Removes the agent of the number. */
  async removeAgent(e164: string): Promise<void> {
    await this.client.delete('/v1/phone/numbers/{e164}/agent', {
      path: { e164 },
    });
  }
}

/** @internal The body of `POST /v1/phone/calls`. */
export function placeCallBody(
  options: PlaceCallOptions,
): Schemas['PlaceCallRequest'] {
  return {
    from: options.from,
    to: options.to,
    ...(options.sessionId ? { session_id: options.sessionId } : {}),
    ...(options.ringTimeout !== undefined
      ? { ring_timeout_seconds: Math.round(options.ringTimeout) }
      : {}),
    ...(options.initialDigits ? { initial_digits: options.initialDigits } : {}),
    ...(options.custom && Object.keys(options.custom).length
      ? { custom: options.custom }
      : {}),
    ...(options.detectVoicemail ? { detect_voicemail: true } : {}),
    ...(options.tags && Object.keys(options.tags).length
      ? { tags: options.tags }
      : {}),
  };
}

// The characters Go's strings.TrimSpace removes, which the router uses. JavaScript's trim()
// also removes U+FEFF and keeps U+0085.
const ONLY_SPACES =
  /^[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/;

/**
 * @internal Refuses a voicemail action before the call is placed. The router would refuse it
 * only when it opens the session, after the phone rings. The SDK does not check `ringTimeout`.
 */
export function checkVoicemail(
  voicemail: Voicemail,
  speechToSpeech: boolean,
): void {
  if (voicemail.action === 'leave_message') {
    const { message } = voicemail;
    if (
      typeof message !== 'string' ||
      ONLY_SPACES.test(message) ||
      // The router counts characters, not UTF-16 units: an emoji is one.
      [...message].length > MAX_VOICEMAIL_MESSAGE
    ) {
      throw new ConfigurationError(
        `voicemail.message must have 1 to ${MAX_VOICEMAIL_MESSAGE} characters, not only spaces: pass a message of that length`,
      );
    }
    if (speechToSpeech) {
      throw new ConfigurationError(
        "voicemail leave_message does not work with a speech-to-speech agent (pipeline.sts), because the model does not say the message word for word: use { action: 'hang_up' }",
      );
    }
  } else if (voicemail.action !== 'hang_up') {
    throw new ConfigurationError(
      `voicemail.action must be hang_up or leave_message, not ${String((voicemail as { action: unknown }).action)}`,
    );
  }
}
