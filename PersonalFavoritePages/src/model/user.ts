// The logged-in Danbooru account, read from the page (phase 2, T2.4).

declare const brand: unique symbol;

/** A Danbooru account id: only getCurrentUser makes one. */
export type UserId = number & {readonly [brand]: true};

/**
 * The logged-in account, and the settings that change which posts its
 * post searches show (feature C's checks, final review R27).
 */
export type User = {
  id: UserId;
  name: string;
  /** "Show deleted posts" in the account's settings. */
  showDeletedPosts?: boolean;
  /** Approvers and up see banned posts. */
  isApprover?: boolean;
};

/**
 * Reads the logged-in account from Danbooru's body attributes. Logged-out
 * pages carry the string "null" (Resolved 1, 15). The settings are
 * `data-current-user-show-deleted-posts` and `-is-approver`, "true" or
 * "false" (application_helper.rb's body_attributes, danbooru/danbooru
 * 03c4210).
 */
export function getCurrentUser(): User | null {
  const data = document.body ? document.body.dataset : null;
  const id = Number(data && data.currentUserId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return {
    id: id as UserId,
    name: data!.currentUserName || '',
    showDeletedPosts: data!.currentUserShowDeletedPosts === 'true',
    isApprover: data!.currentUserIsApprover === 'true',
  };
}
