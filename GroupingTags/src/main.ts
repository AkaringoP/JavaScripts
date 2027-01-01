/**
 * @fileoverview Where the script starts: the switch, the post's groups in
 * the tag box, and the submit that saves them.
 * @license MIT
 */

import {GM_getValue, GM_setValue, GM_deleteValue} from '$';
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
import {changeGroups, readGroups} from './db';
import {mergeGroups, sameGroups} from './core/merge';
import {getPostId, reportStoreError, showToast} from './utils';
import {SidebarInjector} from './sidebar';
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
 * the script is switched on, and after the sidebar saved a change.
 */
async function loadAndRestoreTags() {
  if (!isScriptEnabled()) return;

  const postId = getPostId();
  if (!postId) return;

  const input = document.querySelector<HTMLTextAreaElement>(TAG_BOX);
  if (!input) return;

  let saved: Groups;
  try {
    saved = await readGroups(postId);
  } catch (error) {
    reportStoreError('read', error);
    return;
  }

  // Groups typed and not saved yet stay in the box when the sidebar saves.
  const typed = normalizeGroups(parseGroupedTags(input.value).groups);
  const groups = mergeGroups(shownGroups(input), typed, saved);
  noteShown(input, saved);
  // A box that shows these groups already is left alone, and so is the caret
  // of a user who is typing in it. Without groups the text stays Danbooru's.
  if (sameGroups(groups, typed)) return;

  const newText = reconstructTags(input.value, groups);
  if (input.value !== newText) {
    input.value = newText;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.dispatchEvent(new Event('change', {bubbles: true}));
  }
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

/** The switch that turns the script on and off, with its label. */
function createToggleSwitch(): HTMLElement {
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'grouping-tags-enabled';
  // Danbooru's own switch, in the colors of its theme. Without that class
  // it is a plain checkbox, which works as well.
  checkbox.className = 'toggle-switch';
  checkbox.checked = GM_getValue(STORAGE_KEY_ENABLED, false);

  checkbox.addEventListener('change', () => {
    GM_setValue(STORAGE_KEY_ENABLED, checkbox.checked);

    if (checkbox.checked) {
      void loadAndRestoreTags();
    } else {
      const input = document.querySelector<HTMLTextAreaElement>(TAG_BOX);
      if (input) {
        const currentText = input.value;
        if (findGroups(currentText).length > 0) {
          input.value = flattenTags(currentText);
          input.dispatchEvent(new Event('input', {bubbles: true}));
          input.dispatchEvent(new Event('change', {bubbles: true}));
        }
      }
      // The box shows no groups now: switched on again, it gets them all.
      noteShown(null, emptyGroups());
    }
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
function insertToggleButton() {
  const heading = document.querySelector('label[for="post_tag_string"]');
  if (!heading?.parentElement) return;
  const toggle = createToggleSwitch();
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

/**
 * Keeps the saved groups in step with a submit that goes ahead as typed:
 * with the script off, or with no group syntax left in the text.
 * @param postId The post being edited.
 * @param text The tags the form sends.
 * @param isEmptiedByUser Whether the box shows the post's groups and the user
 *     left none in it. Then the groups it had are taken out, and not the ones
 *     another tab saved since, or the ones this page could not read.
 * @param shown The saved groups the box got.
 */
async function followPlainSubmit(
  postId: number,
  text: string,
  isEmptiedByUser: boolean,
  shown: Groups,
): Promise<void> {
  const tags = splitWords(text);
  await changeGroups(postId, saved => {
    const groups = isEmptiedByUser
      ? mergeGroups(shown, emptyGroups(), saved)
      : saved;
    return removeMissingTagsFromGroups(groups, tags).updatedGroups;
  });
}

/** The tags the post had when the page was drawn, in lower case. */
function tagsBeforeEdit(form: HTMLElement): Set<string> {
  const old = form.querySelector('#post_old_tag_string') as HTMLInputElement;
  return new Set(splitWords((old?.value ?? '').toLowerCase()));
}

/**
 * Listens to the submits of the tag form.
 *
 * Only a submit whose text holds groups is held back: its groups are
 * checked and saved, the text is flattened, and the submit is then sent on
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
  // Forms whose groups were saved and text flattened on this page.
  const flattenedForms = new WeakSet<HTMLFormElement>();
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
          8000,
        );
        return;
      }

      const typed = input.value;
      const text = enabled ? unescapeBrackets(typed) : typed;
      const postId = getPostId();
      const parsed = enabled ? parseGroupedTags(typed) : null;

      if (!parsed || Object.keys(parsed.groups).length === 0) {
        // Danbooru does not know the backslash before a tag's bracket.
        if (text !== typed) input.value = text;
        checkedText.set(form, text);
        // Nothing to flatten: the submit goes on as it is. The saved
        // groups follow it once the dispatch is over and nothing stopped
        // the submit (another script may take it and send it again).
        const isEmptiedByUser = enabled && !flattenedForms.has(form);
        const shown = shownGroups(input);
        setTimeout(() => {
          if (e.defaultPrevented || !postId) return;
          // Only logged: the tags are on their way and the page is leaving.
          // Groups that keep a tag the post lost are shown without it.
          followPlainSubmit(postId, text, isEmptiedByUser, shown).catch(err =>
            console.error('GroupingTags: the groups did not follow', err),
          );
        }, 0);
        return;
      }

      e.preventDefault();
      e.stopImmediatePropagation();
      isSubmitting = true;

      const submitter = e.submitter as HTMLElement | null;
      setSubmitDisabled(form, submitter, true);

      let ready = false;
      try {
        if (postId) {
          const categories = readTagCategories();
          const restricted = findRestrictedTags(parsed.groups, categories);
          if (restricted.length > 0) {
            const shown = restricted.slice(0, 3).join(', ');
            showToast(
              `Not saved: artist, copyright and meta tags cannot be in a group: ${shown}${restricted.length > 3 ? '...' : ''}`,
              'error',
              5000,
            );
            return;
          }
          sortGroupTags(parsed.groups, categories);

          const typedGroups = normalizeGroups(parsed.groups);
          try {
            const shown = shownGroups(input);
            const kept = await changeGroups(postId, saved => {
              const groups = mergeGroups(shown, typedGroups, saved);
              sortGroupTags(groups, categories);
              return groups;
            });
            noteShown(input, kept);
          } catch (error) {
            // The text keeps its groups, for another try.
            console.error('GroupingTags: could not save the groups', error);
            showToast(
              'Not saved: the groups could not be kept in this browser. Turn Grouping Tags off to save the tags without them.',
              'error',
              8000,
            );
            return;
          }
        }

        // Danbooru gets the tags alone.
        input.value = flattenTags(typed);
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        flattenedForms.add(form);
        checkedText.set(form, input.value);
        ready = true;
      } catch (error) {
        // The submit stays held back, with the text as it was typed: what
        // was done to it is not known, so nothing is sent.
        console.error('GroupingTags: the submit failed', error);
        showToast(
          'Not saved: Grouping Tags failed. Turn it off to save the tags without groups.',
          'error',
          8000,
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

  window.addEventListener(
    'grouping-tags-db-update',
    () => void loadAndRestoreTags(),
  );
}

/**
 * Deletes what the Gist sync left in the manager's storage. Nothing reads
 * the token any more, so it must not stay there.
 */
function dropGistSyncLeftovers(): void {
  GIST_SYNC_KEYS.forEach(key => GM_deleteValue(key));
}

function main() {
  dropGistSyncLeftovers();

  const style = document.createElement('style');
  style.textContent = GLOBAL_CSS;
  document.head.appendChild(style);

  insertToggleButton();
  setupFormInterception();
  void loadAndRestoreTags();
  setupDynamicFormObserver();

  const box = document.querySelector<HTMLTextAreaElement>(TAG_BOX);
  if (box) {
    if (isScriptEnabled()) {
      const overlay = box
        .closest('.colored-tag-input')
        ?.querySelector<HTMLElement>('.colored-tag-input-overlay');
      if (overlay) new NativeOverlayMarker(overlay);
      else new SyntaxHighlighter(box);
    }
    new SmartInputHandler(box, isScriptEnabled);
    new TagCounter(box, isScriptEnabled);
  }

  new SidebarInjector(isScriptEnabled);
}

main();
