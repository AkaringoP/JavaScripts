// Message menu item (PLAN D9-C) (phase 2, T2.4 #11).
// Forum posts and comments each have a "…" menu (Danbooru's
// PopupMenuComponent: div.popup-menu > a.popup-menu-button +
// ul.popup-menu-content). Its tippy, delegated from <body>, takes that very
// <ul> as its content when the menu first opens and keeps it from then on,
// so an item added to the <ul> before then is part of the menu. Adding it
// as the button is pressed also covers messages that arrive or get
// re-rendered later (Show more comments, votes, edits) without watching
// the DOM (Resolved 13). While a message is being edited, its DText editor
// sits inside it with popup menus of its own (Insert image, Insert emoji,
// more formatting): only the menu holding the message's Copy Link is its
// "…" menu.
import {
  FORUM_TOPIC_PATTERN,
  LOG_PREFIX,
  MEMO_MAX,
  TITLE_MAX,
  TITLE_SUFFIX_PATTERN,
} from '../config';
import {openSaveDialog} from '../features/save-dialog';
import {clampText} from '../model/title';
import {sanitizeUrl} from '../model/url';
import type {SanitizedUrl} from '../model/url';
import type {User} from '../model/user';
import {getPageByUrl} from '../storage/pages';
import {makeElement} from '../ui/dom';
import {makeIcon} from '../ui/icons';

/** A menu button inside a forum post or comment: its "…", or an editor's. */
const MESSAGE_MENU_BUTTON =
  'article.forum-post a.popup-menu-button, ' +
  'article.comment a.popup-menu-button';
const MESSAGE_SAVE_LABEL = 'Save to Favorite Pages';
const MESSAGE_EDIT_LABEL = 'Edit in Favorite Pages';
/** Block-level DText output, kept apart by a space in an excerpt. */
const EXCERPT_BLOCKS =
  'p, div, li, tr, pre, h1, h2, h3, h4, h5, h6, details, summary';

/** Our item in a "…" menu: its link, and the URL it saves. */
interface MenuEntry {
  link: HTMLElement;
  url: SanitizedUrl;
}

/** What a message is saved as, and where its Copy Link is. */
interface MessageDescription {
  path: string;
  title: string;
  memo: string;
  copyLink: string;
}

/**
 * Our item in each "…" menu that has one, by the menu (div.popup-menu).
 */
const messageMenuItems = new WeakMap<Element, MenuEntry>();

/**
 * What a "…" menu's message is saved as (PLAN D9-C-2, Resolved 35): the
 * URL Danbooru's Copy Link gives, which leads to that one message, a
 * title saying where it was written and by whom, and the start of its
 * text as the memo.
 * @param article article.forum-post or article.comment.
 */
function describeMessage(article: HTMLElement): MessageDescription | null {
  const pageTitle = document.title.replace(TITLE_SUFFIX_PATTERN, '').trim();
  let match = /^forum_post_(\d+)$/.exec(article.id);
  if (match && article.matches('.forum-post')) {
    // Forum posts are only shown on their topic's page, titled after it.
    const topic = FORUM_TOPIC_PATTERN.test(location.pathname) && pageTitle;
    return {
      path: `/forum_posts/${match[1]}`,
      title: messageTitle(topic || `forum #${match[1]}`, article),
      memo: messageExcerpt(article),
      copyLink: 'a.forum-post-copy-link',
    };
  }
  match = /^comment_(\d+)$/.exec(article.id);
  if (match && article.matches('.comment')) {
    const postId = article.dataset.postId;
    // On the post's own page its title (tags and artist); elsewhere, as
    // in /comments, its number.
    const post =
      postId &&
      ((location.pathname === `/posts/${postId}` && pageTitle) ||
        `post #${postId}`);
    return {
      path: `/comments/${match[1]}`,
      title: messageTitle(post || `comment #${match[1]}`, article),
      memo: messageExcerpt(article),
      copyLink: 'a.comment-copy-link',
    };
  }
  return null;
}

/**
 * "<where> — <author>'s comment". A long context gives way so the author
 * always shows.
 * @param context The topic, post or message it belongs to.
 * @param article
 */
function messageTitle(context: string, article: Element): string {
  const author = article.querySelector('.author-name a.user');
  const name = author ? author.textContent!.trim() : '';
  if (!name) return clampText(context, TITLE_MAX);
  const suffix = ` — ${name}'s comment`;
  return clampText(context, TITLE_MAX - suffix.length) + suffix;
}

/**
 * A message's own words, on one line: quotes of earlier messages are left
 * out and spoilers stay hidden (Resolved 35). As much as a memo holds;
 * longer, it is cut and ends on "…", MEMO_MAX all told (user request,
 * 2026-12-04; 100 characters before). Counted as the memo field counts,
 * in UTF-16 units, so its counter never goes over.
 * @param article
 */
function messageExcerpt(article: Element): string {
  const body = article.querySelector(':scope > .content > .prose');
  if (!body) return '';
  // Copied into an inert document, where embedded images do not load.
  const copy = document.implementation
    .createHTMLDocument('')
    .importNode(body, true);
  for (const quote of copy.querySelectorAll('blockquote')) quote.remove();
  for (const spoiler of copy.querySelectorAll('.spoiler')) {
    spoiler.replaceWith(' [spoiler] ');
  }
  for (const br of copy.querySelectorAll('br')) br.replaceWith(' ');
  for (const block of copy.querySelectorAll(EXCERPT_BLOCKS)) {
    block.append(' ');
  }
  const text = copy.textContent!.replace(/\s+/g, ' ').trim();
  if (text.length <= MEMO_MAX) return text;
  let cut = '';
  for (const char of text) {
    if (cut.length + char.length > MEMO_MAX - 1) break;
    cut += char;
  }
  return `${cut.trimEnd()}…`;
}

/**
 * Adds "Save to Favorite Pages" under the menu's Copy Link. A menu
 * without the message's Copy Link is not its "…" menu (an editor's, see
 * above) and gets nothing.
 * @param menu div.popup-menu.
 * @param button Its button.
 */
function addMessageMenuItem(
  menu: Element,
  button: HTMLElement,
): MenuEntry | null {
  // No list here means tippy already took it: the menu was opened before
  // this script was ready.
  const list = menu.querySelector('ul.popup-menu-content');
  const message =
    list &&
    describeMessage(
      button.closest<HTMLElement>('article.forum-post, article.comment')!,
    );
  const copyItem =
    message && list.querySelector(message.copyLink)?.closest('li');
  const checked = copyItem && sanitizeUrl(message.path);
  if (!checked || !checked.ok) return null;
  const icon = makeIcon('bookmark');
  // Danbooru's own menu icon classes size it like the icons around it.
  icon.classList.add('icon', 'svg-icon');
  const link = makeElement(
    'a',
    {
      href: '#',
      role: 'button',
      className: 'pfp-message-save',
      onclick: (event: Event) => {
        event.preventDefault();
        // The dialog hands focus back to what had it when it opened; the
        // item itself leaves the page as Danbooru closes the menu.
        button.focus({preventScroll: true});
        void openSaveDialog({
          url: checked.url,
          title: message.title,
          memo: message.memo,
        });
      },
      onkeydown: (event: KeyboardEvent) => {
        if (event.key !== ' ') return;
        event.preventDefault();
        (event.currentTarget as HTMLElement).click();
      },
    },
    [icon, ' ', makeElement('span', {text: MESSAGE_SAVE_LABEL})],
  );
  copyItem.after(
    makeElement('li', {className: 'pfp-message-menu-item'}, [link]),
  );
  return {link, url: checked.url};
}

/**
 * Shows on the item whether its message is saved.
 * @param user
 * @param entry
 */
async function refreshMessageMenuItem(
  user: User,
  {link, url}: MenuEntry,
): Promise<void> {
  let saved = false;
  try {
    saved = (await getPageByUrl(user.id, url)) !== null;
  } catch (err) {
    console.error(LOG_PREFIX, err);
  }
  link.classList.toggle('pfp-saved', saved);
  link.lastChild!.textContent = saved ? MESSAGE_EDIT_LABEL : MESSAGE_SAVE_LABEL;
}

/**
 * Adds the item to a message's "…" menu as it is being opened, or brings
 * the label of the one already there up to date.
 * @param user
 * @param event
 */
function onMessageMenuPress(user: User, event: Event): void {
  const button =
    event.target instanceof Element
      ? event.target.closest(MESSAGE_MENU_BUTTON)
      : null;
  const menu = button && button.closest('.popup-menu');
  if (!menu) return;
  let entry: MenuEntry | null | undefined = messageMenuItems.get(menu);
  if (!entry) {
    entry = addMessageMenuItem(menu, button as HTMLElement);
    if (!entry) return;
    messageMenuItems.set(menu, entry);
  }
  void refreshMessageMenuItem(user, entry);
}

export function initMessageMenus(user: User): void {
  const onPress = (event: Event) => onMessageMenuPress(user, event);
  // Capture phase on the document runs ahead of tippy's listeners on
  // <body>: pointerdown for mouse and touch hold, click for Enter on a
  // focused "…" button.
  document.addEventListener('pointerdown', onPress, true);
  document.addEventListener('click', onPress, true);
}
