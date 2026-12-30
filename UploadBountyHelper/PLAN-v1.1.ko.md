# UploadBountyHelper v1.1 작업문서

모바일 레이아웃, 아티스트 통계(주력 작품, Approver 활동, 업로더 랭킹), 아티스트 페이지 카드.

작성 2026-12-30. 기준: 스크립트 v1.0.2, danbooru `dbde9fb` (2026-12-29, 라이브 사이트가 돌리는 커밋).

결정 13개가 모두 확정됐고(2026-12-30), 세션 브랜치에 구현했다. 예시 스크린샷 확인과 `main` 병합이 남았다.

세션 브랜치에만 두는 작업용 문서다. `main`에 합칠 때는 뺀다. 확정된 결정은 로컬 `PLAN.md`의 Resolved로 옮긴다.

| 알고 싶은 것 | 위치 |
|---|---|
| 지금 무엇이 문제인가 | [1. 현재 상태](#1-현재-상태) |
| 무엇을 참고했나 | [2. 레퍼런스](#2-레퍼런스) |
| 어떻게 만들 것인가 | [3. 설계](#3-설계) |
| 무엇을 정했나 | [4. 확정된 결정](#4-확정된-결정-2026-12-30) |
| 어떤 순서로 하나 | [5. 작업 단계](#5-작업-단계) |
| 어떻게 확인하나 | [6. 검증](#6-검증) |

## 1. 현재 상태

### 요청

1. 스레드 팝오버가 모바일 화면 크기에 맞을 것.
2. 스레드 팝오버에 추가: 아티스트의 주력 작품, 등록한 Approver가 그 아티스트를 얼마나 승인했는지, 아티스트 이름에 hover/탭하면 업로더 랭킹.
3. 아티스트 페이지에 버튼과 Upload Bounty 카드: 누가 등록했는지, 등록 이후 몇 개가 올라왔는지, 누가 많이 올렸는지.

### 모바일 겹침: 재현과 측정

`UploadBountyHelper.user.js`를 스텁 페이지에 그대로 넣어 Chromium에서 측정했다(방법은 [6. 검증](#6-검증)). 올려준 스크린샷과 같은 화면이 나온다.

| 뷰포트 | 팝오버 | 본문 안쪽 | 표 | Name 열 |
|---|---|---|---|---|
| 360px | 330 | 313 | 596 | **0** |
| 412px | 382 | 365 | 596 | **0** |
| 700px | 670 | 653 | 653 | 57 |
| 1280px | 767 | 750 | 750 | 154 |

스텁에는 Danbooru의 `box-sizing: border-box`(`010_reset.css`)가 없어 고정 열이 596px로 측정됐다. 실제 사이트에서는 100 + 180 + 110 + 110 = 500px이고, 결론은 같다.

- **원인**: `.ubm-bt-table`이 `table-layout: fixed`이고 Posts, Approver, Registered, State 열이 px 고정이다. 남는 너비만 Name 열이 갖는데, 폰에서는 남는 너비가 없다. 이름 글자가 옆 칸 위로 넘치고, 표 전체는 가로로 스크롤된다.
- **700px에서도 Name이 57px**다. 660px 분기만으로는 661~800px 구간(태블릿 세로)이 좁다. 분기와 별개로 Name 열에 최소 너비가 필요하다.
- **터치 영역이 작다**: 정렬 버튼 높이 22px, 닫기 28px. Danbooru-Insights는 터치 화면에서 36px을 기준으로 쓴다.
- **헤더가 두 줄로 접힌다**(76px). 제목과 Hide completed가 첫 줄, 정렬과 닫기가 둘째 줄.
- **가로 스와이프가 페이지를 넘긴다.** 포럼 토픽은 660px 이하에서 `document.body`가 스와이프를 듣고 이전/다음 페이지로 간다(`swipeable.js`). 팝오버 안의 가로 스크롤이 이 제스처와 겹친다.

### 알아둘 것

- `CLAUDE.md`의 Turbo 설명은 사실이 아니다. Danbooru에는 Turbo가 없고 모든 페이지가 전체 로드다(`docs/danbooru/log.md`, 2026-12-17). `turbo:load` 리스너는 불리지 않고, 맨 아래의 첫 실행이 전부를 처리한다. 아티스트 모듈도 `getActiveModule()`에 분기만 더하면 된다.
- 현재 목록은 9명, 최대 95포스트다. 코드 주석에는 과거에 18,672포스트(`dairi`)인 아티스트가 있었다고 적혀 있다. 큰 태그에 대한 상한이 필요하다.

## 2. 레퍼런스

### Danbooru native

| 무엇 | 어디 | 어떻게 쓰나 |
|---|---|---|
| 업로더/승인자별 포스트 리포트 | `/reports/posts?search[tags]=<tag>&search[group]=uploader` (`approver`도 가능), `app/logical/report.rb` | 로그인 전용(익명 403), 3초에 1회. cron에서는 못 쓴다. 카드의 "Full ranking" 링크로 쓴다(로그인한 사람에게만 표시) |
| 관련 태그 | `/related_tag.json?query=<artist>&category=copyright` | 주력 작품을 요청 1회로 얻는다. `frequency`는 5,000개 표본의 비율. 상한을 넘는 큰 태그의 대체 수단 |
| 포스트 수 | `/counts/posts.json?tags=<artist> approver:<name>` | `approver:`는 1개로 계산되어 익명 한도(2개) 안. `date:`는 무료. 큰 태그의 대체 수단 |
| 포스트 목록 | `/posts.json?tags=<artist> status:any&limit=200&only=…` | Rails 요청 제한 없음, 200개씩, `page=b<id>` 커서. 숨겨진 포스트도 `uploader_id`, `approver_id`, 태그는 온다. **권장 데이터 원천** |
| 네이티브 툴팁 | `tooltip.js` (`Tooltip`), `user_tooltips.js`, `favorites_tooltip_component.js` | 표시 500ms, 숨김 125ms, 처음 보일 때 내용을 가져온다. 유저 툴팁은 터치에서 꺼져 있다(`touch: false`). 지연 시간의 기준 |
| 유저 링크 | `link_to_user`: `a.user.user-<level>` + `data-user-id` | 우리 카드의 이름을 이 모양으로 만들면 레벨 색과 네이티브 유저 툴팁이 그대로 붙는다 |
| 아티스트 페이지 | `ArtistSummaryComponent`, `div#c-artists > div#a-show` | `<h1>`이 없다. 이름은 `a.heading`(href `/posts?tags=<name>`), 옆에 `span.post-count`. 버튼을 붙일 자리 |
| 포스트 검색의 아티스트 요약 | `PostSearchExcerptComponent` | 같은 컴포넌트를 쓴다. 나중에 `/posts?tags=<artist>`에도 같은 버튼을 붙일 수 있다 |
| 모바일 분기 | `.desktop-only` / `.mobile-only`: 660px | 우리 분기도 660px로 맞춘다 |
| 테마 변수 | `--card-background-color`, `--text-color`, `--muted-text-color`, `--link-color` | Danbooru 페이지에서는 다크 테마 목록 없이 테마를 따른다(N9) |

상세와 출처는 `docs/danbooru/`의 `counts-and-reports.md`, `search-tag-limit.md`, `posts-api.md`, `markup.md`, `rate-limits.md`에 있다. 이번 조사에서 새로 확인한 세 가지(아티스트 페이지 마크업, 네이티브 툴팁, `approver_id`가 비는 경우)는 `markup.md`, `posts-api.md`, `log.md`에 적어 브랜치에 커밋했다.

### 내 스크립트

| 무엇 | 어디 (Danbooru-Insights) | 가져올 점 |
|---|---|---|
| 태그 카드: 업로더 랭킹 hover 카드 | `src/ui/tag-rank-card.ts`, `src/core/tag-uploader-rank.ts`, `docs/dashboard.md` "Tag cards" | **가장 가까운 레퍼런스.** 마우스 300ms 머무르면 열림, 링크와 카드를 모두 벗어나면 150ms 뒤 닫힘, 키보드 포커스는 즉시, 터치는 첫 탭에 카드, 둘째 탭에 이동. Escape는 카드만 닫음. 카드를 팝오버 안에 넣어(`cardHost`) 바깥 클릭 처리와 충돌하지 않게 함 |
| 프로필 카드 | `src/ui/profile-card-view.ts`, `docs/profile-card.md`, `.di-pcard` | 아티스트 카드의 배너: 그림 위의 어두운 막과 흰 글자, 비율 막대, 월별 업로드 선, 그림이 없을 때의 로고 |
| 두 번 탭 규칙 | `src/ui/two-step-tap.ts`, `docs/styling.md` "Taps" | 터치 판별은 `(hover: none)`. `maxTouchPoints`로 판별하면 터치 모니터가 달린 PC가 폰 UI를 받는다. 힌트 문구 "Tap again to open" |
| 뒤로 가기로 팝오버 닫기 | `src/ui/back-entry.ts` | 폰의 뒤로 가기가 페이지가 아니라 팝오버를 닫게 하는 history 항목(N4) |
| 아티스트 페이지 버튼 | `src/apps/tag-analytics-app.ts` `injectAnalyticsButton`, `src/main.ts` | `/artists/<숫자 id>`에서만 동작. 선택자 `#c-artists #a-show h1`은 이제 맞지 않아 `.post-count`의 부모로 대체되고 있다. 우리 버튼과 같은 줄에 놓이므로 공존을 확인해야 한다 |
| 태그 대시보드의 User Rankings | `fetchReportRanking`, `fetchUserMapByNames` | 리포트의 이름은 `pretty_name`(밑줄이 공백)이라 id가 없다. 우리는 포스트에서 `uploader_id`를 직접 얻으므로 이 문제가 없다 |
| 작은 태그는 통째로 받아 로컬에서 계산 | Small Tag Optimization (1,200포스트 이하), `countArtistsLocally` | cron의 "포스트 훑기"와 같은 방식의 선례 |
| 상위/하위 태그 | `src/core/top-level-tags.ts` | `/tag_implications.json?search[antecedent_name_comma]=…`로 포함 관계를 한 번에 조회. 작품 중복 제거에 쓴다 |
| 터치 컨트롤 36px, Danbooru CSS와의 우선순위 | `docs/styling.md` | `pointer: coarse`에서 컨트롤 높이 36px. 링크 색은 상태를 다 적는다(`a.x, a.x:visited, a.x:hover`) |
| 오지 않은 수는 0이 아니다 | `docs/counting.md` | 통계를 못 만든 아티스트는 0이 아니라 "unknown"으로 표시 |

JavaScripts 안에서는 XSearchAndUpload와 PixivSearchAndUpload가 `@media (pointer: coarse)`, `(hover: hover) and (pointer: fine)`로 터치와 마우스를 나누고, PersonalFavoritePages가 660px / 900px 분기를 쓴다. UploadBountyHelper 자체에서는 `buildMark`, `forumPermalink`, `injectStyles`, 팝오버의 열기/닫기/포커스 트랩을 재사용한다.

### 라이브 확인 (2026-12-30, 익명, `0n1ku56` 기준)

| 요청 | 결과 |
|---|---|
| `/posts.json?tags=0n1ku56 status:any&limit=200&only=id,created_at,uploader_id,approver_id,is_deleted,is_pending,tag_string_copyright` | 200, 20개. 업로더: Haruuspex 15, KleptoMori 2, 그 외 세 명이 1개씩. `approver_id`는 16개가 null |
| `/counts/posts.json?tags=0n1ku56 approver:Haruuspex` | 200, `0` (등록한 Approver의 승인 수) |
| `/related_tag.json?query=0n1ku56&category=copyright` | 200. omori 0.8, utdr_(toby_fox) 0.2, deltarune 0.2 |
| `/users.json?search[id]=…&only=id,name,level` | 200. 이름과 레벨 |
| `/reports/posts.json?search[tags]=0n1ku56&search[group]=uploader` | **403** `Pundit::NotAuthorizedError` |
| `/artists/701755` (HTML) | `<h1>` 없음, `a.heading` + `span.post-count` |

- `created_at`은 익명에게 `-05:00`(미국 동부)로 온다. 등록 시각(`registered_at_utc`)과는 문자열이 아니라 `Date`로 비교한다.
- `deltarune`은 `utdr_(toby_fox)`를 포함한다. 같은 4개가 두 번 세어지므로 시리즈로 묶는다(3.1).
- 브라우저처럼 보이는 User-Agent로 보낸 curl은 Cloudflare 챌린지(403)를 받았고, 기본 User-Agent는 통과했다. 빌드 스크립트는 지금의 User-Agent를 유지한다.

## 3. 설계

### 3.1 cron이 만드는 데이터 (N1, N2, N6, N7, N11)

`build-bounty.mjs`가 아티스트마다 포스트를 끝까지 읽는다.

`/posts.json?tags=<artist> status:any&limit=200&only=id,created_at,uploader_id,approver_id,is_deleted,tag_string_copyright`, 다음 페이지는 `page=b<가장 낮은 id>`. 200개보다 짧은 페이지가 마지막이다.

여기서 계산하는 것:

| 값 | 계산 |
|---|---|
| 등록 이후 업로드 수 | `created_at`이 `registered_at_utc` 이후인 포스트. 둘 다 `Date`로 바꿔 비교 |
| Approver 활동 | 등록한 Approver마다 승인 수(`approver_id`)와 업로드 수(`uploader_id`) |
| 작품 태그 전체 | `tag_string_copyright`의 태그별 수. 검색용 |
| 시리즈 | 아래 규칙으로 묶은 것. 표시용 |

그 밖에 `/tag_implications.json`(작품 포함 관계, 모든 아티스트를 모아 조회)이 늘고, 기존 `/artists.json` 요청의 `only=`에 `other_names`를 더한다.

**시리즈 규칙**

1. 그 아티스트의 작품 태그 중 다른 태그에 포함되지 않는 최상위 태그에서 시작한다.
2. 바로 아래 하위 작품의 포스트 수가 지금 작품의 80% 이상이면 그 하위 작품으로 내려간다. 더 내려갈 수 없을 때까지 되풀이한다.
3. 많은 순, 같으면 이름순. `original`도 하나의 작품이다.

기대값(2026-12-30 데이터): `0_ebj` final_fantasy_vii 44, `024_(1a41a4)` fate_(series) 39, `37kuki770` fate_(series) 41, `2525nicc` deltarune 85, `21_ke` original 59, `0n1ku56` omori 16.

상위 작품을 무조건 빼는 규칙은 쓰지 않는다. `0_ebj`의 파이널 판타지 44개가 사라지고 `kimetsu_no_yaiba` 26개가 1위로 나온다.

**큰 태그**: `post_count`가 2,000을 넘으면 전부 읽지 않는다. 등록 이후 수는 `date:>=<등록 전날>`로 좁혀 읽고, 작품은 `/related_tag.json`, Approver 활동은 `/counts/posts.json`으로 구한다. 지금 목록은 최대 95개라 해당이 없다.

**실패**: 읽지 못한 아티스트의 `stats`는 `null`이다. 0으로 쓰지 않는다.

**결정성**: 받는 것은 병렬, 계산과 직렬화는 정렬된 순서.

```jsonc
"0n1ku56": {
  // 기존 필드는 그대로
  "other_names": ["𝙊𝙉𝙄𝙆𝙐"],
  "stats": {                                  // 못 만들었으면 null
    "posts": 20,
    "since": { "posts": 17, "deleted": 0 },
    "approver_activity": { "Haruuspex": { "approved": 0, "uploaded": 15 } },
    "series": [["omori", 16], ["deltarune", 4]],
    "works": [["omori", 16], ["deltarune", 4], ["utdr_(toby_fox)", 4]]
  }
}
```

추가만 하므로 `schema_version`은 1. `CACHE_KEY`는 `v3`로 올린다.

### 3.2 스크립트가 그때그때 요청하는 데이터 (N1)

업로더 랭킹만 해당한다. 아티스트 카드는 같은 응답으로 배경 그림과 월별 선도 그린다.

`/posts.json?tags=<artist> status:any&limit=200&only=id,created_at,uploader[id,name,level_string]`. 아티스트 카드는 `rating,score,is_deleted,is_pending,is_flagged,is_banned,media_asset[variants]`를 더한다.

- 로그인이 필요 없다(태그 1개 + 무료 메타태그). 확인: `0n1ku56` 0.27초, `0_ebj` 0.22초, 그림 필드까지 넣은 `0_ebj` 0.39초에 91KB.
- hover는 300ms 머문 뒤에, 아티스트 카드는 버튼을 누른 뒤에 요청한다. 받은 결과는 그 페이지에서 다시 쓴다.
- 1,000포스트(5번)까지. 넘으면 랭킹 대신 Danbooru 리포트 링크.
- 실패는 "Could not load the ranking."로 알리고 다음에 열 때 다시 요청한다. 빈 랭킹으로 보이지 않는다.
- 랭킹은 실시간, 목록의 수는 cron 시점이라 합계가 다를 수 있다. 카드는 자기 합계를 쓴다.

### 3.3 캐시

지금은 2시간이 지난 캐시도 먼저 보여주고 새 데이터는 뒤에서 받는다. 오랜만에 열면 첫 화면이 마지막 방문 때의 숫자다.

- 스레드와 아티스트 페이지: 캐시가 2시간을 넘었으면 새 데이터를 기다리고, 받지 못하면 있던 캐시를 쓴다.
- Pixiv, X, 업로드 페이지: 지금 방식 그대로.

`refreshBountyData`의 중복 방지와 실패 후 5분 대기는 유지한다. cron의 실제 간격은 설정(8시간)보다 길어 8~11시간이다.

### 3.4 스레드 창 (N3, N4, N9, N10, N11)

**데스크톱**: 지금 위치와 표. 셀마다 둘째 줄이 생긴다.

```
NAME                POSTS       APPROVER                   REGISTERED   STATE
0n1ku56  [▦]        20 (+18)    Haruuspex                  2026-12-14   ● Active
omori 80% +1        17 since    approved 0 · uploaded 15
```

**660px 이하**: 화면 고정 패널(좌우 8px, 높이 `85dvh`까지, 뒤는 어둡게). 표 대신 목록이고 열 제목은 숨긴다.

```
Bounty Artist List (2 / 9)              ×
[ Search artist or series             ⓧ ]
[ Name | Count | Approver | Date ▼ ]
☐ Hide completed
──────────────────────────────────────
0_ebj  [▦]                     ● Active
final fantasy vii 46% +8
Matches: fire emblem 13
95 posts (+2) · N since 2025-09-28
NiceLittleDan · approved N · uploaded 12
```

- 뒤로 가기는 창을 닫는다(Danbooru-Insights `ui/back-entry.ts` 방식). 랭킹 카드가 떠 있으면 카드와 창이 함께 닫힌다.
- 터치 화면의 컨트롤은 36px. 창 안의 `touchstart` / `touchend`는 밖으로 보내지 않는다(포럼의 스와이프 넘기기).
- 661~800px에서도 Name 열이 좁아지지 않게 최소 너비를 준다.
- 정렬은 Name, Count, Approver, Date 네 개 그대로.

**검색**

- 대상: 아티스트 이름, `other_names`, `works`의 모든 작품 태그.
- 부분 일치. 대소문자, 밑줄/공백을 구분하지 않는다. 특수 글꼴 글자는 NFKC로 바꿔 비교한다("oniku"로 `𝙊𝙉𝙄𝙆𝙐`).
- 단어가 여럿이면 모두 맞아야 한다.
- 행에 보이지 않는 이름으로 찾아졌으면 `Matches:` 줄에 보여준다.
- 정렬과 Hide completed가 함께 적용된다. 입력하면 첫 페이지로. 검색어는 저장하지 않는다.
- 창을 열 때 입력칸에 포커스를 주지 않는다. 지금은 첫 컨트롤에 포커스를 주므로 고쳐야 한다.
- 입력할 때는 목록과 페이지 번호만 다시 그린다. `rerenderForum`은 창 전체를 바꿔서 한글 조합이 끊긴다.

**업로더 랭킹 카드** (참고: Danbooru-Insights `ui/tag-rank-card.ts`)

| 입력 | 동작 |
|---|---|
| 마우스 | 300ms 머무르면 열림, 이름과 카드를 벗어나면 150ms 뒤 닫힘. 클릭은 지금처럼 바로 이동 |
| 키보드 | 포커스하면 열림. Escape는 카드만 닫음 |
| 터치 | 첫 탭에 카드, 이름이나 카드를 다시 탭하면 아티스트 페이지로("Tap again to open"). 유저 이름은 프로필로. 다른 곳을 탭하거나 스크롤하면 닫힘 |

상위 10명의 수와 비율, 업로더 수, 포스트 수, Full ranking 링크(로그인한 사람에게만).

### 3.5 아티스트 페이지 (N5, N6)

- `@match https://danbooru.donmai.us/artists/*`, `/artists/<숫자>`에서만 동작.
- 이름은 `#c-artists #a-show a.heading`의 href(`tags=`)에서 읽는다. 목록에 없으면 아무것도 붙이지 않는다.
- `span.post-count` 옆에 초록 바운티 아이콘 버튼. 완료된 바운티는 흐리게.
- 카드는 버튼 아래에 뜨고, 660px 이하에서는 스레드 창과 같은 고정 패널이며 뒤로 가기로 닫힌다.

```
┌──────────────────────────────────────────────┐
│ (배경: 대표 그림 + 어두운 막)                   │
│ 0 ebj              ● Active  [▇▇▇▇▇▅▅▅▂▂]   × │
│ Registered 2025-09-28 by NiceLittleDan       │
│ N posts since then (95 in all)               │
│ Uploads a month        ┆등록                  │
│ ▁▁▂▁▁▂▁▁▁▂▁▁▁▁▁▂▁▁▁▁▁▁▁┆▂▅▃▆▄▅               │
├──────────────────────────────────────────────┤
│ Series  final fantasy vii 46% · …            │
│ NiceLittleDan  approved N · uploaded 12      │
│ Top uploaders  [ Since registered | All ]    │
│ Bounty Thread →            Full ranking →    │
└──────────────────────────────────────────────┘
```

- **배너**는 Danbooru-Insights 프로필 카드(`ui/profile-card-view.ts`, `.di-pcard`)를 따른다. 테마와 상관없이 어두운 막 위에 흰 글자.
- **배경 그림**: rating:g이고 삭제, 대기, 신고, 차단이 아닌 포스트 중 점수가 가장 높은 것. 없으면 Danbooru 로고.
- **비율 막대**: 시리즈 비율. **월별 선**: 달마다의 업로드 수(진행 중인 달은 뺀다)와 등록된 달의 세로선.
- 글자는 바로 그리고, 그림과 선과 랭킹은 응답이 오면 채운다.
- 랭킹은 "Since registered"가 먼저. 두 탭은 같은 응답으로 계산한다.
- 시리즈는 3위까지. 배지는 없다.

### 3.6 공통

- **색**: 스레드 창, 랭킹 카드, 아티스트 카드의 `--ubm-bt-*`를 Danbooru 변수에 잇는다. 예: `var(--card-background-color, #fff)`. 이 셋에서는 다크 테마 목록이 필요 없어진다. 초록 강조색은 유지한다. 업로드 페이지, Pixiv, X의 표시는 그대로.
- **창의 틀**: 열기, 닫기, Escape, 포커스, 바깥 클릭, 뒤로 가기를 `forum*` 상태에서 떼어 스레드 창과 아티스트 카드가 함께 쓴다.
- **유저 이름**: `a.user.user-<level>` + `data-user-id`. 레벨 색과 네이티브 툴팁이 붙는다.
- **예전 데이터**: 새 필드가 없으면 `—`.
- **문서의 원칙 변경**: README와 `CLAUDE.md`의 "Danbooru API를 부르지 않는다"는 더는 사실이 아니다. 랭킹을 열 때만 부른다고 고친다.

## 4. 확정된 결정 (2026-12-30)

| # | 결정 | 확정 |
|---|---|---|
| N1 | 데이터의 원천 | 통계는 cron, 업로더 랭킹만 스크립트가 그때그때 요청 |
| N2 | Approver 칸 | 승인 수와 업로드 수 둘 다 |
| N3 | 폰에서 아티스트 이름 탭 | 두 번 탭: 카드, 그다음 이동 |
| N4 | 폰의 스레드 창 | 화면 고정 패널, 뒤로 가기로 닫기 |
| N5 | 아티스트 페이지 | 아이콘 버튼, 프로필 카드를 참고한 배너 카드 |
| N6 | 완료된 아티스트 | 똑같이 다룬다 |
| N7 | 주력 작품 | 시리즈로 묶고 80% 이상이면 하위 작품 이름. 행에는 1위와 비율, `+N` |
| N8 | 릴리스 | 1.1.0 한 번에 |
| N9 | 색 | Danbooru의 색을 따른다 |
| N10 | 정렬 | 추가하지 않는다 |
| N11 | 검색박스 | 아티스트 이름, 별명, 작품명 |
| N12 | 캐시 | 스레드와 아티스트 페이지는 오래된 캐시를 먼저 보여주지 않는다 |
| N13 | 예시 스크린샷 | `main`에 합치기 전에 반드시 보여준다 |

## 5. 작업 단계

| Phase | 내용 | 끝나는 조건 |
|---|---|---|
| 1. cron | 포스트 읽기, 통계 계산, 시리즈 규칙, `other_names`, 직렬화 | 두 번 돌려 바뀐 값이 없으면 출력이 같다. 9명의 시리즈가 3.1의 기대값과 같다 |
| 2. 공통 | 캐시(v3, 기다리기), 창의 틀, Danbooru 색, 유저 링크, 랭킹 요청 | 스레드 창이 전과 같이 동작한다 |
| 3. 스레드 창 | 모바일 패널과 목록, 뒤로 가기, 통계 줄, 검색, 랭킹 카드 | 6의 스레드 시나리오 |
| 4. 아티스트 페이지 | 버튼, 배너, 카드 | 6의 아티스트 시나리오 |
| 5. 예시 스크린샷 | 실제 데이터로 찍어 보여주고 의견을 반영 | 확인을 받는다 |
| 6. 릴리스 1.1.0 | 버전, README, `CLAUDE.md`(Turbo 설명도 바로잡기), `docs/danbooru`의 Used by | 확인을 받고 합친다 |

모두 Direct. Phase 6의 README와 Used by만 Delegate (Sonnet)로 넘길 수 있다.

합치는 순서: cron 변경을 `main`에 먼저 넣고, 새 `bounty.json`이 만들어진 뒤 스크립트를 넣는다. `update-bounty.yml`은 `scripts/**`를 바꾼 push에 브랜치 제한 없이 돌게 되어 있어, 기능 브랜치에서도 `bounty.json` 커밋이 생길 수 있다.

## 6. 검증

자동 테스트가 없으므로 Playwright로 스텁 페이지에 스크립트를 넣어 확인하고, 마지막은 실제 브라우저에서 본다. 기존 G1a, G1b, G2, G3a~G3c, G4도 그대로 통과해야 한다.

| 화면 | 확인할 것 |
|---|---|
| 스레드 창 360 / 412px | 가로 스크롤과 겹침이 없다. 컨트롤 36px. 가로로 밀어도 포럼 페이지가 넘어가지 않는다 |
| 스레드 창 700 / 1280px | Name 열이 충분히 넓다. 통계가 `bounty.json`과 같다 |
| 뒤로 가기 | 창만 닫히고 스크롤 위치가 그대로다. 다른 방법으로 닫은 뒤에는 한 번에 이전 페이지로 간다 |
| 검색 | `hooke` → `21_ke`, `oniku` → `0n1ku56`, `grand order` → `024_(1a41a4)`와 `37kuki770` 포함, `fate original` → `024_(1a41a4)` 포함. 한글 입력이 끊기지 않는다 |
| 랭킹 카드 | hover, 포커스, 두 번 탭, Escape. 요청 실패 |
| 아티스트 페이지 | 진행 중, 완료(가짜 데이터), 목록에 없는 아티스트. Danbooru-Insights 버튼과 함께 |
| 데이터 | `stats: null`, 예전 형식의 캐시, 오래된 캐시 + 요청 실패 |
| 테마 | 라이트, 다크, `pumpkin_spice`, `candy_cane`, `halloween_night`, `christmas_night` |

실제 기기에서만 확인되는 것: Firefox Android의 뒤로 가기와 두 번 탭, Safari, Tampermonkey 안에서의 요청, 네이티브 유저 툴팁과의 겹침.

### 예시 스크린샷 (N13)

실제 데이터로, 폰 화면과 데스크톱 화면을 각각.

1. 스레드 창: 전체 목록, 검색 결과, 랭킹 카드.
2. 아티스트 페이지: 아이콘 버튼, 배너 카드.
3. 테마: 라이트, 다크, 계절 테마.

## 7. 범위 밖

- `/posts?tags=<artist>`의 아티스트 요약과 위키 페이지에 버튼 붙이기.
- Pixiv / X 마크에 통계 붙이기.
- "페이트", "FGO" 같은 한국어 이름이나 줄임말로 작품 찾기.
- Danbooru-Insights의 `#c-artists #a-show h1` 선택자 고치기.

## 8. 구현하면서 더해지거나 달라진 것 (2026-12-30)

사용자가 더한 요구 두 가지:

- Danbooru-Insights와 함께 쓸 때 충돌하지 않고 두 UI가 어울릴 것. 규칙은 `docs/design.md`의 "Beside Danbooru-Insights".
- 이번 구현과 예전 코드가 `shared-standards.md`를 지키는지 확인할 것.

구현 중에 드러난 것:

| 발견 | 처리 |
|---|---|
| 배포된 `bounty.json`에 아티스트가 9~11명뿐이었다. 실제 목록은 369명. `/artists.json`을 이름마다 요청해서 429로 대부분 빠졌다 | 100명씩 묶어 요청. 실패하면 빌드를 멈추고 이전 파일을 남긴다 |
| 파일이 1.3MB가 될 뻔했다 | 표시용 시리즈는 3개, 나머지 작품은 이름만, 아티스트마다 한 줄. 약 360KB(gzip으로는 더 작다) |
| 페이지가 19쪽이 된다 | 처음, 끝, 현재 쪽의 앞뒤만 보여준다 |
| 2,000포스트가 넘는 아티스트가 3명 있다 | 설계대로 수와 related tag로 계산. 등록 이후 수는 `date:` 대신 초 단위인 `age:` |
| Approver가 여럿이면 | `+N` 대신 모두 보여준다(지금 최대 2명) |
| Turbo용 정리 코드는 한 번도 실행되지 않았다 | 지웠다 |

3.1의 예시와 달리 `stats`에는 삭제 수가 없고, `works`는 이름만 있으며 `series`에 없는 것만 담는다. 최신 형식은 `docs/design.md`.
