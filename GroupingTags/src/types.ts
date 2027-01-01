/**
 * Represents the structure of tag grouping data stored in IndexedDB.
 */
export interface PostTagData {
  /** Primary Key: The ID of the post. */
  postId: number;
  /** Unix timestamp of the last update. */
  updatedAt: number;
  /**
   * True on a row that versions up to 1.0.1 imported from another user's
   * Gist and that was not changed since.
   */
  isImported?: boolean;
  /**
   * Map of Group Name to list of Tags.
   * key: Group Name (e.g., "Clothes")
   * value: Array of tags (e.g., ["shirt", "pants"])
   */
  groups: {
    [groupName: string]: string[];
  };
}
