// The user's Gists as sync's store (feature E, E.2): GitHub's Gist API as
// the E.0 spike found it on the site (TASK.md, E.0 conclusions).
// - Writes cannot be conditional: PATCH answers If-Match with 400 even for
//   the Gist's own ETag. Callers read just before they write and merge.
// - A file's content in an answer stops at 900 KiB (`truncated`); the
//   whole file is read from its raw_url, which needs no token.
// - A read with If-None-Match answers 304 when nothing changed.
// - A Gist says whose it is, whether it is secret and whether it is a
//   fork (GitHub's REST description, `base-gist` and `gist-simple`): the
//   key and the data are taken only from the user's own secret Gists
//   that are no fork (final review R10).
import {GIST_LIST_PAGES, GIST_RAW_ORIGIN} from '../../config';
import {GitHubError, callApi, jsonOf, request} from './github';

/** A Gist as sync reads it. */
export type Gist = {
  id: string;
  description: string;
  /** ms since the epoch. */
  createdAt: number;
  updatedAt: number;
  /** Each file's whole text (readGist's `whole` may leave large ones out). */
  files: Map<string, string>;
  /** For If-None-Match; '' when GitHub gave none. */
  etag: string;
  /** The GitHub account it belongs to (its id); 0 when none was named. */
  ownerId: number;
  /** Listed nowhere: only its link opens it. */
  secret: boolean;
  /**
   * A copy of another account's Gist: `fork_of` says so, or its history
   * names another account (a fork whose original was deleted).
   */
  fork: boolean;
};

/**
 * A Gist in the list: its files' names, not their text. The list does
 * not say whether a Gist is a fork; a read of the Gist does.
 */
export type GistSummary = {
  id: string;
  description: string;
  createdAt: number;
  fileNames: string[];
  ownerId: number;
  secret: boolean;
};

/**
 * @param gist A Gist read, or one in the list.
 * @param ownerId The GitHub account of the token.
 * @return Whether it is that account's own secret Gist and, when it was
 *     read whole, no fork. Anything else may hold what someone else
 *     wrote (a public Gist the user forked), and is never taken for the
 *     key or the data, nor deleted (R10).
 */
export function isOwnSecret(
  gist: Pick<Gist, 'ownerId' | 'secret'> & {fork?: boolean},
  ownerId: number,
): boolean {
  return ownerId > 0 && gist.ownerId === ownerId && gist.secret && !gist.fork;
}

type RawFile = {
  content?: unknown;
  truncated?: unknown;
  raw_url?: unknown;
};

type RawGist = {
  id?: unknown;
  description?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  files?: unknown;
  public?: unknown;
  owner?: unknown;
  fork_of?: unknown;
  history?: unknown;
};

/** @return A GitHub account's id out of a `simple-user`; 0 for none. */
function accountId(user: unknown): number {
  const id = (user as {id?: unknown} | null | undefined)?.id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : 0;
}

const timeOf = (value: unknown) =>
  typeof value === 'string' ? Date.parse(value) || 0 : 0;

/** @return The Gist's fields sync reads; 'invalid' when it has no id. */
function gistFields(body: unknown): {
  id: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  files: Record<string, RawFile>;
  ownerId: number;
  secret: boolean;
  fork: boolean;
} {
  const raw = (body ?? {}) as RawGist;
  if (typeof raw.id !== 'string' || !raw.id) {
    throw new GitHubError('invalid', 200, 'no Gist id');
  }
  const ownerId = accountId(raw.owner);
  const history: unknown[] = Array.isArray(raw.history) ? raw.history : [];
  return {
    ownerId,
    // Only `false` is secret: a field left out proves nothing.
    secret: raw.public === false,
    fork:
      Boolean(raw.fork_of) ||
      history.some(version => {
        const author = accountId((version as {user?: unknown} | null)?.user);
        return author !== 0 && author !== ownerId;
      }),
    id: raw.id,
    description: typeof raw.description === 'string' ? raw.description : '',
    createdAt: timeOf(raw.created_at),
    updatedAt: timeOf(raw.updated_at),
    files:
      raw.files && typeof raw.files === 'object'
        ? (raw.files as Record<string, RawFile>)
        : {},
  };
}

/**
 * A truncated file's whole text, from its raw_url. Only an https address
 * on GitHub's raw host is read, and without the token. The Gist's own
 * answer has just said the file is there, so no answer of the raw host
 * means the Gist is gone (final review R7: a 429 or a passing 404 there
 * was read as "deleted", and a new data Gist made beside the old one):
 * it is that host's trouble, to try again later.
 */
async function readRaw(rawUrl: unknown): Promise<string> {
  const url = typeof rawUrl === 'string' ? rawUrl : '';
  if (!url.startsWith(`${GIST_RAW_ORIGIN}/`)) {
    throw new GitHubError('invalid', 200, 'unexpected raw_url');
  }
  const answer = await request('GET', url);
  if (answer.status === 200) return answer.text;
  if (answer.status === 429) {
    const wait = Number(answer.headers.get('retry-after'));
    throw new GitHubError('rate', 429, 'raw file', {
      retryAt: Date.now() + (wait > 0 ? wait : 60) * 1000,
    });
  }
  throw new GitHubError('server', answer.status, 'raw file');
}

/**
 * @param token
 * @param description Shown in the user's Gist list.
 * @param files Name to text; a Gist needs at least one.
 * @return The new secret Gist's id and when it was made.
 */
export async function createGist(
  token: string,
  description: string,
  files: Record<string, string>,
): Promise<{id: string; createdAt: number}> {
  const answer = await callApi(token, 'POST', '/gists', {
    description,
    public: false,
    files: Object.fromEntries(
      Object.entries(files).map(([name, content]) => [name, {content}]),
    ),
  });
  const {id, createdAt} = gistFields(jsonOf(answer));
  return {id, createdAt};
}

/**
 * Reads a Gist with its files whole.
 * @param token
 * @param id
 * @param etag The ETag of the copy in hand: an unchanged Gist answers
 *     null without its files.
 * @param whole The files to fetch whole when the answer cut them short
 *     (over 900 KiB); every such file when left out. One cut short and
 *     not named is left out of `files`: an account's sync never downloads
 *     another account's file, nor fails with it.
 * @return The Gist, or null when it has not changed since `etag`. Throws
 *     GitHubError 'missing' when it is not there.
 */
export async function readGist(
  token: string,
  id: string,
  etag = '',
  whole?: readonly string[],
): Promise<Gist | null> {
  const answer = await callApi(
    token,
    'GET',
    `/gists/${encodeURIComponent(id)}`,
    undefined,
    etag ? {'If-None-Match': etag} : {},
  );
  if (answer.status === 304) return null;
  const fields = gistFields(jsonOf(answer));
  const files = new Map<string, string>();
  for (const [name, file] of Object.entries(fields.files)) {
    if (file.truncated === true) {
      if (whole && !whole.includes(name)) continue;
      files.set(name, await readRaw(file.raw_url));
    } else {
      files.set(name, typeof file.content === 'string' ? file.content : '');
    }
  }
  return {
    id: fields.id,
    description: fields.description,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
    files,
    etag: answer.headers.get('etag') ?? '',
    ownerId: fields.ownerId,
    secret: fields.secret,
    fork: fields.fork,
  };
}

/**
 * Writes files of a Gist; the others stay. Not conditional (GitHub has
 * no If-Match for Gists): read just before, and merge.
 * @param token
 * @param id
 * @param files Name to new text; null removes the file.
 * @return When GitHub took the write.
 */
export async function writeGistFiles(
  token: string,
  id: string,
  files: Record<string, string | null>,
): Promise<{updatedAt: number}> {
  const answer = await callApi(
    token,
    'PATCH',
    `/gists/${encodeURIComponent(id)}`,
    {
      files: Object.fromEntries(
        Object.entries(files).map(([name, content]) => [
          name,
          content === null ? null : {content},
        ]),
      ),
    },
  );
  return {updatedAt: gistFields(jsonOf(answer)).updatedAt};
}

/**
 * @param token
 * @param id
 * @return Nothing; a Gist already gone counts as deleted.
 */
export async function deleteGist(token: string, id: string): Promise<void> {
  try {
    await callApi(token, 'DELETE', `/gists/${encodeURIComponent(id)}`);
  } catch (err) {
    if (!(err instanceof GitHubError && err.failure === 'missing')) throw err;
  }
}

/**
 * The user's Gists that hold a file of this name, oldest first: how a
 * device finds the key Gist another made, and the data Gist by its tag.
 * Reads the list 100 at a time, up to GIST_LIST_PAGES pages. The list
 * holds forks the user made too: callers take only `isOwnSecret` ones.
 * @param token
 * @param fileName
 */
export async function findGistsWithFile(
  token: string,
  fileName: string,
): Promise<GistSummary[]> {
  const found: GistSummary[] = [];
  for (let page = 1; page <= GIST_LIST_PAGES; page++) {
    const answer = await callApi(
      token,
      'GET',
      `/gists?per_page=100&page=${page}`,
    );
    const list = jsonOf(answer);
    if (!Array.isArray(list)) {
      throw new GitHubError('invalid', answer.status, 'not a list');
    }
    for (const item of list) {
      const fields = gistFields(item);
      const fileNames = Object.keys(fields.files);
      if (fileNames.includes(fileName)) {
        found.push({
          id: fields.id,
          description: fields.description,
          createdAt: fields.createdAt,
          fileNames,
          ownerId: fields.ownerId,
          secret: fields.secret,
        });
      }
    }
    const more = /<[^>]*>;\s*rel="next"/.test(answer.headers.get('link') ?? '');
    if (!more || list.length < 100) break;
  }
  // Two made in the same second: every device picks the same one.
  return found.sort(
    (a, b) =>
      a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * A store's file as read: its text (null when there is no such file) and
 * its version, or 'unchanged' when it is still the version asked about.
 */
export type StoredFile = {text: string | null; version: string} | 'unchanged';

/**
 * One file of one Gist, as sync's store: read and write, nothing else, so
 * another store (Cloudflare, later) can take its place.
 */
export type SyncStore = {
  /**
   * @param since A version this file's store gave ('' or any other
   *     version: read it whole).
   */
  read(since?: string): Promise<StoredFile>;
  /** Writes the file whole. */
  write(text: string): Promise<void>;
};

/**
 * @param token
 * @param gistId
 * @param fileName
 * @return The file as a SyncStore. Its version is the file's name and the
 *     Gist's ETag (GitHub's hash of the answer, which holds the Gist's
 *     id), so a read since a version sends that ETag, and an unchanged
 *     Gist costs no download, whatever page read it last (final review
 *     R39). The Gist's id stays out of it: the version is kept in the
 *     site's own storage.
 */
export function gistFileStore(
  token: string,
  gistId: string,
  fileName: string,
): SyncStore {
  const name = `${fileName} `;
  return {
    async read(since = '') {
      const etag = since.startsWith(name) ? since.slice(name.length) : '';
      const gist = await readGist(token, gistId, etag, [fileName]);
      if (!gist) return 'unchanged';
      return {
        text: gist.files.get(fileName) ?? null,
        version: gist.etag ? name + gist.etag : '',
      };
    },
    async write(text) {
      await writeGistFiles(token, gistId, {[fileName]: text});
    },
  };
}
