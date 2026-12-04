// The synced file's format and its encryption (feature E, E.3). An
// account's list is the export JSON (`exportData`, kind 'sync'), gzipped,
// then sealed with AES-GCM under a key only the user's own key Gist
// holds, so the data Gist alone shows nothing (and GitHub sees nothing).
// The file's name comes from the account id through an HMAC under the
// same key: Danbooru's user ids are public, so a plain hash would name
// the account.
import {IMPORT_MAX_CHARS} from '../../config';
import type {UserId} from '../../model/user';

/** The synced file's `format`, and the one `version` this script writes. */
export const SYNC_FORMAT = 'pfp-sync';
export const SYNC_VERSION = 1;

/** Why a synced file did not open. */
export type SyncFileProblem =
  /** Not a synced file (or one cut short). */
  | 'format'
  /** Written by a newer version of the script: update it. */
  | 'version'
  /** Sealed under another key: read the key Gist again. */
  | 'key'
  /** The key's number matches but the content does not open. */
  | 'corrupt';

/** A synced file or key file that cannot be used. Holds nothing secret. */
export class SyncFileError extends Error {
  constructor(readonly problem: SyncFileProblem) {
    super(`Synced file: ${problem}`);
    this.name = 'SyncFileError';
  }
}

/** The key every device of one GitHub connection shares. */
export type SyncSecret = {
  /** Names the key; a file sealed under another opens as 'key'. */
  keyId: string;
  /** 32 random bytes, base64. */
  secret: string;
};

const KEY_ID_PATTERN = /^[0-9a-f]{16}$/;
const SECRET_BYTES = 32;
const IV_BYTES = 12;
const encoder = new TextEncoder();
/** Bytes on an ordinary ArrayBuffer, as Web Crypto takes them. */
type Bytes = Uint8Array<ArrayBuffer>;

/** @return Base64 of the bytes, in slices (a spread of megabytes overflows). */
export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

/** @return The bytes; null when the text is not base64. */
export function fromBase64(text: string): Bytes | null {
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

/** @return The SHA-256 of the text, hex. */
export async function digest(text: string): Promise<string> {
  return toHex(
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))),
  );
}

/** @return That many random bytes, hex. */
export function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** @return A new key: 32 random bytes and a random 16-hex-digit number. */
export function newSecret(): SyncSecret {
  return {
    keyId: randomHex(8),
    secret: toBase64(crypto.getRandomValues(new Uint8Array(SECRET_BYTES))),
  };
}

/** @return Whether the value is a usable key (a key file's or a copy's). */
export function isSecret(value: {keyId?: unknown; secret?: unknown}): boolean {
  return (
    typeof value.keyId === 'string' &&
    KEY_ID_PATTERN.test(value.keyId) &&
    typeof value.secret === 'string' &&
    fromBase64(value.secret)?.length === SECRET_BYTES
  );
}

/**
 * @param key
 * @param purpose Each use gets its own key out of the secret (HKDF).
 * @param algorithm
 * @param usages
 */
async function derive(
  key: SyncSecret,
  purpose: string,
  algorithm: AesKeyGenParams | HmacKeyGenParams,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    fromBase64(key.secret)!,
    'HKDF',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(0),
      info: encoder.encode(`${SYNC_FORMAT}/${SYNC_VERSION} ${purpose}`),
    },
    base,
    algorithm,
    false,
    usages,
  );
}

/**
 * @param key
 * @param userId
 * @return The account's file in the data Gist: `pfp-` and 32 hex digits
 *     of an HMAC of the account id. The same on every device with the key.
 */
export async function dataFileName(
  key: SyncSecret,
  userId: UserId,
): Promise<string> {
  const hmac = await derive(key, 'file name', {name: 'HMAC', hash: 'SHA-256'}, [
    'sign',
  ]);
  const mac = await crypto.subtle.sign(
    'HMAC',
    hmac,
    encoder.encode(`account ${userId}`),
  );
  return `pfp-${toHex(new Uint8Array(mac).subarray(0, 16))}.json`;
}

/**
 * Runs bytes through a (de)compression stream, stopping above `limit`.
 * @return The output; SyncFileError 'corrupt' when it fails or is too big.
 */
async function pipe(
  bytes: Bytes,
  stream: CompressionStream | DecompressionStream,
  limit: number,
): Promise<Bytes> {
  const writer = stream.writable.getWriter();
  const writing = writer.write(bytes).then(() => writer.close());
  // A failed write is also the reader's failure, reported there.
  writing.catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new SyncFileError('corrupt');
      }
      chunks.push(value);
    }
    await writing;
  } catch (err) {
    if (err instanceof SyncFileError) throw err;
    throw new SyncFileError('corrupt');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** What the sealed content is bound to: a file moved to another account's
 * name, or a key number changed, does not open. */
const boundTo = (keyId: string, userId: UserId) =>
  encoder.encode(`${SYNC_FORMAT}/${SYNC_VERSION}/${keyId}/${userId}`);

/** The synced file as stored: JSON, so the `.json` name is true. */
type SealedFile = {
  format: typeof SYNC_FORMAT;
  version: number;
  keyId: string;
  /** base64 of the IV (12 bytes) and AES-GCM's output. */
  data: string;
};

/**
 * @param key
 * @param userId The account the list is.
 * @param text The export JSON.
 * @return The file's text: gzipped, sealed with a new IV every time.
 */
export async function seal(
  key: SyncSecret,
  userId: UserId,
  text: string,
): Promise<string> {
  const packed = await pipe(
    encoder.encode(text),
    new CompressionStream('gzip'),
    Infinity,
  );
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const aes = await derive(key, 'aes-gcm', {name: 'AES-GCM', length: 256}, [
    'encrypt',
    'decrypt',
  ]);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      {name: 'AES-GCM', iv, additionalData: boundTo(key.keyId, userId)},
      aes,
      packed,
    ),
  );
  const data = new Uint8Array(IV_BYTES + sealed.length);
  data.set(iv);
  data.set(sealed, IV_BYTES);
  const file: SealedFile = {
    format: SYNC_FORMAT,
    version: SYNC_VERSION,
    keyId: key.keyId,
    data: toBase64(data),
  };
  return JSON.stringify(file);
}

/**
 * @param text A synced file's text.
 * @return Its key number, read without opening it; SyncFileError 'format'
 *     or 'version' when it is not a file this script can open.
 */
export function sealedKeyId(text: string): string {
  return sealedFields(text).keyId;
}

function sealedFields(text: string): SealedFile {
  let file: Partial<Record<keyof SealedFile, unknown>>;
  try {
    file = JSON.parse(text) ?? {};
  } catch {
    throw new SyncFileError('format');
  }
  if (file.format !== SYNC_FORMAT || typeof file.version !== 'number') {
    throw new SyncFileError('format');
  }
  if (file.version !== SYNC_VERSION) {
    throw new SyncFileError(file.version > SYNC_VERSION ? 'version' : 'format');
  }
  if (typeof file.keyId !== 'string' || typeof file.data !== 'string') {
    throw new SyncFileError('format');
  }
  return file as SealedFile;
}

/**
 * @param key
 * @param userId The account whose file this is.
 * @param text The file's text.
 * @return The export JSON; SyncFileError when it does not open: 'key'
 *     when another key sealed it, 'corrupt' when this key's number does
 *     but the content fails (changed, cut, or another account's), or
 *     unpacks to more than an imported file may hold.
 */
export async function unseal(
  key: SyncSecret,
  userId: UserId,
  text: string,
): Promise<string> {
  const file = sealedFields(text);
  if (file.keyId !== key.keyId) throw new SyncFileError('key');
  const data = fromBase64(file.data);
  if (!data || data.length <= IV_BYTES) throw new SyncFileError('corrupt');
  const aes = await derive(key, 'aes-gcm', {name: 'AES-GCM', length: 256}, [
    'encrypt',
    'decrypt',
  ]);
  let packed: Bytes;
  try {
    packed = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: data.subarray(0, IV_BYTES),
          additionalData: boundTo(key.keyId, userId),
        },
        aes,
        data.subarray(IV_BYTES),
      ),
    );
  } catch {
    throw new SyncFileError('corrupt');
  }
  // UTF-8 takes at most 4 bytes a character; the import parser that reads
  // the text next holds it to IMPORT_MAX_CHARS.
  const bytes = await pipe(
    packed,
    new DecompressionStream('gzip'),
    IMPORT_MAX_CHARS * 4,
  );
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw new SyncFileError('corrupt');
  }
}
