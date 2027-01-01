/**
 * @fileoverview Links to users by their names. The server knows ids only.
 */

/** Names Danbooru gave on this page. */
const names = new Map<number, string>();
/** Links that wait for a name. */
let unnamed = new Map<number, HTMLAnchorElement[]>();

async function nameLinks(): Promise<void> {
  const asked = unnamed;
  unnamed = new Map();
  const query = new URLSearchParams({
    'search[id]': [...asked.keys()].join(','),
    only: 'id,name',
    limit: String(asked.size),
  });
  try {
    const res = await fetch(`/users.json?${query}`);
    const users: unknown = res.ok ? await res.json() : null;
    if (!Array.isArray(users)) return;
    for (const {id, name} of users as Array<{id: number; name: unknown}>) {
      if (typeof name !== 'string') continue;
      names.set(id, name);
      for (const link of asked.get(id) ?? []) link.textContent = name;
    }
  } catch (error) {
    // The links keep the ids, which are right as well.
    console.warn('GroupingTags: no user names', error);
  }
}

/**
 * A link to a user. It shows the id until Danbooru gives the name. Links made
 * in the same turn are asked for together.
 */
export function userLink(userId: number): HTMLAnchorElement {
  const link = document.createElement('a');
  link.href = `/users/${userId}`;
  link.textContent = names.get(userId) ?? `user #${userId}`;
  if (!names.has(userId)) {
    if (unnamed.size === 0) setTimeout(nameLinks, 0);
    unnamed.set(userId, [...(unnamed.get(userId) ?? []), link]);
  }
  return link;
}
