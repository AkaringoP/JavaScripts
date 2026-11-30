import {GM_xmlhttpRequest} from '$';

import type {XhrFunction} from './gm-fetch';

/**
 * The userscript manager's request function, in the shape gmFetch takes.
 * Kept apart from gm-fetch.ts because "$" exists only in the build: the unit
 * tests import gm-fetch.ts with a stand-in instead.
 */
export const managerXhr: XhrFunction = details => GM_xmlhttpRequest(details);
