import { ConfigurationError } from '../errors/index.js';

/**
 * The rule the router and the proxy hold usage categories to. A team is a category of its
 * own, team:<name>, which is why its name is shorter and has no ':'.
 */
const TEAM_PREFIX = 'team:';

const MAX_CATEGORIES = 10;

const TEAM = /^[A-Za-z0-9_.-]{1,59}$/;

const CATEGORY = /^[A-Za-z0-9_.:-]{1,64}$/;

/** The team, or a ConfigurationError naming why the router would refuse it. */
export function checkTeam(team: string): string {
  if (typeof team !== 'string' || !TEAM.test(team)) {
    throw new ConfigurationError(
      `team ${JSON.stringify(team)} is not 1 to 59 characters of A-Z, a-z, 0-9, _ . and -`,
    );
  }
  return team;
}

/** The usage category, or a ConfigurationError naming why the router would refuse it. */
export function checkCategory(category: string): string {
  if (typeof category !== 'string' || !CATEGORY.test(category)) {
    throw new ConfigurationError(
      `usage category ${JSON.stringify(category)} is not 1 to 64 characters of A-Z, a-z, 0-9, _ . : and -`,
    );
  }
  // In any case, as the proxy reads it: Team:finance would be a second team.
  if (category.slice(0, TEAM_PREFIX.length).toLowerCase() === TEAM_PREFIX) {
    throw new ConfigurationError(
      `usage category ${JSON.stringify(category)} names a team: pass it as team instead`,
    );
  }
  return category;
}

/**
 * The categories each once and sorted, as the proxy keeps them, or a ConfigurationError
 * naming the one the router would refuse.
 */
export function checkedCategories(
  team: string | undefined,
  categories: readonly string[],
): readonly string[] {
  if (typeof categories === 'string') {
    throw new ConfigurationError(
      `usageCategories is a list of categories, not the one string ${JSON.stringify(categories)}`,
    );
  }
  const kept = [...new Set(categories.map(checkCategory))].sort();
  if (team !== undefined) {
    checkTeam(team);
  }
  const count = kept.length + (team === undefined ? 0 : 1);
  if (count > MAX_CATEGORIES) {
    throw new ConfigurationError(
      `at most ${MAX_CATEGORIES} usage categories, the team included; these are ${count}`,
    );
  }
  return kept;
}

/** The `team` and `usage_categories` claims, each only when there is one. */
export function categoryClaims(
  team: string | undefined,
  categories: readonly string[],
): Record<string, unknown> {
  return {
    ...(team ? { team } : {}),
    ...(categories.length > 0 ? { usage_categories: [...categories] } : {}),
  };
}
