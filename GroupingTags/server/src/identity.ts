/**
 * @fileoverview Who sends a request. The Worker of HighlightImportantTags
 * (hit-api) signs users in and holds the block list for both scripts: this
 * one holds neither the secret nor the list, and asks it over a service
 * binding.
 */

export interface Block {
  reason: string;
  expires_at: number | null;
}

export interface Caller {
  userId: number;
  isAdmin: boolean;
  /** Admin actions need a token from the last day; with an older one an
   * admin is a user like any other. */
  freshAdmin: boolean;
  block: Block | null;
}

export interface IdentityService {
  check(token: string): Promise<Caller | null>;
}

/** The sender, null without a valid token, or that hit-api did not answer. */
export async function callerOf(
  request: Request,
  hit: IdentityService,
): Promise<Caller | null | 'unavailable'> {
  const match = /^Bearer (\S+)$/.exec(
    request.headers.get('Authorization') ?? '',
  );
  if (match === null) return null;
  try {
    return await hit.check(match[1]);
  } catch (error) {
    console.error(error);
    return 'unavailable';
  }
}
