/**
 * Feature C, C.2: which saved pages can be watched for new items, and the
 * addresses built from them. Danbooru's behaviour from danbooru/danbooru
 * `03c4210`, checked on danbooru.donmai.us on 2026-12-03 (TASK.md C.0).
 */
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {SITE, loadScript} from './harness.mjs';

const pfp = loadScript({url: `${SITE}/static/blank`});
const problem = pfp.probe('watchProblem');
const PROBLEMS = pfp.probe('WATCH_PROBLEMS');
const at = (path) => SITE + path;
after(() => pfp.close());

/** Why a list cannot be watched, as `watchProblem` says it. */
function listReason(why) {
  return why === 'order' ?
    `${PROBLEMS.order} To watch its new items, save this list without its ` +
      'order.' :
    PROBLEMS[why];
}

/** The stored form of an address, as saving makes it. */
function stored(path) {
  const checked = pfp.probe('sanitizeUrl')(at(path));
  assert.ok(checked.ok, `${path} is savable`);
  return checked.url;
}

test('post searches can be watched unless their order changes', () => {
  for (const path of [
    '/posts', '/', '/posts?tags=touhou', '/?tags=touhou',
    '/posts?tags=touhou+1girl&page=3',
    '/posts?tags=touhou+order:id_desc', '/posts?tags=ORDER:ID_DESC',
    '/posts?tags=touhou+age:<1d', '/posts?tags=date:2026-12-01',
    '/posts?tags=limit:200+touhou', '/posts?tags=-ordinary',
    '/posts?tags=touhou&random=false',
    // Terms as Danbooru's parser reads them (post_query/parser.rb,
    // danbooru/danbooru 03c4210; final review R30).
    '/posts?tags=(touhou+order:id_desc)', '/posts?tags=user:"a+order:score"',
    '/posts?post[tags]=touhou', '/posts?tags=touhou&post[tags]=order:score',
  ]) {
    assert.equal(problem(stored(path)), null, path);
  }
  for (const [path, why] of [
    ['/posts?tags=touhou+order:id', 'order'],
    ['/posts?tags=order:rank', 'order'],
    ['/posts?tags=order:custom+id:1,2', 'order'],
    ['/posts?tags=touhou+-order:score', 'order'],
    ['/posts?tags=(order:score)', 'order'],
    ['/posts?tags=user:"a+b"order:score', 'order'],
    ["/posts?tags=user:'a+b'random:5", 'random'],
    ['/posts?tags=(touhou)+~(order:score+1girl)', 'order'],
    ['/posts?post[tags]=touhou+order:score', 'order'],
    ['/posts?tags=ordfav:someone', 'order'],
    ['/posts?tags=ordvote:someone', 'order'],
    ['/posts?tags=ordfavgroup:5', 'order'],
    ['/posts?tags=ordpool:5', 'order'],
    ['/posts?tags=Ordpool:5', 'order'],
    ['/posts?tags=touhou+random:5', 'random'],
    ['/posts?tags=touhou&random=1', 'random'],
    ['/posts?tags=touhou&random=yes', 'random'],
    ['/posts?md5=0123456789abcdef0123456789abcdef', 'single'],
  ]) {
    assert.ok(problem(stored(path)).startsWith(PROBLEMS[why]), path);
  }
});

test('an order says what to change to watch the search, as typed (user ' +
    'request, 2026-12-04; P3)', () => {
  for (const [path, change] of [
    ['/posts?tags=user:AkaringoP+order:change+-status:banned',
      'without order:change'],
    ['/posts?tags=user:AkaringoP+order:score+age:<1w', 'without order:score'],
    ['/posts?tags=user:"a+b"order:score', 'without order:score'],
    ['/posts?tags=a+-order:Score+(order:score)+order:score',
      'without -order:Score and order:score'],
    ['/posts?tags=order:"score"', 'without order:"score"'],
    // These filter as well: what picks the same posts newest first.
    ['/posts?tags=Ordpool:5', 'with pool:5 in place of Ordpool:5'],
    ['/posts?tags=ordfavgroup:"my+group"',
      'with favgroup:"my group" in place of ordfavgroup:"my group"'],
    ['/posts?tags=ordvote:someone', 'with upvote:someone in place of ' +
      'ordvote:someone'],
    ['/posts?tags=ordfav:someone+order:score',
      'without order:score, and with fav:someone in place of ' +
      'ordfav:someone'],
  ]) {
    assert.equal(problem(stored(path)),
        'Only the newest-first order can be watched. To watch its new ' +
        `posts, save this search ${change}.`, path);
  }
  assert.equal(problem(stored('/posts?tags=a+order:score+random:5')),
      PROBLEMS.random, 'leaving the order out would not do');
  assert.equal(
      problem(stored('/bulk_update_requests?search[order]=id_asc')),
      'Only the newest-first order can be watched. To watch its new ' +
      'items, save this list without its order.');
  assert.equal(problem(stored('/posts?tags=a+order:id_desc')), null,
      'newest first already');
});

test('lists Danbooru orders by id can be watched, with their orders', () => {
  for (const path of [
    '/post_versions', '/post_versions?search[added_tags_include_any]=x',
    '/bulk_update_requests', '/bulk_update_requests?search[order]=id_desc',
    '/bulk_update_requests?search[order]=status_desc',
    '/tag_aliases?search[status]=active', '/tag_implications',
    '/wiki_page_versions', '/artist_versions?search[order]=id',
    '/artist_versions?search[order]=id_desc', '/artist_commentary_versions',
    '/notes', '/note_versions', '/forum_posts?search[topic_id]=1',
    '/dmails?search[folder]=received', '/post_flags', '/post_appeals',
    '/post_approvals', '/post_disapprovals?search[order]=id_desc',
    '/post_replacements', '/favorites?user_id=1', '/post_votes',
    '/mod_actions?search[order]=created_at', '/artists',
    '/artists?search[order]=created_at&search[any_name_matches]=x',
    '/users?search[order]=date', '/bans?search[order]=id_desc',
    '/forum_posts?page=4', '/forum_posts?search[id]=1..9',
  ]) {
    assert.equal(problem(stored(path)), null, path);
  }
  for (const [path, why] of [
    ['/bulk_update_requests?search[order]=updated_at_desc', 'order'],
    ['/bulk_update_requests?search[order]=id_asc', 'order'],
    ['/bulk_update_requests?search[order]=ID_DESC', 'order'],
    ['/artist_versions?search[order]=created_at', 'order'],
    ['/notes?search[order]=custom&search[id]=1,2', 'order'],
    ['/tag_aliases?search[order]=created_at', 'order'],
    ['/artists?search[order]=name', 'order'],
    ['/users?search[order]=name', 'order'],
    ['/mod_actions?search[order]=created_at_asc', 'order'],
    ['/bans?search[order]=expires_at_desc', 'order'],
    ['/forum_topics', 'notById'],
    ['/pools', 'notById'],
    ['/pool_versions', 'notById'],
    ['/wiki_pages?search[title_normalize]=a', 'notById'],
    ['/user_feedbacks', 'notById'],
    ['/post_events', 'notById'],
    ['/ai_tags', 'notById'],
    ['/tag_versions', 'notById'],
    ['/tags', 'notById'],
    ['/uploads', 'notById'],
    ['/modqueue', 'notById'],
    ['/artist_commentaries', 'notById'],
    ['/media_assets', 'notById'],
    ['/comment_votes', 'notById'],
    ['/reports/posts', 'notById'],
    ['/users?name=albert', 'single'],
    ['/users?search[current_user_first]=true', 'selfFirst'],
  ]) {
    assert.equal(problem(stored(path)), listReason(why), path);
  }
});

test('comments only when Danbooru lists them by comment', () => {
  for (const path of [
    '/comments?group_by=comment',
    '/comments?search[post_tags_match]=touhou',
    '/comments?search[creator_name]=x&group_by=comment',
    '/comments?group_by=comment&search[order]=id_desc',
  ]) {
    assert.equal(problem(stored(path)), null, path);
  }
  for (const [path, why] of [
    ['/comments', 'byPost'],
    ['/comments?tags=touhou', 'byPost'],
    ['/comments?group_by=post', 'byPost'],
    ['/comments?search[post_tags_match]=touhou&group_by=post', 'byPost'],
    ['/comments?group_by=comment&search[order]=score_desc', 'order'],
  ]) {
    assert.equal(problem(stored(path)), listReason(why), path);
  }
});

test('a tag\'s wiki or artist page can be watched; other pages cannot',
    () => {
      for (const path of [
        '/wiki_pages/touhou', '/wiki_pages/Hatsune Miku', '/wiki_pages/re:zero',
        '/wiki_pages/list', '/artists/1', '/wiki_pages/~300',
      ]) {
        assert.equal(problem(stored(path)), null, path);
      }
      for (const path of [
        '/wiki_pages/help:api', '/wiki_pages/Help:Home', '/wiki_pages/howto:tag',
        '/wiki_pages/about:danbooru', '/wiki_pages/api:posts',
        '/wiki_pages/template:x', '/wiki_pages/tag_group:hair_color',
        '/wiki_pages/pool_group:x', '/wiki_pages/list_of_animals',
        '/wiki_pages/123',
      ]) {
        assert.equal(problem(stored(path)), PROBLEMS.notTag, path);
      }
      for (const path of [
        '/posts/1', '/forum_topics/1', '/forum_posts/1', '/pools/1',
        '/users/1', '/comments/1', '/posts.json?tags=touhou',
        '/wiki_pages/touhou.json', '/static/site_map', '/profile',
      ]) {
        assert.equal(problem(stored(path)), PROBLEMS.notList, path);
      }
      assert.equal(pfp.probe('canHoldWatch')(stored('/posts?tags=a')), true);
      assert.equal(pfp.probe('canHoldWatch')(stored('/wiki_pages/a')), true);
      assert.equal(pfp.probe('canHoldWatch')(stored('/tags')), false);
    });

test('a wiki or artist page is watched through the posts with its tag',
    () => {
      const search = pfp.probe('watchedSearchUrl');
      const sanitize = pfp.probe('sanitizeUrl');
      for (const [path, name, want] of [
        ['/posts?tags=touhou&page=2', undefined, '/posts?tags=touhou&page=2'],
        ['/comments?group_by=comment', undefined,
          '/comments?group_by=comment'],
        ['/wiki_pages/Hatsune Miku', undefined, '/posts?tags=hatsune_miku'],
        ['/wiki_pages/re:zero', undefined, '/posts?tags=re:zero'],
        ['/wiki_pages/~300', undefined, '/posts?tags=300'],
        ['/wiki_pages/c%2B%2B', undefined, '/posts?tags=c%2B%2B'],
        ['/wiki_pages/a%26b', 'ignored', '/posts?tags=a%26b'],
        ['/artists/1', 'ningen_mame', '/posts?tags=ningen_mame'],
        ['/artists/1', undefined, null],
        ['/artists/1', '', null],
        ['/artists/1', 'two words', null],
        ['/wiki_pages/help:api', undefined, null],
        ['/pools/1', undefined, null],
        ['/tags', undefined, null],
      ]) {
        const url = search(stored(path), name);
        assert.equal(url, want === null ? null : sanitize(at(want)).url,
            `${path} ${name}`);
      }
      const posts = search(stored('/wiki_pages/c%2B%2B'));
      assert.equal(new URL(posts).searchParams.get('tags'), 'c++',
          'a + in a tag stays a +');
      assert.equal(pfp.probe('newItemsUrl')(posts, 9),
          sanitize(at('/posts?tags=c%2B%2B+id:>9')).url);
    });

test('the check asks for the newest ids, from the first page', () => {
  const check = pfp.probe('watchCheckUrl');
  for (const [path, limit, want] of [
    // A post search also asks which posts are deleted or banned (final
    // review R27).
    ['/posts?tags=touhou', 1,
      '/posts.json?tags=touhou&limit=1&only=id%2Cis_deleted%2Cis_banned'],
    ['/?tags=touhou', 1,
      '/posts.json?tags=touhou&limit=1&only=id%2Cis_deleted%2Cis_banned'],
    ['/posts', 20, '/posts.json?limit=20&only=id%2Cis_deleted%2Cis_banned'],
    ['/posts?tags=a+age:<1d&page=3&limit=5', 1,
      '/posts.json?tags=a+age%3A%3C1d&limit=1&only=id%2Cis_deleted%2Cis_banned'],
    ['/forum_posts?search[topic_id]=1&page=b10', 1,
      '/forum_posts.json?search%5Btopic_id%5D=1&limit=1&only=id'],
    ['/comments?group_by=comment', 20,
      '/comments.json?group_by=comment&limit=20&only=id'],
    ['/bans?search[order]=id_desc', 1,
      '/bans.json?search%5Border%5D=id_desc&limit=1&only=id'],
    // The artist search box adds redirect=true, and Danbooru answers it
    // with the first item's own page when the answer holds one item
    // (ApplicationController#redirect_to_show, danbooru/danbooru 03c4210;
    // final review R28): a check asks for one.
    ['/artists?search[any_name_matches]=a&redirect=true', 1,
      '/artists.json?search%5Bany_name_matches%5D=a&limit=1&only=id'],
  ]) {
    const url = check(stored(path), limit);
    assert.equal(url, at(want), path);
    assert.doesNotMatch(new URL(url).search, /[<> ]/,
        'percent-encoded: the site refuses a bare < or >');
    assert.equal(pfp.probe('sanitizeUrl')(url).ok, true);
  }
});

test('"new only" adds the last item seen to the page', () => {
  const newOnly = pfp.probe('newItemsUrl');
  const sanitize = pfp.probe('sanitizeUrl');
  for (const [path, seen, want] of [
    ['/posts?tags=touhou', 12682413, '/posts?tags=touhou+id:>12682413'],
    ['/posts', 5, '/posts?tags=id:>5'],
    ['/?tags=a+b&page=4', 5, '/?tags=a+b+id:>5'],
    ['/posts?tags=a+id:>3', 5, '/posts?tags=a+id:>3+id:>5'],
    // "or" binds loosest: cat or dog id:>5 is cat or (dog id:>5)
    // (post_query/parser.rb, danbooru/danbooru 03c4210; final review R26).
    ['/posts?tags=cat+or+dog', 5, '/posts?tags=(cat+or+dog)+id:>5'],
    ['/posts?tags=cat+OR+dog', 5, '/posts?tags=(cat+OR+dog)+id:>5'],
    ['/posts?tags=~cat+~dog', 5, '/posts?tags=~cat+~dog+id:>5'],
    ['/posts?tags=sword_or_shield', 5, '/posts?tags=sword_or_shield+id:>5'],
    // Danbooru reads post[tags] when there is no tags (posts_controller.rb).
    ['/posts?post[tags]=touhou', 5, '/posts?tags=touhou+id:>5'],
    ['/forum_posts?search[topic_id]=1&page=3', 487697,
      '/forum_posts?search[topic_id]=1&search[id_gt]=487697'],
    ['/comments?group_by=comment', 0,
      '/comments?group_by=comment&search[id_gt]=0'],
    ['/notes?search[id_gt]=900', 50, '/notes?search[id_gt]=900'],
    ['/notes?search[id_gt]=9', 50, '/notes?search[id_gt]=50'],
    ['/notes?search[id]=1..9', 5, '/notes?search[id]=1..9&search[id_gt]=5'],
  ]) {
    const url = newOnly(stored(path), seen);
    assert.equal(url, sanitize(at(want)).url, path);
    assert.equal(sanitize(url).url, url, 'already through the gate');
    assert.doesNotMatch(new URL(url).search, /[<>]/);
  }
});
