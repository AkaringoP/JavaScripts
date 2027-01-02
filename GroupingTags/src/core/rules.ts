/**
 * @fileoverview The form groups must have to be shared. The server refuses
 * others, and the script asks the same rules before it sends any.
 */

import {GROUP_NAME, emptyGroups} from '../parser';
import type {Groups} from '../parser';

export const LIMITS = {
  groups: 50,
  name: 64,
  /** Danbooru's own (app/logical/tag_name_validator.rb). */
  tag: 170,
  bytes: 32 * 1024,
  /** Posts a request with old groups can have. */
  uploadPosts: 50,
  /** Its size: less than every post at its largest. */
  uploadBytes: 50 * 5 * 1024,
  /** Room for what JSON has around the groups of a post. */
  uploadOverhead: 64,
  uploadsPerDay: 5000,
  /** Versions an answer with the history has. */
  historyPage: 20,
} as const;

export type Checked =
  | {ok: true; groups: Groups; text: string}
  | {ok: false; detail: string};

function isTag(tag: unknown): tag is string {
  return (
    typeof tag === 'string' &&
    tag.length > 0 &&
    tag.length <= LIMITS.tag &&
    !/[\s\p{Cc}]/u.test(tag) &&
    tag === tag.toLowerCase()
  );
}

/** Groups as the server's database has them. */
export function groupsFrom(text: string | undefined): Groups {
  const groups = emptyGroups();
  // `Object.entries`, as a group may be called `__proto__`.
  for (const [name, tags] of Object.entries(
    JSON.parse(text ?? '{}') as Record<string, string[]>,
  )) {
    groups[name] = tags;
  }
  return groups;
}

/** The size and number of groups, which a merge can take over the limit. */
export function checkSize(groups: Groups): Checked {
  const count = Object.keys(groups).length;
  if (count > LIMITS.groups) return {ok: false, detail: 'too_many_groups'};
  const text = JSON.stringify(groups);
  return new TextEncoder().encode(text).byteLength > LIMITS.bytes
    ? {ok: false, detail: 'too_large'}
    : {ok: true, groups, text};
}

/** Groups as a request has them. A group without tags is left out. */
export function checkGroups(value: unknown): Checked {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {ok: false, detail: 'not_groups'};
  }
  const groups = emptyGroups();
  for (const [name, tags] of Object.entries(value)) {
    if (!GROUP_NAME.test(name) || name.length > LIMITS.name) {
      return {ok: false, detail: `name: ${name.slice(0, LIMITS.name)}`};
    }
    if (!Array.isArray(tags)) return {ok: false, detail: `tags: ${name}`};
    const wrong = tags.findIndex(tag => !isTag(tag));
    if (wrong !== -1) {
      const tag = String(tags[wrong]).slice(0, LIMITS.tag);
      return {ok: false, detail: `tag: ${tag}`};
    }
    if (tags.length > 0) groups[name] = [...new Set(tags as string[])];
  }
  return checkSize(groups);
}
