import type { Schemas } from '../client/client.js';
import type { StreamAgents } from '../client/client.js';
import { ConfigurationError } from '../errors/index.js';
import {
  type ConnectionCredentialValues,
  credentialValues,
} from './connection-credentials.js';

/** One account the app or one of its users holds at a connector, such as a user's Linear. */
export type Connection = Schemas['Connection'];
/** A consent started for a connection: where to send the browser, and until when. */
export type Authorization = Schemas['Authorization'];

/** Whose connection a call is about. */
export interface ConnectionUser {
  /**
   * The end user whose connection it is, sent as the owner and signed into the token as the user the call acts for. Left out or
   * empty, it is the app's own connection, and the call adds no user (a client built with a
   * `userId` of its own still sends that one, as on its other calls). Only a server holding the
   * API secret may name one: a device or page gets a `ConfigurationError`.
   */
  readonly userId?: string;
}

/** How a connection is created, and whose it is. */
export interface ConnectionOptions extends ConnectionUser {
  /** Tells the owner's connections to the same connector apart. */
  readonly label?: string;
  /**
   * How the connection signs in, one of the connector's schemes, such as
   * `oauth2_client_credentials`. Left out, it is the connector's default: its only scheme, or
   * the one scheme that is not `bearer`, `api_key` or `none`. A connector with several schemes
   * and no such default refuses a connection that leaves it out.
   */
  readonly authScheme?: string;
  /**
   * Values for the connector's inputs, such as a region or an instance's domain. Each input
   * with no default must be set unless the connector marks it optional.
   */
  readonly inputs?: Readonly<Record<string, string>>;
}

/** Where a consent sends the browser back to, and whose connection it is. */
export interface AuthorizationOptions extends ConnectionUser {
  /**
   * The app's own page the browser goes back to when the consent ends, with `connection_id` and
   * `status` added to its query. Left out, it goes back to the dashboard.
   */
  readonly returnUrl?: string;
  /** Optional owner email checked against connector domain rules. */
  readonly email?: string;
}

/** Which connections `list` reads. */
export interface ConnectionFilter extends ConnectionUser {
  /** Keeps one connector's, such as `linear`. Left out, every connector's. */
  readonly connectorId?: string;
}

/** The page size `list` reads in, the most the router answers. */
const PAGE = 200;

/**
 * The accounts the app and its users hold at connectors, such as a user's Linear: what an
 * agent's tools reach that account through. Server side only: the router refuses a user's
 * token with a 403 `server_side_only`.
 *
 * The user is a parameter of each call, never a client of its own. With `userId` the call is
 * about that user's connections: the user goes to the router as the owner and in the
 * token alike, on reads too, so the two never differ. Without it the call is about
 * the app's own connections. An app's connection is reached whatever `userId` a call names; a
 * user's only with that user's id, and for anybody else it is not found, the same as one that
 * does not exist.
 *
 * ```ts
 * const connection = await api.connections.create("linear", { userId: "alice" });
 * const consent = await api.connections.authorize(connection.id, { returnUrl, userId: "alice" });
 * ```
 */
export class Connections {
  private readonly client: StreamAgents;

  constructor(client: StreamAgents) {
    this.client = client;
  }

  /**
   * Stores a pending connection to `connectorId`, a built-in such as `linear` or one of the app's
   * own connectors: the user's when `userId` names one, else the app's.
   */
  async create(
    connectorId: string,
    options: ConnectionOptions = {},
  ): Promise<Connection> {
    const owner: Schemas['ConnectionOwner'] = options.userId
      ? { type: 'user', user_id: options.userId }
      : { type: 'app' };
    return this.as(options.userId).post('/v1/agents/connections', {
      body: {
        connector_id: connectorId,
        ...(options.label ? { label: options.label } : {}),
        ...(options.authScheme ? { auth_scheme: options.authScheme } : {}),
        ...(options.inputs && Object.keys(options.inputs).length > 0
          ? { inputs: options.inputs }
          : {}),
        owner,
      },
    });
  }

  /**
   * Starts the provider's consent for a connection: a first one for a pending connection, a
   * reconnect for one connected before. Open `launch_url` in a popup from a page of `returnUrl`'s
   * origin and post it `handoff_token`; the attempt ends at `expires_at`.
   */
  async authorize(
    id: string,
    options: AuthorizationOptions = {},
  ): Promise<Authorization> {
    const body = {
      ...(options.returnUrl ? { return_url: options.returnUrl } : {}),
      ...(options.email ? { email: options.email } : {}),
    };
    return this.as(options.userId).post(
      '/v1/agents/connections/{id}/authorizations',
      {
        path: { id: named(id) },
        ...(Object.keys(body).length > 0 ? { body } : {}),
      },
    );
  }

  /**
   * Stores the credentials of a connection that signs in without a person's consent, and
   * connects it: a client id and secret for `oauth2_client_credentials`, which the router trades
   * for a token at once, a `BearerToken`, an `ApiKeyCredentials`, or `null` for `none`.
   *
   * It takes the connection as `create`, `get` or `list` returned it, and acts for its owner. Its
   * `revision` must still be the stored one: a 409 `RouterError` says the connection changed
   * since it was read, so read it again and retry. A 409 also answers a connection whose owner
   * type the connector no longer takes, where a retry does not help; its message says which. A
   * 400 is the router's refusal of the credentials, and its message says why.
   *
   * ```ts
   * const connection = await api.connections.create("salesforce", {
   *   authScheme: "oauth2_client_credentials",
   * });
   * await api.connections.setCredentials(connection, new ClientCredentials(id, secret));
   * ```
   */
  async setCredentials(
    connection: Pick<Connection, 'id' | 'owner' | 'revision'>,
    credentials: ConnectionCredentialValues,
  ): Promise<Connection> {
    const values = credentialValues(credentials);
    if (credentials !== null && values === undefined) {
      throw new ConfigurationError(
        'credentials are a ClientCredentials, a BearerToken, an ApiKeyCredentials or null',
      );
    }
    const owner =
      connection.owner.type === 'user' ? connection.owner.user_id : undefined;
    return this.as(owner).put('/v1/agents/connections/{id}/credentials', {
      path: { id: named(connection.id) },
      body: {
        expected_revision: connection.revision,
        ...(values ? { values } : {}),
      },
    });
  }

  /**
   * Sets whether a connection of a custom connector takes the edits its MCP server makes to its
   * tools and instructions. Taken, the next session uses a changed tool with nobody approving it,
   * so turn it on only for a server you control: anybody else's could give your agents new
   * instructions. A tool an agent config grants at a `schema_digest` still waits for the config
   * to name the new one. The connection's `take_tool_edits` says how it is set.
   */
  async setTakeToolEdits(
    id: string,
    takes: boolean,
    options: ConnectionUser = {},
  ): Promise<Connection> {
    return this.as(options.userId).put(
      '/v1/agents/connections/{id}/take-tool-edits',
      { path: { id: named(id) }, body: { take_tool_edits: takes } },
    );
  }

  /** One connection. Its `status` is `pending` until the owner consents. */
  async get(id: string, options: ConnectionUser = {}): Promise<Connection> {
    return this.as(options.userId).get('/v1/agents/connections/{id}', {
      path: { id: named(id) },
    });
  }

  /**
   * Every connection of the user `userId` names (only theirs, not the app's), or the app's own
   * without it, newest first, read page by page.
   */
  async list(filter: ConnectionFilter = {}): Promise<readonly Connection[]> {
    const client = this.as(filter.userId);
    const connections: Connection[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await client.get('/v1/agents/connections', {
        query: {
          owner_type: filter.userId ? 'user' : 'app',
          connector_id: filter.connectorId || undefined,
          limit: PAGE,
          cursor,
        },
      });
      connections.push(...(page.items ?? []));
      if (!page.has_more || !page.next_cursor) {
        return connections;
      }
      cursor = page.next_cursor;
    }
  }

  /**
   * Disconnects a connection and drops its credentials. One an agent config binds as its fixed
   * connection is refused with a 409.
   */
  async delete(id: string, options: ConnectionUser = {}): Promise<void> {
    await this.as(options.userId).delete('/v1/agents/connections/{id}', {
      path: { id: named(id) },
    });
  }

  /**
   * The client a call goes out on: this backend's credential speaking for `userId`, or for nobody.
   * A device or page holds its own user's token and the router refuses it here, so naming another
   * user from one is refused before anything is sent. A client the deprecated `actingFor` made
   * drops its user on a call naming none, so that call is the app's.
   */
  private as(userId: string | undefined): StreamAgents {
    const backend = this.client.backend;
    if (userId) {
      if (!backend.serverSide) {
        throw new ConfigurationError(
          "a user's connections are reached from a server holding the API secret, not from a device or page",
        );
      }
      return this.client.speakingFor(userId);
    }
    return backend.actsFor ? this.client.speakingFor('') : this.client;
  }
}

/**
 * The connection id a call names. An empty one is refused before anything is sent: it would ask
 * for `/v1/agents/connections/`, which names no connection.
 */
function named(id: string): string {
  if (!id) {
    throw new ConfigurationError('a connection needs its id');
  }
  return id;
}
