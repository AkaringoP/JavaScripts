/**
 * @fileoverview Where the script starts: the switch, the post's groups in
 * the tag box, and the submit that saves them.
 * @license MIT
 */

import {
  GM_deleteValue,
  GM_getValue,
  GM_registerMenuCommand,
  GM_setValue,
} from '$';
import {NativeOverlayMarker, SyntaxHighlighter} from './highlighter';
import {SmartInputHandler} from './input_handler';
import {
  findRestrictedTags,
  readTagCategories,
  sortGroupTags,
} from './core/tag-sorter';
import type {Groups} from './parser';
import {
  emptyGroups,
  findBrokenGroup,
  findGroups,
  flattenTags,
  normalizeGroups,
  parseGroupedTags,
  reconstructTags,
  removeMissingTagsFromGroups,
  splitWords,
  unescapeBrackets,
} from './parser';
import {mergeGroups, sameGroups} from './core/merge';
import {addAdminCommands} from './admin';
import {addHistoryLink} from './history-dialog';
import {findOldToShare} from './old-groups';
import {shareOldGroups} from './old-groups-dialog';
import {PostGroups} from './post-groups';
import {getViewerId} from './sign-in';
import {showCarriedToast, showToast} from './toast';
import {getPostId, reportStoreError} from './utils';
import {SidebarInjector} from './sidebar';
import {STATS_PAGE, openStatsPage} from './stats-page';
import {GLOBAL_CSS} from './styles';
import {TagCounter} from './tag-counter';

const STORAGE_KEY_ENABLED = 'grouping_tags_enabled';

/** The tag box of the edit form. */
const TAG_BOX = '#post_tag_string';

// What the Gist sync of versions up to 1.0.1 kept in the manager's storage:
// the GitHub token, the Gist's id and the sync's own state.
const GIST_SYNC_KEYS = [
  'github_gist_token',
  'my_gist_id',
  'dta_dirty_shards',
  'dta_last_activity_ts',
];

/**
 * Whether the script is switched on: as the switch on this page shows it.
 * Another tab may have changed the stored choice since.
 */
function isScriptEnabled(): boolean {
  const checkbox = document.querySelector<HTMLInputElement>(
    '.grouping-tags-switch input',
  );
  return checkbox ? checkbox.checked : GM_getValue(STORAGE_KEY_ENABLED, false);
}

/**
 * The saved groups as the tag box last took them in. What the user did to the
 * groups since is the difference between these and the box.
 */
let syncedGroups: Groups = emptyGroups();
/** The tag box that took them in. Danbooru may draw the form anew. */
let syncedBox: HTMLTextAreaElement | null = null;

/**
 * Boxes whose text was flattened for a submit. Nothing writes groups into one
 * again: an answer of the server may come between that and the submit, and
 * another script may hold the submit back and expect its text unchanged.
 */
const flattenedBoxes = new WeakSet<HTMLTextAreaElement>();

/** The groups of the post on the page, null on a page without one. */
let postGroups: PostGroups | null = null;

/** The saved groups the box shows, none for a box that never got them. */
function shownGroups(box: HTMLTextAreaElement): Groups {
  return box === syncedBox ? syncedGroups : emptyGroups();
}

/** Notes the saved groups as the ones the box shows from now on. */
function noteShown(box: HTMLTextAreaElement | null, groups: Groups) {
  syncedBox = box;
  syncedGroups = groups;
}

/**
 * Writes the post's saved groups into the tag box: when the page loads, when
 * the script is switched on, and after the groups changed elsewhere, in the
 * sidebar or on the server.
 */
async function loadAndRestoreTags() {
  if (!isScriptEnabled()) return;

  if (!postGroups || !(await postGroups.load())) return;

  const input = document.querySelector<HTMLTextAreaElement>(TAG_BOX);
  if (!input || flattenedBoxes.has(input)) return;
  // New text would move the caret of a user who is typing. What the box lacks
  // until then is not lost at a submit: that merges.
  if (input === syncedBox && input === document.activeElement) {
    input.addEventListener('blur', restoreLater, {once: true});
    return;
  }

  // The box shows no tag the post does not have. Noted with the rest, such a
  // tag would look as if the user had taken it out of its group.
  const saved = onlyTagsOf(postGroups.groups, input.value);

  // Groups typed and not saved yet stay in the box when the sidebar saves.
  const typed = normalizeGroups(parseGroupedTags(input.value).groups);
  const groups = mergeGroups(shownGroups(input), typed, saved);
  noteShown(input, saved);
  // A box that shows these groups already is left alone, and so is the caret
  // of a user who is typing in it. Without groups the text stays Danbooru's.
  if (sameGroups(groups, typed)) return;

  const newText = reconstructTags(input.value, groups, input.defaultValue);
  if (input.value !== newText) {
    input.value = newText;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.dispatchEvent(new Event('change', {bubbles: true}));
  }
}

/** One function for every wait, so that a box gets one listener. */
function restoreLater() {
  void loadAndRestoreTags();
}

/**
 * Writes the groups into a tag box that is put into the page later: the
 * edit form may be drawn anew without a page load.
 */
function setupDynamicFormObserver() {
  const observer = new MutationObserver(mutations => {
    let shouldRestore = false;

    for (const mutation of mutations) {
      if (mutation.addedNodes.length > 0) {
        for (const node of Array.from(mutation.addedNodes)) {
          if (node instanceof HTMLElement) {
            if (
              node.matches &&
              (node.matches(TAG_BOX) || node.querySelector(TAG_BOX))
            ) {
              shouldRestore = true;
              break;
            }
          }
        }
      }
      if (shouldRestore) break;
    }

    if (shouldRestore) {
      setTimeout(() => void loadAndRestoreTags(), 100);
    }
  });

  observer.observe(document.body, {childList: true, subtree: true});
}

/**
 * The switch that turns the script on and off, with its label.
 * @param onSwitch Called after the box was changed for it.
 */
function createToggleSwitch(onSwitch: () => void): HTMLElement {
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'grouping-tags-enabled';
  // Danbooru's own switch, in the colors of its theme. Without that class
  // it is a plain checkbox, which works as well.
  checkbox.className = 'toggle-switch';
  checkbox.checked = GM_getValue(STORAGE_KEY_ENABLED, false);

  checkbox.addEventListener('change', () => {
    GM_setValue(STORAGE_KEY_ENABLED, checkbox.checked);

    const box = document.querySelector<HTMLTextAreaElement>(TAG_BOX);
    if (checkbox.checked) {
      if (box) flattenedBoxes.delete(box);
      void loadAndRestoreTags();
    } else {
      if (box && findGroups(box.value).length > 0) {
        box.value = flattenTags(box.value, box.defaultValue);
        box.dispatchEvent(new Event('input', {bubbles: true}));
        box.dispatchEvent(new Event('change', {bubbles: true}));
      }
      // The box shows no groups now: switched on again, it gets them all.
      noteShown(null, emptyGroups());
    }
    onSwitch();
  });

  const label = document.createElement('label');
  label.htmlFor = checkbox.id;
  label.textContent = 'Grouping';

  const container = document.createElement('span');
  container.className = 'grouping-tags-switch';
  container.append(checkbox, label);
  return container;
}

/**
 * Puts the switch beside the heading of the tag box, whose text it changes.
 * The heading goes along into the window that edits the tags alone.
 */
function insertToggleButton(onSwitch: () => void) {
  const heading = document.querySelector('label[for="post_tag_string"]');
  if (!heading?.parentElement) return;
  const toggle = createToggleSwitch(onSwitch);
  heading.parentElement.append(toggle);

  // The form is hidden until it is opened, and has no widths to measure
  // before that. The heading gets its size when the form is shown.
  new ResizeObserver(() => alignWithRating(toggle)).observe(heading);
}

/**
 * Starts the switch where the buttons of the Rating row start. In the window
 * that edits the tags alone the two are one under the other, and a start
 * slightly off looks like a mistake. Measured, as the widths follow the font.
 */
function alignWithRating(toggle: HTMLElement) {
  toggle.style.marginLeft = '';
  const button = document.querySelector('.post_rating .radio');
  const row = button?.parentElement;
  const line = toggle.parentElement;
  if (!button || !row || !line) return;

  const startIn = (el: Element, parent: Element) =>
    el.getBoundingClientRect().left - parent.getBoundingClientRect().left;
  // On a phone the row can be scrolled sideways.
  const missing = startIn(button, row) + row.scrollLeft - startIn(toggle, line);
  if (missing <= 0) return;
  const margin = parseFloat(getComputedStyle(toggle).marginLeft);
  toggle.style.marginLeft = `${margin + missing}px`;
}

/** Waits for the next task: past the end of the event dispatch running now. */
function nextTask(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

/**
 * Turns the form's submit button off while its groups are being saved, and
 * back on.
 * @param submitter The button the submit came from.
 */
function setSubmitDisabled(
  form: HTMLFormElement,
  submitter: HTMLElement | null,
  disabled: boolean,
): void {
  const button =
    submitter instanceof HTMLInputElement ||
    submitter instanceof HTMLButtonElement
      ? submitter
      : (form.querySelector('input[type="submit"]') as HTMLInputElement | null);
  if (button) button.disabled = disabled;
}

/** The groups with only the tags the text has, grouped or not. */
function onlyTagsOf(groups: Groups, text: string): Groups {
  const tags = splitWords(flattenTags(text));
  return removeMissingTagsFromGroups(groups, tags).updatedGroups;
}

/**
 * Whether the user changed the groups of a box.
 *
 * A tag that leaves the post is no change of its group: nobody sees it there
 * any more, and an edit of the tags alone is not to share anything. The next
 * change of the groups takes it out.
 *
 * @param shown The saved groups the box got.
 * @param typed The groups in the box now.
 * @param text The text of the box.
 */
function areGroupsChanged(shown: Groups, typed: Groups, text: string): boolean {
  return !sameGroups(onlyTagsOf(shown, text), typed);
}

/** The tags the post had when the page was drawn, in lower case. */
function tagsBeforeEdit(form: HTMLElement): Set<string> {
  const old = form.querySelector('#post_old_tag_string') as HTMLInputElement;
  return new Set(splitWords((old?.value ?? '').toLowerCase()));
}

/**
 * Listens to the submits of the tag form.
 *
 * Only a submit whose text holds groups, or lost the ones it had, is held
 * back: its groups are checked and saved, the text is flattened, and the submit is then sent on
 * with `requestSubmit`, so the listeners after this one (other userscripts
 * such as BottomUpTagRemoval, Danbooru's rails-ujs) see it with the tags
 * Danbooru will get. Every other submit goes on at once, untouched: with
 * the script off, and when another script sends on, after its own check,
 * text this script already flattened. Holding that one back would make it
 * arrive again after that script stopped expecting it.
 */
function setupFormInterception() {
  // Saving and flattening a form's groups.
  let isSubmitting = false;
  // Sending a form on with requestSubmit: its submit passes through.
  let isHandingOn = false;
  // The text last let through for each form. Another script may hold it back
  // and send it again, by then without the backslashes that passed the check.
  const checkedText = new WeakMap<HTMLFormElement, string>();

  /** Sends the form on after its groups were saved. */
  const handOn = (form: HTMLFormElement, submitter: HTMLElement | null) => {
    if (typeof form.requestSubmit !== 'function') {
      // No requestSubmit (Safari before 16): submit() sends no submit event
      // and leaves the button's own name and value out.
      const button = submitter as HTMLInputElement | null;
      if (button && button.name) {
        const hiddenInput = document.createElement('input');
        hiddenInput.type = 'hidden';
        hiddenInput.name = button.name;
        hiddenInput.value = button.value;
        form.appendChild(hiddenInput);
      }
      form.submit();
      return;
    }
    isHandingOn = true;
    try {
      try {
        form.requestSubmit(submitter);
      } catch {
        // Not one of this form's submit buttons.
        form.requestSubmit();
      }
    } finally {
      isHandingOn = false;
    }
  };

  document.addEventListener(
    'submit',
    async e => {
      if (isHandingOn) return;

      const target = e.target as HTMLElement;
      if (!target) return;

      const input = target.querySelector<HTMLTextAreaElement>(TAG_BOX);
      if (!input) return;

      if (isSubmitting) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      const form = target as HTMLFormElement;
      const enabled = isScriptEnabled();
      const broken =
        enabled && checkedText.get(form) !== input.value
          ? findBrokenGroup(input.value, tagsBeforeEdit(form))
          : null;
      if (broken !== null) {
        e.preventDefault();
        e.stopImmediatePropagation();
        showToast(
          `Not saved: "${broken}" is not a group. Write Name[ tag1 tag2 ], the name with letters, numbers, _ and - only. If it is a tag, put \\ before its [.`,
          'error',
        );
        return;
      }

      const typed = input.value;
      const text = enabled ? unescapeBrackets(typed) : typed;
      const groups = enabled ? parseGroupedTags(typed).groups : emptyGroups();
      const shown = shownGroups(input);
      const typedGroups = normalizeGroups(groups);
      const isChanged = enabled && areGroupsChanged(shown, typedGroups, typed);

      if (!isChanged && Object.keys(groups).length === 0) {
        // Nothing to save or to flatten: the submit goes on as it is.
        // Danbooru does not know the backslash before a tag's bracket.
        if (text !== typed) input.value = text;
        checkedText.set(form, text);
        return;
      }

      e.preventDefault();
      e.stopImmediatePropagation();
      isSubmitting = true;

      const submitter = e.submitter as HTMLElement | null;
      setSubmitDisabled(form, submitter, true);

      let ready = false;
      try {
        if (postGroups) {
          const categories = readTagCategories();
          // Only what the user put into a group now. A tag that was in one
          // got its category later, or came another way: the server knows no
          // categories, and the post is not to be held back for it.
          const before = new Set(Object.values(shown).flat());
          const restricted = findRestrictedTags(groups, categories).filter(
            tag => !before.has(tag.toLowerCase()),
          );
          if (restricted.length > 0) {
            const first = restricted.slice(0, 3).join(', ');
            showToast(
              `Not saved: artist, copyright and meta tags cannot be in a group: ${first}${restricted.length > 3 ? '...' : ''}`,
              'error',
            );
            return;
          }

          try {
            const outcome = await postGroups.change(saved => {
              if (!isChanged) return saved;
              const merged = mergeGroups(shown, typedGroups, saved);
              sortGroupTags(merged, categories);
              return merged;
            });
            if (outcome.kind === 'cancelled') return;
            if (outcome.kind === 'invalid') {
              showToast(`Not saved: ${outcome.message}.`, 'error');
              return;
            }
            // Groups that were not shared do not hold the tags back. The
            // page that comes says so.
          } catch (error) {
            // The text keeps its groups, for another try.
            console.error('GroupingTags: could not save the groups', error);
            showToast(
              'Not saved: the groups could not be kept in this browser. Turn Grouping Tags off to save the tags without them.',
              'error',
            );
            return;
          }
        }

        // Danbooru gets the tags alone. The box shows no groups then, which
        // is not to look as if the user had taken them out.
        flattenedBoxes.add(input);
        noteShown(input, emptyGroups());
        input.value = flattenTags(typed, input.defaultValue);
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        checkedText.set(form, input.value);
        ready = true;
      } catch (error) {
        // The submit stays held back, with the text as it was typed: what
        // was done to it is not known, so nothing is sent.
        console.error('GroupingTags: the submit failed', error);
        showToast(
          'Not saved: Grouping Tags failed. Turn it off to save the tags without groups.',
          'error',
        );
      } finally {
        isSubmitting = false;
        setSubmitDisabled(form, submitter, false);
      }

      if (!ready) return;
      // requestSubmit does nothing while the browser is still dispatching
      // this submit, which it is if nothing above waited for a task.
      await nextTask();
      handOn(form, submitter);
    },
    {capture: true},
  );
}

/**
 * Deletes what the Gist sync left in the manager's storage. Nothing reads
 * the token any more, so it must not stay there.
 */
function dropGistSyncLeftovers(): void {
  GIST_SYNC_KEYS.forEach(key => GM_deleteValue(key));
}

/**
 * Offers to share the groups from before there was a server: in the userscript
 * manager's menu, and beside the ones of this post when others have some too.
 */
async function offerOldGroups(
  posts: PostGroups,
  sidebar: SidebarInjector,
): Promise<void> {
  const viewerId = getViewerId();
  // Groups that cannot be read were told of by `load`.
  if (viewerId === null || !(await posts.load())) return;
  const count = async () => (await findOldToShare()).posts.length;
  const share = async () => {
    await shareOldGroups(viewerId);
    await posts.reread();
    if ((await count()) < 2) sidebar.offerShareAll(null);
  };
  const run = () => {
    share().catch(error => reportStoreError('read', error));
  };
  const found = await count();
  if (found > 0) GM_registerMenuCommand('Share old groups…', run);
  if (found > 1) sidebar.offerShareAll(run);
}

/** Colors the groups in the box, in Danbooru's own colored box or a plain one. */
function createHighlighter(
  box: HTMLTextAreaElement,
): SyntaxHighlighter | NativeOverlayMarker {
  const overlay = box
    .closest('.colored-tag-input')
    ?.querySelector<HTMLElement>('.colored-tag-input-overlay');
  return overlay
    ? new NativeOverlayMarker(overlay, isScriptEnabled)
    : new SyntaxHighlighter(box, isScriptEnabled);
}

/**
 * Makes what shows the groups on the page.
 * @returns Shows it or takes it away, as the switch says. What is not there
 *     yet is made when the script is on for the first time: a page with the
 *     script off stays as Danbooru made it.
 */
function createDisplay(
  box: HTMLTextAreaElement | null,
  posts: PostGroups | null,
): () => void {
  const sidebar = posts && new SidebarInjector(isScriptEnabled, posts);
  let highlighter: ReturnType<typeof createHighlighter> | null = null;
  let historyLink: HTMLElement | null = null;
  let isStarted = false;

  const start = () => {
    isStarted = true;
    if (box) highlighter = createHighlighter(box);
    if (!posts || !sidebar) return;
    historyLink = addHistoryLink(posts);
    addAdminCommands(getViewerId());
    offerOldGroups(posts, sidebar).catch(error =>
      reportStoreError('read', error),
    );
  };

  return () => {
    const isOn = isScriptEnabled();
    if (isOn && !isStarted) start();
    highlighter?.redraw();
    if (historyLink) historyLink.hidden = !isOn;
    if (isOn) void sidebar?.show();
    else sidebar?.hide();
  };
}

function main() {
  dropGistSyncLeftovers();

  const style = document.createElement('style');
  style.textContent = GLOBAL_CSS;
  document.head.appendChild(style);
  showCarriedToast();

  if (location.pathname === STATS_PAGE) {
    openStatsPage();
    return;
  }

  const postId = getPostId();
  postGroups = postId ? new PostGroups(postId) : null;
  postGroups?.onChange(() => void loadAndRestoreTags());

  const box = document.querySelector<HTMLTextAreaElement>(TAG_BOX);
  const display = createDisplay(box, postGroups);
  insertToggleButton(display);
  setupFormInterception();
  void loadAndRestoreTags();
  setupDynamicFormObserver();

  if (isScriptEnabled()) display();
  if (box) {
    new SmartInputHandler(box, isScriptEnabled);
    new TagCounter(box, isScriptEnabled);
  }
}

main();
