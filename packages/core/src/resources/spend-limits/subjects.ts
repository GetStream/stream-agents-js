import { checkCategory, checkTeam } from '../../backend/categories.js';
import { ConfigurationError } from '../../errors/index.js';
import { type Amount, amountOf } from '../usd.js';
import type { LimitSubject, LimitTarget, SubjectIds } from './types.js';

export function limitMicros(amount: Amount): number {
  const usd = amountOf(amount);
  if (usd.micros < 0n) {
    throw new ConfigurationError(
      `a spend limit of ${usd.toString()} is below zero`,
    );
  }
  return usd.toWire();
}

/** The ids as a body names them, each only when set. */
export function bodyIds(ids: SubjectIds): {
  app_id?: string;
  api_key?: string;
  user_id?: string;
  team?: string;
  category?: string;
} {
  return {
    ...(ids.appId ? { app_id: ids.appId } : {}),
    ...(ids.apiKey ? { api_key: ids.apiKey } : {}),
    ...(ids.userId ? { user_id: ids.userId } : {}),
    ...(ids.team ? { team: ids.team } : {}),
    ...(ids.category ? { category: ids.category } : {}),
  };
}

/** The ids as a list's query names them; `api_key` there is the caller's own credential. */
export function queryIds(ids: SubjectIds) {
  return {
    app_id: ids.appId || undefined,
    api_key_id: ids.apiKey || undefined,
    user_id: ids.userId || undefined,
    team: ids.team || undefined,
    category: ids.category || undefined,
  };
}

/** The subject a write is about, as the router names it. */
export function target(of: LimitTarget): LimitSubject {
  if (!of.subject) {
    throw new ConfigurationError(
      'name the subject: organization, app, api_key, user, team or category',
    );
  }
  return kindOf(of);
}

/**
 * The subject a reset, a reading of usage or a grant is about: one subject, never a default. A
 * user or API key left out would be read as every one of them by a limit, but the router
 * refuses it here, so it is refused before anything is sent.
 */
export function oneSubject(of: LimitTarget): LimitSubject {
  const subject = target(of);
  if (subject === 'user' && !of.userId) {
    throw new ConfigurationError(
      'name the user in userId: this is about one user, not a default for all',
    );
  }
  if (subject === 'api_key' && !of.apiKey) {
    throw new ConfigurationError(
      'name the API key in apiKey: this is about one key, not a default for all',
    );
  }
  return subject;
}

/** The subject a list filters on, as the router names it, with its names checked. */
export function filtering(
  filter: SubjectIds & { readonly subject?: LimitSubject },
): LimitSubject | undefined {
  if (filter.subject) {
    return kindOf({ ...filter, subject: filter.subject });
  }
  if (filter.team) {
    checkTeam(filter.team);
  }
  if (filter.category) {
    checkCategory(filter.category);
  }
  return undefined;
}

/**
 * The subject as the router names it: a team or category within an app is `app_team` or
 * `app_category`. It refuses what the router would, before anything is sent.
 */
function kindOf(of: LimitTarget): LimitSubject {
  let subject = of.subject;
  if (of.category) {
    checkCategory(of.category);
  }
  if (of.team) {
    checkTeam(of.team);
  }
  if (subject === 'team' || subject === 'app_team') {
    if (!of.team) {
      throw new ConfigurationError(
        `a ${subject} subject names its team in team`,
      );
    }
    if (subject === 'team' && of.appId) {
      subject = 'app_team';
    }
  }
  if (subject === 'category' || subject === 'app_category') {
    if (!of.category) {
      throw new ConfigurationError(
        `a ${subject} subject names its category in category`,
      );
    }
    if (subject === 'category' && of.appId) {
      subject = 'app_category';
    }
  }
  if (of.team && subject !== 'team' && subject !== 'app_team') {
    throw new ConfigurationError(
      `team is for the team subject, not ${subject}`,
    );
  }
  if (of.category && subject !== 'category' && subject !== 'app_category') {
    throw new ConfigurationError(
      `category is for the category subject, not ${subject}`,
    );
  }
  if ((subject === 'app_team' || subject === 'app_category') && !of.appId) {
    throw new ConfigurationError(
      `an ${subject} subject names its app in appId`,
    );
  }
  return subject;
}
