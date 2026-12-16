import type { StreamUser } from '../../backend/options.js';
import type { StreamAgents } from '../../client/client.js';
import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { locksOf } from './locks.js';
import { browserStore, everyGuest, GUEST_STORAGE_KEY, read } from './stores.js';
import type { Guest, GuestStore, GuestUserOptions } from './types.js';

/**
 * What a page asking for a guest with no token is told when the router, or Stream's proxy in
 * front of it, admits no anonymous callers.
 */
export const ANONYMOUS_GUEST_REFUSED =
  'this router admits no anonymous callers, so a page cannot mint its own guest: mint it on ' +
  'your backend with guestUser and pass it to setUser';

/** A guest being minted or renewed for a store, and whether a refused token's renewal asked for it. */
interface Minting {
  readonly minting: Promise<Guest>;
  readonly renewing: boolean;
}

const refreshing = new WeakMap<GuestStore, Map<string, Minting>>();

/** The store each guest `guestUser` handed back came from, which `setUser` renews them through. */
const storesOf = new WeakMap<Guest, GuestStore>();

/** A guest being renewed: who they are, and the token the router refused them with. */
interface Renewing {
  readonly id: string;
  readonly refused: string;
}

/**
 * Gets or creates a guest so somebody can talk to an agent before they sign up.
 *
 * Remembered where there is somewhere to remember it — a cookie, then localStorage — so
 * reloading the page is the same guest and not a second one with an empty history. On a
 * server nothing is remembered, because there is no "this person" there to remember: a
 * process handling two visitors would hand them each other's conversations.
 *
 * A page with only the app's key asks anonymously, which the router must admit. Stream's hosted
 * router admits no anonymous callers, so there a page's call throws a `ConfigurationError`: the
 * app's backend calls this with its secret and hands the page the guest for `setUser`.
 *
 * A remembered guest whose `expires_at` has passed comes back with their id and the
 * `refresh_secret` they were last handed, which the router answers with the same guest, a fresh
 * token and the next secret. The secret works once, so whatever comes back replaces what was
 * remembered; one already spent is answered with a new guest, since a guest id is no proof of
 * anything. Name and custom go along, kept by a returning guest and given to a new one. An
 * expired guest with no secret is minted afresh. One with no `expires_at` is handed back as it
 * is: its token is not verified here, which would mean shipping the key.
 *
 * A guest from a store, handed to `setUser` as it came back, is renewed through that store
 * while the page runs, once the router refuses their token or it is about to expire: the token
 * a guest is minted with stops working a day later.
 */
export async function guestUser(
  client: StreamAgents,
  options: GuestUserOptions = {},
  store: GuestStore | undefined = browserStore(client),
): Promise<Guest> {
  const guest = await obtain(client, options, store, undefined);
  if (store) {
    storesOf.set(guest, store);
  }
  return guest;
}

/**
 * @internal What `setUser` acts as `guest` with: their token, and once that is asked for again,
 * as after the router refused it, a renewal through the store they came from. Undefined for a
 * guest from no store, who keeps the token they were minted with.
 */
export function guestTokens(
  client: StreamAgents,
  guest: Guest,
): (() => Promise<string>) | undefined {
  const store = storesOf.get(guest);
  if (!store) {
    return undefined;
  }
  let given: string | undefined;
  return async () => {
    if (given === undefined && !expired(guest)) {
      given = guest.token;
      return given;
    }
    const renewed = await obtain(client, {}, store, {
      id: guest.id,
      refused: given ?? guest.token,
    });
    if (renewed.id !== guest.id) {
      // The secret was spent elsewhere, and the router minted somebody new: acting as them
      // under this guest's name would hand one person's conversations to another.
      throw new ConfigurationError(
        `${guest.id} could not be renewed, and the router minted another guest: pass the guest guestUser gives now to setUser`,
      );
    }
    given = renewed.token;
    return given;
  };
}

/**
 * The guest remembered in `store`, renewed or minted when it has to be. `renewing` names a guest
 * whose token was refused: one still holding it is renewed whatever its expiry says, one holding
 * another was renewed since and is handed back, and one no longer there was forgotten, which is
 * refused rather than answered with somebody new. `share` is whether to wait on a mint for the
 * same guest already under way rather than start one.
 */
async function obtain(
  client: StreamAgents,
  options: GuestUserOptions,
  store: GuestStore | undefined,
  renewing: Renewing | undefined,
  share = true,
): Promise<Guest> {
  const usable = (guest: Guest | undefined): boolean =>
    guest !== undefined && !expired(guest) && guest.token !== renewing?.refused;
  const held = options.fresh ? undefined : read(store);
  if (renewing && held?.id !== renewing.id) {
    throw forgotten(renewing);
  }
  if (held && usable(held)) {
    return held;
  }

  const key = JSON.stringify([
    client.backend.url,
    client.backend.apiKey,
    client.backend.customerId,
    held?.id,
  ]);
  let pending = store && !options.fresh ? refreshing.get(store) : undefined;
  if (store && !options.fresh && !pending) {
    pending = new Map();
    refreshing.set(store, pending);
  }
  const shared = share ? pending?.get(key) : undefined;
  if (shared) {
    if (renewing || !shared.renewing) {
      return shared.minting;
    }
    // A renewal refuses what only matters to the guest it renews, such as one forgotten or one
    // with no secret to renew with. An ask of the app's own still waits for it, so the secret is
    // never spent twice, and then asks for itself if it was refused.
    return shared.minting.catch(() =>
      obtain(client, options, store, undefined, false),
    );
  }
  const mint = async (): Promise<Guest> => {
    // Read again, now that this tab holds the lock: another tab may have renewed the guest
    // while this one waited, spending the secret this one read. Presenting a spent secret is
    // read by the router as a stolen one, which mints somebody else or clears the guest's
    // secrets altogether, so the guest the other tab renewed is taken instead.
    const current = options.fresh ? undefined : read(store);
    if (renewing && current?.id !== renewing.id) {
      throw forgotten(renewing);
    }
    if (current && usable(current)) {
      return current;
    }
    // An expired guest with no secret, remembered from before there were any, cannot prove
    // who they are; their token no longer works, so they start again as a new guest.
    const comingBack = current?.refresh_secret ? current : undefined;
    if (renewing && !comingBack) {
      throw new ConfigurationError(
        `${renewing.id} has no refresh secret to be renewed with: ask guestUser for a guest again`,
      );
    }
    const minted = await client.post('/v1/agents/guests', {
      body: {
        ...(comingBack
          ? { id: comingBack.id, refresh_secret: comingBack.refresh_secret }
          : {}),
        ...(options.name ? { name: options.name } : {}),
        ...(options.custom ? { custom: options.custom } : {}),
      },
    });
    // Signed out while this was asked: the guest stays forgotten, and nothing goes on as them.
    // Read again rather than counted, since a sign-out clears through a store of its own.
    const returning = renewing ?? comingBack;
    if (returning && read(store)?.id !== returning.id) {
      throw forgotten(returning);
    }
    try {
      store?.write(JSON.stringify(minted));
    } catch {
      // Remembering it failed, but the router has minted it, and on a refresh spent the secret
      // it replaced: the guest is handed back so this page can go on as them, rather than lost
      // to a failure the person cannot do anything about.
    }
    return minted;
  };
  // Tabs share the store but not this page's memory, so renewing is done under a lock every
  // tab of the site takes, where the browser has one. Without one, as in Node or React Native,
  // where nothing else shares the store, this page's own sharing is all there is.
  const locks = store && !options.fresh ? locksOf(globalThis) : undefined;
  const minting = locks
    ? locks.request(`${GUEST_STORAGE_KEY}:${key}`, mint)
    : mint();
  const entry: Minting = { minting, renewing: renewing !== undefined };
  pending?.set(key, entry);
  try {
    return await minting;
  } finally {
    if (pending?.get(key) === entry) {
      pending.delete(key);
    }
  }
}

/**
 * Forgets the remembered guest without minting another.
 *
 * What a sign-out does: the account they signed into is who they are now, and the guest they
 * were before must not be handed to whoever uses the browser next.
 */
export function forgetGuest(
  store: GuestStore | undefined = everyGuest(),
): void {
  store?.clear();
}

/**
 * Moves a guest's conversations onto the account they turned out to be.
 *
 * Server side only, and the one thing here that most needs to be: only the app's own backend
 * knows that a given guest is a given account, because it is the thing that just
 * authenticated them. A page able to ask this could claim anybody's conversations by guessing
 * a guest id, so the router refuses it from one — this throws first, with a reason, rather
 * than letting a 403 be the explanation.
 */
export function claimGuestUser(
  client: StreamAgents,
  guest: Guest | string,
  real: StreamUser | string,
): Promise<Schemas['ClaimGuestResult']> {
  if (!client.backend.serverSide) {
    throw new ConfigurationError(
      'claiming a guest is server side only: it is the backend that just authenticated the ' +
        'account that knows which guest it was',
    );
  }

  const guestId = typeof guest === 'string' ? guest : guest.id;
  const userId = typeof real === 'string' ? real : real.id;
  if (!guestId || !userId) {
    throw new ConfigurationError(
      'claiming a guest needs the guest and the account',
    );
  }

  return client.post('/v1/agents/guests/claim', {
    body: { guest_id: guestId, user_id: userId },
  });
}

function forgotten(renewing: { readonly id: string }): ConfigurationError {
  return new ConfigurationError(
    `${renewing.id} was forgotten while their token was renewed, so nothing goes on as them`,
  );
}

/** Whether the router said when the guest's token stops working, and that time has passed. */
function expired(guest: Guest): boolean {
  const at = guest.expires_at ? Date.parse(guest.expires_at) : Number.NaN;
  return !Number.isNaN(at) && at <= Date.now();
}
