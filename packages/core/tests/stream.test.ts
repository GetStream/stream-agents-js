import { ChatConnection } from '../src/chat/connection/connection.js';
import { tokenFor } from './tokens.js';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import {
  ConfigurationError,
  StreamAgents,
  supportBranchOf,
} from '../src/index.js';
import { setTimeout as delay } from 'node:timers/promises';

import { streamTokens } from '../src/stream/credentials.js';
import { ChatSockets } from './chat-socket.js';
import { captureLogs, messages, quiet } from './logs.js';
import { useFakeClock } from './clock.js';

/** The user the chat client the SDK builds connects as, after `setUser(user)`. */
async function connect(user: {
  id: string;
  [field: string]: unknown;
}): Promise<unknown> {
  const chat = new ChatSockets();
  const api = new StreamAgents({
    url: 'http://127.0.0.1:9',
    customerId: 'local',
    apiKey: 'key',
    webSocket: chat.webSocket,
  });
  await api.setUser(user, tokenFor(user.id));
  await api.peers.chat();
  await api.disconnect();
  return chat.sockets[0]?.user;
}

// The user `setUser` takes keeps the app's own fields top level. Stream Chat takes them only
// under `custom`, and would not keep one written anywhere else.

/** How a chat client built here says goodbye, until `counted` slows it or makes it fail. */
const chatGoodbye = ChatConnection.prototype.disconnectUser;

afterEach(() => {
  ChatSockets.restore();
  ChatConnection.prototype.disconnectUser = chatGoodbye;
});

describe('the user the built chat client connects as', () => {
  it("has the app's own fields under custom", async () => {
    const user = {
      id: 'jim',
      name: 'Jim',
      image: 'https://example.com/jim.png',
      language: 'en',
      team: 'blue',
    };

    assert.deepEqual(await connect(user), {
      id: 'jim',
      name: 'Jim',
      image: 'https://example.com/jim.png',
      language: 'en',
      custom: { team: 'blue' },
    });
  });

  it('keeps what the app already put under custom', async () => {
    const user = { id: 'jim', custom: { team: 'blue' }, mood: 'fine' };

    assert.deepEqual(await connect(user), {
      id: 'jim',
      custom: { mood: 'fine', team: 'blue' },
    });
  });

  it("sends no custom when there is nothing of the app's", async () => {
    assert.deepEqual(await connect({ id: 'jim', name: 'Jim' }), {
      id: 'jim',
      name: 'Jim',
    });
  });
});

// The mark the router puts on each message it writes, read without the React components.
describe("a message's place among its alternatives", () => {
  const mark = {
    response_id: 'resp_2',
    parent_response_id: 'resp_1',
    question_response_id: 'resp_0',
    of: 'reply',
    index: 2,
    count: 3,
  };
  const expected = {
    of: 'reply',
    index: 2,
    count: 3,
    responseId: 'resp_2',
    parentResponseId: 'resp_1',
    questionResponseId: 'resp_0',
  };

  it("is read top level, where stream-chat 9 keeps the app's fields", () => {
    assert.deepEqual(
      supportBranchOf({ id: 'm1', text: 'Lisbon', support_branch: mark }),
      expected,
    );
  });

  it('is read under custom, where stream-chat 10 and a read-back branch keep them', () => {
    assert.deepEqual(
      supportBranchOf({ id: 'm1', custom: { support_branch: mark } }),
      expected,
    );
  });

  it('is absent for a message with no mark or a garbled one', () => {
    assert.equal(
      supportBranchOf({ id: 'm1', text: 'From before branches' }),
      undefined,
    );
    assert.equal(
      supportBranchOf({
        id: 'm1',
        support_branch: { ...mark, of: 'sideways' },
      }),
      undefined,
    );
    assert.equal(
      supportBranchOf({ id: 'm1', support_branch: { ...mark, index: '2' } }),
      undefined,
    );
  });

  it('is 1 of 1 for a mark with no place, a reply or a question by who wrote it', () => {
    const { of: _, index: __, count: ___, ...alone } = mark;
    assert.deepEqual(
      supportBranchOf({
        support_branch: alone,
        support_runtime: { role: 'assistant' },
      }),
      {
        ...expected,
        index: 1,
        count: 1,
      },
    );
    assert.equal(
      supportBranchOf({
        custom: { support_branch: alone, support_runtime: { role: 'user' } },
      })?.of,
      'question',
    );
    assert.equal(
      supportBranchOf({ support_branch: alone }),
      undefined,
      'nobody to tell which it is',
    );
  });

  it("names no parent for a conversation's first response", () => {
    const { parent_response_id: _, question_response_id: __, ...first } = mark;
    assert.deepEqual(supportBranchOf({ support_branch: first }), {
      ...expected,
      parentResponseId: '',
      questionResponseId: '',
    });
  });
});

/** The chat sockets of the test that is running, which the clients it builds open. */
let chatSockets = new ChatSockets();

/**
 * Fakes Stream Chat's socket, counting its connections. A chat client says goodbye over
 * `goodbye.ms` before it is disconnected, as it does over the network, and fails to with `fails`.
 */
function counted(goodbye: { ms: number; fails?: boolean } = { ms: 0 }): {
  chat: ChatSockets;
} {
  chatSockets = new ChatSockets();
  ChatConnection.prototype.disconnectUser = async function (
    this: ChatConnection,
  ) {
    if (goodbye.ms > 0) {
      await delay(goodbye.ms);
    }
    await chatGoodbye.call(this);
    if (goodbye.fails) {
      throw new Error('the network went away');
    }
  };
  return { chat: chatSockets };
}

async function signedIn(user: string): Promise<StreamAgents> {
  const api = new StreamAgents({
    url: 'http://127.0.0.1:9',
    customerId: 'local',
    apiKey: 'key',
    webSocket: chatSockets.webSocket,
  });
  await api.setUser({ id: user }, tokenFor(user));
  return api;
}

/** `work`, or a failure saying `message` when it has not settled within two seconds. */
async function within<T>(work: Promise<T>, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new assert.AssertionError({ message })),
      2_000,
    );
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Waits for `done` to hold, which a disconnect running in the background makes true. */
async function eventually(done: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!done()) {
    if (Date.now() > deadline) {
      assert.fail(message);
    }
    await delay(5);
  }
}

// Signing out has to stop the device receiving the user's chat events, and signing in as
// somebody else must not leave two clients connected at once. Swift does the same (GetStream/Agents#2736).
describe('signing out', () => {
  it('disconnects the chat client built for the user', async () => {
    const { chat } = counted();
    const api = await signedIn('john');
    await api.peers.chat();

    api.clearUser();

    await eventually(() => chat.users.length === 0, 'john is still connected');
    assert.equal(chat.disconnects, 1);
  });

  it("opens another user's client only once the last user's is disconnected", async () => {
    const { chat } = counted({ ms: 50 });
    const api = await signedIn('john');
    await api.peers.chat();

    await api.setUser({ id: 'jane' }, tokenFor('jane'));
    const janesChat = await api.peers.chat();

    assert.equal(janesChat.userId, 'jane');
    assert.equal(
      chat.overlapped,
      false,
      "jane's chat opened while john's was connected",
    );
    assert.deepEqual(chat.users, ['jane']);
  });

  it('keeps the clients when the same user hands over a new token', async () => {
    const { chat } = counted();
    const api = await signedIn('john');
    const first = await api.peers.chat();

    await api.setUser({ id: 'john' }, tokenFor('john', 'another-token'));
    const second = await api.peers.chat();
    await api.disconnect();

    assert.equal(first, second);
    assert.equal(chat.disconnects, 1, 'only disconnect() let it go');
  });

  it('builds a new chat client once Stream Chat refused the one it had for good', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { chat } = counted();
    const api = await signedIn('john');
    const first = (await api.peers.chat()) as ChatConnection;
    const closed = new Promise<void>((resolve) => {
      first.state.subscribe((state) => {
        if (state.kind === 'closed') {
          resolve();
        }
      });
    });

    const before = api.peers.generation;
    chat.refusal = { code: 17, StatusCode: 403, message: 'not allowed' };
    chat.sockets.at(-1)!.drop();
    await closed;
    assert.notEqual(
      api.peers.generation,
      before,
      'the sessions holding the refused client ask for another',
    );
    await assert.rejects(
      first.post('/api/v2/chat/channels/agent/kept/query', {}),
      /closed/,
      'the refused client sends nothing more',
    );

    chat.refusal = undefined;
    await api.setUser({ id: 'john' }, tokenFor('john', 'another-token'));
    const second = (await api.peers.chat()) as ChatConnection;
    const state = second.state.getLatestValue().kind;
    await api.disconnect();

    assert.notEqual(first, second);
    assert.equal(state, 'connected');
    assert.deepEqual(chat.sockets.at(-1)!.user?.id, 'john');
  });

  it('leaves the clients the app handed over connected', async () => {
    counted();
    const api = await signedIn('john');
    let disconnects = 0;
    api.use({
      chat: {
        userId: 'john',
        channel: (type: string, id: string) => ({ type, id }),
        connectUser: async () => undefined,
        disconnectUser: async () => {
          disconnects++;
        },
      },
    });
    await api.peers.chat();

    api.clearUser();
    await api.disconnect();

    assert.equal(disconnects, 0, "the app's client is the app's to disconnect");
  });

  it('builds no client while a disconnect is still under way', async () => {
    const { chat } = counted({ ms: 30 });
    const api = await signedIn('john');
    await api.peers.chat();

    const disconnecting = api.disconnect();
    await api.peers.chat();

    assert.equal(
      chat.overlapped,
      false,
      'a second chat client opened while the first was disconnecting',
    );
    await disconnecting;
  });

  it("takes a clearUser with nobody signed in for no sign-out, and keeps the app's own client", async () => {
    const api = new StreamAgents({
      url: 'http://127.0.0.1:9',
      customerId: 'local',
      apiKey: 'key',
    });
    const given = {
      userId: 'kiosk',
      channel: (type: string, id: string) => ({ type, id }),
      connectUser: async () => undefined,
      disconnectUser: async () => undefined,
    };
    api.use({ chat: given });

    api.clearUser();

    assert.equal(await api.peers.chat(), given);
  });

  it("refuses the app's own client still connected as the last user once nobody is set", async () => {
    counted();
    const api = await signedIn('john');
    api.use({
      chat: {
        userId: 'john',
        channel: (type: string, id: string) => ({ type, id }),
        connectUser: async () => undefined,
        disconnectUser: async () => undefined,
      },
    });
    await api.peers.chat();

    api.clearUser();

    await assert.rejects(api.peers.chat(), (error: Error) => {
      assert.equal(error.name, 'ConfigurationError');
      assert.match(error.message, /connected as john but no user is set/);
      return true;
    });
  });

  it('connects no client still fetching its token when the user signs out', async () => {
    const { chat } = counted();
    const api = new StreamAgents({
      url: 'http://127.0.0.1:9',
      customerId: 'local',
      apiKey: 'key',
      webSocket: chat.webSocket,
    });
    await api.setUser({ id: 'john' }, async () => {
      await delay(20);
      return tokenFor('john');
    });
    const opening = api.peers.chat();
    await delay(5);

    api.clearUser();

    await assert.rejects(opening, /belongs to john/);
    await eventually(
      () => chat.users.length === 0,
      'the client that opened after sign-out is still connected',
    );
  });

  it('never connects a client asked for as a user who signed out before it opened', async () => {
    const { chat } = counted();
    const api = await signedIn('john');
    const opening = api.peers.chat();

    api.clearUser();

    await assert.rejects(
      opening,
      /asked for as john, who has since signed out/,
    );
    assert.equal(chat.users.length, 0);
  });

  // A token fetch or a connect can hang (a fetch with no timeout, offline); the next user waits
  // for the last one's client no longer than a request would.
  it("opens the next user's client when the last one's never finishes opening", async () => {
    const { chat } = counted();
    const api = new StreamAgents({
      url: 'http://127.0.0.1:9',
      customerId: 'local',
      apiKey: 'key',
      timeoutMs: 50,
      webSocket: chat.webSocket,
    });
    let asked = false;
    await api.setUser({ id: 'john' }, () => {
      asked = true;
      return new Promise<string>(() => undefined);
    });
    void api.peers.chat();
    await eventually(() => asked, "john's token was never asked for");

    await api.setUser({ id: 'jane' }, tokenFor('jane'));

    const jane = await within(
      api.peers.chat(),
      "jane's chat waited on john's for good",
    );
    assert.equal(jane.userId, 'jane');
    await within(
      api.disconnect(),
      "disconnect() waited on john's chat for good",
    );
  });

  it("has disconnect() wait for a sign-out's disconnect, and disconnect nothing twice", async () => {
    const { chat } = counted({ ms: 50 });
    const api = await signedIn('john');
    await api.peers.chat();

    api.clearUser();
    await api.disconnect();

    assert.equal(
      chat.users.length,
      0,
      'disconnect() returned with john still connected',
    );
    assert.equal(chat.disconnects, 1);
  });

  it("opens the next user's client even when the last one's goodbye failed", async () => {
    const { chat } = counted({ ms: 0, fails: true });
    const api = await signedIn('john');
    await api.peers.chat();

    await api.setUser({ id: 'jane' }, tokenFor('jane'));
    const jane = await api.peers.chat();

    assert.equal(jane.userId, 'jane');
    assert.deepEqual(chat.users, ['jane']);
  });

  it('logs a goodbye that failed, which nobody else waits to hear of', async () => {
    counted({ ms: 0, fails: true });
    const api = await signedIn('john');
    await api.peers.chat();
    const logged = captureLogs();
    try {
      api.clearUser();
      await eventually(
        () => logged.some(({ level }) => level === 'warn'),
        'the failed goodbye was never logged',
      );

      // Only the failure is a warning; the chat client says it is closing at info.
      assert.deepEqual(
        logged
          .filter(({ level }) => level === 'warn')
          .map(({ level, message }) => `${level} ${message}`),
        [
          'warn [agents:stream]: the Stream chat client could not be disconnected (Error: the network went away)',
        ],
      );
    } finally {
      quiet();
    }
  });
});

describe('the token a Stream client is handed', () => {
  it('is refused, and logged, for a connection that belongs to somebody who signed out', async () => {
    const api = await signedIn('john');
    const tokens = streamTokens(
      api.backend,
      { apiKey: 'key', user: { id: 'jane' }, token: tokenFor('jane') },
      'voice',
    );
    const logged = captureLogs();
    try {
      await assert.rejects(tokens(), ConfigurationError);

      assert.deepEqual(messages(logged), [
        '[agents:stream]: a token for the Stream voice connection could not be had (ConfigurationError: the voice connection belongs to jane; disconnect it after changing users)',
      ]);
      assert.ok(
        messages(logged).every((line) => !line.includes('token-for')),
        'never the token itself',
      );
    } finally {
      quiet();
    }
  });
});
