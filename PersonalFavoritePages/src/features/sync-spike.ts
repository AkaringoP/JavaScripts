// Feature E, E.0 spike: what the userscript managers and GitHub allow
// before feature E is built. Development builds only (the list page's
// "Sync test (dev)"); a production build drops it with the branch that
// calls it. It goes when E.1 lands.
import {
  GM_deleteValue,
  GM_getValue,
  GM_info,
  GM_setValue,
  GM_xmlhttpRequest,
  unsafeWindow,
} from '$';
import type {User} from '../model/user';
import {countPages} from '../storage/pages';
import {describeError, makeElement} from '../ui/dom';
import {openModal} from '../ui/modal';

/** The PFP Sync OAuth app (E.0a): a public value, no client secret. */
const CLIENT_ID = 'Ov23li2cAXb9MJ4xGiwu';
const TOKEN_KEY = 'spike.token';
const GIST_KEY = 'spike.gistId';
const GIST_DESCRIPTION = 'PFP sync spike (a test, safe to delete)';
const GIST_FILE = 'spike.json';
const API = 'https://api.github.com';
/** Above the 1 MB the Gist API returns in full, to see `truncated`. */
const LARGE_SIZE = 1_200_000;

type Answer = {status: number; text: string; headers: string; ms: number};

/**
 * One request through the manager, without the browser's cookies for the
 * other site.
 */
function gm(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  headers: Record<string, string> = {},
  body?: string,
  nocache = false,
): Promise<Answer> {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method,
      url,
      headers,
      data: body,
      anonymous: true,
      nocache,
      timeout: 60_000,
      onload: response =>
        resolve({
          status: response.status,
          text: response.responseText ?? '',
          headers: response.responseHeaders ?? '',
          ms: Math.round(performance.now() - start),
        }),
      onerror: () => reject(new Error('network error')),
      ontimeout: () => reject(new Error('timed out')),
    });
  });
}

function headerOf(answer: Answer, name: string): string {
  const wanted = name.toLowerCase();
  for (const line of answer.headers.split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at > 0 && line.slice(0, at).trim().toLowerCase() === wanted) {
      return line.slice(at + 1).trim();
    }
  }
  return '(none)';
}

function parse(answer: Answer): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(answer.text);
    return value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function api(
  token: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  extra: Record<string, string> = {},
  nocache = false,
): Promise<Answer> {
  return gm(
    method,
    path.startsWith('https://') ? path : `${API}${path}`,
    {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
      ...extra,
    },
    body === undefined ? undefined : JSON.stringify(body),
    nocache,
  );
}

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

/**
 * Opens the spike's window: environment checks, GitHub's device flow, a
 * pasted token, and the Gist tests. Results go in one box to copy; the
 * token never does.
 */
export function openSyncSpike(user: User): void {
  const lines: string[] = [];
  const output = makeElement('textarea', {
    readonly: true,
    rows: 14,
    style: 'width: 100%; font-family: monospace; font-size: 11px;',
  });
  const log = (text: string) => {
    lines.push(text);
    output.value = lines.join('\n');
    output.scrollTop = output.scrollHeight;
  };
  const step = async (name: string, work: () => Promise<string>) => {
    try {
      log(`${name}: ${await work()}`);
    } catch (err) {
      log(`${name}: FAILED ${describeError(err)}`);
    }
  };
  let closed = false;
  // A pasted token stops a device flow that is still waiting.
  let stopConnect = false;
  const codeBox = makeElement('div', {hidden: true});
  const tokenInput = makeElement('input', {
    type: 'password',
    autocomplete: 'off',
    placeholder: 'or paste a token here',
    style: 'width: 100%;',
  });

  const runChecks = async () => {
    log(`== environment (${new Date().toISOString()})`);
    await step('manager', async () => {
      const info = GM_info as unknown as Record<string, unknown>;
      const window2 =
        typeof unsafeWindow !== 'undefined' && unsafeWindow !== window
          ? 'separate window'
          : 'page window';
      return [
        `${GM_info.scriptHandler} ${GM_info.version}`,
        `script ${GM_info.script.version}`,
        `sandbox ${window2}`,
        `injectInto=${String(info.injectInto)}`,
        `sandboxMode=${String(info.sandboxMode)}`,
      ].join(', ');
    });
    log(`browser: ${navigator.userAgent}`);
    await step('same-origin fetch, relative', async () => {
      const response = await fetch('/profile.json?only=id');
      const body = (await response.json()) as {id?: number};
      return `${response.status}, logged in: ${body.id === user.id}`;
    });
    await step('same-origin fetch, absolute', async () => {
      const response = await fetch(`${location.origin}/profile.json?only=id`);
      const body = (await response.json()) as {id?: number};
      return `${response.status}, logged in: ${body.id === user.id}`;
    });
    await step('indexedDB', async () => `${await countPages(user.id)} pages`);
    await step('history popstate', async () => {
      const seen = new Promise<boolean>(done => {
        const onPop = () => done(true);
        window.addEventListener('popstate', onPop, {once: true});
        setTimeout(() => {
          window.removeEventListener('popstate', onPop);
          done(false);
        }, 2000);
      });
      history.pushState(history.state, '');
      history.back();
      return (await seen) ? 'seen' : 'NOT seen';
    });
    await step('AES-GCM', async () => {
      const key = await crypto.subtle.generateKey(
        {name: 'AES-GCM', length: 256},
        true,
        ['encrypt', 'decrypt'],
      );
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt(
        {name: 'AES-GCM', iv},
        key,
        new TextEncoder().encode('hello'),
      );
      const opened = new TextDecoder().decode(
        await crypto.subtle.decrypt({name: 'AES-GCM', iv}, key, sealed),
      );
      const raw = await crypto.subtle.exportKey('raw', key);
      return `${opened === 'hello' ? 'ok' : 'WRONG'}, key ${raw.byteLength} bytes`;
    });
    await step('HMAC-SHA-256', async () => {
      const key = await crypto.subtle.generateKey(
        {name: 'HMAC', hash: 'SHA-256'},
        false,
        ['sign'],
      );
      const mac = await crypto.subtle.sign(
        'HMAC',
        key,
        new TextEncoder().encode(String(user.id)),
      );
      return `ok, ${mac.byteLength} bytes`;
    });
    await step('CompressionStream gzip', async () => {
      const text = JSON.stringify(
        Array.from({length: 2000}, (_, i) => ({id: i, url: `/posts?p=${i}`})),
      );
      const packed = await new Response(
        new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer();
      const back = await new Response(
        new Blob([packed])
          .stream()
          .pipeThrough(new DecompressionStream('gzip')),
      ).text();
      return `${back === text ? 'ok' : 'WRONG'}, ${text.length} → ${packed.byteLength}`;
    });
    await step('GM storage', async () => {
      const stamp = Date.now();
      await GM_setValue('spike.probe', stamp);
      const read = await GM_getValue('spike.probe', 0);
      await GM_deleteValue('spike.probe');
      const gone = await GM_getValue('spike.probe', 'gone');
      return `${read === stamp ? 'ok' : 'WRONG'}, delete ${gone === 'gone' ? 'ok' : 'WRONG'}; token saved before: ${Boolean(await GM_getValue(TOKEN_KEY, ''))}`;
    });
    await step('GM_xmlhttpRequest api.github.com', async () => {
      const answer = await gm('GET', `${API}/rate_limit`);
      return `${answer.status} in ${answer.ms} ms, X-RateLimit-Limit ${headerOf(answer, 'X-RateLimit-Limit')}`;
    });
  };

  const connect = async () => {
    log('== device flow');
    stopConnect = false;
    let code: Answer;
    try {
      code = await gm(
        'POST',
        'https://github.com/login/device/code',
        {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        `client_id=${CLIENT_ID}&scope=gist`,
      );
    } catch (err) {
      log(`device code: FAILED ${describeError(err)}`);
      return;
    }
    const grant = parse(code);
    log(
      `device code: ${code.status}, fields ${Object.keys(grant).sort().join(',')}, interval ${String(grant.interval)}, expires_in ${String(grant.expires_in)}`,
    );
    if (typeof grant.device_code !== 'string') {
      log(`device code: answer ${code.text.slice(0, 200)}`);
      return;
    }
    const userCode = String(grant.user_code);
    const verify = String(grant.verification_uri);
    codeBox.hidden = false;
    codeBox.replaceChildren(
      makeElement('p', {text: 'Enter this code on GitHub:'}),
      makeElement('p', {
        text: userCode,
        style: 'font-size: 24px; font-family: monospace; letter-spacing: 2px;',
      }),
      makeElement('p', {}, [
        makeElement('button', {
          type: 'button',
          text: 'Copy code',
          onclick: () => void navigator.clipboard.writeText(userCode),
        }),
        ' ',
        makeElement('a', {
          href: verify.startsWith('https://github.com/') ? verify : '#',
          target: '_blank',
          rel: 'noopener noreferrer',
          text: 'Open github.com/login/device',
        }),
      ]),
    );
    let interval = Number(grant.interval) || 5;
    const deadline = Date.now() + (Number(grant.expires_in) || 900) * 1000;
    const pending = new Map<string, number>();
    while (!closed && !stopConnect && Date.now() < deadline) {
      await sleep(interval * 1000);
      if (closed || stopConnect) break;
      let poll: Answer;
      try {
        poll = await gm(
          'POST',
          'https://github.com/login/oauth/access_token',
          {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          `client_id=${CLIENT_ID}&device_code=${encodeURIComponent(
            grant.device_code,
          )}&grant_type=urn:ietf:params:oauth:grant-type:device_code`,
        );
      } catch (err) {
        log(`poll: FAILED ${describeError(err)}`);
        continue;
      }
      const answer = parse(poll);
      if (typeof answer.access_token === 'string') {
        if (pending.size > 0) {
          log(`poll: ${[...pending].map(([k, n]) => `${k}×${n}`).join(' ')}`);
        }
        log(
          `token: ${poll.status}, fields ${Object.keys(answer).sort().join(',')}, token_type ${String(answer.token_type)}, scope ${String(answer.scope)}, refresh_token ${'refresh_token' in answer}, expires_in ${String(answer.expires_in)}, prefix ${answer.access_token.slice(0, 4)}`,
        );
        await GM_setValue(TOKEN_KEY, answer.access_token);
        codeBox.replaceChildren(
          makeElement('p', {text: 'Connected. Run the Gist tests next.'}),
        );
        return;
      }
      const error = String(answer.error);
      pending.set(error, (pending.get(error) ?? 0) + 1);
      if (error === 'slow_down') {
        interval = Number(answer.interval) || interval + 5;
      } else if (error !== 'authorization_pending') {
        log(`poll: ${[...pending].map(([k, n]) => `${k}×${n}`).join(' ')}`);
        log(`poll stopped: ${poll.status} ${error}`);
        codeBox.replaceChildren(makeElement('p', {text: `Stopped: ${error}`}));
        return;
      }
    }
    log(
      `poll ended: ${
        closed ? 'window closed' : stopConnect ? 'token pasted' : 'code expired'
      }`,
    );
  };

  const saveToken = async () => {
    const token = tokenInput.value.trim();
    tokenInput.value = '';
    if (!token) return;
    stopConnect = true;
    await GM_setValue(TOKEN_KEY, token);
    log(`pasted token saved, prefix ${token.slice(0, 4)}`);
  };

  const gistTests = async () => {
    const token = String(await GM_getValue(TOKEN_KEY, ''));
    if (!token) {
      log('gist tests: no token. Connect or paste one first.');
      return;
    }
    log('== gist tests');
    await step('GET /user', async () => {
      const answer = await api(token, 'GET', '/user');
      return [
        `${answer.status} in ${answer.ms} ms`,
        `scopes ${headerOf(answer, 'X-OAuth-Scopes')}`,
        `accepted-permissions ${headerOf(answer, 'X-Accepted-GitHub-Permissions')}`,
        `token-expiration ${headerOf(answer, 'GitHub-Authentication-Token-Expiration')}`,
        `rate ${headerOf(answer, 'X-RateLimit-Remaining')}/${headerOf(answer, 'X-RateLimit-Limit')}`,
      ].join(', ');
    });
    let id = String(await GM_getValue(GIST_KEY, ''));
    await step('POST /gists (secret)', async () => {
      const answer = await api(token, 'POST', '/gists', {
        description: GIST_DESCRIPTION,
        public: false,
        files: {[GIST_FILE]: {content: JSON.stringify({step: 'created'})}},
      });
      const gist = parse(answer);
      if (typeof gist.id === 'string') {
        id = gist.id;
        await GM_setValue(GIST_KEY, id);
      }
      return `${answer.status} in ${answer.ms} ms, public ${String(gist.public)}, etag ${headerOf(answer, 'ETag')}`;
    });
    if (!id) return;
    for (let n = 1; n <= 3; n++) {
      await step(`PATCH small #${n}`, async () => {
        const answer = await api(token, 'PATCH', `/gists/${id}`, {
          files: {[GIST_FILE]: {content: JSON.stringify({step: n})}},
        });
        return `${answer.status} in ${answer.ms} ms`;
      });
    }
    await step('PATCH If-Match', async () => {
      const said = (answer: Answer) =>
        `${answer.status} ${String(parse(answer).message ?? '').slice(0, 80)}`;
      const edit = (label: string, etag: string) =>
        api(
          token,
          'PATCH',
          `/gists/${id}`,
          {files: {[GIST_FILE]: {content: JSON.stringify({step: label})}}},
          {'If-Match': etag},
        );
      const current = headerOf(await api(token, 'GET', `/gists/${id}`), 'ETag');
      const strong = current.replace(/^W\//, '');
      const results = [
        `etag ${current.startsWith('W/') ? 'weak' : 'strong'}`,
        `wrong: ${said(await edit('wrong', '"0000"'))}`,
        `current: ${said(await edit('current', current))}`,
      ];
      if (strong !== current) {
        const again = headerOf(await api(token, 'GET', `/gists/${id}`), 'ETag');
        results.push(
          `current without W/: ${said(await edit('strong', again.replace(/^W\//, '')))}`,
        );
      }
      return `${results.join('; ')} (wrong refused + current 200 = conditional writes work)`;
    });
    await step('GET If-None-Match', async () => {
      const first = await api(token, 'GET', `/gists/${id}`);
      const again = await api(token, 'GET', `/gists/${id}`, undefined, {
        'If-None-Match': headerOf(first, 'ETag'),
      });
      return `${first.status} then ${again.status} (304 = cheap re-reads)`;
    });
    await step('read after write', async () => {
      const marker = `fresh-${Date.now()}`;
      const sees = (answer: Answer) => {
        const files = (parse(answer).files ?? {}) as Record<
          string,
          {content?: string}
        >;
        return files[GIST_FILE]?.content === marker ? 'new' : 'OLD';
      };
      const path = `/gists/${id}`;
      await api(token, 'GET', path);
      const wrote = await api(token, 'PATCH', path, {
        files: {[GIST_FILE]: {content: marker}},
      });
      const plain = await api(token, 'GET', path);
      const nocache = await api(token, 'GET', path, undefined, {}, true);
      const header = await api(token, 'GET', path, undefined, {
        'Cache-Control': 'no-cache',
      });
      return [
        `PATCH answer ${sees(wrote)}`,
        `GET ${sees(plain)} in ${plain.ms} ms`,
        `GET nocache ${sees(nocache)} in ${nocache.ms} ms`,
        `GET Cache-Control: no-cache ${sees(header)} in ${header.ms} ms`,
        `answer's Cache-Control ${headerOf(plain, 'Cache-Control')}`,
      ].join('; ');
    });
    await step('PATCH large', async () => {
      const chunk = Array.from({length: 64}, (_, i) =>
        String.fromCharCode(65 + ((i * 7) % 26)),
      ).join('');
      const content = chunk
        .repeat(Math.ceil(LARGE_SIZE / chunk.length))
        .slice(0, LARGE_SIZE);
      const answer = await api(token, 'PATCH', `/gists/${id}`, {
        files: {[GIST_FILE]: {content}},
      });
      return `${answer.status} in ${answer.ms} ms, ${content.length} chars`;
    });
    await step('GET large', async () => {
      const answer = await api(
        token,
        'GET',
        `/gists/${id}`,
        undefined,
        {},
        true,
      );
      const gist = parse(answer);
      const files = (gist.files ?? {}) as Record<
        string,
        {truncated?: boolean; size?: number; raw_url?: string; content?: string}
      >;
      const file = files[GIST_FILE] ?? {};
      const history = Array.isArray(gist.history) ? gist.history.length : '?';
      let raw = 'not read';
      if (file.raw_url) {
        const host = new URL(file.raw_url).host;
        const read = await gm('GET', file.raw_url);
        raw = `${host}: ${read.status} in ${read.ms} ms, ${read.text.length} chars`;
      }
      return `${answer.status} in ${answer.ms} ms, truncated ${String(file.truncated)}, size ${String(file.size)}, content ${file.content?.length ?? 0} chars, history ${history}, raw ${raw}`;
    });
    await step('GET /gists list', async () => {
      const answer = await api(token, 'GET', '/gists?per_page=100');
      const list = JSON.parse(answer.text) as {description?: string}[];
      const found = list.filter(g => g.description === GIST_DESCRIPTION);
      return `${answer.status}, ${list.length} gists, spike found ${found.length}, Link ${headerOf(answer, 'Link') === '(none)' ? 'none' : 'yes'}`;
    });
  };

  const deleteGist = async () => {
    const token = String(await GM_getValue(TOKEN_KEY, ''));
    const id = String(await GM_getValue(GIST_KEY, ''));
    if (!token || !id) {
      log('delete: no token or no test gist');
      return;
    }
    await step('DELETE test gist', async () => {
      const answer = await api(token, 'DELETE', `/gists/${id}`);
      if (answer.status === 204 || answer.status === 404) {
        await GM_deleteValue(GIST_KEY);
      }
      return String(answer.status);
    });
  };

  const forget = async () => {
    await GM_deleteValue(TOKEN_KEY);
    await GM_deleteValue(GIST_KEY);
    log('token and test gist id forgotten on this device');
  };

  // One action at a time; a click meanwhile says what it waits for.
  let busy = '';
  const action = (text: string, work: () => Promise<void>) =>
    makeElement('button', {
      type: 'button',
      text,
      onclick: async () => {
        if (busy) {
          log(
            `(${text}: not run, "${busy}" is still running. ` +
              'Save token stops the wait for GitHub.)',
          );
          return;
        }
        busy = text;
        try {
          await work();
        } finally {
          busy = '';
        }
      },
    });
  const link = (text: string, href: string) =>
    makeElement('a', {href, target: '_blank', rel: 'noopener', text});
  const name = encodeURIComponent('PFP Sync test');
  const about = encodeURIComponent('Personal Favorite Pages sync test');

  openModal({
    heading: 'Sync test (dev)',
    body: [
      makeElement('p', {
        text:
          'Run each step in order and copy the results. The token stays ' +
          'on this device and is never in the results.',
      }),
      makeElement(
        'div',
        {style: 'display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0;'},
        [
          action('1. Check this browser', runChecks),
          action('2. Connect GitHub', connect),
          action('3. Gist tests', gistTests),
          action('Delete test gist', deleteGist),
          action('Forget token', forget),
        ],
      ),
      codeBox,
      makeElement('p', {}, [
        'Token pages: ',
        link(
          'classic',
          `https://github.com/settings/tokens/new?scopes=gist&description=${name}`,
        ),
        ' · ',
        link(
          'fine-grained',
          `https://github.com/settings/personal-access-tokens/new?name=${name}&description=${about}&gists=write`,
        ),
      ]),
      makeElement('div', {style: 'display: flex; gap: 6px;'}, [
        tokenInput,
        makeElement('button', {
          type: 'button',
          text: 'Save token',
          onclick: () => void saveToken(),
        }),
      ]),
      output,
    ],
    buttons: [
      makeElement('button', {
        type: 'button',
        text: 'Copy results',
        onclick: () => void navigator.clipboard.writeText(output.value),
      }),
    ],
    closeText: 'Close',
    onClose: () => {
      closed = true;
    },
  });
}
