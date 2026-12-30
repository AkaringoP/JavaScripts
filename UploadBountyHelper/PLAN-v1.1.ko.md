# UploadBountyHelper v1.1 작업문서

모바일 레이아웃, 아티스트 통계(주력 작품, Approver 활동, 업로더 랭킹), 아티스트 페이지 카드.

작성 2026-12-30. 기준: 스크립트 v1.0.2, danbooru `dbde9fb` (2026-12-29, 라이브 사이트가 돌리는 커밋).

이 문서는 로컬용이다(커밋하지 않음). 결정이 확정되면 로컬 `PLAN.md`의 Resolved 47번 이후와 `TASK.md`로 옮긴다. 여기서는 임시 번호 `N1`…을 쓴다.

| 알고 싶은 것 | 위치 |
|---|---|
| 지금 무엇이 문제인가 | [1. 현재 상태](#1-현재-상태) |
| 무엇을 참고할 수 있나 | [2. 레퍼런스](#2-레퍼런스) |
| 어떻게 만들 것인가 | [3. 설계](#3-설계) |
| 내가 정해야 하는 것 | [4. 확인이 필요한 결정](#4-확인이-필요한-결정) |
| 어떤 순서로 하나 | [5. 작업 단계](#5-작업-단계) |
| 어떻게 확인하나 | [6. 검증](#6-검증) |

## 0. 요약

- **모바일 겹침의 원인은 확정됐다.** 표의 고정 열 네 개가 합쳐 500px인데 폰에서 팝오버 안쪽은 313px라서 Name 열의 너비가 0이 된다. 660px 이하에서는 표를 목록형 행으로 바꾸고 팝오버를 화면 고정 패널로 띄운다.
- **새 데이터는 전부 cron에서 만든다(권장).** 아티스트의 포스트를 한 번 훑으면(`/posts.json`, 익명 가능) 주력 작품, 업로더 랭킹, Approver의 승인/업로드 수, 등록 이후 업로드 수가 한꺼번에 나온다. 스크립트는 지금처럼 `bounty.json` 하나만 읽는다.
- **Danbooru의 리포트(`/reports/posts.json`)는 cron에서 쓸 수 없다.** 익명 요청은 403이다. 그래서 랭킹은 포스트를 직접 세어 만든다.
- **"Approver가 승인한 수"만으로는 정보가 비어 보인다.** Approver 자신의 업로드에는 `approver_id`가 없다. 실제 예: `0n1ku56`은 20개 중 15개를 등록한 Approver가 직접 올렸고, 승인 수는 0이다. 승인 수와 업로드 수를 함께 보여주는 것을 권장한다.
- **가장 가까운 레퍼런스는 Danbooru-Insights의 태그 카드**(`ui/tag-rank-card.ts`)다. 태그 링크에 hover/포커스/탭하면 업로더 랭킹 카드가 뜨는 동작이 이미 다듬어져 있다.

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
| 테마 변수 | `--card-background-color`, `--text-color`, `--muted-text-color`, `--link-color` | Danbooru 페이지에서는 다크 테마 목록 없이 테마를 따를 수 있다(선택, [N9](#4-확인이-필요한-결정)) |

상세와 출처는 `docs/danbooru/`의 `counts-and-reports.md`, `search-tag-limit.md`, `posts-api.md`, `markup.md`, `rate-limits.md`에 있다. 이번 조사에서 새로 확인한 세 가지(아티스트 페이지 마크업, 네이티브 툴팁, `approver_id`가 비는 경우)는 `markup.md`, `posts-api.md`, `log.md`에 적어 브랜치에 커밋했다.

### 내 스크립트

| 무엇 | 어디 (Danbooru-Insights) | 가져올 점 |
|---|---|---|
| 태그 카드: 업로더 랭킹 hover 카드 | `src/ui/tag-rank-card.ts`, `src/core/tag-uploader-rank.ts`, `docs/dashboard.md` "Tag cards" | **가장 가까운 레퍼런스.** 마우스 300ms 머무르면 열림, 링크와 카드를 모두 벗어나면 150ms 뒤 닫힘, 키보드 포커스는 즉시, 터치는 첫 탭에 카드, 둘째 탭에 이동. Escape는 카드만 닫음. 카드를 팝오버 안에 넣어(`cardHost`) 바깥 클릭 처리와 충돌하지 않게 함 |
| 두 번 탭 규칙 | `src/ui/two-step-tap.ts`, `docs/styling.md` "Taps" | 터치 판별은 `(hover: none)`. `maxTouchPoints`로 판별하면 터치 모니터가 달린 PC가 폰 UI를 받는다. 힌트 문구 "Tap again to open" |
| 뒤로 가기로 팝오버 닫기 | `src/ui/back-entry.ts` | 폰의 뒤로 가기가 페이지가 아니라 팝오버를 닫게 하는 history 항목. 선택 사항 |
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
- `deltarune`은 `utdr_(toby_fox)`를 포함한다. 같은 4개가 두 번 세어지므로 상위(우산) 작품을 빼야 한다.
- 브라우저처럼 보이는 User-Agent로 보낸 curl은 Cloudflare 챌린지(403)를 받았고, 기본 User-Agent는 통과했다. 빌드 스크립트는 지금의 User-Agent를 유지한다.

## 3. 설계

### 3.1 데이터: cron에서 포스트를 훑는다

`build-bounty.mjs`에 단계 4d를 더한다. 아티스트마다:

1. `/posts.json?tags=<artist> status:any&limit=200&only=id,created_at,uploader_id,approver_id,is_deleted,tag_string_copyright`를 `page=b<가장 낮은 id>`로 끝까지 읽는다. 200개보다 짧은 페이지가 마지막이다.
2. 읽은 포스트에서 계산한다(네트워크 없는 순수 함수 하나):
   - 업로더별 수: 전체, 그리고 등록 시각 이후.
   - 등록한 Approver마다 `approved`(`approver_id`가 그 사람)와 `uploaded`(`uploader_id`가 그 사람). Approver의 id는 빌드 스크립트가 이미 갖고 있다(`userMap`).
   - 등록 이후 포스트 수와 그중 삭제된 수.
   - 작품별 수(`tag_string_copyright`).
3. 모든 아티스트를 마친 뒤 한 번씩: 등장한 업로더 id의 이름과 레벨(`/users.json?search[id]=…`, 기존 `fetchUsers`), 등장한 작품의 포함 관계(`/tag_implications.json?search[antecedent_name_comma]=…`). 같은 아티스트 목록 안에 자신을 포함하는 작품이 있으면 그 상위 작품을 뺀다.

**요청 수**: 아티스트당 `ceil(포스트 수 / 200)`회. 지금은 9회 + 2회다. 동시 5개(기존 `POSTS_COUNT_CONCURRENCY`)를 유지한다.

**상한**: 태그의 `post_count`가 2,000을 넘으면 전체를 훑지 않는다.

| | 2,000 이하 | 2,000 초과 |
|---|---|---|
| 등록 이후 수와 랭킹 | 전체 훑기에서 | `<artist> date:>=<등록 전날>`만 훑어서(역시 2,000개까지) |
| 전체 랭킹 | 전체 훑기에서 | 없음(`null`). 카드는 "unknown"과 Full ranking 링크를 보여준다 |
| 주력 작품 | 전체 훑기에서 | `/related_tag.json` 1회 |
| Approver 승인/업로드 | 전체 훑기에서 | `/counts/posts.json` 2회(`approver:<name>`, `user:<name>`) |

`date:`는 보는 사람의 시간대(익명은 미국 동부)로 읽히므로 하루 넉넉히 받아 `created_at`으로 다시 거른다.

**결정성**: 기존 규칙 그대로다. 훑기는 병렬로 받고, 계산과 직렬화는 정렬된 순서로 한다. 랭킹은 수 내림차순, 같으면 id 오름차순. 이미 `post_count_at_build`가 매번 바뀌므로 커밋 빈도는 늘지 않는다.

**실패**: 한 아티스트의 훑기가 실패하면 그 아티스트의 `stats`는 `null`이다. 0으로 쓰지 않는다. 다음 실행(8시간 뒤)이 다시 시도한다.

### 3.2 `bounty.json`에 더하는 필드

추가만 하므로 `schema_version`은 1로 둔다. 새 스크립트가 예전 캐시로 2시간 동안 빈 칸을 보이지 않도록 `CACHE_KEY`는 `v3`로 올린다.

```jsonc
{
  "users": {                       // 랭킹과 Approver에 나온 사람, id 순
    "604696": { "name": "Haruuspex", "level": 37 }
  },
  "artists": {
    "0n1ku56": {
      // 기존 필드는 그대로
      "stats": {                   // 못 만들었으면 null
        "posts": 20,               // 훑은 수(status:any). 상한 초과면 null
        "since": { "posts": 17, "deleted": 0 },
        "copyrights": [["omori", 16], ["deltarune", 4]],   // 많은 순, 5개까지
        "approver_activity": { "Haruuspex": { "approved": 0, "uploaded": 15 } },  // 기존 approvers의 이름이 키
        "uploaders": {
          "count": 5,                                      // 서로 다른 업로더 수
          "all": [[604696, 15], [1428520, 2]],             // 10명까지. 상한 초과면 null
          "since": [[604696, 14], [1428520, 2]]            // 10명까지
        }
      }
    }
  }
}
```

`since`의 값은 모양을 보이는 예시다. 크기는 아티스트당 0.5~0.9KB쯤 늘 것으로 본다.

### 3.3 스레드 팝오버

**넓은 화면(661px 이상)**: 열은 그대로 두고 행을 두 줄로 쓴다. 새 열을 더하지 않으므로 폭 765px를 유지한다.

```
NAME                 POSTS        APPROVER                    REGISTERED   STATE
0n1ku56  [▦]         20 (+18)     Haruuspex                   2026-12-14   ● Active
omori +1             17 since     approved 0 · uploaded 15
```

- 첫째 열의 둘째 줄: 주력 작품 1개와 나머지 수(`+1`). 작품 이름은 `/posts?tags=<artist> <copyright>` 검색 링크(태그 2개, 익명 한도 안). `title`에 전체 목록과 수.
- Posts의 둘째 줄: 등록 이후 수.
- Approver의 둘째 줄: 첫 Approver의 승인 수와 업로드 수. 여러 명이면 `title`에 모두.
- `stats`가 `null`이면 둘째 줄은 `—` 하나.
- Name 열에 `min-width`를 주고, 표는 `min-width`를 넘지 못하면 가로 스크롤 대신 목록형으로 넘어가게 분기를 잡는다.

**좁은 화면(660px 이하)**: 같은 DOM을 CSS grid로 목록형 행으로 바꾼다. `thead`는 숨긴다(정렬 버튼이 열 이름을 대신한다).

```
┌──────────────────────────────────────┐
│ Bounty Artist List (9)             × │
│ ☐ Hide completed                     │
│ [ Name | Count | Approver | Date ▼ ] │
├──────────────────────────────────────┤
│ 0n1ku56  [▦]                ● Active │
│ omori +1                             │
│ 20 posts (+18) · 17 since 2026-12-14 │
│ Haruuspex · approved 0 · uploaded 15 │
├──────────────────────────────────────┤
│ 0 ebj  [▦]                  ● Active │
│ …                                    │
└──────────────────────────────────────┘
```

- 팝오버는 `position: fixed`, 좌우 8px 여백, `max-height: 85dvh`, 뒤에 반투명 배경. 배경 탭과 ×로 닫는다. 지금의 `absolute`는 페이지와 함께 스크롤되어 폰에서 놓치기 쉽다.
- 정렬 버튼은 한 줄을 4등분, 높이 36px. 닫기와 체크박스 영역도 36px(`@media (pointer: coarse)`).
- 팝오버에서 `touchstart` / `touchend`의 전파를 막아 포럼 토픽의 스와이프 넘기기가 팝오버 안의 제스처에 반응하지 않게 한다.

**업로더 랭킹 카드**: 아티스트 이름 링크에 붙는다.

```
┌ Top uploaders · 0n1ku56 ─────────┐
│ 1  Haruuspex            15   75% │
│ 2  KleptoMori            2   10% │
│ 3  …                             │
│ 5 uploaders · 20 posts           │
│ Full ranking →                   │
└──────────────────────────────────┘
```

| 입력 | 동작 |
|---|---|
| 마우스 | 300ms 머무르면 열림. 이름과 카드를 모두 벗어나면 150ms 뒤 닫힘 |
| 키보드 | 포커스하면 바로 열림(`aria-describedby`). Escape는 카드만 닫고 팝오버는 남는다 |
| 터치 | 첫 탭에 카드, 같은 이름이나 카드를 다시 탭하면 아티스트 페이지로. 다른 곳을 탭하거나 스크롤하면 닫힘. 카드에 "Tap again to open" |

- 카드는 팝오버 요소 안에 넣는다. 바깥 클릭 처리와 포커스 트랩이 카드를 팝오버의 일부로 본다.
- 이름은 `a.user.user-<level>` + `data-user-id`로 만든다. 데스크톱에서는 네이티브 유저 툴팁이 따라온다. 우리 카드(z-index 9999)와 tippy(같은 9999)의 겹침 순서는 확인이 필요하다.
- "Full ranking"은 `/reports/posts?search[tags]=<artist>&search[group]=uploader&search[from]=2005-01-01`. `data-current-user-id`가 `null`이면 숨긴다.
- `uploaders.all`이 `null`(상한 초과)이면 "Too many posts to rank here."와 Full ranking 링크.

### 3.4 아티스트 페이지

- **경로**: `@match https://danbooru.donmai.us/artists/*`를 더하고, `getActiveModule()`은 `/artists/<숫자>`만 받는다(`/artists`, `/artists/new`, `/artists/<id>/edit` 제외).
- **아티스트 찾기**: `#c-artists #a-show a.heading`의 href에서 `tags` 값을 읽는다. 링크의 글자는 밑줄이 공백으로 바뀐 이름이라 쓰지 않는다. `data.artists[name]`에 없으면 아무것도 붙이지 않는다.
- **버튼**: `span.post-count` 뒤에 기존 초록 마크(`BOUNTY_MARK_SVG`)를 버튼으로. 완료된 아티스트는 흐린 색. `aria-haspopup="dialog"`, `aria-expanded`.
- **카드**: 버튼 아래 팝오버. 660px 이하에서는 스레드 팝오버와 같은 고정 패널.

```
┌ Upload Bounty ──────────────── ● Active  × ┐
│ Registered 2026-12-14 by Haruuspex   →post │
│                                            │
│ 17 posts since then   (20 in all, +18/30d) │
│ Main works  omori 16 · deltarune 4         │
│ Haruuspex   approved 0 · uploaded 15       │
│                                            │
│ Top uploaders   [ Since registered | All ] │
│ 1  Haruuspex            14                 │
│ 2  KleptoMori            2                 │
│                                            │
│ Bounty Thread →          Full ranking →    │
└────────────────────────────────────────────┘
```

- 랭킹은 "등록 이후"가 먼저다. 이 페이지의 질문이 "바운티가 걸린 뒤 누가 올렸나"이기 때문이다.
- Approver가 여러 명이면 한 줄씩.
- Danbooru-Insights의 분석 버튼(`#tag-analytics-btn`)이 같은 줄(`.post-count`의 부모)에 붙는다. 두 버튼의 순서와 간격을 실제 화면에서 확인한다.

### 3.5 공통

- **팝오버 틀**: 지금의 열기/닫기/Escape/포커스 트랩/바깥 클릭은 `forum*` 전역 상태에 묶여 있다. 아티스트 카드도 같은 동작이 필요하므로 작은 틀 하나(`openPopover({anchor, build, onClose})`)로 뽑아 둘이 쓴다. 포럼 쪽 동작이 바뀌면 안 된다.
- **표시 함수**: 통계 줄(주력 작품, Approver 활동, 등록 이후 수)과 랭킹 목록은 한 번만 만들고 스레드 팝오버, 랭킹 카드, 아티스트 카드가 같이 쓴다.
- **예전 데이터**: `stats`나 `users`가 없는 캐시는 지금처럼 `—`로 보인다(`projectForumArtists`의 방식).
- **CSS**: 접두어 `ubm-`, 변수 `--ubm-bt-*`. 새 규칙도 다크 테마 세 가지(`dark`, `halloween_night`, `christmas_night`)에 넣는다. CSS 주석에 백틱을 쓰지 않는다.
- **원칙 유지**: 스크립트는 Danbooru API를 부르지 않는다. README의 Privacy 문단은 그대로 참이다.

## 4. 확인이 필요한 결정

각 항목의 첫 번째가 권장이다.

| # | 결정 | 권장 | 다른 선택 | 이유 |
|---|---|---|---|---|
| N1 | 새 데이터의 원천 | cron이 포스트를 훑어 `bounty.json`에 넣는다 | 스크립트가 Danbooru 페이지에서 직접 요청 | 지금의 원칙(스크립트는 API를 부르지 않음)과 README의 약속을 지킨다. 리포트는 로그인이 필요하고, Firefox의 유저스크립트 `fetch`는 쿠키 없이 나가 익명으로 처리된다(`session-and-csp.md`). 단점은 최대 10시간 늦는 것 |
| N2 | Approver 칸의 내용 | 승인 수와 업로드 수 둘 다 | 승인 수만 | Approver 자신의 업로드에는 `approver_id`가 없다. 승인 수만 쓰면 가장 열심히 올린 Approver가 0으로 보인다 |
| N3 | 터치에서 아티스트 이름 탭 | 첫 탭에 랭킹 카드, 둘째 탭에 이동 | 이름 옆에 랭킹 버튼을 따로 둔다 | Danbooru-Insights와 같은 규칙. **지금의 동작(한 번 탭에 새 탭으로 이동)이 바뀐다** |
| N4 | 모바일 팝오버의 형태 | 화면 고정 패널 + 목록형 행 | 지금 위치 그대로 두고 행만 목록형 | 폰에서는 제목 아래에 붙은 팝오버가 스크롤과 함께 사라진다 |
| N5 | 아티스트 카드의 형태 | 버튼을 누르면 뜨는 팝오버 | 요약 아래에 항상 보이는 카드 | 요청이 "버튼을 띄우고"였고, 페이지의 원래 내용을 밀어내지 않는다 |
| N6 | 완료된(취소선) 아티스트 | 아티스트 페이지에도 흐린 버튼과 카드를 보여주고 통계도 계속 만든다 | 진행 중인 아티스트만 | "등록 이후 몇 개"가 가장 의미 있는 것이 완료된 경우다 |
| N7 | 주력 작품 | 다른 작품에 포함되는 상위 작품을 빼고, 행에는 1개와 `+N` | 그대로 많은 순 | `deltarune`과 `utdr_(toby_fox)`가 같은 포스트를 두 번 센다 |
| N8 | 릴리스 나누기 | 모바일 수정을 1.0.3으로 먼저, 나머지를 1.1.0으로 | 한꺼번에 1.1.0 | 모바일 수정은 cron 변경 없이 바로 나갈 수 있다 |
| N9 | Danbooru 페이지의 색 | 지금처럼 고정 색 + 다크 테마 목록 | Danbooru의 CSS 변수를 따른다 | 이번 범위를 넓히지 않는다. 테마가 또 늘면 다시 본다 |
| N10 | 정렬 기준 추가 | 넣지 않는다 | "Since"(등록 이후 수) 정렬 버튼 | 폰에서 버튼 네 개가 한 줄에 맞는다. 다섯 개는 좁다 |

## 5. 작업 단계

실행 경로는 프로젝트 규칙대로 적는다. 다섯 파일 미만이고 취약 구역(마운트 생명주기, 빌드 스크립트의 결정성)에 닿으므로 대부분 Direct다.

### Phase 1: 모바일 레이아웃 (1.0.3, 스크립트만)

| # | 작업 | 경로 |
|---|---|---|
| 1.1 | `FORUM_CSS`: 660px 이하에서 행을 grid 목록형으로, `thead` 숨김, Name 열 `min-width` | Direct |
| 1.2 | 660px 이하에서 팝오버를 `position: fixed` 패널로, 배경 요소, `positionForumPopover`가 좁은 화면에서는 좌표를 쓰지 않게 | Direct |
| 1.3 | 헤더 재배치, 정렬 버튼 4등분, `pointer: coarse`에서 36px | Direct |
| 1.4 | 팝오버 안 `touchstart` / `touchend` 전파 차단 | Direct |
| 1.5 | 360 / 412 / 700 / 1280px 측정(하니스), 실제 폰(Firefox Android)과 Safari 확인 | Direct |
| 1.6 | `@version` 1.0.3, README Changelog | Direct |

### Phase 2: cron 통계

| # | 작업 | 경로 |
|---|---|---|
| 2.1 | `fetchArtistPosts(tag, {since})`: 커서로 끝까지, 상한 2,000 | Direct |
| 2.2 | `computeArtistStats(posts, entry, approverIds)`: 순수 함수. 랭킹 둘, 등록 이후, Approver 활동, 작품 수 | Direct |
| 2.3 | 작품 포함 관계 조회와 상위 작품 제거 | Direct |
| 2.4 | 업로더 id의 이름/레벨 조회, 최상위 `users` | Direct |
| 2.5 | 상한 초과 경로(`related_tag`, `counts`, 등록 이후만 훑기) | Direct |
| 2.6 | `serialize`: `stats`와 `users`를 정렬해 넣기 | Direct |
| 2.7 | 로컬에서 두 번 실행해 바이트가 같은지, 실패한 아티스트가 `null`인지 확인 | Direct |
| 2.8 | `docs/danbooru`의 Used by(`posts-api.md`, `counts-and-reports.md`, `pagination.md`, `tags-and-wiki.md`) | Delegate (Sonnet) |

`update-bounty.yml`의 push 조건에는 브랜치 제한이 없어, `scripts/**`를 바꾼 push는 기능 브랜치에서도 워크플로를 돌리고 그 브랜치의 `bounty.json`을 커밋하게 되어 있다(실제로 그런지는 첫 push에서 확인). 스크립트는 `main`의 파일을 읽으므로, Phase 2가 `main`에 들어간 뒤 첫 cron이 돌아야 실제 화면에 새 값이 보인다.

### Phase 3: 스크립트 공통

| # | 작업 | 경로 |
|---|---|---|
| 3.1 | `CACHE_KEY` v3, `projectForumArtists`에 `stats` / `users` 읽기(없으면 `null`) | Direct |
| 3.2 | 팝오버 틀을 `forum*` 상태에서 분리 | Direct |
| 3.3 | 유저 링크(`a.user.user-<level>`), 통계 줄, 랭킹 목록 만드는 함수 | Direct |

### Phase 4: 스레드 팝오버

| # | 작업 | 경로 |
|---|---|---|
| 4.1 | 행의 둘째 줄: 주력 작품, 등록 이후 수, Approver 활동 (넓은 화면과 목록형 모두) | Direct |
| 4.2 | 랭킹 카드: 마우스, 포커스, Escape | Direct |
| 4.3 | 랭킹 카드: 터치 두 번 탭, 스크롤과 바깥 탭으로 닫기 | Direct |

### Phase 5: 아티스트 페이지

| # | 작업 | 경로 |
|---|---|---|
| 5.1 | `@match`, `getActiveModule()`의 `/artists/<숫자>` 분기, `initArtist` / `cleanupArtist` | Direct |
| 5.2 | 이름 읽기와 조회, 버튼 마운트(5초 관찰 후 포기, 기존 방식) | Direct |
| 5.3 | 카드: 등록 정보, 수, 주력 작품, Approver 활동, 랭킹 탭, 링크 | Direct |
| 5.4 | Danbooru-Insights 버튼과 함께 있을 때 확인 | Direct |

### Phase 6: 릴리스 (1.1.0)

| # | 작업 | 경로 |
|---|---|---|
| 6.1 | `@version` 1.1.0, `@description` | Direct |
| 6.2 | README: Where You'll See It(아티스트 페이지), 팝오버 설명, FAQ, Changelog | Delegate (Sonnet) |
| 6.3 | `CLAUDE.md`: 구조 표, 스키마 필드, 아티스트 모듈, Turbo 설명 바로잡기 | Direct |
| 6.4 | 네 사이트 수동 확인 + 아티스트 페이지 | Direct |

## 6. 검증

### 게이트

기존 G1a(스크립트 구문), G1b(빌드 스크립트 구문), G2(헤더), G3a~G3c(수동 확인), G4(cron 왕복)에 더한다.

| # | 확인 | 방법 |
|---|---|---|
| G3d | 아티스트 페이지 | 목록에 있는 아티스트, 완료된 아티스트, 목록에 없는 아티스트의 `/artists/<id>` |
| G5 | 빌드 결정성 | 빌드 스크립트를 두 번 돌려 출력이 같은지 |

### 시나리오

| # | 화면 | 기대 |
|---|---|---|
| V_m_1 | 스레드 팝오버, 360px | 가로 스크롤 없음, 글자가 겹치지 않음, 모든 행이 한 화면 폭 안 |
| V_m_2 | 같은 화면, 정렬과 Hide completed | 36px 이상, 한 번 탭에 반응 |
| V_m_3 | 팝오버 안에서 가로로 밀기 | 포럼 페이지가 넘어가지 않음 |
| V_m_4 | 700px, 1280px | Name 열이 이름을 보여줄 만큼 넓음 |
| V_st_1 | `stats`가 있는 행 | 주력 작품, 등록 이후 수, Approver 활동이 `bounty.json`과 같음 |
| V_st_2 | `stats`가 `null`이거나 예전 캐시 | `—`, 오류 없음 |
| V_rk_1 | 이름에 마우스 | 300ms 뒤 카드, 카드로 옮겨가도 유지 |
| V_rk_2 | 이름을 탭(폰) | 카드가 뜨고 이동하지 않음. 다시 탭하면 이동 |
| V_rk_3 | 카드가 열린 채 Escape | 카드만 닫힘 |
| V_ar_1 | 바운티 아티스트의 페이지 | 버튼, 카드의 값이 스레드 팝오버의 같은 아티스트와 같음 |
| V_ar_2 | 목록에 없는 아티스트 | 아무것도 붙지 않음 |
| V_ar_3 | Danbooru-Insights와 함께 | 두 버튼이 겹치지 않음 |
| C8 | cron | 한 아티스트의 훑기를 실패시키면 그 아티스트만 `stats: null` |

### 개발용 하니스 (선택)

로그인이나 Tampermonkey 없이 팝오버를 띄워 볼 수 있다. 이번 재현에 쓴 방법이다.

```js
const {chromium} = require('playwright');
const fs = require('fs');
const script = fs.readFileSync('UploadBountyHelper.user.js', 'utf8');
const bounty = fs.readFileSync('data/bounty.json', 'utf8');
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<body data-current-user-theme="dark"><div id="c-forum-topics"><div id="a-show">
<h1>Upload Bounty Thread</h1></div></div>`;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport: {width: 360, height: 760}});
  await page.route('**/*', r => r.fulfill({contentType: 'text/html', body: html}));
  await page.addInitScript(b => {
    window.GM_xmlhttpRequest = o => setTimeout(() => o.onload({status: 200, response: b}), 0);
  }, bounty);
  await page.goto('https://danbooru.donmai.us/forum_topics/24186');
  await page.addScriptTag({content: script});
  await page.click('.ubm-bt-trigger');
  await page.screenshot({path: 'popover-360.png'});
  await browser.close();
})();
```

스텁에는 Danbooru의 CSS가 없다. `box-sizing`과 Danbooru의 버튼/링크 규칙은 실제 페이지에서 다시 확인한다. 아티스트 페이지도 `#c-artists #a-show`와 `a.heading`을 넣은 스텁으로 같은 식으로 볼 수 있다.

## 7. 범위 밖

- `/posts?tags=<artist>`의 아티스트 요약과 위키 페이지에도 버튼 붙이기. 같은 컴포넌트라 나중에 쉽게 더할 수 있다.
- Pixiv / X 마크에 통계 붙이기.
- 스크립트에서 실시간으로 다시 세기(새로 고침 버튼).
- Danbooru-Insights의 `#c-artists #a-show h1` 선택자 고치기. 대체 경로로 동작하고 있고, 다른 저장소의 일이다.
