import type {Judgement} from '../judge';
import {parsePixivImage} from '../pixiv-url';
import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Tile} from '../scan/tile';
import type {FixedAction} from '../upload';
import {FIXED_CLASS, UPLOAD_CLASS} from './style';

/** A second tap within this time is taken as the same one. */
export const TAP_LOCK_MS = 1_500;

/** Opens an address in a new tab. */
export type Opener = (url: string) => void;

/**
 * Opens an upload of an artwork in a new tab: in front, or behind when the
 * click asked for that (a middle click, or one with Ctrl or Command).
 */
export type Uploader = (
  url: string,
  artworkId: string,
  inFront: boolean,
) => void;

/** What the upload buttons do for a mouse and a keyboard (a desktop). */
export interface DesktopButtons {
  /** The browser's link menu is about to open the upload: watch the work. */
  readonly watch: (artworkId: string) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The buttons' icons, as SVG paths on a 24-unit square. */
const ICONS = {
  upload: 'M12 4l-6 6h4v6h4v-6h4zM5 18h14v2H5z',
  open: 'M13 4h7v7h-2V7.4l-7.3 7.3-1.4-1.4L16.6 6H13zM4 6h7v2H6v10h10v-5h2v7H4z',
  retry: 'M12 5V2L7 6.5 12 11V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z',
  wait: 'M5 10.5h3v3H5zm5.5 0h3v3h-3zm5.5 0h3v3h-3z',
} as const;

/** What the round button says it does, before what is known. */
const ACTION_WORDS: Readonly<Record<FixedAction['kind'], string>> = {
  open: 'Open on Danbooru',
  upload: 'Upload to Danbooru',
  retry: 'Look up again',
  wait: 'Checking Danbooru',
};

/** An icon, hidden from screen readers: the button's label speaks. */
function iconOf(path: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

/** A link of the script's own that opens a new tab, as a button. */
function createLink(className: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.setAttribute(OWN_ATTRIBUTE, '');
  link.className = className;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

/**
 * Makes a tap on an element act once per TAP_LOCK_MS. Every tap, a locked
 * one too, stops there: none reaches pixiv's link behind it, nor opens the
 * element's own address a second time. A middle click acts as a tap that
 * asks for a tab behind, as one with Ctrl or Command does, and does not
 * start the browser's scrolling.
 *
 * With `withKeys`, Enter on the element acts as a tap does, under the same
 * lock; a key held down repeats, and acts once.
 *
 * Only the user's own tap or key acts. A click made by a script in the page
 * stops there as well, and does nothing: the tab the manager opens is not
 * held back by the browser as a page's own would be.
 */
function onTap(
  element: HTMLElement,
  act: (inFront: boolean) => void,
  withKeys = false,
): void {
  let lastAt = -Infinity;
  const actOnce = (inFront: boolean): void => {
    const now = Date.now();
    if (now - lastAt < TAP_LOCK_MS) {
      return;
    }
    lastAt = now;
    act(inFront);
  };
  const onClick = (event: MouseEvent): void => {
    if (event.button > 1) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.isTrusted) {
      actOnce(event.button === 0 && !event.ctrlKey && !event.metaKey);
    }
  };
  element.addEventListener('click', onClick);
  element.addEventListener('auxclick', onClick);
  element.addEventListener('mousedown', event => {
    if (event.button === 1) {
      event.preventDefault();
    }
  });
  if (withKeys) {
    element.addEventListener('keydown', event => {
      if (event.key !== 'Enter') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.isTrusted && !event.repeat) {
        actOnce(true);
      }
    });
  }
}

/** Puts a button in the top-left corner of a picture in its cell. */
function fit(button: HTMLElement, picture: Element, cell: HTMLElement): void {
  const at = picture.getBoundingClientRect();
  const box = cell.getBoundingClientRect();
  button.style.left = `${String(at.left - box.left - cell.clientLeft)}px`;
  button.style.top = `${String(at.top - box.top - cell.clientTop)}px`;
}

/**
 * Upload buttons on pictures: list thumbnails, an artwork page's main
 * picture and its pages. A button becomes a real link when a finger comes
 * down on it, so a long press offers the browser's link menu; until then it
 * has no address, because Chromium follows every link of a page across the
 * screen as the page scrolls. The page is touched only when what a button
 * shows changes.
 *
 * On a desktop a button also takes the keyboard (Tab reaches it, Enter
 * uploads), and opening its link from the browser's menu watches the work
 * as an upload from the button does.
 */
export class Buttons {
  private readonly prepare: () => void;
  private readonly upload: Uploader;
  private readonly desktop: DesktopButtons | null;
  /** The button put on each cell, and what it shows. */
  private readonly buttons = new WeakMap<
    HTMLElement,
    {readonly button: HTMLAnchorElement; key: string}
  >();
  /**
   * What each button uploads. Kept here, not on the element: the page can
   * write on whatever is in it.
   */
  private readonly targets = new WeakMap<
    HTMLAnchorElement,
    {readonly url: string; readonly artworkId: string}
  >();
  /**
   * On a desktop artwork page, the picture each cell's button keeps to: the
   * cell is the box of the figure's width, and a picture narrower than it
   * sits in its middle. Both are watched for a change of size.
   */
  private readonly pictures = new Map<HTMLElement, HTMLElement>();
  /** The cell of each element watched: the cell itself, and its picture. */
  private readonly watched = new Map<Element, HTMLElement>();
  private resized: ResizeObserver | null = null;

  /**
   * Adds nothing to the page until the first button.
   * @param prepare Adds the script's style to the page, once.
   * @param upload Opens an upload in a new tab.
   * @param desktop What a desktop adds; null on a phone.
   */
  constructor(
    prepare: () => void,
    upload: Uploader,
    desktop: DesktopButtons | null = null,
  ) {
    this.prepare = prepare;
    this.upload = upload;
    this.desktop = desktop;
  }

  /**
   * Shows a tile's button, ringed when its picture is on Danbooru. Given a
   * judgement, the ring shows that state and the button says it: for a
   * picture that has no bar to show it.
   */
  show(
    tile: Tile,
    url: string,
    posted: boolean,
    state: Judgement | null = null,
  ): void {
    const words = posted
      ? 'Upload to Danbooru (it is there)'
      : 'Upload to Danbooru';
    const label = state === null ? words : `Upload to Danbooru: ${state.label}`;
    const key = [tile.artworkId, url, posted, state?.verdict, label].join('|');
    const placed = this.intact(tile) ? this.buttons.get(tile.cell) : undefined;
    if (placed?.key === key) {
      return;
    }
    this.prepare();
    const button = placed?.button ?? this.create();
    this.targets.set(button, {url, artworkId: tile.artworkId});
    button.dataset['artwork'] = tile.artworkId;
    if (button.hasAttribute('href')) {
      button.href = url;
    }
    button.toggleAttribute('data-posted', posted);
    if (state === null) {
      delete button.dataset['state'];
    } else {
      button.dataset['state'] = state.verdict;
    }
    button.setAttribute('aria-label', label);
    if (placed === undefined) {
      // A button the page moved elsewhere goes; the new one takes its place.
      this.hide(tile);
      // The button goes in a corner of the cell. The box of a page of the
      // vertical viewer is taken as it is, positioned or not.
      if (
        tile.kind === 'viewed' &&
        getComputedStyle(tile.cell).position === 'static'
      ) {
        tile.cell.style.position = 'relative';
      }
      tile.cell.append(button);
    }
    this.buttons.set(tile.cell, {button, key});
    this.keepToPicture(tile, button);
  }

  /**
   * Whether a tile's button is where it was put. True for a tile without
   * one: there is nothing to put back.
   */
  intact(tile: Tile): boolean {
    const placed = this.buttons.get(tile.cell);
    return placed === undefined || placed.button.parentNode === tile.cell;
  }

  /** Takes a tile's button away. */
  hide(tile: Tile): void {
    this.buttons.get(tile.cell)?.button.remove();
    this.buttons.delete(tile.cell);
    this.letGo(tile.cell);
  }

  /**
   * On a desktop artwork page, puts the button in the corner of its
   * picture, and keeps it there when pixiv sizes the picture to the window.
   */
  private keepToPicture(tile: Tile, button: HTMLAnchorElement): void {
    if (
      this.desktop === null ||
      (tile.kind !== 'main' && tile.kind !== 'page')
    ) {
      return;
    }
    const picture = Array.from(
      tile.cell.querySelectorAll<HTMLElement>('img'),
    ).find(
      img =>
        parsePixivImage(img.getAttribute('src') ?? '')?.artworkId ===
        tile.artworkId,
    );
    if (picture === this.pictures.get(tile.cell)) {
      return;
    }
    this.letGo(tile.cell);
    if (picture === undefined) {
      return;
    }
    this.pictures.set(tile.cell, picture);
    this.watched.set(tile.cell, tile.cell);
    this.watched.set(picture, tile.cell);
    this.resized ??= new ResizeObserver(entries => {
      for (const {target} of entries) {
        const cell = this.watched.get(target);
        const kept = cell === undefined ? undefined : this.pictures.get(cell);
        const placed = cell === undefined ? undefined : this.buttons.get(cell);
        if (cell !== undefined && kept !== undefined && placed !== undefined) {
          fit(placed.button, kept, cell);
        }
      }
    });
    this.resized.observe(tile.cell);
    this.resized.observe(picture);
    fit(button, picture, tile.cell);
  }

  /** Stops keeping a cell's button to its picture. */
  private letGo(cell: HTMLElement): void {
    const picture = this.pictures.get(cell);
    if (picture !== undefined) {
      this.resized?.unobserve(cell);
      this.resized?.unobserve(picture);
      this.watched.delete(cell);
      this.watched.delete(picture);
      this.pictures.delete(cell);
    }
  }

  /** A button that opens its address when tapped. */
  private create(): HTMLAnchorElement {
    const button = createLink(UPLOAD_CLASS);
    button.setAttribute('role', 'link');
    button.append(iconOf(ICONS.upload));
    button.addEventListener('pointerdown', () => {
      const target = this.targets.get(button);
      if (target !== undefined) {
        button.href = target.url;
      }
    });
    const {desktop} = this;
    onTap(
      button,
      inFront => {
        const target = this.targets.get(button);
        if (target !== undefined) {
          this.upload(target.url, target.artworkId, inFront);
        }
      },
      desktop !== null,
    );
    if (desktop !== null) {
      button.tabIndex = 0;
      // The page cannot tell whether the menu went on to open the link:
      // the menu alone watches, and a watch nothing comes of ends by
      // itself (see the rechecks).
      button.addEventListener('contextmenu', () => {
        const target = this.targets.get(button);
        if (target !== undefined) {
          button.href = target.url;
          desktop.watch(target.artworkId);
        }
      });
    }
    return button;
  }
}

/** How far the round button keeps from the corner and from the controls. */
const FIXED_GAP_PX = 12;

/**
 * The round button of the zoom viewer, fixed to the bottom-left corner of
 * the screen. It stands for the picture viewed: it opens its post, uploads
 * it or looks it up again (see fixedAction), and its ring shows its state.
 */
export class FixedButton {
  private readonly prepare: () => void;
  private readonly open: Opener;
  private readonly upload: Uploader;
  private readonly retry: (artworkId: string) => void;
  private button: HTMLAnchorElement | null = null;
  /**
   * What the button does now, and for which artwork. Kept here, not on the
   * element: the page can write on whatever is in it.
   */
  private shown: {
    readonly artworkId: string;
    readonly action: FixedAction;
  } | null = null;

  /**
   * Adds nothing to the page until the zoom viewer is open.
   * @param prepare Adds the script's style to the page, once.
   * @param open Opens a post in a new tab.
   * @param upload Opens an upload in a new tab.
   * @param retry Looks an artwork up again.
   */
  constructor(
    prepare: () => void,
    open: Opener,
    upload: Uploader,
    retry: (artworkId: string) => void,
  ) {
    this.prepare = prepare;
    this.open = open;
    this.upload = upload;
    this.retry = retry;
  }

  /**
   * Shows what the button does for the picture viewed, and its state. It
   * sits above the viewer's controls, which lie along the bottom of the
   * screen; `controls` is their element, when the viewer has them.
   */
  show(
    artworkId: string,
    action: FixedAction,
    judgement: Judgement,
    controls: Element | null,
  ): void {
    const url = 'url' in action ? action.url : null;
    const lift =
      controls === null
        ? null
        : Math.max(
            0,
            Math.round(
              window.innerHeight - controls.getBoundingClientRect().top,
            ),
          );
    const key = [
      artworkId,
      action.kind,
      url,
      judgement.label,
      judgement.rechecking,
      lift,
    ].join('|');
    const current = this.button?.isConnected === true ? this.button : null;
    if (current?.dataset['key'] === key) {
      return;
    }
    this.prepare();
    const button = current ?? this.create();
    this.shown = {artworkId, action};
    button.dataset['key'] = key;
    button.dataset['artwork'] = artworkId;
    button.dataset['action'] = action.kind;
    button.dataset['state'] = judgement.verdict;
    button.toggleAttribute('data-rechecking', judgement.rechecking);
    // A lookup again that fails leaves nothing to open.
    if (url === null) {
      button.removeAttribute('href');
    } else {
      button.href = url;
    }
    button.setAttribute(
      'aria-label',
      `${ACTION_WORDS[action.kind]}: ${judgement.label}`,
    );
    button.replaceChildren(iconOf(ICONS[action.kind]));
    // Without controls it keeps the place the style gives it.
    button.style.bottom =
      lift === null ? '' : `${String(lift + FIXED_GAP_PX)}px`;
    if (current === null) {
      document.body.append(button);
    }
    this.button = button;
  }

  /** Whether the button is in the page still, if it was shown. */
  intact(): boolean {
    return this.button === null || this.button.isConnected;
  }

  /** Takes the button away. */
  hide(): void {
    this.button?.remove();
    this.button = null;
    this.shown = null;
  }

  /** A button that does what it shows when tapped. */
  private create(): HTMLAnchorElement {
    const button = createLink(FIXED_CLASS);
    onTap(button, inFront => {
      if (this.shown === null) {
        return;
      }
      const {artworkId, action} = this.shown;
      if (action.kind === 'retry') {
        this.retry(artworkId);
      } else if (action.kind === 'upload') {
        this.upload(action.url, artworkId, inFront);
      } else if (action.kind === 'open') {
        this.open(action.url);
      }
    });
    return button;
  }
}
