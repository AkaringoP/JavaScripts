import {parseArtworkPage} from './pixiv-url';

/*
 * A measuring build: how long an upload takes from the tap to Danbooru's
 * form, stage by stage, to weigh sending the upload from pixiv instead
 * (the stage "page until sent" is what that would save). The tap is
 * recorded on pixiv; the rest is read on Danbooru's pages from the
 * browser's own timing of their loads and requests. Nothing is sent.
 */

/** How long after a stage the next may come and still be the same upload. */
export const TIMING_WINDOW_MS = 120_000;
/** Timings kept, the newest first. */
export const TIMINGS_KEPT = 20;
/** Timings listed in the panel. */
const TIMINGS_SHOWN = 10;

/** Danbooru's page that starts an upload (uploads/new), as it went. */
export interface PageTiming {
  /** When the page started loading: the tab was opened by then. */
  readonly navAt: number;
  /** When its HTML had come. */
  readonly htmlAt: number;
  /** When it sent the upload (POST /uploads.json); null until then. */
  readonly sentAt: number | null;
  /** When the last of its checks of the upload was answered. */
  readonly doneAt: number | null;
  /** Its checks of the upload (GET /uploads/<id>.json). */
  readonly polls: number;
  /** The upload checked; null before the first check. */
  readonly uploadId: string | null;
}

/** Danbooru's form for the post, or its list of a work's pages. */
export interface FormTiming {
  /** When the upload page went on to it. */
  readonly navAt: number;
  /** When its HTML was read (DOMContentLoaded). */
  readonly readyAt: number;
  /** When all of it had loaded, the picture too; null until then. */
  readonly loadAt: number | null;
  /** Whether it is the list of a work's pages, not one form. */
  readonly assets: boolean;
}

/** One upload, from the tap on. */
export interface Timing {
  /** The address Danbooru was given (the `url` of uploads/new). */
  readonly source: string;
  readonly tapAt: number;
  /** Whether the tab opened in front. */
  readonly inFront: boolean;
  readonly page: PageTiming | null;
  readonly form: FormTiming | null;
}

/** The time each stage took, in ms. */
export interface Stages {
  /** From the tap to the upload page starting to load. */
  readonly tab: number;
  /** From there until the page sent the upload: what pixiv could save. */
  readonly untilSent: number;
  /** From there until the page went to the form: Danbooru's own work. */
  readonly danbooru: number;
  /** The form page, until its HTML was read. */
  readonly form: number;
  /** The form page, until its picture had loaded too. */
  readonly picture: number | null;
  /** From the tap to the form read. */
  readonly total: number;
}

/** What the browser timed of a request, as far as it is read here. */
export interface ResourceEntry {
  readonly name: string;
  readonly startTime: number;
  readonly responseEnd: number;
}

/** Whether a value is a number. */
function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Whether a value is a number or null. */
function isNumberOrNull(value: unknown): value is number | null {
  return value === null || isNumber(value);
}

/** A stored upload page, if it is one. */
function readPage(value: unknown): PageTiming | null | undefined {
  if (value === null) {
    return null;
  }
  return typeof value === 'object' &&
    'navAt' in value &&
    isNumber(value.navAt) &&
    'htmlAt' in value &&
    isNumber(value.htmlAt) &&
    'sentAt' in value &&
    isNumberOrNull(value.sentAt) &&
    'doneAt' in value &&
    isNumberOrNull(value.doneAt) &&
    'polls' in value &&
    isNumber(value.polls) &&
    'uploadId' in value &&
    (value.uploadId === null || typeof value.uploadId === 'string')
    ? {
        navAt: value.navAt,
        htmlAt: value.htmlAt,
        sentAt: value.sentAt,
        doneAt: value.doneAt,
        polls: value.polls,
        uploadId: value.uploadId,
      }
    : undefined;
}

/** A stored form page, if it is one. */
function readForm(value: unknown): FormTiming | null | undefined {
  if (value === null) {
    return null;
  }
  return typeof value === 'object' &&
    'navAt' in value &&
    isNumber(value.navAt) &&
    'readyAt' in value &&
    isNumber(value.readyAt) &&
    'loadAt' in value &&
    isNumberOrNull(value.loadAt) &&
    'assets' in value &&
    typeof value.assets === 'boolean'
    ? {
        navAt: value.navAt,
        readyAt: value.readyAt,
        loadAt: value.loadAt,
        assets: value.assets,
      }
    : undefined;
}

/** A stored timing, if it is one. */
function readTiming(value: unknown): Timing | null {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('source' in value) ||
    typeof value.source !== 'string' ||
    !('tapAt' in value) ||
    !isNumber(value.tapAt) ||
    !('inFront' in value) ||
    typeof value.inFront !== 'boolean'
  ) {
    return null;
  }
  const page = 'page' in value ? readPage(value.page) : undefined;
  const form = 'form' in value ? readForm(value.form) : undefined;
  return page === undefined || form === undefined
    ? null
    : {
        source: value.source,
        tapAt: value.tapAt,
        inFront: value.inFront,
        page,
        form,
      };
}

/** The timings stored; anything else stored is passed over. */
export function readTimings(raw: unknown): Timing[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(typeof raw === 'string' ? raw : '[]');
  } catch {
    return [];
  }
  return Array.isArray(parsed)
    ? parsed.map(readTiming).filter(timing => timing !== null)
    : [];
}

/** A tap on an upload button, the newest first. */
export function tapped(
  list: readonly Timing[],
  source: string,
  inFront: boolean,
  now: number,
): Timing[] {
  return [{source, tapAt: now, inFront, page: null, form: null}, ...list].slice(
    0,
    TIMINGS_KEPT,
  );
}

/** Whether `later` comes within TIMING_WINDOW_MS of `earlier`. */
function follows(earlier: number, later: number): boolean {
  // The clocks of two tabs may differ by a hair.
  return later - earlier >= -1_000 && later - earlier <= TIMING_WINDOW_MS;
}

/** The list with one timing changed, when there is one to change. */
function changed(
  list: readonly Timing[],
  index: number,
  change: (timing: Timing) => Timing,
): Timing[] {
  return list.map((timing, i) => (i === index ? change(timing) : timing));
}

/**
 * The upload page of a tap: the newest tap of the same source, shortly
 * before, whose upload page is not another load.
 */
export function withPage(
  list: readonly Timing[],
  source: string,
  page: PageTiming,
): Timing[] {
  const index = list.findIndex(
    timing =>
      timing.source === source &&
      (timing.page === null || timing.page.navAt === page.navAt) &&
      follows(timing.tapAt, page.navAt),
  );
  return changed(list, index, timing => ({...timing, page}));
}

/**
 * The form page of an upload: the timing whose upload page checked that
 * upload, or the newest upload page that checked none, shortly before.
 */
export function withForm(
  list: readonly Timing[],
  uploadId: string,
  form: FormTiming,
): Timing[] {
  const open = (timing: Timing, id: string | null): boolean =>
    timing.page !== null &&
    timing.page.uploadId === id &&
    (timing.form === null || timing.form.navAt === form.navAt) &&
    follows(timing.page.navAt, form.navAt);
  const exact = list.findIndex(timing => open(timing, uploadId));
  const index = exact >= 0 ? exact : list.findIndex(t => open(t, null));
  return changed(list, index, timing => ({...timing, form}));
}

/** The path of an address, or null when it is none. */
function pathOf(name: string): string | null {
  try {
    return new URL(name).pathname;
  } catch {
    return null;
  }
}

/** A check of an upload: GET /uploads/<id>.json. */
const POLL = /^\/uploads\/(\d+)\.json$/;

/**
 * Reads the upload page from the browser's timing of its load and of its
 * requests. Times are from the page's start (`origin`, absolute).
 */
export function pageTiming(
  origin: number,
  navigation: {readonly responseEnd: number},
  entries: readonly ResourceEntry[],
): PageTiming {
  const sent = entries.find(entry => pathOf(entry.name) === '/uploads.json');
  const polls = entries.flatMap(entry => {
    const id = POLL.exec(pathOf(entry.name) ?? '')?.[1];
    return id === undefined ? [] : [{entry, id}];
  });
  const last = polls.at(-1);
  return {
    navAt: origin,
    htmlAt: origin + navigation.responseEnd,
    sentAt: sent === undefined ? null : origin + sent.startTime,
    doneAt:
      last === undefined || last.entry.responseEnd <= 0
        ? null
        : origin + last.entry.responseEnd,
    polls: polls.length,
    uploadId: last?.id ?? null,
  };
}

/** The stages of a tap that came to its form; null before. */
export function breakdown(timing: Timing): Stages | null {
  const {page, form} = timing;
  if (page?.sentAt === null || page === null || form === null) {
    return null;
  }
  return {
    tab: page.navAt - timing.tapAt,
    untilSent: page.sentAt - page.navAt,
    danbooru: form.navAt - page.sentAt,
    form: form.readyAt - form.navAt,
    picture: form.loadAt === null ? null : form.loadAt - form.navAt,
    total: form.readyAt - timing.tapAt,
  };
}

/** Milliseconds as seconds, to a tenth. */
function seconds(ms: number): string {
  return (ms / 1_000).toFixed(1);
}

/** The clock time of a moment. */
function clock(at: number): string {
  const date = new Date(at);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(part => String(part).padStart(2, '0'))
    .join(':');
}

/** The panel's lines: what pixiv would save on average, then each tap. */
export function describeTimings(list: readonly Timing[]): string[] {
  const shown = list.slice(0, TIMINGS_SHOWN);
  const saved = shown
    .map(breakdown)
    .filter(stages => stages !== null)
    .map(stages => stages.untilSent);
  const mean = saved.reduce((sum, ms) => sum + ms, 0) / saved.length;
  const uploads = `${String(saved.length)} upload${saved.length === 1 ? '' : 's'}`;
  const range =
    saved.length > 1
      ? `, ${seconds(Math.min(...saved))} to ${seconds(Math.max(...saved))} s`
      : '';
  const summary =
    saved.length === 0
      ? 'No upload measured yet'
      : `Sent from pixiv: about ${seconds(mean)} s less (${uploads}${range})`;
  return [
    summary,
    ...shown.map(timing => {
      const kind =
        parseArtworkPage(timing.source) === null ? 'picture' : 'work';
      const head = `${clock(timing.tapAt)} ${kind}${timing.inFront ? '' : ', behind'}`;
      const stages = breakdown(timing);
      if (stages === null) {
        return `${head}: no form page (yet)`;
      }
      const picture =
        stages.picture === null ? '' : ` (picture ${seconds(stages.picture)})`;
      return (
        `${head}: tab ${seconds(stages.tab)}` +
        ` · page until sent ${seconds(stages.untilSent)}` +
        ` · Danbooru ${seconds(stages.danbooru)}` +
        ` · form ${seconds(stages.form)}${picture}` +
        ` · total ${seconds(stages.total)} s`
      );
    }),
  ];
}
