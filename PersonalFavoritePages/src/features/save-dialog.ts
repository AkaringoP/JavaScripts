// The save dialog (phase 2, T2.4 #8; PLAN D4).
import {
  BACKDROP_GRACE_MS,
  DIALOG_ID,
  LOG_PREFIX,
  MEMO_MAX,
  REJECT_MESSAGES,
  TITLE_MAX,
  URL_CHECK_DELAY_MS,
} from '../config';
import {isLatest, LATEST_LABELS, latestKind, withLatest} from '../model/latest';
import {isTagMemoOn, isWatched} from '../model/record';
import type {PageRecord} from '../model/record';
import {classify, sanitizeUrl, toSitePath} from '../model/url';
import type {SanitizedUrl} from '../model/url';
import {getCurrentUser} from '../model/user';
import type {User} from '../model/user';
import {watchedNoun, watchProblem} from '../model/watch';
import {app, notifyPagesChanged, overlays} from '../registry';
import {
  defaultSaveUrl,
  findSavedPage,
  getPageByUrl,
  removePages,
  savePage,
  updatePage,
} from '../storage/pages';
import {
  describeError,
  ensureStyles,
  fitToVisualViewport,
  hideOverlay,
  holdKeys,
  isOverlayOpen,
  isShown,
  keepTouches,
  makeElement,
  showOverlay,
  trapFocus,
} from '../ui/dom';
import {askToConfirm} from '../ui/confirm';
import {showToast} from '../ui/toast';
import {confirmRemoval, removedText, showRemoved} from './remove-page';
import {findArtistTwin, twinMessage} from './tag-memo/artist-twin';
import type {ArtistTwin} from './tag-memo/artist-twin';
import {tagFromSavedUrl} from './tag-memo/parse';

/** Set while a dialog is being prepared, so a double press opens one. */
let saveDialogPending = false;

export function closeSaveDialog(): void {
  if (overlays.dialogClose) overlays.dialogClose();
}

/**
 * Opens the save dialog for `url`: edit mode when the account already has
 * it, otherwise a new entry. The URL is fixed by default, because every
 * entry point (hotkey, buttons, menus) is about one specific page; only the
 * list page's Add URL and edit actions pass `editable` (Resolved 20). An
 * empty `url` with `editable` gives the Add URL form (D5).
 * @param options
 *     `url` must already be sanitized; `title` and `memo` are suggestions
 *     for a new entry.
 */
export async function openSaveDialog({
  url = '',
  title = '',
  memo = '',
  editable = false,
}: {
  url?: SanitizedUrl | '';
  title?: string;
  memo?: string;
  editable?: boolean;
} = {}): Promise<void> {
  const user = getCurrentUser();
  if (!user || saveDialogPending || isOverlayOpen()) return;
  if (!url && !editable) return;
  saveDialogPending = true;
  try {
    const existing = url ? await findSavedPage(user.id, url) : null;
    if (!isOverlayOpen()) {
      renderSaveDialog(user, {
        url,
        title,
        memo,
        existing,
        editable,
      });
    }
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
  } finally {
    saveDialogPending = false;
  }
}

/**
 * @param tag 'label' around a form control, 'div' around text.
 * @param label
 * @param controls
 */
export function makeField(
  tag: 'label' | 'div',
  label: string,
  ...controls: (Node | null)[]
): HTMLElement {
  return makeElement(tag, {className: 'pfp-field'}, [
    makeElement('span', {className: 'pfp-field-label', text: label}),
    ...controls,
  ]);
}

/**
 * A live "12 / 100" under a text field. Kept out of the field's label
 * text for screen readers; red past the limit, which only an entry saved
 * before the limits were lowered can be.
 * @param field
 * @param max The field's maxlength.
 */
function makeCounter(
  field: HTMLInputElement | HTMLTextAreaElement,
  max: number,
): HTMLElement {
  const counter = makeElement('span', {
    className: 'pfp-count',
    'aria-hidden': 'true',
  });
  const update = () => {
    counter.textContent = `${field.value.length} / ${max}`;
    counter.classList.toggle('pfp-count-over', field.value.length > max);
  };
  field.addEventListener('input', update);
  update();
  return counter;
}

/**
 * Builds and shows the dialog. Buttons follow Danbooru's order: primary,
 * then Remove, then Cancel.
 * @param user
 * @param options
 */
function renderSaveDialog(
  user: User,
  {
    url,
    title,
    memo,
    existing,
    editable,
  }: {
    url: SanitizedUrl | '';
    title: string;
    memo: string;
    existing: PageRecord | null;
    editable: boolean;
  },
): void {
  ensureStyles();
  const isEdit = existing !== null;
  const returnFocus = document.activeElement;

  const titleInput = makeElement('input', {
    type: 'text',
    name: 'title',
    maxlength: TITLE_MAX,
    autocomplete: 'off',
  });
  titleInput.value = isEdit ? existing.title : title;
  const memoInput = makeElement('textarea', {
    name: 'memo',
    rows: 3,
    maxlength: MEMO_MAX,
  });
  memoInput.value = isEdit ? existing.memo : memo;
  // A forum topic is saved to open at its newest page, and a report
  // running up to today to end on the latest date, unless the box below
  // is unticked (Resolved 34, 48).
  let fixedUrl = isEdit
    ? existing.url
    : url && !editable
      ? defaultSaveUrl(url, app.settings.openLatest)
      : url;
  const shownPath = fixedUrl ? toSitePath(fixedUrl) : '';
  // A fixed URL is plain wrapped text rather than a disabled input, so a
  // long link stays fully visible and can still be selected and copied.
  const urlInput = editable
    ? makeElement('input', {
        type: 'text',
        name: 'url',
        autocomplete: 'off',
        spellcheck: 'false',
        inputmode: 'url',
        placeholder: '/posts?tags=...',
        oninput: () => scheduleUrlCheck(),
      })
    : null;
  if (urlInput) urlInput.value = shownPath;
  const urlView =
    urlInput ||
    makeElement('span', {className: 'pfp-url-text', text: shownPath});
  const typeChip = makeElement('span', {className: 'pfp-chip'});
  // Said as it changes while typing (final review R51).
  const urlError = makeElement('p', {
    className: 'pfp-field-error',
    'aria-live': 'polite',
  });
  // An artist's other page saved already (A2): saving moves it here, or
  // nothing is saved, so no artist is saved twice (user request,
  // 2026-12-02).
  const twinNote = makeElement('p', {
    className: 'pfp-field-note',
    'aria-live': 'polite',
    hidden: true,
  });
  // A watched page edited to an address that cannot be watched stops
  // being watched on Update (feature C): said before it happens.
  const watchNote = makeElement('p', {
    className: 'pfp-field-note',
    'aria-live': 'polite',
    hidden: true,
  });
  // Shown for forum topics and reports only (latestKind); ticked when the
  // URL asks for the newest page or the latest end date.
  const latestBox = makeElement('input', {
    type: 'checkbox',
    name: 'latest',
    onchange: onLatestToggle,
  });
  const latestText = makeElement('span');
  const latestField = makeElement('label', {className: 'pfp-check'}, [
    latestBox,
    latestText,
  ]);
  // Shown for wiki and artist pages only (tagFromSavedUrl): their memo
  // shows as a flag while tagging the tag it is about (A2). On unless
  // this page was saved with it off. With no memo there is nothing to
  // show: the box is off and cannot be ticked until a memo is written,
  // then it comes back as it was (user request, 2026-12-02).
  const tagMemoBox = makeElement('input', {
    type: 'checkbox',
    name: 'tagMemo',
    checked: isEdit ? isTagMemoOn(existing) : true,
    onchange: () => {
      tagMemoChoice = tagMemoBox.checked;
    },
  });
  let tagMemoChoice = tagMemoBox.checked;
  const tagMemoField = makeElement('label', {className: 'pfp-check'}, [
    tagMemoBox,
    makeElement('span', {text: 'Show this memo while tagging'}),
  ]);
  const syncTagMemoBox = () => {
    const empty = memoInput.value.trim() === '';
    tagMemoBox.disabled = empty;
    tagMemoBox.checked = !empty && tagMemoChoice;
    tagMemoField.classList.toggle('pfp-disabled', empty);
  };
  memoInput.addEventListener('input', syncTagMemoBox);
  syncTagMemoBox();
  const formError = makeElement('p', {
    className: 'pfp-form-error',
    role: 'alert',
  });
  const primary = makeElement('button', {
    type: 'submit',
    className: 'button-primary',
    text: isEdit ? 'Update' : 'Save',
  });
  const removeButton = isEdit
    ? makeElement('button', {
        type: 'button',
        className: 'button-outline-danger',
        text: 'Remove',
        onclick: onRemove,
      })
    : null;

  const form = makeElement(
    'form',
    {
      className: 'pfp-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'pfp-dialog-heading',
      // A click on its text keeps the focus, and the keys, here (final
      // review R44).
      tabindex: -1,
      novalidate: true,
      onsubmit: onSubmit,
      onkeydown: onKeydown,
    },
    [
      makeElement('h2', {
        id: 'pfp-dialog-heading',
        className: 'pfp-dialog-heading',
        text: isEdit ? 'Edit favorite page' : 'Save to Favorite Pages',
      }),
      makeField(
        'label',
        'Title',
        titleInput,
        makeCounter(titleInput, TITLE_MAX),
      ),
      makeField('label', 'Memo', memoInput, makeCounter(memoInput, MEMO_MAX)),
      makeField(
        urlInput ? 'label' : 'div',
        'URL',
        makeElement('span', {className: 'pfp-url-row'}, [urlView, typeChip]),
        urlError,
      ),
      twinNote,
      watchNote,
      // Outside the URL field: an editable one is itself a <label>.
      latestField,
      tagMemoField,
      formError,
      makeElement('div', {className: 'pfp-dialog-buttons'}, [
        primary,
        removeButton,
        makeElement('button', {type: 'button', text: 'Cancel', onclick: close}),
      ]),
    ],
  );
  // Close only when a press both starts and ends on the backdrop, so a drag
  // that leaves the form, or a touch scroll, does not dismiss it; and not
  // just after opening (BACKDROP_GRACE_MS).
  let pressedBackdrop = false;
  const openedAt = Date.now();
  const overlay = makeElement(
    'div',
    {
      id: DIALOG_ID,
      className: 'pfp-overlay',
      onpointerdown: (event: PointerEvent) => {
        pressedBackdrop =
          event.target === overlay &&
          Date.now() - openedAt >= BACKDROP_GRACE_MS;
      },
      onclick: (event: MouseEvent) => {
        if (pressedBackdrop && event.target === overlay) void closeAsked();
      },
    },
    [form],
  );

  // The URL is only savable once it passed the gate and no other saved
  // page holds it. The opening URL is known to qualify (it is the edited
  // page's own URL, or openSaveDialog found nothing saved under it).
  let checkedUrl: SanitizedUrl | null = null;
  let checkSeq = 0;
  /** The artist's other page, saved already (A2). */
  let twin: ArtistTwin | null = null;
  /** The twin's memo put in an empty memo field, until cleared again. */
  let prefilledMemo: string | null = null;
  let checkTimer: ReturnType<typeof setTimeout> | number = 0;
  let busy = false;

  function setMessage(node: HTMLElement, message: string) {
    node.textContent = message;
    node.hidden = !message;
  }

  function updateButtons() {
    primary.disabled = busy || checkedUrl === null;
    if (removeButton) removeButton.disabled = busy;
  }

  /** @return The sanitized URL, or null with the reason shown. */
  function applyGate(): SanitizedUrl | null {
    const raw = urlInput ? urlInput.value : fixedUrl;
    const checked = sanitizeUrl(raw);
    const kind = checked.ok ? latestKind(checked.url) : null;
    latestField.hidden = !kind;
    latestText.textContent = kind ? LATEST_LABELS[kind] : '';
    latestBox.checked = checked.ok && Boolean(kind) && isLatest(checked.url);
    tagMemoField.hidden = !checked.ok || tagFromSavedUrl(checked.url) === null;
    const problem =
      checked.ok && isEdit && isWatched(existing)
        ? watchProblem(checked.url)
        : null;
    setMessage(
      watchNote,
      problem
        ? `Updating stops watching it for new ${watchedNoun(
            existing!.url,
          )}: ${problem}`
        : '',
    );
    if (!checked.ok) {
      typeChip.textContent = '?';
      // An empty Add URL form waits for input before complaining.
      setMessage(urlError, raw.trim() ? REJECT_MESSAGES[checked.reason] : '');
      if (urlInput) urlInput.setAttribute('aria-invalid', 'true');
      return null;
    }
    typeChip.textContent = classify(checked.url);
    setMessage(urlError, '');
    if (urlInput) urlInput.removeAttribute('aria-invalid');
    return checked.url;
  }

  /**
   * Writes the latest-page or latest-date choice into the URL. Unticking
   * a fixed URL goes back to the page the dialog was opened on.
   */
  function onLatestToggle() {
    if (urlInput) {
      const checked = sanitizeUrl(urlInput.value);
      if (!checked.ok) return;
      urlInput.value = toSitePath(withLatest(checked.url, latestBox.checked));
    } else {
      fixedUrl = withLatest(url, latestBox.checked);
      urlView.textContent = toSitePath(fixedUrl);
    }
    scheduleUrlCheck();
  }

  /**
   * The artist's other page, for a new wiki or artist page; any other
   * save has none. A failed check lets the save go on.
   * @param url
   */
  async function lookUpTwin(url: SanitizedUrl): Promise<ArtistTwin | null> {
    if (isEdit || !tagFromSavedUrl(url)) return null;
    try {
      return await findArtistTwin(user.id, url, Date.now());
    } catch (err) {
      console.warn(LOG_PREFIX, 'artist twin check failed', err);
      return null;
    }
  }

  /** Sets the memo field as typing would, so its counter and box follow. */
  function setMemo(text: string) {
    memoInput.value = text;
    memoInput.dispatchEvent(new Event('input', {bubbles: true}));
  }

  /**
   * With a twin, the dialog moves it here (Move it here) or saves nothing
   * (Cancel): its memo fills an empty memo field and its switch the box.
   * @param next
   */
  function setTwin(next: ArtistTwin | null) {
    twin = next;
    primary.textContent = twin ? 'Move it here' : isEdit ? 'Update' : 'Save';
    twinNote.hidden = !twin;
    if (twin) {
      twinNote.textContent =
        `${twinMessage(twin)} Moving it here keeps its memo, place and ` +
        'pin.';
      if (memoInput.value.trim() === '' && twin.page.memo) {
        setMemo(twin.page.memo);
        prefilledMemo = twin.page.memo;
      }
      tagMemoChoice = isTagMemoOn(twin.page);
      syncTagMemoBox();
    } else if (prefilledMemo !== null) {
      if (memoInput.value === prefilledMemo) setMemo('');
      prefilledMemo = null;
    }
  }

  function scheduleUrlCheck() {
    clearTimeout(checkTimer);
    const seq = ++checkSeq;
    checkedUrl = null;
    setTwin(null);
    const candidate = applyGate();
    updateButtons();
    if (candidate === null) return;
    checkTimer = setTimeout(async () => {
      let message = '';
      try {
        const holder = await getPageByUrl(user.id, candidate);
        if (holder && (!isEdit || holder.id !== existing.id)) {
          message = `Already saved as "${holder.title}".`;
        }
      } catch (err) {
        message = describeError(err);
      }
      const found = message ? null : await lookUpTwin(candidate);
      if (seq !== checkSeq) return;
      setMessage(urlError, message);
      setTwin(found);
      if (!message) checkedUrl = candidate;
      updateButtons();
    }, URL_CHECK_DELAY_MS);
  }

  function setBusy(value: boolean) {
    busy = value;
    updateButtons();
  }

  async function onSubmit(event: Event) {
    event.preventDefault();
    if (busy || checkedUrl === null) return;
    setBusy(true);
    const fields = {
      url: checkedUrl,
      title: titleInput.value,
      memo: memoInput.value,
      // Only for the pages the box is shown on, and with a memo; others
      // keep what they have.
      ...(tagMemoField.hidden || tagMemoBox.disabled
        ? {}
        : {tagMemo: tagMemoBox.checked}),
    };
    try {
      const moved = twin;
      if (isEdit) {
        await updatePage(user.id, existing.id, fields);
      } else if (moved) {
        // The twin's record takes this URL: its place, pin and dates stay.
        await updatePage(user.id, moved.page.id, fields);
      } else {
        await savePage(user.id, fields);
      }
      const unwatched = !watchNote.hidden;
      close();
      showToast(
        isEdit
          ? unwatched
            ? 'Updated. No longer watched.'
            : 'Updated.'
          : moved
            ? `Moved here from its ${moved.kind} page.`
            : 'Saved to Favorite Pages.',
      );
      notifyPagesChanged();
    } catch (err) {
      console.error(LOG_PREFIX, err);
      setMessage(formError, describeError(err));
      setBusy(false);
    }
  }

  async function onRemove() {
    if (busy) return;
    setBusy(true);
    // Asked as every other single removal is (final review R41: this one
    // removed at once).
    const {remove, stoppedAsking} = await confirmRemoval(existing!.title);
    if (!remove) {
      setBusy(false);
      removeButton?.focus();
      return;
    }
    try {
      // The Remove button exists only in edit mode, where `existing` is set.
      const removal = await removePages(user.id, [existing!.id]);
      close();
      showRemoved(user.id, removal, removedText(stoppedAsking));
      notifyPagesChanged();
    } catch (err) {
      console.error(LOG_PREFIX, err);
      setMessage(formError, describeError(err));
      setBusy(false);
    }
  }

  function onKeydown(event: KeyboardEvent) {
    // Keep Danbooru's shortcuts (and other scripts) out of the dialog.
    // This also stops Danbooru's own Ctrl+Enter handler from submitting a
    // second time.
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      void closeAsked();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      form.requestSubmit();
    } else if (event.key === 'Tab') {
      trapFocus(event, form);
    }
  }

  let stopFitting = () => {};
  let stopKeys = () => {};
  // What the fields held once open; a memo the twin filled in is not
  // the user's typing.
  const opened = {
    title: titleInput.value,
    memo: memoInput.value,
    url: urlInput?.value ?? '',
  };
  let asking = false;

  /**
   * Esc and the backdrop: what was typed is not dropped without asking
   * (final review R49). Cancel is asked for, so it closes at once.
   */
  async function closeAsked() {
    const typed =
      titleInput.value !== opened.title ||
      (memoInput.value !== opened.memo && memoInput.value !== prefilledMemo) ||
      (urlInput !== null && urlInput.value !== opened.url);
    if (!typed) {
      close();
      return;
    }
    if (asking) return;
    asking = true;
    const {confirmed} = await askToConfirm({
      text: isEdit ? 'Discard your changes?' : 'Discard this page?',
      detail: isEdit
        ? 'What you changed here is not saved.'
        : 'It is not saved, and what you typed here is lost.',
      confirm: 'Discard',
      cancel: 'Keep editing',
      danger: true,
    });
    asking = false;
    if (confirmed) close();
  }

  function close() {
    if (!isShown(overlay)) return;
    clearTimeout(checkTimer);
    checkSeq++;
    stopFitting();
    stopKeys();
    hideOverlay(overlay);
    overlays.dialogClose = null;
    if (returnFocus instanceof HTMLElement && returnFocus.isConnected) {
      returnFocus.focus({preventScroll: true});
    }
  }

  checkedUrl = applyGate();
  // A new wiki or artist page waits for its twin check before it can be
  // saved, so it is never saved beside its twin by a quick Save.
  if (checkedUrl !== null && !isEdit && tagFromSavedUrl(checkedUrl)) {
    const initialUrl: SanitizedUrl = checkedUrl;
    const seq = ++checkSeq;
    checkedUrl = null;
    void lookUpTwin(initialUrl).then(found => {
      if (seq !== checkSeq) return;
      setTwin(found);
      checkedUrl = initialUrl;
      updateButtons();
    });
  }
  setMessage(urlError, urlError.textContent);
  setMessage(formError, '');
  updateButtons();
  overlays.dialogClose = close;
  keepTouches(overlay);
  showOverlay(overlay);
  stopFitting = fitToVisualViewport(overlay);
  stopKeys = holdKeys(overlay, () => void closeAsked());
  titleInput.focus();
  titleInput.select();
}
