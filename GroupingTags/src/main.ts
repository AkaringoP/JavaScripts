/**
 * @fileoverview Main entry point for the GroupingTags UserScript.
 * Handles initialization, UI injection, document observation, and core logic integration.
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
 * Checks if the script's functionality is currently enabled.
 * Prioritizes the UI checkbox state if present, otherwise falls back to stored preference.
 * @returns {boolean} True if enabled.
 */
function isScriptEnabled(): boolean {
  const checkbox = document.querySelector(
    '.grouping-tags-switch input',
  ) as HTMLInputElement;
  if (checkbox) {
    return checkbox.checked;
  }
  return GM_getValue(STORAGE_KEY_ENABLED, false);
}

/**
 * Persists the script's enabled state.
 * @param {boolean} enabled - The state to save.
 */
function setScriptEnabled(enabled: boolean): void {
  GM_setValue(STORAGE_KEY_ENABLED, enabled);
}

/**
 * The saved groups as the tag box last took them in. What the user did to the
 * groups since is the difference between these and the box.
 */
let syncedGroups: Groups = emptyGroups();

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
  const isTyped = Object.keys(typed).length > 0;
  const groups = isTyped ? mergeGroups(syncedGroups, typed, saved) : saved;
  syncedGroups = saved;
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
 * Initializes the MutationObserver to detect dynamic appearance of the tag editor form.
 * Useful for "Edit" actions that load content via AJAX.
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
 * Creates the toggle switch element.
 * @returns {HTMLElement} The constructed toggle switch container.
 */
function createToggleSwitch(): HTMLElement {
  const container = document.createElement('span');
  container.className = 'grouping-tags-toggle-container';

  const label = document.createElement('label');
  label.className = 'grouping-tags-label';
  label.textContent = 'Grouping Tags:';

  const switchLabel = document.createElement('label');
  switchLabel.className = 'grouping-tags-switch';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = GM_getValue(STORAGE_KEY_ENABLED, false);

  checkbox.addEventListener('change', () => {
    setScriptEnabled(checkbox.checked);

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
    }
  });

  const slider = document.createElement('span');
  slider.className = 'grouping-tags-slider';

  switchLabel.appendChild(checkbox);
  switchLabel.appendChild(slider);

  container.appendChild(label);
  container.appendChild(switchLabel);

  return container;
}

/**
 * Inserts the toggle switch into the DOM, adjacent to the "Rating" section options.
 */
function insertToggleButton() {
  const labels = Array.from(document.querySelectorAll('label'));
  const ratingLabel = labels.find(l => l.innerText.includes('Rating'));

  if (ratingLabel && ratingLabel.parentElement) {
    const parent = ratingLabel.parentElement;
    parent.classList.add('grouping-tags-row');
    parent.appendChild(createToggleSwitch());
  }
}

/**
 * Waits for the next task: past the end of the event dispatch running now.
 * @returns {Promise<void>}
 */
function nextTask(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

/**
 * Turns the form's submit button off while its groups are being saved, and
 * back on.
 * @param {HTMLFormElement} form - The tag form.
 * @param {HTMLElement | null} submitter - The button the submit came from.
 * @param {boolean} disabled - Whether to turn it off.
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
 */
async function followPlainSubmit(
  postId: number,
  text: string,
  isEmptiedByUser: boolean,
): Promise<void> {
  const tags = splitWords(text);
  await changeGroups(postId, saved => {
    const groups = isEmptiedByUser
      ? mergeGroups(syncedGroups, emptyGroups(), saved)
      : saved;
    return removeMissingTagsFromGroups(groups, tags).updatedGroups;
  });
}

/**
 * The tags the post had when the page was drawn, in lower case.
 * @param {HTMLElement} form - The tag form.
 * @returns {Set<string>}
 */
function tagsBeforeEdit(form: HTMLElement): Set<string> {
  const old = form.querySelector('#post_old_tag_string') as HTMLInputElement;
  return new Set((old?.value ?? '').toLowerCase().split(/\s+/));
}

/**
 * Sets up the submit event interception logic.
 * Handles validation of restricted tags and data persistence before form
 * submission.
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

  /**
   * Sends the form on after its groups were saved.
   * @param {HTMLFormElement} form - The tag form.
   * @param {HTMLElement | null} submitter - The button the submit came from.
   */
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
        setTimeout(() => {
          if (e.defaultPrevented || !postId) return;
          // Only logged: the tags are on their way and the page is leaving.
          // Groups that keep a tag the post lost are shown without it.
          followPlainSubmit(postId, text, isEmptiedByUser).catch(err =>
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
            syncedGroups = await changeGroups(postId, saved => {
              const groups = mergeGroups(syncedGroups, typedGroups, saved);
              sortGroupTags(groups, categories);
              return groups;
            });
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

        // Flatten tags for actual submission
        input.value = flattenTags(typed);
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        flattenedForms.add(form);
        checkedText.set(form, input.value);
        ready = true;
      } catch (error) {
        console.error('GroupingTags: Error during submit handling', error);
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

/**
 * Main initialization function.
 */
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
