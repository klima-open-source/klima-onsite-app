function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * The claims of a JWT, read without verifying it (the server did). `null` =
 * not a token with readable claims; `undefined` = this phone cannot decode.
 * Read by the session (`exp`, whose token it holds) and by the client, which
 * checks a token's `sub` before it sends a call meant for one person.
 */
export function jwtClaims(
  token: string,
): Record<string, unknown> | null | undefined {
  if (typeof atob !== 'function') return undefined;
  const payload = token.split('.')[1];
  if (!payload) return null;
  const padded = payload
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(payload.length / 4) * 4, '=');
  let text: string;
  try {
    text = atob(padded);
  } catch {
    return undefined;
  }
  try {
    const claims: unknown = JSON.parse(text);
    return isRecord(claims) ? claims : null;
  } catch {
    return null;
  }
}
