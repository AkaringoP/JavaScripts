import {bracketTags} from './bracket-tags';
import {implications} from './core/implications';
import {
  asBracketTag,
  isSameName,
  bracketDepth,
  canOpenGroup,
  findGroups,
  finishedGroupTags,
  groupAt,
  opensGroup,
  planMoves,
  tagsInText,
  wordStart,
} from './parser';
import {showToast} from './toast';

/** The most tags a toast offers. */
const MAX_OFFERED = 3;

/**
 * The typing help of the tag box:
 *
 * - `Name[` becomes `Name[ | ]`, or goes to the group of that name when there
 *   is one.
 * - The caret keeps a space on both sides inside the brackets: Danbooru's
 *   autocomplete takes `tag]` for one word.
 * - Tab leaves the group, and so does a `]`: the one that is there is gone
 *   over. Backspace in a group without tags takes its brackets away.
 * - A name that tags with a bracket begin with, such as `00_qan[t]`, makes a
 *   group and a toast that offers those tags. Typed to its `]`, it becomes
 *   the tag.
 * - A tag finished inside a group is taken from the tags outside the groups,
 *   as if it had been cut from there. The tags it implies come along.
 *
 * Edits go through `execCommand`, so that the browser's undo knows them. An
 * edit the user undoes or deletes is not made again.
 */
export class SmartInputHandler {
  private isComposing = false;
  /** Set while this class edits the text, whose events are not the user's. */
  private isEditing = false;
  /** The text and caret a deletion or an undo left: these stay as they are. */
  private settled: {text: string; caret: number} | null = null;
  /** The tags inside the groups at the last look. */
  private finished: Map<string, Set<string>> | null = null;
  /** Tags finished in a group, not yet moved with all they imply. */
  private waiting: {group: string; tag: string}[] = [];
  /** The key pressed last in the box, null after a click or a touch. */
  private lastKey: string | null = null;
  /** The names a toast was shown for: each is asked about once. */
  private offeredNames = new Set<string>();
  /** The toast that offers tags for the group of that name. */
  private offer: {name: string; close: () => void} | null = null;
  /** Where the empty group opens that a deletion began in. */
  private emptiedAt: number | null = null;

  constructor(
    private input: HTMLTextAreaElement,
    private checkEnabled: () => boolean,
  ) {
    // On the document, in the capture phase: before the autocomplete's own
    // Tab handler on the tag box.
    document.addEventListener('keydown', e => this.onKeyDown(e), true);
    input.addEventListener('pointerdown', () => {
      this.lastKey = null;
    });
    input.addEventListener('compositionstart', () => {
      this.isComposing = true;
    });
    input.addEventListener('compositionend', () => {
      this.isComposing = false;
      this.onTyped();
    });
    input.addEventListener('beforeinput', e => this.onBeforeInput(e));
    input.addEventListener('input', e => this.onInput(e as InputEvent));
    input.addEventListener('input', () => this.checkOffer());
    // Asked before the first tag is typed, so that the answer is there.
    input.addEventListener('focus', () => {
      if (this.checkEnabled()) void implications.load(tagsInText(input.value));
    });
    document.addEventListener('selectionchange', () =>
      this.onSelectionChange(),
    );
  }

  private onKeyDown(e: KeyboardEvent) {
    if (e.target !== this.input) return;
    this.lastKey = e.key;
    if (!this.checkEnabled() || this.isComposing) return;

    if (e.key === 'Tab') {
      this.leaveGroup(e);
    } else if (e.key === '[') {
      if (this.openGroup(this.input.selectionStart, this.input.selectionEnd)) {
        e.preventDefault();
      }
    } else if (e.key === ']') {
      if (this.closeGroup()) e.preventDefault();
    }
  }

  /** Tab between the last tag and the `]` goes past the bracket. */
  private leaveGroup(e: KeyboardEvent) {
    const {value: text, selectionStart: caret} = this.input;
    // After a letter, Tab belongs to the autocomplete.
    if (caret > 0 && /[^\s[]/.test(text[caret - 1])) return;
    const group = this.groupToClose(text, caret);
    if (!group) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    this.goPast(group.close);
  }

  /**
   * The group whose `]` comes after the caret with nothing but spaces
   * between, on the same line: not past a line break, into the next group.
   */
  private groupToClose(text: string, caret: number) {
    // In `G[ 00_qan[t| ]` a tag's bracket is open, and a `]` closes that.
    if (bracketDepth(text, caret) !== 1) return null;
    const close = caret + /^[ \t]*/.exec(text.slice(caret))![0].length;
    const group = groupAt(text, caret);
    return group?.close === close ? group : null;
  }

  /** Puts the caret after the `]` and the spaces that follow it. */
  private goPast(close: number) {
    const spaces = /^[ \t]*/.exec(this.input.value.slice(close + 1))![0];
    const target = close + 1 + spaces.length;
    // At once: a letter typed right after has to land outside.
    this.input.setSelectionRange(target, target);
    if (spaces === '') this.edit(() => this.insert(' '));
  }

  /**
   * A `]` typed at the end of a group goes over the one that is there: a
   * second one would end the group before it, and stay behind as a word.
   *
   * @returns Whether the caret was at the end of a group.
   */
  private closeGroup(): boolean {
    const {value: text, selectionStart: caret, selectionEnd} = this.input;
    if (caret !== selectionEnd) return false;
    const group = this.groupToClose(text, caret);
    if (!group) return false;
    // Right after the bracket, where the key would have put the caret: the
    // space comes next, as after any word.
    const leave = () =>
      this.input.setSelectionRange(group.close + 1, group.close + 1);
    if (bracketTags.isLoaded) {
      if (!this.becomeTag(group.name)) leave();
      return true;
    }
    leave();
    const left = {text: this.input.value, caret: this.input.selectionStart};
    void bracketTags.load().then(() => {
      const {value, selectionStart} = this.input;
      // The user typed on, and the group is theirs to keep.
      if (value === left.text && selectionStart === left.caret) {
        this.becomeTag(group.name);
      }
    });
    return true;
  }

  /**
   * Notes a deletion that begins in a group without tags: what is left of
   * its brackets goes with it.
   */
  private onBeforeInput(e: InputEvent) {
    this.emptiedAt = null;
    if (this.isEditing || this.isComposing || !this.checkEnabled()) return;
    if (e.inputType !== 'deleteContentBackward') return;
    const {value: text, selectionStart: caret, selectionEnd} = this.input;
    if (caret !== selectionEnd) return;
    const group = groupAt(text, caret);
    const isEmpty =
      group && text.slice(group.open + 1, group.close).trim() === '';
    if (isEmpty) this.emptiedAt = group.open;
  }

  /**
   * After a Backspace in `Mei[ | ]`: takes the rest of the brackets away, as
   * if the `[` had not been typed. One by one, the keys left a `]` behind.
   */
  private removeEmptyGroup(open: number) {
    const {value: text, selectionStart: caret} = this.input;
    // The opening bracket is there still, or was what the key deleted.
    const from = text[open] === '[' ? open : caret;
    const rest = /^\[?[ \t]*\](?: (?=\s|$))?/.exec(text.slice(from));
    if (rest) this.edit(() => this.remove(from, from + rest[0].length));
  }

  /**
   * Makes a group of the name before the caret, or goes to the group that has
   * the name.
   *
   * @param nameEnd Where the name ends and its `[` belongs.
   * @param end The end of what the brackets replace: a selection, or a `[`
   *     that is in the text already.
   * @returns Whether the text before `nameEnd` was a group's name.
   */
  private openGroup(nameEnd: number, end: number): boolean {
    const text = this.input.value;
    // Inside a group a bracket belongs to a tag's name.
    if (bracketDepth(text, nameEnd) > 0) return false;
    // `exe:late[st]` is a tag: what stands before its bracket is no group
    // name. Nor is a name with a backslash after it.
    const nameStart = wordStart(text, nameEnd);
    const name = text.slice(nameStart, nameEnd);
    const groups = findGroups(text);
    if (!canOpenGroup(name, groups)) return false;

    const existing = groups.find(group => isSameName(group.name, name));
    this.edit(() => {
      if (!existing) {
        this.input.setSelectionRange(nameEnd, end);
        this.insert('[  ] ');
        this.moveCaret(-3);
        return;
      }
      this.remove(nameStart, end);
      const removed = existing.close > nameStart ? end - nameStart : 0;
      this.input.setSelectionRange(
        existing.close - removed,
        existing.close - removed,
      );
      this.padBeforeBracket();
      // Scrolls the group into view.
      this.input.blur();
      this.input.focus();
    });
    if (!existing) void this.offerTags(name);
    return true;
  }

  /** Asks whether a tag was meant by the group just made, if there is one. */
  private async offerTags(name: string) {
    await bracketTags.load();
    const key = name.toLowerCase();
    if (this.offeredNames.has(key) || !this.checkEnabled()) return;
    const tags = bracketTags.startingWith(`${name}[`);
    if (tags.length === 0 || !this.canBeTag(name)) return;
    this.offeredNames.add(key);
    this.offer?.close();
    const close = showToast('Did you mean a tag?', 'info', {
      actions: tags.slice(0, MAX_OFFERED).map(tag => ({
        label: tag,
        run: () => this.takeTag(name, tag),
      })),
    });
    this.offer = {name, close};
  }

  /** Whether the group of that name can still become a tag with a bracket. */
  private canBeTag(name: string): boolean {
    const typed = asBracketTag(this.input.value, name);
    return !!typed && bracketTags.startingWith(typed.tag).length > 0;
  }

  /** Takes the toast away once the group is one, or gone. */
  private checkOffer() {
    if (!this.offer || this.canBeTag(this.offer.name)) return;
    this.offer.close();
    this.offer = null;
  }

  /** Puts the tag in the place of the group. */
  private takeTag(name: string, tag: string) {
    const typed = asBracketTag(this.input.value, name);
    if (!typed) return;
    this.input.focus();
    this.replace(typed.start, typed.end, tag);
    // Ready for the next tag.
    const {value: text, selectionStart: caret} = this.input;
    this.edit(() => {
      if (text[caret] === ' ') this.moveCaret(1);
      else this.insert(' ');
    });
  }

  /**
   * Makes the tag of a group whose `]` was typed, when a tag begins so:
   * `00_qan[ t ]` becomes `00_qan[t]`.
   */
  private becomeTag(name: string): boolean {
    const typed = asBracketTag(this.input.value, name);
    if (!typed) return false;
    const tag = `${typed.tag}]`;
    if (bracketTags.startingWith(tag).length === 0) return false;
    this.replace(typed.start, typed.end, tag);
    return true;
  }

  /** Writes over a part of the text, in one step for the browser's undo. */
  private replace(start: number, end: number, text: string) {
    this.edit(() => {
      this.input.setSelectionRange(start, end);
      this.insert(text);
    });
    this.finished = finishedGroupTags(
      this.input.value,
      this.input.selectionStart,
    );
  }

  private onInput(e: InputEvent) {
    if (this.isEditing || this.isComposing || !this.checkEnabled()) return;
    if (/^(delete|history)/.test(e.inputType ?? '')) {
      if (this.emptiedAt !== null) this.removeEmptyGroup(this.emptiedAt);
      this.emptiedAt = null;
      this.settle();
      return;
    }
    if (/^insert(Composition)?Text$/.test(e.inputType ?? '')) this.onTyped();
    else this.tidy();
  }

  /** After a typed character, or a word from an input method. */
  private onTyped() {
    if (!this.checkEnabled()) return;
    const {value: text, selectionStart: caret} = this.input;
    // A phone's keyboard does not say which key it is, so its `[` gets here.
    const isNewBracket =
      text[caret - 1] === '[' &&
      opensGroup(text, caret - 1) &&
      !findGroups(text).some(group => group.open === caret - 1);
    if (isNewBracket && this.openGroup(caret - 1, caret)) return;
    if (text[caret - 1] === ']' && this.retypeBracket()) return;
    if (/[^\s[]/.test(text[caret - 1] ?? '') && this.closesGroup(text, caret)) {
      // The caret stays at the letter just typed.
      this.edit(() => {
        this.insert(' ');
        this.moveCaret(-1);
      });
    }
    this.tidy();
  }

  /**
   * A `]` from a keyboard that names no keys is in the text already: takes
   * it out where the key would have gone over the group's own.
   */
  private retypeBracket(): boolean {
    const {value: text, selectionStart: caret} = this.input;
    const before = text.slice(0, caret - 1) + text.slice(caret);
    if (!this.groupToClose(before, caret - 1)) return false;
    this.edit(() => this.remove(caret - 1, caret));
    return this.closeGroup();
  }

  private onSelectionChange() {
    if (!this.checkEnabled() || this.isComposing) return;
    if (document.activeElement !== this.input) return;
    const {value: text, selectionStart: caret, selectionEnd} = this.input;
    if (caret !== selectionEnd) return;
    if (this.settled?.text === text && this.settled.caret === caret) return;
    this.settled = null;
    this.noteFinishedTags();
    this.moveTags();
    this.stepOffBracket();
  }

  /** Leaves the text as the user's deletion or undo made it. */
  private settle() {
    const {value: text, selectionStart: caret} = this.input;
    this.settled = {text, caret};
    this.waiting = [];
    this.finished = finishedGroupTags(text, caret);
  }

  private tidy() {
    this.settled = null;
    this.noteFinishedTags();
    this.moveTags();
    this.keepSpaces();
  }

  /** Finds the tags finished inside a group since the last look. */
  private noteFinishedTags() {
    const {value: text, selectionStart: caret} = this.input;
    const before = this.finished;
    this.finished = finishedGroupTags(text, caret);
    // A tag taken up again is no longer finished.
    this.waiting = this.waiting.filter(({group, tag}) =>
      this.finished!.get(group)?.has(tag),
    );
    // The groups the post came with hold nothing just typed.
    if (!before) return;
    for (const [group, tags] of this.finished) {
      for (const tag of tags) {
        if (!before.get(group)?.has(tag)) this.waiting.push({group, tag});
      }
    }
  }

  /**
   * Takes the tags just finished in a group from outside the groups, and
   * brings along the tags they imply. What they imply may have to be asked
   * first: then the tag itself moves now and the others when the answer is
   * there.
   */
  private moveTags() {
    if (this.waiting.length === 0) return;
    const {value: text, selectionStart: caret, scrollTop} = this.input;
    const edits = planMoves(text, this.waiting, tag =>
      implications.knows(tag) ? implications.impliedBy(tag) : [],
    );
    this.waiting = this.waiting.filter(({tag}) => !implications.knows(tag));
    if (this.waiting.length > 0) void this.askImplications();
    if (edits.length === 0) return;

    this.edit(() => {
      let target = caret;
      for (const {start, end, text} of edits.reverse()) {
        this.input.setSelectionRange(start, end);
        if (text) this.insert(text);
        else this.remove(start, end);
        if (start < caret)
          target += text.length - (Math.min(end, caret) - start);
      }
      this.input.setSelectionRange(target, target);
      this.input.scrollTop = scrollTop;
    });
    this.finished = finishedGroupTags(
      this.input.value,
      this.input.selectionStart,
    );
  }

  /** Learns what the tags of the box imply, for the tags that wait for it. */
  private async askImplications() {
    const asked = this.waiting;
    // Not the whole text: a word half typed is no tag to ask about.
    await implications.load(asked.map(({tag}) => tag));
    // No answer: these stay where they are.
    this.waiting = this.waiting.filter(
      entry => !asked.includes(entry) || implications.knows(entry.tag),
    );
    const {selectionStart, selectionEnd} = this.input;
    // While the user writes elsewhere, selects or composes a word, the next
    // look at the text does it.
    if (document.activeElement !== this.input) return;
    if (this.isComposing || selectionStart !== selectionEnd) return;
    if (this.checkEnabled() && !this.settled) this.moveTags();
  }

  /**
   * After the caret moved: it does not rest right after a group's `[`, where
   * a letter typed would join the bracket and the group would be none. The
   * caret is moved on and the text left alone, so that the arrow keys walk
   * through a group and out of it. At the `]` nothing is needed: a letter
   * typed before it gets its space then.
   */
  private stepOffBracket() {
    const {value: text, selectionStart: caret} = this.input;
    if (text[caret - 1] !== '[') return;
    // A bracket typed inside a group is a tag's: `G[ 00_qan[| ]` is to
    // become `G[ 00_qan[t] ]`, with no space in the tag.
    if (bracketDepth(text, caret - 1) > 0) return;
    if (!findGroups(text).some(group => group.open === caret - 1)) return;
    // Going left, on out of the group. Every other way leads into it.
    if (this.lastKey === 'ArrowLeft') this.edit(() => this.moveCaret(-1));
    else if (text[caret] === ' ') this.edit(() => this.moveCaret(1));
  }

  /** After typing: keeps the caret between spaces at a group's brackets. */
  private keepSpaces() {
    const {value: text, selectionStart: caret} = this.input;
    if (text[caret - 1] === '[' && opensGroup(text, caret - 1)) {
      this.edit(() => {
        if (text[caret] === ' ') this.moveCaret(1);
        else this.insert(' ');
      });
    } else if (text[caret] === ']' && this.closesGroup(text, caret)) {
      this.edit(() => this.padBeforeBracket());
    }
  }

  /** From `tag|]` or `tag  |]` to `tag | ]`. */
  private padBeforeBracket() {
    const {value: text, selectionStart: caret} = this.input;
    const spaces = / *$/.exec(text.slice(0, caret))![0].length;
    if (spaces < 2) this.insert(' '.repeat(2 - spaces));
    this.moveCaret(-1);
  }

  /** Whether the `]` at the index ends a group, rather than a tag's name. */
  private closesGroup(text: string, index: number): boolean {
    return findGroups(text).some(group => group.close === index);
  }

  /** Runs an edit whose events this class does not answer. */
  private edit(change: () => void) {
    this.isEditing = true;
    try {
      change();
    } finally {
      this.isEditing = false;
    }
  }

  private moveCaret(by: number) {
    const target = this.input.selectionStart + by;
    this.input.setSelectionRange(target, target);
  }

  private insert(text: string) {
    if (document.execCommand('insertText', false, text)) return;
    this.replaceSelection(text);
  }

  private remove(start: number, end: number) {
    this.input.setSelectionRange(start, end);
    if (!document.execCommand('delete')) this.replaceSelection('');
  }

  /** For a browser whose `execCommand` does not reach a textarea. */
  private replaceSelection(text: string) {
    const {selectionStart, selectionEnd} = this.input;
    this.input.setRangeText(text, selectionStart, selectionEnd, 'end');
    this.input.dispatchEvent(new Event('input', {bubbles: true}));
  }
}
