import {describe, expect, it} from 'vitest';

import {parseArtworkPage, parsePixivImage} from '../../src/pixiv-url';
import type {PixivImage} from '../../src/pixiv-url';

// The addresses are the examples in Danbooru's own parser
// (app/logical/source/url/pixiv.rb at bbd9f40), so the script reads a post's
// source the way Danbooru does.

/** An image address and what it names. */
interface ImageCase {
  readonly url: string;
  readonly image: PixivImage;
}

const IMAGES: readonly ImageCase[] = [
  {
    url: 'https://i.pximg.net/img-original/img/2014/10/03/18/10/20/46324488_p0.png',
    image: {
      artworkId: '46324488',
      page: 0,
      date: '2014/10/03/18/10/20',
      ugoira: false,
    },
  },
  {
    url: 'https://i.pximg.net/img-master/img/2014/10/03/18/10/20/46324488_p0_master1200.jpg',
    image: {
      artworkId: '46324488',
      page: 0,
      date: '2014/10/03/18/10/20',
      ugoira: false,
    },
  },
  {
    url: 'https://i-f.pximg.net/img-original/img/2020/02/19/00/40/18/79584713_p0.png',
    image: {
      artworkId: '79584713',
      page: 0,
      date: '2020/02/19/00/40/18',
      ugoira: false,
    },
  },
  {
    url: 'https://i.pximg.net/c/250x250_80_a2/img-master/img/2014/10/29/09/27/19/46785915_p0_square1200.jpg',
    image: {
      artworkId: '46785915',
      page: 0,
      date: '2014/10/29/09/27/19',
      ugoira: false,
    },
  },
  {
    url: 'https://i.pximg.net/c/360x360_70/custom-thumb/img/2022/03/08/00/00/56/96755248_p0_custom1200.jpg',
    image: {
      artworkId: '96755248',
      page: 0,
      date: '2022/03/08/00/00/56',
      ugoira: false,
    },
  },
  {
    url: 'https://i.pximg.net/c/ic0:900:1280/img-original/img/2024/04/26/13/03/41/118168794_p8.jpg',
    image: {
      artworkId: '118168794',
      page: 8,
      date: '2024/04/26/13/03/41',
      ugoira: false,
    },
  },
  {
    // The newer file name with a hash.
    url: 'https://i.pximg.net/c/250x250_80_a2/img-master/img/2026/03/01/07/35/25/141762848-757d4d64b92a41c496c04aa34ae56855_p0_square1200.jpg',
    image: {
      artworkId: '141762848',
      page: 0,
      date: '2026/03/01/07/35/25',
      ugoira: false,
    },
  },
  {
    url: 'https://i.pximg.net/img-original/img/2026/03/01/07/35/25/141762848-757d4d64b92a41c496c04aa34ae56855_p0.jpg',
    image: {
      artworkId: '141762848',
      page: 0,
      date: '2026/03/01/07/35/25',
      ugoira: false,
    },
  },
  {
    // What Danbooru stores as the source of a ugoira.
    url: 'https://i.pximg.net/img-zip-ugoira/img/2016/04/09/14/25/29/56268141_ugoira1920x1080.zip',
    image: {
      artworkId: '56268141',
      page: null,
      date: '2016/04/09/14/25/29',
      ugoira: true,
    },
  },
  {
    url: 'https://i.pximg.net/img-zip-ugoira/img/2026/03/20/14/30/40/142520613-15ca79b1a148b305fcc73d45564b51b2_ugoira600x600.zip',
    image: {
      artworkId: '142520613',
      page: null,
      date: '2026/03/20/14/30/40',
      ugoira: true,
    },
  },
  {
    url: 'https://i.pximg.net/img-original/img/2024/07/24/08/46/41/120834265_ugoira0.png',
    image: {
      artworkId: '120834265',
      page: null,
      date: '2024/07/24/08/46/41',
      ugoira: true,
    },
  },
  {
    url: 'https://i.pximg.net/img-original/img/2026/03/20/14/30/40/142520613-15ca79b1a148b305fcc73d45564b51b2_ugoira0.jpg',
    image: {
      artworkId: '142520613',
      page: null,
      date: '2026/03/20/14/30/40',
      ugoira: true,
    },
  },
  {
    // A sample without a page number is a ugoira's frame (its thumbnail and
    // its image on the artwork page).
    url: 'https://i.pximg.net/c/240x240/img-master/img/2017/04/04/08/57/38/62247364_master1200.jpg',
    image: {
      artworkId: '62247364',
      page: null,
      date: '2017/04/04/08/57/38',
      ugoira: true,
    },
  },
  {
    url: 'http://i1.pixiv.net/c/600x600/img-master/img/2014/10/02/13/51/23/46304396_p0_master1200.jpg',
    image: {
      artworkId: '46304396',
      page: 0,
      date: '2014/10/02/13/51/23',
      ugoira: false,
    },
  },
  {
    url: 'http://i1.pixiv.net/img-inf/img/2011/05/01/23/28/04/18557054_64x64.jpg',
    image: {
      artworkId: '18557054',
      page: null,
      date: '2011/05/01/23/28/04',
      ugoira: false,
    },
  },
  {
    // Old addresses: a user name instead of a date.
    url: 'http://i1.pixiv.net/img07/img/pasirism/18557054_p1.png',
    image: {artworkId: '18557054', page: 1, date: null, ugoira: false},
  },
  {
    url: 'http://i1.pixiv.net/img53/img/themare/39735353_big_p1.jpg',
    image: {artworkId: '39735353', page: 1, date: null, ugoira: false},
  },
  {
    url: 'http://i2.pixiv.net/img18/img/evazion/14901720.png',
    image: {artworkId: '14901720', page: null, date: null, ugoira: false},
  },
  {
    url: 'http://img18.pixiv.net/img/evazion/14901720.png',
    image: {artworkId: '14901720', page: null, date: null, ugoira: false},
  },
];

const NOT_ARTWORK_IMAGES: readonly string[] = [
  'https://i.pximg.net/novel-cover-original/img/2018/04/02/19/38/29/9434677_6ab6c651d5568ff39e2ba6ab45edaf28.jpg',
  'https://i.pximg.net/c/600x600/novel-cover-master/img/2022/10/23/17/33/05/ci18588585_2332b5586ce5a9b039859254b6b220d4_master1200.jpg',
  'https://i.pximg.net/background/img/2015/10/25/08/45/27/198128_77ddf78cdb162e3d1c0d5134af185813.jpg',
  'https://i.pximg.net/user-profile/img/2014/12/18/10/31/23/8733472_7dc7310db6cc37163af145d04499e411_170.jpg',
  'https://i.pximg.net/imgaz/upload/20240417/163474511.jpg',
  'https://i.pximg.net/imgaz/2022/11/17/21/27/54/contest_pc_header_ja_606.jpg',
  'http://i4.pixiv.net/img96/img/masao_913555/novel/4472318.jpg',
  // No extension: Danbooru reads no file name from it.
  'http://img25.pixiv.net/img/master4th/16024681',
  // pixiv's own static files and other hosts.
  'https://s.pximg.net/touch/touch/js/bundle/02b656f937c61a9780c1e7d10718c09f.svg',
  'https://booth.pximg.net/4f3b2a10-1111-2222-3333-444455556666/i/1234567/9a8b7c6d-1111-2222-3333-444455556666_base_resized.jpg',
  'https://www.pixiv.net/artworks/46324488',
  'data:image/png;base64,iVBORw0KGgo=',
  'not a url',
  '',
];

describe('parsePixivImage', () => {
  it.each(IMAGES)('$url', ({url, image}) => {
    expect(parsePixivImage(url)).toEqual(image);
  });

  it.each(NOT_ARTWORK_IMAGES)('names no artwork: %s', url => {
    expect(parsePixivImage(url)).toBeNull();
  });
});

/** A page address and the artwork it shows, if any. */
interface PageCase {
  readonly url: string;
  readonly artworkId: string | null;
}

const PAGES: readonly PageCase[] = [
  {url: 'https://www.pixiv.net/artworks/46324488', artworkId: '46324488'},
  {url: 'https://www.pixiv.net/en/artworks/46324488', artworkId: '46324488'},
  {url: 'https://www.pixiv.net/artworks/46324488#big_2', artworkId: '46324488'},
  {
    url: 'http://www.pixiv.net/member_illust.php?mode=medium&illust_id=18557054',
    artworkId: '18557054',
  },
  {
    url: 'http://www.pixiv.net/member_illust.php?mode=manga_big&illust_id=18557054&page=1',
    artworkId: '18557054',
  },
  {url: 'http://www.pixiv.net/i/18557054', artworkId: '18557054'},
  {url: 'https://www.phixiv.net/artworks/46324488', artworkId: '46324488'},
  {url: 'https://www.pixiv.net/users/9202877', artworkId: null},
  {url: 'https://www.pixiv.net/novel/show.php?id=9434677', artworkId: null},
  {url: 'https://www.pixiv.net/artworks/', artworkId: null},
  {url: 'https://example.com/artworks/46324488', artworkId: null},
  {
    url: 'https://i.pximg.net/img-original/img/2014/10/03/18/10/20/46324488_p0.png',
    artworkId: null,
  },
];

describe('parseArtworkPage', () => {
  it.each(PAGES)('$url', ({url, artworkId}) => {
    expect(parseArtworkPage(url)).toBe(artworkId);
  });
});
