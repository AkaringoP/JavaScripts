import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {FETCH_TIMEOUT_MS, gmFetch} from '../../src/lookup/gm-fetch';
import type {XhrDetails, XhrFunction} from '../../src/lookup/gm-fetch';

/** A stand-in for GM_xmlhttpRequest that keeps the last request. */
function fakeXhr(): {
  xhr: XhrFunction;
  last: () => XhrDetails;
  aborted: () => number;
} {
  const calls: XhrDetails[] = [];
  let aborts = 0;
  const xhr: XhrFunction = details => {
    calls.push(details);
    return {
      abort: (): void => {
        aborts += 1;
      },
    };
  };
  return {
    xhr,
    last: (): XhrDetails => {
      const details = calls.at(-1);
      if (details === undefined) {
        throw new Error('no request made');
      }
      return details;
    },
    aborted: () => aborts,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('gmFetch', () => {
  it('asks with GET and the timeout, and returns the response', async () => {
    const fake = fakeXhr();
    const result = gmFetch(fake.xhr, 'https://danbooru.donmai.us/posts.json');
    expect(fake.last()).toMatchObject({
      url: 'https://danbooru.donmai.us/posts.json',
      method: 'GET',
      timeout: FETCH_TIMEOUT_MS,
    });
    fake.last().onload({status: 200, responseText: '[]'});
    await expect(result).resolves.toEqual({
      kind: 'response',
      status: 200,
      text: '[]',
    });
  });

  it('turns an error, an abort and a timeout into results', async () => {
    const fake = fakeXhr();
    const errored = gmFetch(fake.xhr, 'https://a.test/');
    fake.last().onerror();
    const aborted = gmFetch(fake.xhr, 'https://a.test/');
    fake.last().onabort();
    const timedOut = gmFetch(fake.xhr, 'https://a.test/');
    fake.last().ontimeout();
    await expect(errored).resolves.toEqual({kind: 'network'});
    await expect(aborted).resolves.toEqual({kind: 'network'});
    await expect(timedOut).resolves.toEqual({kind: 'timeout'});
  });

  it('settles once, with the first answer', async () => {
    const fake = fakeXhr();
    const result = gmFetch(fake.xhr, 'https://a.test/');
    fake.last().onload({status: 200, responseText: '[1]'});
    fake.last().onerror();
    fake.last().onload({status: 500, responseText: ''});
    await expect(result).resolves.toEqual({
      kind: 'response',
      status: 200,
      text: '[1]',
    });
  });

  it('gives up and aborts when the manager never answers', async () => {
    const fake = fakeXhr();
    const result = gmFetch(fake.xhr, 'https://a.test/', 1000);
    await vi.advanceTimersByTimeAsync(1999);
    expect(fake.aborted()).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({kind: 'timeout'});
    expect(fake.aborted()).toBe(1);
  });

  it('turns a throwing manager into a network error', async () => {
    const throwing: XhrFunction = () => {
      throw new Error('GM_xmlhttpRequest is not defined');
    };
    await expect(gmFetch(throwing, 'https://a.test/')).resolves.toEqual({
      kind: 'network',
    });
  });
});
