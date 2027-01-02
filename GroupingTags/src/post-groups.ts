/**
 * @fileoverview The groups of the post on the page: the one place that reads
 * and changes them. The tag box and the sidebar show what it has.
 *
 * A change is first kept in this browser and then sent, so that no trouble
 * with the server loses it. See docs/storage.md.
 */
import {fetchState, sendGroups} from './api';
import type {Answer} from './api';
import {sameGroups} from './core/merge';
import {LIMITS, checkGroups} from './core/rules';
import {changeRow, takeAnswer, viewOf} from './core/shared';
import type {
  Hold,
  OldGroups,
  ServerState,
  SharedRow,
  View,
} from './core/shared';
import {readOldGroups, readRow, updateRow} from './db';
import {forgetOldSent} from './old-groups';
import {emptyGroups} from './parser';
import type {Groups} from './parser';
import {
  blockMessage,
  dropToken,
  getViewerId,
  keepsPrivate,
  storedToken,
} from './sign-in';
import {askToSignIn} from './sign-in-dialog';
import {reportStoreError} from './utils';

/** How a change ended. */
export type Outcome =
  /** Nothing was to change, or the server has it, or it is kept as asked. */
  | {kind: 'done'}
  /** The user closed the window that asks to verify. Nothing was changed. */
  | {kind: 'cancelled'}
  /** The groups break a rule. Nothing was changed. */
  | {kind: 'invalid'; message: string}
  /** Kept in this browser. The server did not take it, for this reason. */
  | {kind: 'not-shared'; message: string};

/** What the sidebar says of groups that only this browser has. */
export interface Status {
  text: string;
  /** What the button beside it says, null when there is none. */
  button: 'Share' | 'Try again' | null;
  /** They are from before there was a server, and the user's own. */
  isOld: boolean;
  /** The server refused them: more than a note. */
  isWarning?: boolean;
}

const DONE: Outcome = {kind: 'done'};

/** Whether a block still stands, so that sending again would end the same. */
function isBlockedNow({blockedUntil}: Hold): boolean {
  if (blockedUntil === undefined) return false;
  return blockedUntil === null || blockedUntil * 1000 > Date.now();
}

/** Why the groups cannot be shared, null when they can. */
function ruleBroken(groups: Groups): string | null {
  const checked = checkGroups(groups);
  if (checked.ok) return null;
  const [what, name] = checked.detail.split(': ');
  switch (what) {
    case 'too_many_groups':
      return `a post can have ${LIMITS.groups} groups at most`;
    case 'too_large':
      return 'the groups of this post are too long';
    case 'name':
      return `a group's name can have ${LIMITS.name} characters at most: ${name}`;
    default:
      return `this cannot be a tag: ${name}`;
  }
}

/** Why the server did not take groups. */
function refusalOf({status, body}: Answer): string {
  switch (status) {
    case 403:
      return blockMessage(body);
    case 422:
      return 'together with what others added, the groups are too many or too long';
    case 429:
      return 'you reached a limit of the server';
    default:
      return body['error'] === 'writes_frozen'
        ? 'the server takes no changes at the moment'
        : 'the server did not take them';
  }
}

export class PostGroups {
  /** The groups as they are shown. */
  groups: Groups = emptyGroups();
  private view: View | null = null;
  private old: OldGroups | null = null;
  private loading: Promise<boolean> | null = null;
  /** The last request that sends groups: each waits for the one before. */
  private sending: Promise<unknown> = Promise.resolve();
  /** Changes on their way to the server, from before the browser has them. */
  private onTheirWay = 0;
  private readonly listeners: Array<() => void> = [];
  private readonly viewerId = getViewerId();
  /** The newest version of the server this page has seen. */
  private knownVersion = 0;

  constructor(readonly postId: number) {}

  /** Calls the listener when the groups or their status changed. */
  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  /**
   * Reads what this browser has of the post, and then asks the server.
   * @returns Whether the groups could be read. The server is not waited for.
   */
  load(): Promise<boolean> {
    this.loading ??= this.readBoth();
    return this.loading;
  }

  private async readBoth(): Promise<boolean> {
    try {
      const [old, row] = await Promise.all([
        readOldGroups(this.postId),
        readRow(this.postId),
      ]);
      this.old = old;
      this.show(row);
    } catch (error) {
      reportStoreError('read', error);
      // The next one who asks tries again.
      this.loading = null;
      return false;
    }
    void this.refresh();
    return true;
  }

  /** What to say of the groups, null when everyone has them. */
  get status(): Status | null {
    const {view, viewerId} = this;
    if (!view || this.onTheirWay > 0) return null;
    const share = viewerId === null ? null : 'Share';
    const again = viewerId === null ? null : 'Try again';
    if (view.isOld) {
      // Another user made imported ones: they are not this user's to share.
      const isOwn = this.old?.isImported === false;
      return {
        text: 'Only in this browser',
        button: isOwn ? share : null,
        isOld: isOwn,
      };
    }
    switch (view.hold?.why) {
      case 'waiting':
        return {text: 'Not shared yet', button: again, isOld: false};
      case 'private':
        return {text: 'Only in this browser', button: share, isOld: false};
      case 'refused':
        return {
          text: `Not shared: ${view.hold.message}`,
          button: isBlockedNow(view.hold) ? null : again,
          isOld: false,
          isWarning: true,
        };
      default:
        return null;
    }
  }

  private show(row: SharedRow): void {
    const before = this.view;
    this.knownVersion = row.server?.version ?? 0;
    this.view = viewOf(row, this.old);
    this.groups = this.view.groups;
    const isSame =
      before !== null &&
      sameGroups(before.groups, this.view.groups) &&
      before.isOld === this.view.isOld &&
      JSON.stringify(before.hold) === JSON.stringify(this.view.hold);
    if (!isSame) this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  /** Writes what the browser keeps of the post, and shows it. */
  private async update(change: (row: SharedRow) => SharedRow) {
    const row = await updateRow(this.postId, change);
    this.show(row);
    return row;
  }

  /** Takes in an answer of the server. */
  private async take(state: ServerState, known: number, sent?: Groups) {
    let isBack = false;
    const row = await this.update(before => {
      const after = takeAnswer(before, state, known, sent);
      isBack = before.isOldSent === true && !after.isOldSent;
      return after;
    });
    // The server has nothing of a post it took groups of: it lost what it
    // had, of the other posts too.
    if (isBack) await forgetOldSent();
    return row;
  }

  /**
   * Reads the groups when that did not work before.
   * @throws When it still does not: old groups that could not be read are
   *     not to be taken for none, which a change would replace.
   */
  private async needLoaded(): Promise<void> {
    if (!(await this.load())) throw new Error('The groups could not be read.');
  }

  /** Takes in what was written of the post without this object. */
  async reread(): Promise<void> {
    this.show(await readRow(this.postId));
    await this.refresh();
  }

  /** Asks the server for the groups, and sends the ones that wait. */
  private async refresh(): Promise<void> {
    const known = this.knownVersion;
    const state = await fetchState(this.postId);
    // No answer: what this browser has stays, and the next visit asks again.
    if (!state) return;
    try {
      const {hold} = await this.take(state, known);
      if (hold?.why === 'waiting' && hold.userId === this.viewerId) {
        await this.send({ask: false});
      }
    } catch (error) {
      reportStoreError('save', error);
    }
  }

  /**
   * Changes the post's groups.
   *
   * @param change Gets the groups as they are now and returns them as they
   *     are to be. It may be called more than once.
   * @throws When the browser cannot keep the groups.
   */
  async change(change: (groups: Groups) => Groups): Promise<Outcome> {
    await this.needLoaded();
    const hold: Hold = {why: 'waiting', userId: this.viewerId};
    const row = await readRow(this.postId);
    const changed = changeRow(row, this.old, change, hold);
    if (changed === row) return DONE;
    const message = ruleBroken(changed.mine ?? emptyGroups());
    if (message) return {kind: 'invalid', message};

    if (changed.mine) {
      const choice = await this.mayShare(true);
      if (choice === 'cancel') return {kind: 'cancelled'};
      if (choice === 'keep') hold.why = 'private';
    }
    const keep = () =>
      this.update(now => changeRow(now, this.old, change, hold));
    if (hold.why !== 'private') return this.keepAndSend(keep);
    await keep();
    return DONE;
  }

  /** Shares groups that only this browser has: the user pressed "Share". */
  async share(): Promise<Outcome> {
    if (this.viewerId === null) return DONE;
    const choice = storedToken(this.viewerId)
      ? 'yes'
      : await this.askUser(this.viewerId);
    if (choice === 'cancel') return {kind: 'cancelled'};
    if (choice === 'keep') return DONE;
    await this.needLoaded();
    const hold: Hold = {why: 'waiting', userId: this.viewerId};
    return this.keepAndSend(() =>
      this.update(row => {
        const {groups} = viewOf(row, this.old);
        return {...row, mine: groups, hold, isOldReplaced: true};
      }),
    );
  }

  /**
   * Runs what sends groups. Until it is over nothing is said of them: a line
   * that is there for a moment only would move the page.
   */
  private async onTheWay(run: () => Promise<Outcome>): Promise<Outcome> {
    this.onTheirWay++;
    try {
      return await run();
    } finally {
      this.onTheirWay--;
      this.notify();
    }
  }

  private keepAndSend(keep: () => Promise<unknown>): Promise<Outcome> {
    return this.onTheWay(async () => {
      await keep();
      return this.send({ask: true});
    });
  }

  /** Whether groups may be sent, after asking the user when that is needed. */
  private async mayShare(ask: boolean): Promise<'yes' | 'keep' | 'cancel'> {
    const {viewerId} = this;
    if (viewerId === null) return 'keep';
    if (storedToken(viewerId)) return 'yes';
    if (keepsPrivate(viewerId)) return 'keep';
    if (!ask) return 'yes';
    return this.askUser(viewerId);
  }

  private async askUser(viewerId: number): Promise<'yes' | 'keep' | 'cancel'> {
    const choice = await askToSignIn(viewerId);
    if (choice === 'cancel') return 'cancel';
    return choice === 'keep' ? 'keep' : 'yes';
  }

  /** Sends the groups that wait, after the request before is over. */
  private send(options: {ask: boolean}): Promise<Outcome> {
    const sent = this.sending.then(() =>
      this.onTheWay(() => this.sendNow(options)),
    );
    // A failure is for the caller of this send, not for the next one.
    this.sending = sent.catch(() => undefined);
    return sent;
  }

  private async sendNow({ask}: {ask: boolean}): Promise<Outcome> {
    const {viewerId, postId} = this;
    const {mine, server} = await readRow(postId);
    // Another tab sent them, or the user took the change back.
    if (!mine || viewerId === null) return DONE;
    const token = storedToken(viewerId);
    if (!token) {
      return {kind: 'not-shared', message: 'your account is not verified'};
    }

    const base = server?.version ?? 0;
    const answer = await sendGroups(postId, base, mine, token);
    const {status, state} = answer;
    if (state) {
      const taken = status === 200 ? mine : undefined;
      await this.take(state, base, taken);
      if (status === 200) return DONE;
    }
    if (status === 401) {
      dropToken(viewerId, token);
      const choice = await this.mayShare(ask);
      if (choice === 'yes' && storedToken(viewerId)) {
        return this.sendNow({ask: false});
      }
      if (choice === 'keep') await this.holdBack({why: 'private'});
      return {kind: 'not-shared', message: 'your account is not verified'};
    }
    const message = refusalOf(answer);
    if (status === 403) {
      const end = answer.body['expires_at'];
      const blockedUntil = Number.isInteger(end) ? (end as number) : null;
      await this.holdBack({why: 'refused', message, blockedUntil});
    } else if (status === 422) {
      await this.holdBack({why: 'refused', message});
    }
    return {kind: 'not-shared', message};
  }

  /**
   * Makes the groups of an earlier version the newest ones, for everyone.
   *
   * @param base The version the user saw: what others changed since stays.
   */
  async restore(
    base: number,
    {groups}: {groups: Groups},
    token: string,
  ): Promise<Outcome> {
    const known = this.knownVersion;
    const answer = await sendGroups(this.postId, base, groups, token);
    const {status, state} = answer;
    if (state) await this.take(state, known);
    if (status === 200) return DONE;
    if (status === 401) {
      dropToken(this.viewerId!, token);
      const message = 'your account has to be verified again';
      return {kind: 'not-shared', message};
    }
    return {kind: 'not-shared', message: refusalOf(answer)};
  }

  /** Notes why the groups are not sent by themselves any more. */
  private async holdBack(why: Omit<Hold, 'userId'>): Promise<void> {
    const hold: Hold = {...why, userId: this.viewerId};
    await this.update(row => (row.mine ? {...row, hold} : row));
  }
}
