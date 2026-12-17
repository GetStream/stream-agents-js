/**
 * A Stream user token as an app's backend mints one: a JWT naming its user. The chat socket
 * checks that name before it dials. `label` tells two tokens of one user apart, and stands
 * where the signature would.
 */
export function tokenFor(
  userId: string,
  label = `token-for-${userId}`,
): string {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ user_id: userId })}.${label}`;
}
