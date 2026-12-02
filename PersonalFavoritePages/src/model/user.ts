// The logged-in Danbooru account, read from the page (phase 2, T2.4).

declare const brand: unique symbol;

/** A Danbooru account id: only getCurrentUser makes one. */
export type UserId = number & {readonly [brand]: true};

/** The logged-in account. */
export type User = {id: UserId; name: string};

/**
 * Reads the logged-in account from Danbooru's body attributes. Logged-out
 * pages carry the string "null" (Resolved 1, 15).
 */
export function getCurrentUser(): User | null {
  const data = document.body ? document.body.dataset : null;
  const id = Number(data && data.currentUserId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return {id: id as UserId, name: data!.currentUserName || ''};
}
