import {describe, expect, it} from 'vitest';

import {
  TIMINGS_KEPT,
  TIMING_WINDOW_MS,
  breakdown,
  describeTimings,
  pageTiming,
  readTimings,
  tapped,
  withForm,
  withPage,
} from '../../src/timing';
import type {FormTiming, PageTiming, Timing} from '../../src/timing';

const WORK = 'https://www.pixiv.net/artworks/123';
const PICTURE =
  'https://i.pximg.net/img-master/img/2024/05/06/07/08/09/123_p0_master1200.jpg';
const T0 = 1_800_000_000_000;

/** An upload page that sent the upload, and checked it twice. */
function page(navAt: number, uploadId = '9'): PageTiming {
  return {
    navAt,
    htmlAt: navAt + 300,
    sentAt: navAt + 900,
    doneAt: navAt + 4_000,
    polls: 2,
    uploadId,
  };
}

/** The form page, which the upload page went to. */
function form(navAt: number): FormTiming {
  return {navAt, readyAt: navAt + 700, loadAt: navAt + 1_500, assets: false};
}

/** A timing gone through every stage. */
function complete(tapAt: number): Timing {
  return {
    source: WORK,
    tapAt,
    inFront: true,
    page: page(tapAt + 400),
    form: form(tapAt + 5_000),
  };
}

describe('tapped', () => {
  it('keeps the newest first, up to TIMINGS_KEPT', () => {
    const many = [...Array(TIMINGS_KEPT).keys()].map(i =>
      complete(T0 - i * 60_000),
    );
    const list = tapped(many, PICTURE, false, T0 + 1_000);
    expect(list).toHaveLength(TIMINGS_KEPT);
    expect(list[0]).toEqual({
      source: PICTURE,
      tapAt: T0 + 1_000,
      inFront: false,
      page: null,
      form: null,
    });
    expect(list.at(-1)).toEqual(many.at(-2));
  });
});

describe('readTimings', () => {
  it('reads what was stored', () => {
    const list = [complete(T0), tapped([], PICTURE, true, T0)[0]];
    expect(readTimings(JSON.stringify(list))).toEqual(list);
  });

  it.each([
    {what: 'nothing', raw: undefined},
    {what: 'no JSON', raw: '{'},
    {what: 'no list', raw: '{"a":1}'},
  ])('reads $what as no timings', ({raw}) => {
    expect(readTimings(raw)).toEqual([]);
  });

  it('passes over an entry it cannot read', () => {
    const raw = JSON.stringify([{source: WORK}, complete(T0)]);
    expect(readTimings(raw)).toEqual([complete(T0)]);
  });
});

describe('pageTiming', () => {
  const origin = T0 + 400;

  it('reads the upload sent and the checks of it', () => {
    expect(
      pageTiming(origin, {responseEnd: 300}, [
        {
          name: 'https://danbooru.donmai.us/packs/app.js',
          startTime: 350,
          responseEnd: 500,
        },
        {
          name: 'https://danbooru.donmai.us/uploads.json',
          startTime: 900,
          responseEnd: 1_200,
        },
        {
          name: 'https://danbooru.donmai.us/uploads/9.json',
          startTime: 1_450,
          responseEnd: 1_600,
        },
        {
          name: 'https://danbooru.donmai.us/uploads/9.json',
          startTime: 3_850,
          responseEnd: 4_000,
        },
      ]),
    ).toEqual(page(origin));
  });

  it('tells an upload not sent yet', () => {
    expect(pageTiming(origin, {responseEnd: 300}, [])).toEqual({
      navAt: origin,
      htmlAt: origin + 300,
      sentAt: null,
      doneAt: null,
      polls: 0,
      uploadId: null,
    });
  });

  it('counts a check under way, with no end yet', () => {
    const timing = pageTiming(origin, {responseEnd: 300}, [
      {
        name: 'https://danbooru.donmai.us/uploads.json',
        startTime: 900,
        responseEnd: 1_200,
      },
      {
        name: 'https://danbooru.donmai.us/uploads/9.json',
        startTime: 1_450,
        responseEnd: 0,
      },
    ]);
    expect(timing).toMatchObject({polls: 1, doneAt: null, uploadId: '9'});
  });
});

describe('withPage', () => {
  it('fills in the newest tap of the same source, and updates it after', () => {
    const list = tapped(tapped([], WORK, true, T0), WORK, true, T0 + 10_000);
    const first = withPage(list, WORK, page(T0 + 10_400));
    expect(first[0]?.page).toEqual(page(T0 + 10_400));
    expect(first[1]?.page).toBeNull();
    const later = {...page(T0 + 10_400), polls: 5};
    expect(withPage(first, WORK, later)[0]?.page).toEqual(later);
  });

  it('leaves alone a tap of another source, or one too long before', () => {
    const list = tapped([], WORK, true, T0);
    expect(withPage(list, PICTURE, page(T0 + 400))).toEqual(list);
    expect(withPage(list, WORK, page(T0 + TIMING_WINDOW_MS + 1))).toEqual(list);
  });

  it('does not take a tap whose upload page was another load', () => {
    const list = withPage(tapped([], WORK, true, T0), WORK, page(T0 + 400));
    expect(withPage(list, WORK, page(T0 + 9_000))).toEqual(list);
  });
});

describe('withForm', () => {
  const sent = withPage(tapped([], WORK, true, T0), WORK, page(T0 + 400));

  it('fills in the upload the page checked, and updates it after', () => {
    const first = withForm(sent, '9', {...form(T0 + 5_000), loadAt: null});
    expect(first[0]?.form).toEqual({...form(T0 + 5_000), loadAt: null});
    expect(withForm(first, '9', form(T0 + 5_000))[0]).toEqual(complete(T0));
  });

  it('takes the last upload page when it checked nothing', () => {
    const unchecked = withPage(tapped([], WORK, true, T0), WORK, {
      ...page(T0 + 400),
      uploadId: null,
    });
    expect(withForm(unchecked, '9', form(T0 + 5_000))[0]?.form).toEqual(
      form(T0 + 5_000),
    );
  });

  it('leaves alone another upload, and a form page seen already', () => {
    expect(withForm(sent, '10', form(T0 + 5_000))).toEqual(sent);
    const done = withForm(sent, '9', form(T0 + 5_000));
    expect(withForm(done, '9', form(T0 + 60_000))).toEqual(done);
  });
});

describe('breakdown', () => {
  it('splits a tap into its stages', () => {
    expect(breakdown(complete(T0))).toEqual({
      tab: 400,
      untilSent: 900,
      danbooru: 3_700,
      form: 700,
      picture: 1_500,
      total: 5_700,
    });
  });

  it('has none until the form page', () => {
    expect(breakdown({...complete(T0), form: null})).toBeNull();
    expect(breakdown({...complete(T0), page: null})).toBeNull();
  });
});

describe('describeTimings', () => {
  /** The clock time of a moment, as the panel writes it. */
  function clock(at: number): string {
    const date = new Date(at);
    return [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map(part => String(part).padStart(2, '0'))
      .join(':');
  }

  it('says what sending the upload from pixiv would save, then each tap', () => {
    const second: Timing = {
      ...complete(T0 + 60_000),
      source: PICTURE,
      inFront: false,
      page: {...page(T0 + 60_400), sentAt: T0 + 61_700},
    };
    expect(describeTimings([second, complete(T0)])).toEqual([
      'Sent from pixiv: about 1.1 s less (2 uploads, 0.9 to 1.3 s)',
      `${clock(T0 + 60_000)} picture, behind: tab 0.4 · page until sent 1.3 · Danbooru 3.3 · form 0.7 (picture 1.5) · total 5.7 s`,
      `${clock(T0)} work: tab 0.4 · page until sent 0.9 · Danbooru 3.7 · form 0.7 (picture 1.5) · total 5.7 s`,
    ]);
  });

  it('tells a tap that never came to its form', () => {
    expect(describeTimings(tapped([], WORK, true, T0))).toEqual([
      'No upload measured yet',
      `${clock(T0)} work: no form page (yet)`,
    ]);
  });
});
