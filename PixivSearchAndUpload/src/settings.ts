/** The Danbooru looked up when none is set. */
export const DEFAULT_DANBOORU_URL = 'https://danbooru.donmai.us/';

/** What the user can set from the manager's menu. */
export interface Settings {
  /** The Danbooru to look up and upload to, ending in "/". */
  readonly danbooruUrl: string;
  /** Whether list thumbnails have an upload button (D2). */
  readonly listButtons: boolean;
  /** Whether a like on an artwork page looks the work up again (D5). */
  readonly likeRechecks: boolean;
  /**
   * Whether the script runs on a desktop browser too. On unless the user
   * switches it off (since 2.0.0; off by default while the desktop pages
   * were being done): someone who keeps Pixiv Image Searches and Stuff on
   * a desktop switches this off there.
   */
  readonly desktopPages: boolean;
}

/** Where each setting is kept in the manager's storage. */
export const SETTING_KEYS = {
  danbooruUrl: 'danbooru',
  listButtons: 'listButtons',
  likeRechecks: 'likeRechecks',
  desktopPages: 'desktopPages',
} as const;

/**
 * A Danbooru address as typed or stored: "https://" is added when no scheme
 * is given, and the query and fragment are dropped. Null when it is not an
 * https address of a named host, or an http one of localhost.
 */
export function normalizeDanbooruUrl(value: unknown): string | null {
  // Nothing typed fails as an address with no host.
  if (typeof value !== 'string') {
    return null;
  }
  const typed = value.trim();
  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`,
    );
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost';
  const named = local || /^[a-z\d-]+(\.[a-z\d-]+)+$/i.test(url.hostname);
  // Plain http would send the account's cookie in the clear: only to a
  // Danbooru on this computer.
  const secure =
    url.protocol === 'https:' || (local && url.protocol === 'http:');
  if (!secure || !named) {
    return null;
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/`;
}

/** The settings stored, with the defaults for what is missing or unusable. */
export function readSettings(read: (key: string) => unknown): Settings {
  // On unless switched off: only a stored false counts.
  const flag = (key: string): boolean => read(key) !== false;
  return {
    danbooruUrl:
      normalizeDanbooruUrl(read(SETTING_KEYS.danbooruUrl)) ??
      DEFAULT_DANBOORU_URL,
    listButtons: flag(SETTING_KEYS.listButtons),
    likeRechecks: flag(SETTING_KEYS.likeRechecks),
    desktopPages: flag(SETTING_KEYS.desktopPages),
  };
}
