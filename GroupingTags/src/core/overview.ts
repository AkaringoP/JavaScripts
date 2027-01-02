/**
 * @fileoverview The numbers of the page at /grouping_tags, out of the server's
 * answers.
 */

/** A row of numbers, and of the texts named in `T`. */
type Row<N extends string, T extends string = never> = Record<N, number> &
  Record<T, string>;

/** What everyone sees. */
export type Totals = Row<'people' | 'posts' | 'changes' | 'saves' | 'uploads'>;

/** What admins see. */
export interface Overview {
  frozen: boolean;
  total: Totals;
  period: Row<'people' | 'newcomers' | 'posts' | 'changes'>;
  daily: Array<Row<'saves' | 'uploads' | 'reverts' | 'people', 'day'>>;
  topUsers: Array<Row<'user_id' | 'saves' | 'uploads'>>;
  topPosts: Array<Row<'post_id' | 'changes' | 'people'>>;
  latest: Array<Row<'post_id' | 'posts' | 'user_id' | 'created_at', 'cause'>>;
}

function isRow(value: unknown, numbers: string[], texts: string[]): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    numbers.every(name => Number.isSafeInteger(row[name])) &&
    texts.every(name => typeof row[name] === 'string')
  );
}

/** The totals, null when the answer does not have all of them. */
export function totalsFrom(value: unknown): Totals | null {
  const names = ['people', 'posts', 'changes', 'saves', 'uploads'];
  return isRow(value, names, []) ? (value as Totals) : null;
}

/** The numbers, null when the answer does not have all of them. */
export function overviewFrom(body: Record<string, unknown>): Overview | null {
  const row = (name: string, ...numbers: string[]) =>
    isRow(body[name], numbers, []);
  const rows = (name: string, numbers: string[], texts: string[] = []) => {
    const list = body[name];
    return Array.isArray(list) && list.every(x => isRow(x, numbers, texts));
  };
  const isGood =
    typeof body['frozen'] === 'boolean' &&
    totalsFrom(body['total']) !== null &&
    row('period', 'people', 'newcomers', 'posts', 'changes') &&
    rows('daily', ['saves', 'uploads', 'reverts', 'people'], ['day']) &&
    rows('top_users', ['user_id', 'saves', 'uploads']) &&
    rows('top_posts', ['post_id', 'changes', 'people']) &&
    rows('latest', ['post_id', 'posts', 'user_id', 'created_at'], ['cause']);
  if (!isGood) return null;
  const {top_users: topUsers, top_posts: topPosts, ...rest} = body;
  return {...rest, topUsers, topPosts} as unknown as Overview;
}
