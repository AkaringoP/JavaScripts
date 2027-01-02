/**
 * @fileoverview Answers, and the reading of a request's body.
 */

export type Json = Record<string, unknown>;

export function fail(
  status: number,
  error: string,
  extra: object = {},
): Response {
  return Response.json({error, ...extra}, {status});
}

/**
 * The body's bytes, or null once they pass the limit: reading stops there,
 * so a body sent without a length cannot make the Worker read all of it.
 */
async function readLimited(
  stream: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array | null> {
  if (stream === null) return new Uint8Array();
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

/**
 * A POST's body as an object ({} when it is not one), or the refusal. JSON
 * only: a web page cannot send that to another site without a preflight,
 * which fails, since the API sends no CORS headers.
 */
export async function readBody(
  request: Request,
  limit: number,
): Promise<Json | Response> {
  const type = request.headers.get('Content-Type') ?? '';
  if (type.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return fail(415, 'unsupported_media_type');
  }
  const isTooLong = Number(request.headers.get('Content-Length')) > limit;
  const bytes = isTooLong ? null : await readLimited(request.body, limit);
  if (bytes === null) return fail(413, 'too_large');
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === 'object' && value !== null ? (value as Json) : {};
  } catch {
    // Not JSON: the route misses its fields and answers `invalid_request`.
    return {};
  }
}

/** Ids have at most ten digits, as in the routes. */
export function idOf(value: unknown): number | null {
  const isId =
    Number.isSafeInteger(value) &&
    (value as number) > 0 &&
    (value as number) < 1e10;
  return isId ? (value as number) : null;
}
