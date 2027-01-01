/**
 * @fileoverview Main entry point for the GroupingTags UserScript.
 * Handles initialization, UI injection, document observation, and core logic integration.
 * @license MIT
 */

import {GM_getValue, GM_setValue, GM_deleteValue} from '$';
import {NativeOverlayMarker, SyntaxHighlighter} from './highlighter';
import {SmartInputHandler} from './input_handler';
import {sortGroupTags} from './core/tag-sorter';
import {
  findBrokenGroup,
  findGroups,
  flattenTags,
  normalizeGroups,
  parseGroupedTags,
  reconstructTags,
  removeMissingTagsFromGroups,
  unescapeBrackets,
} from './parser';
import {savePostTagData, getPostTagData, deletePostTagData} from './db';
import {getPostId} from './utils';
import {SidebarInjector} from './sidebar';

const STORAGE_KEY_ENABLED = 'grouping_tags_enabled';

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
 * Injects the CSS styles for the toggle switch UI.
 */
function parseToggleStyle() {
  const style = document.createElement('style');
  style.textContent = `
    /* As wide as Danbooru's tag box (.fixed-width-container), so that the
       toggle ends where the box does. On a phone it wraps to a line of its
       own: the row would hide it past its edge. */
    .grouping-tags-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      max-width: 60rem;
    }
    .grouping-tags-row > * {
      flex-shrink: 0;
    }
    .grouping-tags-toggle-container {
      margin-left: auto;
      padding-left: 20px;
      display: inline-flex;
      align-items: center;
    }
    .grouping-tags-label {
      margin-right: 8px;
      font-weight: bold;
    }
    .grouping-tags-switch {
      position: relative;
      display: inline-block;
      width: 40px;
      height: 20px;
    }
    .grouping-tags-switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .grouping-tags-slider {
      position: absolute;
      cursor: pointer;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background-color: #ccc;
      transition: .4s;
      border-radius: 20px;
    }
    .grouping-tags-slider:before {
      position: absolute;
      content: "";
      height: 16px;
      width: 16px;
      left: 2px;
      bottom: 2px;
      background-color: white;
      transition: .4s;
      border-radius: 50%;
    }
    input:checked + .grouping-tags-slider {
      background-color: #0075ff;
    }
    input:focus + .grouping-tags-slider {
      box-shadow: 0 0 1px #2196F3;
    }
    input:checked + .grouping-tags-slider:before {
      transform: translateX(20px);
    }
  `;
  document.head.appendChild(style);
}

/**
 * Displays a temporary toast message to the user.
 * @param {string} message - Message to display.
 * @param {number} [duration=3000] - Duration in milliseconds.
 */
function showToast(message: string, duration = 3000) {
  const toast = document.createElement('div');
  toast.textContent = message;
  Object.assign(toast.style, {
    position: 'fixed',
    bottom: '20px',
    left: '50%',
    transform: 'translateX(-50%)',
    backgroundColor: 'rgba(255, 0, 0, 0.8)',
    color: 'white',
    padding: '10px 20px',
    borderRadius: '5px',
    zIndex: '10000',
    fontSize: '14px',
    boxShadow: '0 2px 5px rgba(0,0,0,0.2)',
    transition: 'opacity 0.3s',
  });
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

/**
 * Loads grouped tag data from IndexedDB and reconstructs the grouping syntax in the textarea.
 * Triggered on page load, toggle ON, or external updates.
 */
async function loadAndRestoreTags() {
  if (!isScriptEnabled()) return;

  const postId = getPostId();
  if (!postId) return;

  const input = document.querySelector(
    '#post_tag_string, #upload_tag_string',
  ) as HTMLTextAreaElement;
  if (!input) return;

  try {
    const data = await getPostTagData(postId);
    if (data && data.groups) {
      const currentText = input.value;
      const newText = reconstructTags(currentText, data.groups);

      if (currentText !== newText) {
        input.value = newText;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
      }
    }
  } catch (e) {
    console.error('GroupingTags: Failed to load/restore tags', e);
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
              (node.matches('#post_tag_string, #upload_tag_string') ||
                node.querySelector('#post_tag_string, #upload_tag_string'))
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
      setTimeout(() => {
        loadAndRestoreTags();
      }, 100);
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

  const isUploadPage = window.location.pathname.startsWith('/uploads');
  if (isUploadPage) {
    checkbox.checked = false;
  } else {
    checkbox.checked = GM_getValue(STORAGE_KEY_ENABLED, false);
  }

  checkbox.addEventListener('change', () => {
    setScriptEnabled(checkbox.checked);

    if (checkbox.checked) {
      loadAndRestoreTags();
    } else {
      const input = document.querySelector(
        '#post_tag_string, #upload_tag_string',
      ) as HTMLTextAreaElement;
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
  parseToggleStyle();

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
 * @param {number} postId - The post being edited.
 * @param {string} text - The tags the form sends.
 * @param {boolean} dropGroups - Whether to delete the post's groups (the
 *     user took every group out of the text) rather than only take out
 *     the tags the text no longer has.
 */
async function followPlainSubmit(
  postId: number,
  text: string,
  dropGroups: boolean,
): Promise<void> {
  const dbData = await getPostTagData(postId);
  if (!dbData || !dbData.groups) return;
  if (dropGroups) {
    await deletePostTagData(postId);
    return;
  }
  const currentTags = text.split(/\s+/).filter(t => t.length > 0);
  const {updatedGroups, changed} = removeMissingTagsFromGroups(
    dbData.groups,
    currentTags,
  );
  if (!changed) return;
  if (Object.keys(updatedGroups).length > 0) {
    await savePostTagData({
      postId: postId,
      updatedAt: Date.now(),
      isImported: false,
      groups: updatedGroups,
    });
  } else {
    await deletePostTagData(postId);
  }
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

      const input = target.querySelector(
        '#post_tag_string, #upload_tag_string',
      ) as HTMLTextAreaElement;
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
        const dropGroups = enabled && !flattenedForms.has(form);
        setTimeout(() => {
          if (e.defaultPrevented || !postId) return;
          followPlainSubmit(postId, text, dropGroups).catch(err =>
            console.error('GroupingTags: DB Sync Failed', err),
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
        // Validation: Artist/Copyright/Meta checks
        if (postId) {
          try {
            // Updated: Use Shared Sorter
            await sortGroupTags(parsed.groups, postId);

            // sortGroupTags fetches /posts/ID.json as well; the browser's
            // cache answers this second fetch.
            const resp = await fetch(`/posts/${postId}.json`);
            if (resp.ok) {
              const data = await resp.json();
              const postData = data.post || data;

              const restrictedTags = new Set([
                ...(postData.tag_string_artist?.split(' ') || []),
                ...(postData.tag_string_copyright?.split(' ') || []),
                ...(postData.tag_string_meta?.split(' ') || []),
              ]);

              const invalidTags: string[] = [];
              Object.values(parsed.groups).forEach(tags => {
                tags.forEach(tag => {
                  if (restrictedTags.has(tag.toLowerCase())) {
                    invalidTags.push(tag);
                  }
                });
              });

              if (invalidTags.length > 0) {
                const msg = `Error: Cannot group Artist/Copyright/Meta tags: ${invalidTags.slice(0, 3).join(', ')}${invalidTags.length > 3 ? '...' : ''}`;
                showToast(msg, 5000);
                return;
              }
            }
          } catch (validationErr) {
            console.warn(
              'GroupingTags: Validation/Sorting fetch failed.',
              validationErr,
            );
          }

          const savedGroups = normalizeGroups(parsed.groups);
          try {
            // Smart Logic: Check if content actually changed
            let isImportedState = false; // Default: Mine
            try {
              const existingData = await getPostTagData(postId);
              if (existingData) {
                const isSame =
                  JSON.stringify(existingData.groups) ===
                  JSON.stringify(savedGroups);
                if (isSame) {
                  // Content unchanged -> Maintain existing ownership status
                  isImportedState = existingData.isImported || false;
                }
              }
            } catch (e) {
              console.warn(
                'GroupingTags: Failed to check existing data for smart save',
                e,
              );
            }

            await savePostTagData({
              postId: postId,
              updatedAt: Date.now(),
              isImported: isImportedState,
              groups: savedGroups,
            });
          } catch (err) {
            console.error('GroupingTags: DB Operation Failed', err);
          }
        }

        // Flatten tags for actual submission
        const allTags = [
          ...Object.values(parsed.groups).flat(),
          ...parsed.originalTags,
        ];
        input.value = allTags.join(' ') + ' ';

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

  window.addEventListener('grouping-tags-db-update', () => {
    loadAndRestoreTags();
  });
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

  insertToggleButton();
  setupFormInterception();
  loadAndRestoreTags();
  setupDynamicFormObserver();

  if (isScriptEnabled()) {
    const box = document.querySelector('#post_tag_string, #upload_tag_string');
    const overlay = box
      ?.closest('.colored-tag-input')
      ?.querySelector('.colored-tag-input-overlay');
    if (overlay) {
      new NativeOverlayMarker(overlay as HTMLElement);
    } else {
      new SyntaxHighlighter('#post_tag_string, #upload_tag_string');
    }
  }

  new SmartInputHandler(
    '#post_tag_string, #upload_tag_string',
    isScriptEnabled,
  );

  if (window.location.pathname.startsWith('/posts/')) {
    new SidebarInjector(isScriptEnabled);
  }
}

main();
