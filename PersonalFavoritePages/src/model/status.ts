// How a saved page's state shows (feature B, B.6): its chips, whether it
// is dimmed or struck through, and whether the Stale filter keeps it. The
// same for the list page's rows and the panel's options.
import type {PageState} from './page-state';

/** A chip's look: the state of what is gone, or a status label. */
export type ChipTone =
  'gone' | 'pending' | 'approved' | 'rejected' | 'failed' | 'tag' | 'alias';

export interface StatusChip {
  text: string;
  tone: ChipTone;
  /** What it means, for the tooltip. */
  title: string;
}

export interface PageStatus {
  chips: StatusChip[];
  /** Gone, hidden or finished: drawn faint. */
  dim: boolean;
  /** A wiki page of a tag no longer in use: its title struck through. */
  strike: boolean;
  /** Kept by the Stale filter: dimmed, struck through or asking about an alias. */
  stale: boolean;
  /** The tag a wiki page's tag was aliased to, while no answer is given. */
  alias: string | null;
}

const BUR_LABELS = {
  pending: {text: 'PENDING', tone: 'pending', title: 'Its BUR is pending'},
  approved: {text: 'APPROVED', tone: 'approved', title: 'Its BUR was approved'},
  processing: {
    text: 'APPROVED',
    tone: 'approved',
    title: 'Its BUR was approved and is being applied',
  },
  rejected: {
    text: 'REJECTED',
    tone: 'rejected',
    title: 'Its BUR was rejected or expired',
  },
  failed: {text: 'FAILED', tone: 'failed', title: 'Its BUR failed to apply'},
} as const satisfies Record<string, StatusChip>;

/**
 * Deleted, banned, locked and unavailable pages, and finished BURs, are
 * dimmed; a pending or failed BUR is not, as it may still change.
 * Deprecated and empty tags strike the wiki's title through instead: the
 * page is still worth reading. An alias waiting for an answer takes the
 * place of EMPTY (the old tag is empty because of it), and once kept it
 * shows nothing.
 * @param state The page's stored state, if any.
 */
export function describeStatus(state: PageState | undefined): PageStatus {
  const check = state?.check;
  const alias = state?.alias;
  const chips: StatusChip[] = [];
  const gone = (text: string, title: string) =>
    chips.push({text, tone: 'gone', title});
  if (check?.deleted) {
    gone(
      'Deleted',
      check.aliasedTo
        ? `Merged into ${check.aliasedTo} when its tag was aliased`
        : 'Deleted on Danbooru',
    );
  }
  if (check?.banned) gone('Banned', 'Banned on Danbooru');
  if (check?.locked) gone('Locked', 'Locked: no new posts');
  if (check?.missing) {
    gone(
      'Unavailable',
      'Danbooru did not list it: gone for good, or hidden from this account',
    );
  }
  const bur = check?.bur ? BUR_LABELS[check.bur] : null;
  if (bur) chips.push({...bur});
  if (check?.pendingBurs) {
    chips.push({
      text: `${check.pendingBurs} PENDING`,
      tone: 'pending',
      title:
        check.pendingBurs === 1
          ? 'A BUR in this topic is pending'
          : `${check.pendingBurs} BURs in this topic are pending`,
    });
  }
  const asking = alias && !alias.kept ? alias.to : null;
  if (asking) {
    chips.push({
      text: `ALIASED → ${asking}`,
      tone: 'alias',
      title: `This tag was aliased to ${asking}: replace, keep or remove`,
    });
  }
  if (check?.deprecated) {
    chips.push({
      text: 'DEPRECATED',
      tone: 'tag',
      title: "This tag is deprecated and can't be added to new posts",
    });
  }
  const empty = check?.empty === true && !alias;
  if (empty) {
    chips.push({text: 'EMPTY', tone: 'tag', title: 'No posts have this tag'});
  }
  const dim =
    chips.some(chip => chip.tone === 'gone') ||
    bur?.tone === 'approved' ||
    bur?.tone === 'rejected';
  const strike = check?.deprecated === true || empty;
  return {
    chips,
    dim,
    strike,
    stale: dim || strike || asking !== null,
    alias: asking,
  };
}
