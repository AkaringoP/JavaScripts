import {SETTING_KEYS, normalizeDanbooruUrl} from './settings';
import type {Settings} from './settings';

/** What the menu needs from the manager and the page. */
export interface MenuHost {
  /** Adds an entry, or replaces the one with the same id in place. */
  readonly register: (label: string, run: () => void, id: string) => void;
  readonly prompt: (message: string, value: string) => string | null;
  readonly write: (key: string, value: unknown) => void;
  readonly reload: () => void;
  readonly legend: () => void;
  /** Confirms a change on screen. */
  readonly say: (text: string) => void;
  /** The switches changed: they apply at once. */
  readonly changed: (settings: Settings) => void;
}

/** The label of the switch for the desktop pages. */
function desktopLabel(on: boolean): string {
  return `PC pages: ${on ? 'on' : 'off'}`;
}

/**
 * Adds the switch for the desktop pages, on a desktop only. It takes effect
 * on a reload, which it does itself: the script starts or stays idle from
 * the start of a page.
 */
export function registerDesktopSwitch(
  on: boolean,
  host: Pick<MenuHost, 'register' | 'write' | 'reload'>,
): void {
  host.register(
    desktopLabel(on),
    () => {
      host.write(SETTING_KEYS.desktopPages, !on);
      host.reload();
    },
    'pdsu-desktop',
  );
}

/** The menu's switches. */
const SWITCHES = [
  {key: 'listButtons', label: 'Upload buttons on lists', id: 'pdsu-lists'},
  {key: 'likeRechecks', label: 'Like looks the work up again', id: 'pdsu-like'},
] as const;

/**
 * Adds the script's entries to the manager's menu: the Danbooru to use,
 * which takes effect on a reload; the legend; and the switches, which take
 * effect at once, are confirmed on screen and relabel their entry.
 */
export function registerMenu(
  initial: Settings,
  host: MenuHost,
  desktop = false,
): void {
  let settings = initial;
  host.register(
    `Danbooru: ${new URL(settings.danbooruUrl).host}`,
    () => {
      const typed = host.prompt('Danbooru address', settings.danbooruUrl);
      if (typed === null) {
        return;
      }
      const url = normalizeDanbooruUrl(typed);
      if (url === null) {
        host.say(
          'Not changed: enter an address such as https://danbooru.donmai.us',
        );
        return;
      }
      host.write(SETTING_KEYS.danbooruUrl, url);
      host.reload();
    },
    'pdsu-danbooru',
  );
  host.register('Legend', host.legend, 'pdsu-legend');
  // A desktop's like is not watched (its button has no stable mark): no
  // switch for it there.
  SWITCHES.filter(({key}) => !desktop || key !== 'likeRechecks').forEach(
    ({key, label, id}) => {
      const labelled = (): string =>
        `${label}: ${settings[key] ? 'on' : 'off'}`;
      const flip = (): void => {
        settings = {...settings, [key]: !settings[key]};
        host.write(SETTING_KEYS[key], settings[key]);
        host.register(labelled(), flip, id);
        host.say(labelled());
        host.changed(settings);
      };
      host.register(labelled(), flip, id);
    },
  );
}
