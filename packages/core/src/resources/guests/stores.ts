import type { StreamAgents } from '../../client/client.js';
import type { Guest, GuestStore } from './types.js';

/**
 * Where a guest is remembered between page loads. A client's guest is kept under this, then
 * `.` and its app (`guestStorageKey`), so two apps served from one site are two guests.
 */
export const GUEST_STORAGE_KEY = 'stream-vision-agents-guest';

/** How long the cookie a guest is remembered in lasts, in days. */
const COOKIE_DAYS = 30;

const browserStores = new WeakMap<object, Map<string, GuestStore>>();

/**
 * The key a client's guest is remembered under: `GUEST_STORAGE_KEY`, a dot, and the app the
 * client talks to, a dot because a cookie's name cannot hold a colon, so two apps on one site, or one app's staging and production, keep a guest each.
 * Each app's router mints its own guests, and a guest one gave is a stranger to the other.
 */
export function guestStorageKey(client: StreamAgents): string {
  const { url, apiKey, customerId } = client.backend;
  return `${GUEST_STORAGE_KEY}.${fnv1a(JSON.stringify([url, apiKey, customerId]))}`;
}

/** A short, stable name for a string, which only has to tell apps apart, not hide them. */
function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function read(store: GuestStore | undefined): Guest | undefined {
  const held = store?.read();
  if (!held) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(held) as Guest;
    return parsed.id && parsed.token ? parsed : undefined;
  } catch {
    // Something else is under the key, or the value was truncated. Minting a fresh guest is
    // the recoverable answer; throwing would leave the page unable to ask anything at all.
    return undefined;
  }
}

/**
 * Where the browser remembers `client`'s guest: the browser's own storage, localStorage first,
 * under the client's app (`guestStorageKey`), so two apps served from one site are two guests.
 *
 * Both outlive a tab and are shared across them, which is what "the same visitor" means to a
 * person. localStorage is preferred because what is kept is the guest's token and the secret
 * that renews it, and a cookie would send both with every request to the app's own site, into
 * its server's and its CDN's logs. A guest remembered in a cookie by an earlier version is
 * moved into localStorage the first time it is read, so it stays the same guest. The cookie is
 * the fallback for a page whose localStorage is missing or blocked, and neither is available on
 * a server, where this is undefined and nothing is remembered.
 */
export function browserStore(client: StreamAgents): GuestStore | undefined {
  return storeAt(guestStorageKey(client));
}

/** The browser's store under `key`, made once per key and storage. */
function storeAt(key: string): GuestStore | undefined {
  const document = (globalThis as { document?: { cookie: string } }).document;
  const storage = localStorageOf(globalThis as { localStorage?: Storage });
  const host = storage ?? document;
  if (!host) {
    return undefined;
  }
  let stores = browserStores.get(host);
  if (!stores) {
    stores = new Map();
    browserStores.set(host, stores);
  }
  let store = stores.get(key);
  if (!store) {
    const cookie =
      document && typeof document.cookie === 'string'
        ? cookieStore(document, key)
        : undefined;
    const own = storage ? localStore(storage, cookie, key) : cookie;
    if (!own) {
      return undefined;
    }
    // A guest an earlier version kept for the whole site, under `GUEST_STORAGE_KEY` alone, is not
    // taken: nothing in it says which app it was minted for, and another app's guest would be
    // handed to this one. A returning visitor starts again as a new guest, once. It is left
    // where it is for a page of that earlier version still reading it.
    store = own;
    stores.set(key, store);
  }
  return store;
}

/**
 * Every guest the browser remembers for this site, whichever app it is for, which is what a
 * sign-out with no client to say which app clears: no token is left for the next person.
 */
export function everyGuest(): GuestStore | undefined {
  const document = (globalThis as { document?: { cookie: string } }).document;
  const storage = localStorageOf(globalThis as { localStorage?: Storage });
  if (!storage && !document) {
    return undefined;
  }
  const ours = (name: string) =>
    name === GUEST_STORAGE_KEY || name.startsWith(`${GUEST_STORAGE_KEY}.`);
  return {
    read: () => undefined,
    write: () => undefined,
    clear() {
      if (storage) {
        const keys: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const name = storage.key(i);
          if (name !== null && ours(name)) {
            keys.push(name);
          }
        }
        keys.forEach((name) => storage.removeItem(name));
      }
      if (document && typeof document.cookie === 'string') {
        for (const pair of document.cookie.split(';')) {
          const name = pair.trim().split('=')[0] ?? '';
          if (ours(name)) {
            cookieStore(document, name).clear();
          }
        }
      }
    },
  };
}

/** The page's localStorage, or undefined where there is none or reading it throws, as a blocked one does. */
function localStorageOf(global: {
  localStorage?: Storage;
}): Storage | undefined {
  try {
    const storage = global.localStorage;
    // Touched once, because a sandboxed frame or blocked site data throws on use rather than on read.
    storage?.getItem(GUEST_STORAGE_KEY);
    return storage ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * localStorage, taking over a guest an earlier version left in `cookie`.
 *
 * The cookie only ever holds what localStorage could not: a guest from before, which a read
 * moves across, or one whose write localStorage refused, as a full one does. Whatever is written
 * successfully clears it, so a guest minted fresh for the next person at the keyboard never
 * leaves the previous one's token behind in it, to be sent with every request and read back
 * once localStorage is cleared.
 */
function localStore(
  storage: Storage,
  cookie: CookieStore | undefined,
  key: string,
): GuestStore {
  // Whether the cookie is there is read without decoding it, so one an earlier page left
  // malformed is still cleared rather than stopping a sign-out half way.
  const clearCookie = () => {
    if (cookie?.held()) {
      cookie.clear();
    }
  };
  return {
    read() {
      const held = storage.getItem(key) ?? undefined;
      if (held !== undefined || !cookie) {
        return held;
      }
      const carried = cookie.read();
      if (carried !== undefined) {
        try {
          storage.setItem(key, carried);
          cookie.clear();
        } catch {
          // localStorage refused it; the cookie goes on holding it rather than lose the guest.
        }
      }
      return carried;
    },
    write(value) {
      try {
        storage.setItem(key, value);
      } catch (cause) {
        // A full localStorage refuses the write after the router has already spent the
        // refresh secret this guest replaced, so the guest is kept in the cookie instead, and
        // the stale entry dropped so a read finds the cookie's rather than the spent one.
        if (!cookie) {
          throw cause;
        }
        storage.removeItem(key);
        cookie.write(value);
        return;
      }
      clearCookie();
    },
    clear() {
      storage.removeItem(key);
      clearCookie();
    },
  };
}

/** The guest cookie, which can also say whether it is there without reading what it holds. */
interface CookieStore extends GuestStore {
  held(): boolean;
}

function cookieStore(document: { cookie: string }, key: string): CookieStore {
  // Secure wherever the page is served over https, so the token never goes out in the clear;
  // left off a localhost page served over http, which could not set a Secure cookie at all.
  const secure =
    (globalThis as { location?: { protocol?: string } }).location?.protocol ===
    'https:'
      ? '; Secure'
      : '';
  /** The cookie's value as it is stored, still encoded, or undefined when there is none. */
  const raw = (): string | undefined => {
    for (const pair of document.cookie.split(';')) {
      const [name, ...rest] = pair.trim().split('=');
      if (name === key) {
        return rest.join('=');
      }
    }
    return undefined;
  };
  return {
    held: () => raw() !== undefined,
    read() {
      const value = raw();
      if (value === undefined) {
        return undefined;
      }
      try {
        return decodeURIComponent(value);
      } catch {
        // Not a value this SDK wrote. Like JSON that does not parse, it is no guest: a fresh one
        // is minted, and writing it clears this.
        return undefined;
      }
    },
    write(value) {
      const expires = new Date(
        Date.now() + COOKIE_DAYS * 86_400_000,
      ).toUTCString();
      // SameSite=Lax rather than Strict: the guest has to survive arriving from a link,
      // which is how most of them arrive.
      document.cookie = `${key}=${encodeURIComponent(value)}; path=/; expires=${expires}; SameSite=Lax${secure}`;
    },
    clear() {
      document.cookie = `${key}=; path=/; max-age=0; SameSite=Lax${secure}`;
    },
  };
}
