import type {FetchResult} from './lookup/response';
import type {WatchStore} from './recheck';

/** How long a check of the account holds, in this tab and for the others. */
export const ACCOUNT_MAX_AGE_MS = 10 * 60 * 1000;
/**
 * How long a check that found a problem holds: shorter, since the user may
 * fix it in another tab. Within it no tab asks again, and none tells again.
 */
export const ACCOUNT_PROBLEM_AGE_MS = 5 * 60 * 1000;

/** What the script needs to know about the account asking Danbooru. */
export interface Account {
  /** Logged out: lookups work, uploads need an account. */
  readonly anonymous: boolean;
  /**
   * The account's safe mode is on: Danbooru finds only posts rated General,
   * so the others show as missing.
   */
  readonly safeMode: boolean;
}

/** A check as stored for every pixiv tab. Nothing names the account. */
interface StoredCheck extends Account {
  /** The Danbooru it was made for. */
  readonly host: string;
  readonly at: number;
}

/**
 * Reads Danbooru's answer to /profile.json: the account's ID, null when
 * logged out, and its safe-mode setting. Null for anything else.
 */
export function readProfile(result: FetchResult): Account | null {
  if (result.kind !== 'response' || result.status !== 200) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(result.text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || !('id' in body)) {
    return null;
  }
  return {
    anonymous: body.id === null,
    safeMode: 'enable_safe_mode' in body && body.enable_safe_mode === true,
  };
}

/** A stored check, if it is one. */
function readStored(raw: unknown): StoredCheck | null {
  let check: unknown;
  try {
    check = JSON.parse(typeof raw === 'string' ? raw : 'null');
  } catch {
    return null;
  }
  return typeof check === 'object' &&
    check !== null &&
    'host' in check &&
    typeof check.host === 'string' &&
    'at' in check &&
    typeof check.at === 'number' &&
    'anonymous' in check &&
    typeof check.anonymous === 'boolean' &&
    'safeMode' in check &&
    typeof check.safeMode === 'boolean'
    ? {
        host: check.host,
        at: check.at,
        anonymous: check.anonymous,
        safeMode: check.safeMode,
      }
    : null;
}

/** How long a check holds, by whether it found a problem. */
function maxAge(troubled: boolean): number {
  return troubled ? ACCOUNT_PROBLEM_AGE_MS : ACCOUNT_MAX_AGE_MS;
}

/** What the account check needs from the rest of the script. */
export interface AccountHost {
  readonly fetch: (url: string) => Promise<FetchResult>;
  readonly isVisible: () => boolean;
  readonly isOnline: () => boolean;
  /** Told what each check of this tab's own found. */
  readonly found: (account: Account) => void;
}

/**
 * Checks the account asking Danbooru: logged in or out, safe mode on or off.
 *
 * A check is stored for every pixiv tab. A tab takes over a check another
 * tab made in the last ACCOUNT_MAX_AGE_MS if it found nothing wrong, or in
 * the last ACCOUNT_PROBLEM_AGE_MS if it found a problem, without telling
 * it: the tab that made it did. A check runs when the tab is shown, at
 * start too, once the last is older than that, one at a time, never from
 * a hidden tab or offline.
 */
export class AccountCheck {
  private readonly host: AccountHost;
  private readonly store: WatchStore;
  private readonly base: string;
  private checkedAt = 0;
  private troubled = false;
  private running = false;

  /** Checks nothing until the tab is first shown. */
  constructor(host: AccountHost, store: WatchStore, base: string) {
    this.host = host;
    this.store = store;
    this.base = base;
  }

  /**
   * When the tab is shown, at start too: takes over a check from another
   * tab, or checks if there is none or it is too old.
   */
  returned(): void {
    this.adopt();
    if (Date.now() - this.checkedAt > maxAge(this.troubled)) {
      void this.check();
    }
  }

  /**
   * Takes over a recent check. Every check, this tab's own too, replaces
   * the one stored, so it is never older than ours.
   */
  private adopt(): void {
    const stored = readStored(this.store.read());
    if (stored?.host !== this.base) {
      return;
    }
    const troubled = stored.anonymous || stored.safeMode;
    const age = Date.now() - stored.at;
    if (age >= 0 && age <= maxAge(troubled)) {
      this.checkedAt = stored.at;
      this.troubled = troubled;
    }
  }

  /** Asks Danbooru, stores what it says, and tells. */
  private async check(): Promise<void> {
    if (this.running || !this.host.isVisible() || !this.host.isOnline()) {
      return;
    }
    this.running = true;
    try {
      const account = readProfile(
        await this.host.fetch(new URL('profile.json', this.base).href),
      );
      if (account === null) {
        return;
      }
      this.checkedAt = Date.now();
      this.troubled = account.anonymous || account.safeMode;
      const stored: StoredCheck = {
        host: this.base,
        at: this.checkedAt,
        ...account,
      };
      this.store.write(JSON.stringify(stored));
      this.host.found(account);
    } finally {
      this.running = false;
    }
  }
}
