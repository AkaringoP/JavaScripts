/**
 * @fileoverview Which of the groups from before there was a server go to it
 * when the user shares them all, in which requests, and what is kept of the
 * answers. No page and no requests here: `old-groups.ts` does both.
 */
import type {Groups} from '../parser';
import {LIMITS, checkGroups} from './rules';
import type {OldGroups, SharedRow} from './shared';

/** The old groups of a post, as they are sent. */
export interface Upload {
  postId: number;
  groups: Groups;
}

/** What the server did with the groups of a post (docs/server.md). */
export const OUTCOMES = ['applied', 'kept', 'same', 'done', 'invalid'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** What sharing all old groups comes to. */
export interface OldToShare {
  posts: Upload[];
  /** Posts left out, as another user made their groups. */
  imported: number;
  /** Posts left out, as the user chose to keep their groups to themselves. */
  isPrivate: number;
  /** Posts left out, as the server would not take their groups. */
  broken: number;
}

/** Goes through the old groups, and what the browser knows of their posts. */
export function chooseUploads(
  old: ReadonlyMap<number, OldGroups>,
  rows: ReadonlyMap<number, SharedRow>,
): OldToShare {
  const found: OldToShare = {
    posts: [],
    imported: 0,
    isPrivate: 0,
    broken: 0,
  };
  for (const row of rows.values()) {
    if (row.hold?.why === 'private') found.isPrivate++;
  }
  for (const [postId, {groups, isImported}] of old) {
    const row = rows.get(postId);
    // Groups changed since there is a server took the place of the old ones.
    if (row?.isOldSent || row?.isOldReplaced) continue;
    if (isImported) {
      found.imported++;
      continue;
    }
    const checked = checkGroups(groups);
    if (checked.ok) found.posts.push({postId, groups: checked.groups});
    else found.broken++;
  }
  return found;
}

/** The requests it takes, none over what the server reads of one. */
export function packUploads(posts: readonly Upload[]): Upload[][] {
  const encoder = new TextEncoder();
  const batches: Upload[][] = [];
  let bytes = Infinity;
  for (const post of posts) {
    const size =
      encoder.encode(JSON.stringify(post.groups)).byteLength +
      LIMITS.uploadOverhead;
    const last = batches.at(-1);
    if (
      !last ||
      last.length === LIMITS.uploadPosts ||
      bytes + size > LIMITS.uploadBytes
    ) {
      batches.push([post]);
      bytes = LIMITS.uploadOverhead + size;
    } else {
      last.push(post);
      bytes += size;
    }
  }
  return batches;
}

/** What the browser keeps of a post once the server had its old groups. */
export function afterUpload(
  row: SharedRow,
  groups: Groups,
  outcome: Exclude<Outcome, 'invalid'>,
): SharedRow {
  // The other answers do not say what the post has: the next visit asks.
  const isKnown = outcome === 'applied' && (row.server?.version ?? 0) === 0;
  return {
    ...row,
    server: isKnown ? {version: 1, groups} : row.server,
    isOldSent: true,
  };
}
