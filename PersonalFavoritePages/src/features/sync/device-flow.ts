// GitHub's device flow (feature E, E.6), as E.0 found it on PC and phone:
// the OAuth app's client id alone (no secret), scope `gist`, a token that
// does not expire and no refresh token. The person enters the code on
// github.com/login/device; this page asks every `interval` seconds
// meanwhile, and only while its window is open.
import {
  DEVICE_FLOW_MAX_MS,
  GITHUB_ACCESS_TOKEN_URL,
  GITHUB_CLIENT_ID,
  GITHUB_DEVICE_CODE_URL,
  GITHUB_DEVICE_PAGE,
} from '../../config';
import {GitHubError, failureOf, jsonOf, request} from './github';

/** What the person needs, and what this page asks with. */
export type DeviceGrant = {
  /** e.g. WDJB-MJHT, entered on GitHub. */
  userCode: string;
  /** Where to enter it: GitHub's page, whatever the answer says. */
  page: string;
  deviceCode: string;
  /** Seconds between asks. */
  interval: number;
  /** ms since the epoch. */
  expiresAt: number;
};

/** Why waiting for the person ended without a token. */
export type DeviceFlowEnd =
  /** Declined on GitHub. */
  | 'denied'
  /** The code ran out (15 minutes). */
  | 'expired'
  /** The window was closed. */
  | 'cancelled';

export class DeviceFlowError extends Error {
  constructor(readonly end: DeviceFlowEnd) {
    super(`Device flow: ${end}`);
    this.name = 'DeviceFlowError';
  }
}

/** A form POST to github.com, answered as JSON. */
async function post(url: string, form: Record<string, string>) {
  const answer = await request(
    'POST',
    url,
    {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    new URLSearchParams(form).toString(),
  );
  if (answer.status >= 300) throw failureOf(answer);
  const body = jsonOf(answer);
  return (body && typeof body === 'object' ? body : {}) as Record<
    string,
    unknown
  >;
}

/** @return A new code for the person to enter on GitHub. */
export async function requestDeviceCode(
  now = Date.now(),
): Promise<DeviceGrant> {
  const body = await post(GITHUB_DEVICE_CODE_URL, {
    client_id: GITHUB_CLIENT_ID,
    scope: 'gist',
  });
  if (
    typeof body.device_code !== 'string' ||
    typeof body.user_code !== 'string' ||
    !/^[A-Z0-9-]{4,20}$/.test(body.user_code)
  ) {
    throw new GitHubError('invalid', 200, 'no device code');
  }
  const seconds = Number(body.expires_in);
  const life =
    seconds > 0
      ? Math.min(seconds * 1000, DEVICE_FLOW_MAX_MS)
      : DEVICE_FLOW_MAX_MS;
  return {
    userCode: body.user_code,
    page: GITHUB_DEVICE_PAGE,
    deviceCode: body.device_code,
    interval: Math.max(Number(body.interval) || 5, 5),
    expiresAt: now + life,
  };
}

/**
 * Asks GitHub every `interval` seconds until the person approves the
 * code, then returns the token. Slower when GitHub says `slow_down`.
 * @param grant
 * @param isCancelled Asked before each request: the window was closed.
 * @return The token; DeviceFlowError 'denied', 'expired' or 'cancelled'.
 *     A failed request (network, GitHub's trouble) is a GitHubError.
 */
export async function waitForToken(
  grant: DeviceGrant,
  isCancelled: () => boolean,
): Promise<string> {
  let interval = grant.interval;
  for (;;) {
    await new Promise(resolve => window.setTimeout(resolve, interval * 1000));
    if (isCancelled()) throw new DeviceFlowError('cancelled');
    if (Date.now() >= grant.expiresAt) throw new DeviceFlowError('expired');
    const body = await post(GITHUB_ACCESS_TOKEN_URL, {
      client_id: GITHUB_CLIENT_ID,
      device_code: grant.deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
    if (isCancelled()) throw new DeviceFlowError('cancelled');
    if (typeof body.access_token === 'string' && body.access_token) {
      return body.access_token;
    }
    switch (body.error) {
      case 'authorization_pending':
        break;
      case 'slow_down':
        interval = Math.max(Number(body.interval) || 0, interval + 5);
        break;
      case 'access_denied':
        throw new DeviceFlowError('denied');
      case 'expired_token':
        throw new DeviceFlowError('expired');
      default:
        throw new GitHubError(
          'invalid',
          200,
          typeof body.error === 'string' ? body.error.slice(0, 50) : '',
        );
    }
  }
}
