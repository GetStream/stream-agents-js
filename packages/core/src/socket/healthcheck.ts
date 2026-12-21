/**
 * How many of the router's healthcheck intervals may pass with nothing read before a socket is
 * taken for dead: two would drop one that a busy event loop or a slow hop held up for a moment,
 * and three is as long as the router's spec gives.
 */
export const HEALTHCHECKS_MISSED = 2.5;

/**
 * @internal The healthcheck intervals a router is taken at its word for. Outside them a router is wrong,
 * and its word would drop every socket the moment it opens, or never notice a dead one.
 */
export const HEALTHCHECK_INTERVAL_MS = Object.freeze({
  min: 1_000,
  max: 5 * 60_000,
});
