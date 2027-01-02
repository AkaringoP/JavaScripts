/**
 * @fileoverview Links to users by their names. The server knows ids only.
 */

/** What Danbooru says of a user. */
interface User {
  id: number;
  name: string;
  level_string?: unknown;
}

/** Users Danbooru told of on this page. */
const known = new Map<number, User>();
/** Links that wait for a name. */
let unnamed = new Map<number, HTMLAnchorElement[]>();

/** Shows a user as Danbooru does: the name in the color of the level. */
function showUser(link: HTMLAnchorElement, user: User): void {
  link.textContent = user.name;
  const level = user.level_string;
  // Danbooru's own classes. One it has no color for leaves that of a link.
  if (typeof level === 'string' && /^[a-z]+$/i.test(level)) {
    link.classList.add(`user-${level.toLowerCase()}`);
  }
}

async function nameLinks(): Promise<void> {
  const asked = unnamed;
  unnamed = new Map();
  const query = new URLSearchParams({
    'search[id]': [...asked.keys()].join(','),
    only: 'id,name,level_string',
    limit: String(asked.size),
  });
  try {
    const res = await fetch(`/users.json?${query}`);
    const users: unknown = res.ok ? await res.json() : null;
    if (!Array.isArray(users)) return;
    for (const user of users as User[]) {
      if (typeof user?.name !== 'string') continue;
      known.set(user.id, user);
      for (const link of asked.get(user.id) ?? []) showUser(link, user);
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
  link.textContent = `user #${userId}`;
  const user = known.get(userId);
  if (user) {
    showUser(link, user);
  } else {
    if (unnamed.size === 0) setTimeout(nameLinks, 0);
    unnamed.set(userId, [...(unnamed.get(userId) ?? []), link]);
  }
  return link;
}
