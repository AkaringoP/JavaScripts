/**
 * @fileoverview The window with the history of a post's groups, where an
 * earlier state can be restored and an admin can take a user's changes back.
 */
import {revertUser} from './admin';
import {fetchHistory, fetchState} from './api';
import {describeEntries, diffGroups} from './core/history';
import type {Described, GroupChange, HistoryEntry} from './core/history';
import {sameGroups} from './core/merge';
import type {ServerState} from './core/shared';
import {makeButton, makeDialog} from './dialog';
import type {PostGroups} from './post-groups';
import {getViewerId, isAdmin} from './sign-in';
import {tokenFor} from './sign-in-dialog';
import {userLink} from './users';
import {reportStoreError} from './utils';

/** Where Highlight Important Tags has its admin page, with the blocks. */
const BLOCKS_PAGE = '/important_tags';

const TIME = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const timeOf = ({createdAt}: HistoryEntry) =>
  TIME.format(new Date(createdAt * 1000));

function element<K extends keyof HTMLElementTagNameMap>(
  name: K,
  className: string,
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const el = document.createElement(name);
  el.className = className;
  el.append(...children);
  return el;
}

/** The changes as a list, one line a group. */
function changeList(changes: GroupChange[]): HTMLElement {
  const list = element('ul', 'grouping-tags-changes');
  for (const {name, kind, added, removed} of changes) {
    const line = element('li', '', element('b', '', name));
    if (kind === 'new') line.append(' (new)');
    if (kind === 'gone') line.append(' (removed)');
    for (const tag of added) line.append(' ', element('ins', '', `+${tag}`));
    for (const tag of removed) line.append(' ', element('del', '', `−${tag}`));
    list.append(line);
  }
  return list;
}

/** What an entry is besides a user's change. */
function noteOf({version, cause}: HistoryEntry, isNow: boolean): string {
  const notes = [
    version === null
      ? 'old groups, not shown'
      : cause === 'upload' && 'old groups',
    cause === 'revert' && 'taken back by an admin',
    isNow && 'now',
  ].filter(Boolean);
  return notes.map(note => ` · ${note}`).join('');
}

class HistoryWindow {
  private readonly parts = makeDialog('Tag groups history', []);
  private readonly list = element('ol', 'grouping-tags-history');
  private readonly older = makeButton('Older', 'outline');
  private readonly viewerId = getViewerId();
  private entries: HistoryEntry[] = [];
  private isComplete = false;
  private state: ServerState | null = null;

  constructor(private readonly posts: PostGroups) {
    const {dialog, body, actions} = this.parts;
    dialog.classList.add('grouping-tags-wide');
    const close = makeButton('Close', 'outline');
    close.addEventListener('click', () => dialog.close());
    this.older.addEventListener('click', () => void this.readOlder());
    body.append(this.list);
    actions.append(close);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    void this.start('');
  }

  /** Reads the newest entries. */
  private async start(done: string): Promise<void> {
    this.parts.setStatus('Loading…');
    const {postId} = this.posts;
    const [state, page] = await Promise.all([
      fetchState(postId),
      fetchHistory(postId, null),
    ]);
    if (!state || !page) {
      const text = 'The history could not be loaded. Try again later.';
      this.parts.setStatus(`${done} ${text}`.trim(), true);
      return;
    }
    this.state = state;
    this.entries = [];
    const isEmpty = page.entries.length === 0;
    const none = 'Nobody made groups on this post yet.';
    await this.take(page, isEmpty ? none : done);
  }

  private async readOlder(): Promise<void> {
    this.older.disabled = true;
    const last = this.entries.at(-1)!.id;
    const page = await fetchHistory(this.posts.postId, last);
    this.older.disabled = false;
    if (page) await this.take(page, '');
    else this.parts.setStatus('The server did not answer. Try again.', true);
  }

  /** Adds entries, and shows all there are. */
  private async take(
    page: {entries: HistoryEntry[]; isLast: boolean},
    status: string,
  ): Promise<void> {
    this.entries.push(...page.entries);
    this.isComplete = page.isLast;
    this.parts.setStatus(status);
    const described = describeEntries(this.entries, this.isComplete);
    if (this.isComplete) this.older.remove();
    else this.parts.actions.prepend(this.older);
    this.list.replaceChildren(...described.map(item => this.draw(item)));
    // Old groups can fill a page, and hide what the version before them was.
    if (described.length === 0 && !this.isComplete) await this.readOlder();
  }

  private draw({entry, changes}: Described): HTMLElement {
    const isNow = entry.version === this.state?.version;
    const head = element(
      'div',
      'grouping-tags-history-head',
      userLink(entry.userId),
      ` · ${timeOf(entry)}${noteOf(entry, isNow)}`,
    );
    const item = element('li', '', head, changeList(changes));
    const buttons = element('div', 'grouping-tags-history-buttons');
    const {viewerId} = this;
    if (viewerId === null) return item;
    if (!sameGroups(entry.groups, this.state?.groups ?? {})) {
      const restore = makeButton('Restore…', 'outline');
      restore.addEventListener('click', () =>
        this.askToRestore(item, entry, viewerId),
      );
      buttons.append(restore);
    }
    const isOthers = entry.userId !== viewerId && entry.cause !== 'revert';
    if (isAdmin(viewerId) && isOthers) {
      const revert = makeButton('Revert since…', 'outline');
      revert.addEventListener(
        'click',
        () => void this.askToRevert(item, entry, viewerId),
      );
      const block = element('a', '', `Block user #${entry.userId}…`);
      block.href = BLOCKS_PAGE;
      block.target = '_blank';
      block.title = 'The admin page of Highlight Important Tags, for both';
      buttons.append(revert, block);
    }
    if (buttons.children.length > 0) item.append(buttons);
    return item;
  }

  /**
   * Puts a question under an entry, in place of one that was open.
   */
  private question(item: HTMLElement) {
    this.list.querySelector('.grouping-tags-question')?.remove();
    const text = element('div', '');
    const cancel = makeButton('Cancel', 'outline');
    const buttons = element('div', 'grouping-tags-history-buttons', cancel);
    const box = element('div', 'grouping-tags-question', text, buttons);
    cancel.addEventListener('click', () => box.remove());
    item.append(box);
    /** Adds the button that does it, at the user's own click. */
    const offer = (label: string, run: () => Promise<void>) => {
      const go = makeButton(label, 'primary');
      go.addEventListener('click', e => {
        // Not a click another script makes: it changes what everyone sees.
        if (!e.isTrusted) return;
        go.disabled = true;
        cancel.disabled = true;
        run()
          .catch(error => reportStoreError('save', error))
          .finally(() => {
            go.disabled = false;
            cancel.disabled = false;
          });
      });
      buttons.append(go);
      box.scrollIntoView({block: 'nearest'});
    };
    return {box, text, offer};
  }

  private askToRestore(
    item: HTMLElement,
    entry: HistoryEntry,
    viewerId: number,
  ): void {
    const state = this.state!;
    const {text, offer} = this.question(item);
    text.append(
      `The groups go back to how they were on ${timeOf(entry)}:`,
      changeList(diffGroups(state.groups, entry.groups)),
    );
    offer('Restore', async () => {
      const token = await tokenFor(viewerId, 'restore');
      if (!token) return;
      const outcome = await this.posts.restore(state.version, entry, token);
      if (outcome.kind === 'not-shared') {
        this.parts.setStatus(`Not restored: ${outcome.message}.`, true);
      } else {
        await this.start('The groups were restored.');
      }
    });
  }

  private async askToRevert(
    item: HTMLElement,
    entry: HistoryEntry,
    adminId: number,
  ): Promise<void> {
    const {box, text, offer} = this.question(item);
    const {setStatus} = this.parts;
    const revert = {userId: entry.userId, since: entry.createdAt};
    const since = `since ${timeOf(entry)}`;
    const counted = (posts: number) => {
      text.textContent = `Counting: ${posts} posts so far…`;
    };
    counted(0);
    const found = await revertUser(adminId, revert, true, counted);
    if (typeof found === 'string') {
      box.remove();
      setStatus(`Nothing was taken back: ${found}.`, true);
      return;
    }
    const count = countOf(found.posts);
    const left = leftOut(found.tooLarge);
    if (found.posts === 0) {
      text.textContent = `There is nothing to take back ${since}.${left}`;
      return;
    }
    text.replaceChildren(
      'Takes back what ',
      userLink(entry.userId),
      ` changed ${since}, on ${count}. What others changed later stays.${left}`,
    );
    offer(`Revert ${count}`, async () => {
      let soFar = 0;
      const result = await revertUser(adminId, revert, false, done => {
        soFar = done;
        setStatus(`${done} of ${count}`);
      });
      await this.posts.reread();
      await this.start(
        typeof result === 'string'
          ? `Stopped after ${soFar} of ${count}: ${result}.`
          : `Taken back on ${countOf(result.posts)}.${leftOut(result.tooLarge)}`,
      );
    });
  }
}

const countOf = (posts: number) => `${posts} ${posts === 1 ? 'post' : 'posts'}`;

/** What to say of the posts a revert cannot change. */
function leftOut(posts: number): string {
  if (posts === 0) return '';
  return ` ${countOf(posts)} ${posts === 1 ? 'stays as it is' : 'stay as they are'}: with what others added since, the groups would be too many.`;
}

/** Puts the history of the groups into the sidebar's list of histories. */
export function addHistoryLink(posts: PostGroups): void {
  const list = document.querySelector('#post-history ul');
  if (!list) return;
  const link = document.createElement('a');
  link.href = '#';
  link.textContent = 'Tag groups';
  link.addEventListener('click', e => {
    e.preventDefault();
    new HistoryWindow(posts);
  });
  const item = document.createElement('li');
  item.id = 'post-history-tag-groups';
  item.append(link);
  list.append(item);
}
