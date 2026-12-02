# Highlight Important Tags — 작업 문서

> `TASK.md`(영문)의 한국어판입니다. 내용이 다르면 `TASK.md`가 기준입니다.

상태: **계획 완료, 구현은 아직 시작하지 않음.** 이 파일이 작업 계획입니다.
[Phase 0](#phase-0--실현-가능성-확인-가장-먼저)부터 시작합니다. 나머지 계획이 그 결과에 달려 있습니다.

용어: **지정** = 태그 하나에 붙인 중요 표시. **업로더 지정** = 업로더 칸에 있는 지정(자물쇠).
**일반 지정** = 일반 칸에 있는 지정(별). **잠든 지정** = 태그가 포스트에서 빠져서 저장만 되어 있고
보이지 않는 지정.

## 1. 무엇을 만드는가

Danbooru 포스트 페이지(`/posts/{id}`)용 Tampermonkey 유저스크립트입니다. 유저가 포스트의 태그 몇 개를
**중요 태그**로 지정하고("이 포스트에 이 태그는 꼭 필요하다", "이 포스트를 가장 잘 설명하는 태그다"),
스크립트를 쓰는 모두에게 그 태그가 하이라이트되어 보입니다.

기능 자체는 작습니다. 어려운 부분은 지정이 **유저 간에 공유**되고, 누가 무엇을 바꿀 수 있는지 규칙이
있다는 점입니다. 그래서 공유 저장소와, 요청한 사람이 누구인지 확인할 방법이 필요합니다.

### 규칙 (확정)

| 규칙 | 결정 |
|---|---|
| 포스트당 지정 수 | 최대 10개: **업로더 3칸 + 일반 7칸**. |
| 업로더 칸 | 그 포스트의 업로더만 추가·해제할 수 있습니다. 다른 사람은 건드릴 수 없습니다. |
| 일반 칸 | 위키 방식: 인증된 유저 누구나 추가할 수 있고, 남이 추가한 지정도 해제할 수 있습니다. 모든 변경은 기록됩니다. |
| 업로더와 일반 칸 | 업로더도 다른 유저처럼 일반 칸을 쓸 수 있습니다(업로더는 최대 3 + 7개에 관여 가능). |
| 태그당 지정 하나 | 한 포스트에서 태그 하나는 한 번만, 한 종류의 칸에만 지정됩니다. |
| 지정된 태그가 포스트에서 제거됨 | 태그가 없는 동안 지정은 보이지 않습니다. 업로더 지정은 유지되고 태그가 돌아오면 다시 보입니다. 일반 지정은 버려집니다. 업로더 지정이 이렇게 숨겨진 동안에는 업로더에게만 알려줍니다. 상세와 미정 사항: 5장 "지정된 태그가 포스트에서 빠졌을 때" (O10). |
| 지정 전환 | 업로더는 자기 업로더 지정을 일반 지정으로, 일반 지정을 업로더 지정으로 바꿀 수 있습니다. 옮겨갈 쪽에 빈 칸이 있어야 합니다. 다른 사람은 전환할 수 없습니다. |
| 되돌리기와 이력 | 자신이 해제한 태그를 1시간 안에 다시 지정하면 원래대로(지정자, 날짜, 종류) 복원됩니다. 이력은 Danbooru의 post versions처럼 유저별·1시간 단위로 병합해서 보여주고, 저장된 기록 자체는 병합하지 않습니다 (5장 "1시간 창"). |
| 두 종류의 모양 | 일부러 다르게: 일반 지정은 별과 한 가지 색, 업로더 지정은 자물쇠와 다른 색 (7장). |
| 조회 | 스크립트를 쓰는 누구나, 로그인 여부와 무관. |
| 저장소 | Cloudflare Workers + D1, 스크립트 작성자가 운영. |
| 본인 확인 | 유저가 자기 자신에게 DMail을 보내고, 백엔드가 Danbooru를 통해 확인 (4장). |

### 아직 미정인 결정 (기본값을 정해 둠, 자유롭게 변경 가능)

| # | 질문 | 이 계획의 기본값 |
|---|---|---|
| O1 | 어떤 태그 카테고리를 지정할 수 있나? | 포스트의 모든 태그. 대안: GroupingTags처럼 general + character만. |
| O2 | 태그 목록 맨 위에 중요 태그를 모아 보여주는 블록도 둘까? | v1에는 없음. 제자리 하이라이트만. 상단 블록은 추가하기 쉽고(Phase 5) 태그가 70개 넘는 포스트에서 유용합니다. |
| O3 | 누가 지정했는지 보여줄까? | 예: 툴팁에 유저 id와 날짜. Danbooru의 태그 이력과 같은 수준. |
| O4 | 쓰기에 추가 조건(계정 나이, 등급)을 둘까? | Danbooru 가입 7일 이상, 인증 시 확인. 없으면 차단된 유저가 새 계정으로 바로 돌아옵니다. |
| O5 | 유저별 횟수 제한 | 6장의 표. |
| O6 | 로그인 토큰 수명 | 브라우저당 90일, 이후 재인증. |
| O7 | 누가 관리하나? | 관리자 한 명(스크립트 작성자), Worker 설정에 Danbooru 유저 id로 지정. 도와줄 사람을 위한 moderator 역할은 나중에. |
| O8 | 관리자 알림 | 매시간 점검해서 Discord 웹훅으로 전송. 웹훅 URL을 설정하지 않으면 꺼져 있음. |
| O9 | 유저 신고 | v1에는 없음. 신고는 포럼 스레드나 GitHub 이슈로. |
| O10 | 태그가 포스트에 없는 동안 업로더 지정이 칸을 계속 차지하나? | 예. 업로더는 3개를 넘게 갖지 않으며, 칸이 필요하면 잠든 지정을 교체합니다. 대안: 칸을 비우고, 태그가 돌아오면 4번째를 허용한 뒤 업로더가 다음 방문 때 정리. |

## 2. 확인한 것

Danbooru 소스: 포크 `AkaringoP/danbooru`, 커밋 `bbd9f400e7607da991527aa487f37ace46f75c50`
(2026-11-11). 라이브 사이트는 2026-12-01에 `X-Git-Hash: 900e4e94e28527b2dec0c53d269a404b6da674b4`를
돌려줬고 이는 포크보다 최신입니다. **라이브** 표시가 있는 항목은 익명 요청으로 라이브에서도 확인했습니다.

| 사실 | 근거 |
|---|---|
| 포스트 페이지의 `<body>`에 `data-post-id`, `data-post-uploader-id`, `data-current-user-id`(로그아웃 시 `"null"`), `data-current-user-name`, `data-current-user-level`이 있음. | **라이브**, `app/helpers/application_helper.rb` |
| 사이드바 마크업: `section#tag-list > div.categorized-tag-list > ul.{artist,copyright,character,general,meta}-tag-list > li.flex.tag-type-N[data-tag-name]`. 각 `li`는 `?` 위키 링크 span, 그다음 `a.search-tag`와 `span.post-count`가 든 span으로 구성. | **라이브**, `app/components/categorized_tag_list_entry_component/` |
| `GET /posts/{id}.json?only=id,uploader_id,tag_string`은 로그인 없이 동작하고 `uploader_id`를 돌려줌. | **라이브** |
| 같은 요청은 익명 유저에게 숨겨진 포스트에도 응답함. 파일 URL과 `md5`만 빠짐. | `app/policies/post_policy.rb` (소스만) |
| 모든 응답에 `Access-Control-Allow-Origin: *`가 붙음. | **라이브**, `app/controllers/application_controller.rb` (`add_headers`) |
| CSP `connect-src`가 Danbooru 자체 호스트만 허용하므로 페이지의 `fetch()`로는 백엔드를 호출할 수 없음. 스크립트는 `GM_xmlhttpRequest` + `@connect`를 써야 함. | `config/initializers/content_security_policy.rb` |
| Turbo 같은 클라이언트 측 페이지 전환이 없음. 포스트 하나당 페이지 로드 한 번. | `package.json`, `app/javascript` |
| `uploader_id`는 바뀌지 않음. | `app/models/post.rb` |
| 태그 이름은 최대 170자. | `app/logical/tag_name_validator.rb` |
| 자기 자신에게 보낸 DMail은 사본이 하나만 생기고, 처음부터 읽음 상태이며(알림 없음), 스팸 검사를 건너뜀. | `app/models/dmail.rb` (`create_split`, `autoreport_spam`) |
| DMail의 JSON에는 서명된 id인 `key`가 포함됨. `GET /dmails/{id}.json?key={key}`는 **로그인 없이** DMail을 돌려줌(`find_signed!`, `skip_authorization`). 잘못된 key는 403 `InvalidSignature`. | **라이브** (Phase 0 A, 2026-12-02), `app/controllers/dmails_controller.rb`, `app/policies/dmail_policy.rb` |
| DMail 생성은 밴·제한 상태가 아닌 Member 이상만 가능. 한도: 하루 넘게 전에 DMail을 보낸 적 있는 유저는 분당 1통(연속 5통), 그 외는 2분당 1통. | `app/policies/dmail_policy.rb`, `app/policies/application_policy.rb` (`unbanned?`) |
| API 키는 개별 동작(`controller:action`, 예: `users:profile`)으로 제한할 수 있음. 4장의 대체 방안에서만 사용. | `app/models/api_key.rb` |
| 포스트 수정은, 그 포스트의 직전 버전이 같은 유저의 것이고 1시간이 안 됐으면 그 버전에 병합됨. 유저의 `post_update_count`는 수정할 때마다 1씩 올라가므로, 프로필의 "Post changes"가 그 유저의 post version 수보다 큼. | `app/models/post.rb` (`merge_version?`, `create_new_version`) |

로그인 계정이나 배포된 Worker가 필요해서 아직 확인하지 못한 것은 Phase 0을 보세요.

### 포럼의 선례 (topic #8502, "Danbooru (etc...) userscripts")

- **topic #28983** ("[Feature Suggest] Highlighting important tags", 2024-09-26)은 작성자가 Danbooru에 이
  기능을 직접 제안한 글로, 포스트당 3–5개 태그를 하이라이트하자는 내용입니다. 답글은 없습니다. 이 스크립트는
  그 제안을 실제로 동작하게 만든 것입니다(10장).

- **Danbooru Profile Customizer** (forum #481197, Andrecnuuy, 2026-11-22)는 사용자 간에 데이터를
  공유하는 유일한 스크립트입니다. Cloudflare Worker를 씁니다(`@connect workers.dev`,
  `GM_xmlhttpRequest`). 본인 확인: 유저가 패스키를 요청하면 서버(또는 작성자가 직접)가 Danbooru DMail로
  보내고, 유저가 붙여넣습니다. 스크립트 소스에서 읽은 내용이며 서버 코드는 공개되어 있지 않습니다.
- **Personal Aliases** (topic #38735)를 비롯한 최근의 다른 스크립트는 전부 브라우저에 데이터를
  둡니다(`GM_setValue`, IndexedDB). 공유되는 것은 없습니다.
- forum #464592 (nonamethanks, 2026-09-01): 차단된 요청의 `cf-ray` id를 알려주면 관리자가 유저스크립트를
  위해 Cloudflare 필터를 조정해 줍니다. Danbooru가 Worker의 요청을 막을 경우에 관련 있습니다
  (Phase 0, 확인 C).

### 검토 후 제외한 저장소

| 방안 | 제외 이유 |
|---|---|
| Danbooru 자체 (댓글, 위키, 아티스트 코멘터리, 포럼 글) | 모두에게 보이고 버전이 남음. 데이터베이스로 쓰는 것은 사이트 오남용. |
| 공개 favorite group, 태그당 하나 | 포스트 페이지에 안 보이고 소유권을 Danbooru가 보장하지만, Member는 그룹을 10개까지만 가질 수 있음. |
| GitHub 저장소 + Actions (UploadBountyHelper 방식) | cron으로 만드는 데이터에는 좋음. 여러 유저의 쓰기에는 GitHub 계정이 필요하고 반영에 몇 분이 걸림. 내보내기 대상으로만 남김 (Phase 5). |
| 유저별 Gist (GroupingTags 방식) | 각자 자기 데이터를 소유. 공유 집합이 없고 칸 규칙을 강제할 방법이 없음. |
| Supabase / Firebase | 가능하지만 본인 확인에는 어차피 직접 만든 서버 코드가 필요하고, Supabase는 미사용 무료 프로젝트를 일시정지함. |

## 3. 구조

```
Danbooru 포스트 페이지                    Cloudflare Worker (hit-api)             Danbooru API
────────────────────                    ──────────────────────────             ────────────
HighlightImportantTags.user.js
  조회 ── GM_xmlhttpRequest ──────────▶ GET  /v1/posts/{id}        ── D1
  쓰기 ── GM_xmlhttpRequest + 토큰 ───▶ POST /v1/posts/{id}/tags   ── D1
                                           추가 시: 태그가 포스트에 있는지 확인 ──▶ GET /posts/{id}.json
  인증 (브라우저당 1회, 90일)
    1. 챌린지 요청 ───────────────────▶ POST /v1/auth/challenge
    2. 자기 자신에게 DMail (같은 출처 fetch, CSRF 토큰) ────────────────────────▶ POST /dmails.json
    3. dmail id + key 전달 ───────────▶ POST /v1/auth/verify      ─────────────▶ GET /dmails/{id}.json?key=
                                           서명된 토큰 반환
    4. DMail 삭제 ──────────────────────────────────────────────────────────────▶ PUT /dmails/{id}.json
```

저장소 내 배치:

```
HighlightImportantTags/
  TASK.md                              영문 작업 문서 (기준)
  TASK.ko.md                           이 파일
  HighlightImportantTags.user.js       단일 파일 유저스크립트 (GJS), 이 저장소의 대부분 프로젝트와 같음
  README.md  CLAUDE.md  CHANGELOG.md   Phase 5에서 작성
  server/                              Cloudflare Worker, TypeScript (GTS)
    wrangler.toml
    migrations/0001_init.sql
    src/index.ts                       라우팅, 응답
    src/rules.ts                       칸 규칙 (순수 함수)
    src/store.ts                       D1 읽기·쓰기, 쓰기 하나당 batch 하나
    src/limits.ts                      동결, 차단, 유저별 제한
    src/writes.ts                      쓰기 경로: 토큰, 제한, Danbooru, store
    src/auth.ts                        챌린지, DMail 확인, 토큰
    src/danbooru.ts                    Danbooru 호출 (포스트, DMail, 유저)
    test/*.test.ts                     vitest + @cloudflare/vitest-plugin
    package.json
  test/                                저장한 포스트 페이지를 대상으로 한 유저스크립트 Playwright 검사
```

## 4. 본인 확인: 자기 자신에게 DMail

백엔드는 쓰기 요청을 보낸 Danbooru 유저가 누구인지, 특히 그 포스트의 업로더인지 알아야 합니다.
Danbooru에는 OAuth가 없습니다. 이 계획은 두 가지 사실을 이용합니다. Danbooru는 DMail의 서명된 `key`를
가진 사람에게 그 DMail을 보여주고, 보낸 사람이 X인 DMail은 X만 만들 수 있습니다.

1. 스크립트 → Worker: `POST /v1/auth/challenge {user_id}`. Worker는 챌린지 문자열
   `base64url(user_id . issued_at . HMAC(secret, user_id . issued_at))`로 답합니다. 아무것도 저장하지
   않습니다.
2. 스크립트 → Danbooru, 같은 출처, 페이지의 CSRF 토큰 사용:
   `POST /dmails.json {dmail: {to_id: <자신>, title: "Highlight Important Tags verification", body: "…hit-verify:<challenge>"}}`.
   응답에 DMail의 `id`와 `key`가 들어 있습니다.
3. 스크립트 → Worker: `POST /v1/auth/verify {challenge, dmail_id, dmail_key}`. Worker는 먼저 네트워크
   호출 없이 챌린지와 시도 횟수 제한(아래)을 확인합니다. 그다음 인증 정보 없이
   `https://danbooru.donmai.us/dmails/{id}.json?key={key}`를 조회하고 다음을 요구합니다.
   - `from_id == to_id == owner_id` (자기 자신에게 보낸 DMail. 다른 사람에게 보낸 DMail은 인정하면 안
     됩니다. 받은 사람도 자기 사본의 key를 갖기 때문입니다.)
   - 본문에 챌린지가 있고, 그 HMAC이 유효하며, `user_id`가 `from_id`와 같고, 발급 후 10분 이내일 것
   - `created_at`이 챌린지보다 이전이 아닐 것 (시계 차이 1분 허용)

   이어서 `/users/{id}.json`을 조회해 계정이 7일 이상 됐고 밴 상태가 아닌지 확인하고(O4), 차단 목록을
   확인합니다.

   응답은 `{token, role}`입니다. 토큰은
   `base64url(payload) . base64url(HMAC-SHA256(secret, payload))`이고 `payload = {uid, iat, exp}`입니다.
   `role`은 `"admin"` 또는 `"user"`이며 스크립트가 어떤 컨트롤을 보여줄지만 알려줍니다. Worker는 세션
   테이블을 두지 않습니다.
4. 스크립트는 토큰을 유저 id별로 `GM_setValue`에 저장하고, DMail을 삭제 처리합니다
   (`PUT /dmails/{id}.json {dmail: {is_deleted: true}}`).

유저는 2단계 전에 안내 창을 한 번 봅니다. 스크립트가 본인 계정에서 본인에게 일회용 코드가 담긴 DMail을
보내고 이후 삭제한다는 것을 분명히 알려야 합니다. 그 클릭 없이는 DMail을 보내지 않습니다.

백엔드가 받는 것: 코드만 담긴 DMail 한 통의 key. 비밀번호, API 키, 세션 쿠키는 받지 않습니다. key는
로그에 남기지 않고 저장하지도 않습니다.

### 인증이 실패할 때

시도할 때마다 DMail이 한 통 생기고 Danbooru가 이를 제한하므로, 스크립트는 새 DMail을 보내는 방식으로는
스스로 재시도하지 않습니다.

| 실패 | 의미 | 스크립트 동작 |
|---|---|---|
| DMail 생성이 401 또는 로그인 리다이렉트 | 로그인 안 됨, 또는 세션 종료 | 로그인하라고 안내. 재시도 없음. |
| DMail 생성이 403 | 계정이 밴·제한 상태이거나 Member 미만 | 이 계정은 인증할 수 없다고 안내. 재시도 없음. |
| DMail 생성이 429 | Danbooru의 DMail 한도 | 언제 다시 시도할 수 있는지 안내. |
| 인증이 `502 danbooru_unavailable` 또는 타임아웃 | Worker가 Danbooru에 닿지 못하거나 Worker가 내려가 있음 | **같은** DMail로 다시 확인 요청: 2초, 5초, 15초 뒤 총 3회. 이후 "나중에 다시" 메시지와 함께 중단. |
| 인증이 `403 challenge_expired` | 10분 초과 | 처음부터 다시 하기 제안. |
| 인증이 `403 dmail_rejected` | DMail이 일치하지 않음. 이 스크립트에서는 나오지 않아야 함 | 코드와 신고처 표시. 재시도 없음. |
| 인증이 `403 account_too_new` | O4 | 자격이 생기는 날짜 표시. |
| 인증이 `403 blocked` | 6장 | 사유와 종료일 표시. |
| 인증이 `429 too_many_attempts` | 시도 횟수 제한 | 언제 다시 시도할 수 있는지 안내. |

- 스크립트는 인증 성공 여부와 무관하게 DMail을 삭제 처리합니다.
- 브라우저당 인증 시작은 시간당 3회, 하루 6회까지입니다(`GM_setValue`로 기록). 그 이후에는 안내 창에
  대기 시간만 나오고 버튼이 없습니다.
- 인증하지 못하는 유저도 조회는 계속 됩니다. 영향받는 것은 별 버튼뿐입니다.
- Worker 쪽: IP당 시간당 인증 시도 10회, 주장한 유저 id당 하루 실패 5회까지. Danbooru에 요청하기 전에
  `auth_events`에서 셉니다. 이 엔드포인트로 Worker가 Danbooru를 두드리게 만드는 것을 막습니다.
- 모든 시도는 결과 코드와 함께 기록됩니다. 갑자기 모두가 실패한다면 Danbooru 쪽이 바뀐 것이고, 관리자
  개요 페이지와 시간별 알림에 드러납니다(6장).

자동 경로로 해결되지 않는 유저를 위한 나중 옵션: 관리자가 특정 유저 id용 일회용 활성화 코드를 만들어
Danbooru DMail로 직접 보내고, 유저가 스크립트에 붙여넣습니다. 그 DMail을 받았다는 것 자체가 계정의
증명입니다. v1에는 없습니다.

**Phase 0에서 이 방식이 라이브에서 동작하지 않는 것으로 드러날 경우의 대체 방안:** 유저가
`users:profile`로 제한한 API 키를 만들어 스크립트에 붙여넣고, Worker가 `/profile.json`을 한 번 호출해
유저 id를 확인한 뒤 키를 버립니다. 확실히 동작하지만 수동 단계가 있고, 그 키로는 유저의 비공개 설정
(블랙리스트, 즐겨찾는 태그, 커스텀 CSS)을 읽을 수 있습니다. DMail 확인이 실패하지 않는 한 만들지
않습니다.

## 5. 백엔드

### 테이블 (D1)

```sql
CREATE TABLE important_tags (
  post_id    INTEGER NOT NULL,
  tag        TEXT    NOT NULL,
  slot       TEXT    NOT NULL CHECK (slot IN ('uploader', 'community')),
  user_id    INTEGER NOT NULL,          -- 지정한 사람
  created_at INTEGER NOT NULL,          -- 유닉스 초
  PRIMARY KEY (post_id, tag)
) WITHOUT ROWID;

CREATE TABLE events (                   -- 추가만 하는 이력
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id         INTEGER NOT NULL,
  tag             TEXT    NOT NULL,
  slot            TEXT    NOT NULL,     -- 추가·전환 후의 칸, 해제 전의 칸
  action          TEXT    NOT NULL CHECK (action IN ('add', 'remove', 'move')),
  cause           TEXT    NOT NULL CHECK (cause IN ('user', 'undo', 'prune', 'admin', 'revert')),
  user_id         INTEGER NOT NULL,     -- 행위자; prune은 0
  mark_user_id    INTEGER NOT NULL,     -- 추가·해제된 지정의 소유자; 전환은 전환 전 소유자
  mark_created_at INTEGER NOT NULL,     -- 그 지정 자체의 시각, 해제를 정확히 되돌리기 위함
  created_at      INTEGER NOT NULL
);
CREATE INDEX events_post ON events (post_id, id);
CREATE INDEX events_user ON events (user_id, created_at);

CREATE TABLE blocks (
  user_id    INTEGER PRIMARY KEY,
  reason     TEXT    NOT NULL,          -- 차단된 유저에게 보여줌
  created_by INTEGER NOT NULL,          -- 관리자 유저 id
  created_at INTEGER NOT NULL,
  expires_at INTEGER                    -- NULL: 해제할 때까지
);

CREATE TABLE auth_events (              -- 인증 시도마다 한 줄; 30일 지난 줄은 삭제
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,          -- 챌린지를 발급받은 id
  outcome    TEXT    NOT NULL,          -- 'ok' 또는 오류 코드
  ip_hash    TEXT    NOT NULL,          -- 매일 바뀌는 키로 만든 IP의 HMAC; 시도 횟수 제한 전용
  created_at INTEGER NOT NULL
);
CREATE INDEX auth_events_user ON auth_events (user_id, created_at);
CREATE INDEX auth_events_ip   ON auth_events (ip_hash, created_at);

CREATE TABLE settings (                 -- 현재 키 하나: writes_frozen
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

### 엔드포인트

본문은 전부 JSON입니다. 오류는 `{error: "<code>", message: "<text>"}`이고 HTTP 상태가 그에 맞습니다.
쓰기에는 `Authorization: Bearer <token>`이 붙습니다.

| 엔드포인트 | 인증 | 동작 |
|---|---|---|
| `GET /v1/posts/{post_id}` | 없음 | `{post_id, tags: [{tag, slot, user_id, created_at}], limits: {uploader: 3, community: 7}}` |
| `POST /v1/posts/{post_id}/tags`, `{op: "add", tag, slot}`, 선택적으로 `replace` | 토큰 | 지정 추가. `replace`는 같은 단계에서 버릴 잠든 업로더 지정의 태그. 위 형태로 포스트의 새 상태를 반환. |
| `POST /v1/posts/{post_id}/tags`, `{op: "remove", tag}` | 토큰 | 지정 해제. 새 상태 반환. |
| `POST /v1/posts/{post_id}/tags`, `{op: "move", tag, slot}` | 토큰 | 지정을 다른 종류로 전환. `slot`이 옮겨갈 쪽. 업로더 전용. 새 상태 반환. |
| `GET /v1/posts/{post_id}/history` | 없음 | 포스트의 최근 이력, "1시간 창"대로 병합, 50건. |
| `POST /v1/auth/challenge`, `POST /v1/auth/verify` | 없음 | 4장. |
| `GET /v1/admin/overview?days=7` | 새 관리자 토큰 | 6장. |
| `GET /v1/admin/users/{user_id}` | 새 관리자 토큰 | 그 유저의 집계와 최근 기록. |
| `POST /v1/admin/blocks`, `{user_id, reason, days}` / `DELETE /v1/admin/blocks/{user_id}` | 새 관리자 토큰 | 차단과 해제. `days` 생략 시 해제할 때까지. |
| `POST /v1/admin/reverts`, `{user_id, since, dry_run}` | 새 관리자 토큰 | 그 유저의 `since` 이후 변경을 되돌림. |
| `POST /v1/admin/freeze`, `{on}` | 새 관리자 토큰 | 끌 때까지 모든 유저의 쓰기를 거부 (`503 writes_frozen`). |

태그는 URL이 아니라 본문에 넣습니다. 태그 이름에 `/`, `?`, `#`, `%`가 들어가기 때문입니다.

### 쓰기 규칙 (`src/rules.ts`, 순수 함수, 단위 테스트)

인증된 유저 `A`의 `add(post, tag, slot)`:

1. 쓰기가 동결됐거나(`503 writes_frozen`), 유저에게 만료되지 않은 차단이 있거나(`403 blocked`, 사유와
   종료일 포함), 6장의 제한을 넘었으면(`429 rate_limited`, 제한 이름과 `retry_after` 포함) 거부.
2. `tag`: 소문자, 공백 없음, 1–170자. 아니면 `422 invalid_tag`.
3. Danbooru에서 `uploader_id`와 `tag_string`을 가져옴(`404 post_not_found`,
   `502 danbooru_unavailable`). 태그가 `tag_string`에 있어야 함. 아니면 `422 tag_not_on_post`.
4. 정리(prune): 이 포스트의 **일반** 지정 중 태그가 `tag_string`에 더 이상 없는 것을 삭제하고, 각각을
   cause `prune`의 해제로 기록. 업로더 지정은 절대 정리하지 않음.
5. 이미 지정됨 → `409 already_marked`.
6. `slot == "uploader"`는 `A == uploader_id`여야 함. 아니면 `403 uploader_slot_locked`.
7. 제한은 INSERT 문 안에서 강제해서, 동시에 온 두 요청이 둘 다 통과하지 못하게 함:
   `INSERT INTO important_tags SELECT ?… WHERE (SELECT COUNT(*) FROM important_tags WHERE post_id = ? AND slot = ?) < ?`
   이후 `meta.changes`를 읽음. 0행 → `409 slots_full`.
8. 이력은 같은 `batch()`에서 기록.
9. `replace`가 있을 때(`slot == "uploader"`에만): 지목된 지정은 `A` 소유의 업로더 지정이고 그 태그가
   `tag_string`에 없어야 함. 아니면 `422 invalid_replace`. 그 해제와 추가를 하나의 `batch()`에 넣어서,
   옛 지정만 사라지고 새 지정은 없는 상태가 되지 않게 함.

`A`의 `remove(post, tag)`:

1. 동결, 차단, 제한 확인은 위와 같음.
2. 그런 지정이 없음 → 현재 상태로 응답 (두 번 해제하는 것은 오류가 아님).
3. 업로더 칸: 지정한 유저(곧 업로더)만 가능. 아니면 `403 uploader_slot_locked`. 일반 칸: 인증된 유저
   누구나. 관리자는 어떤 지정이든 해제할 수 있고 cause `admin`으로 기록됨.
4. 삭제하고 기록. 지정의 소유자와 시각을 이력에 복사. Danbooru 요청은 필요 없음.

`A`의 `move(post, tag, slot)`, `slot`은 옮겨갈 쪽:

1. 동결, 차단, 제한 확인은 위와 같음. 전환은 쓰기 1회, 그리고 그 포스트의 그 태그에 대한 변경 1회로
   세지만, 남의 지정 해제로는 세지 않음.
2. 그런 지정이 없음 → `404 not_marked`. 이미 그쪽 칸에 있음 → 현재 상태로 응답.
3. `community`로 (업로더 지정인 경우): `A`가 소유자여야 함. 아니면 `403 uploader_slot_locked`.
   Danbooru 요청은 필요 없음.
4. `uploader`로 (일반 지정인 경우): `add`처럼 포스트를 가져옴. `A`가 `uploader_id`여야 함. 아니면
   `403 uploader_slot_locked`. 태그가 아직 포스트에 있어야 함.
5. 옮겨갈 쪽에 자리가 있어야 함. `add`처럼 확인을 문장 안에 넣음:
   `UPDATE important_tags SET slot = ?, user_id = ? WHERE post_id = ? AND tag = ? AND slot = ? AND (SELECT COUNT(*) … 대상 칸) < ?`
   이후 `meta.changes`를 읽음. 0행 → `409 slots_full`.
6. 지정의 날짜는 유지. 소유자는 `uploader`로 옮길 때 업로더가 되고("업로더 지정은 업로더 소유"라는
   규칙이 유지되어 `remove`에서 조회가 필요 없음), `community`로 옮길 때는 업로더로 남음. 이력에는
   전환 전 소유자를 기록.

전환은 업로더가 해제 후 다른 종류로 다시 지정해서 이미 할 수 있던 일 이상을 주지 않습니다. 한 번에
하고 지정 날짜를 유지할 뿐입니다.

토큰이 유효하지 않거나 만료됐으면 `401 unauthorized`. 스크립트는 토큰을 버리고 다시 인증하도록
요청합니다.

### 지정된 태그가 포스트에서 빠졌을 때

Danbooru에서는 누구나 포스트의 태그를 편집할 수 있으므로, 지정된 태그가 실수로, 이름 변경으로, 또는
고의로 포스트에서 빠졌다가 나중에 돌아올 수 있습니다. Worker는 태그 편집을 지켜보지 않습니다. 포스트의
태그를 보는 것은 `add` 때뿐이고, 스크립트는 페이지를 열 때마다 봅니다. 태그가 포스트에 없는 지정은
**잠든** 상태입니다. 저장은 되어 있지만 보이지 않습니다.

| | 업로더 지정 | 일반 지정 |
|---|---|---|
| 태그가 포스트에 없는 동안 | 잠듦. 업로더의 3칸 중 하나로 계속 셈. | 잠듦. 세지 않음. |
| 그 포스트에 누군가의 다음 `add` | 유지. | 삭제 (정리). |
| 태그가 돌아옴 | 원래 날짜 그대로 업로더 지정으로 다시 보임. | 그 사이 `add`가 없었을 때만 다시 보임. 아니면 그냥 지정 안 된 상태이고 누구든 다시 지정할 수 있음. |
| 완전히 삭제할 수 있는 사람 | 업로더 또는 관리자. | 누구나, 또는 정리. |

둘이 다른 이유: 업로더 지정은 잠겨 있으므로 남의 태그 편집으로 사라져서는 안 됩니다. 정리 대상이라면
포스트에서 태그를 제거하는 것이 잠금을 우회하는 방법이 됩니다. 일반 지정은 어차피 누구나 해제할 수 있고,
잠든 일반 지정은 태그 목록에 클릭할 줄이 없어서 칸을 차지하게 두면 그 칸을 영영 풀 수 없습니다.

잠든 업로더 지정이 칸을 유지하므로 업로더는 3개를 넘게 갖지 않고, 합계는 3 + 7을 넘지 않습니다. 잠든
지정은 업로더에게만 보입니다. 태그 목록 위의 한 줄에 이름이 나오고 "놓아주기" 버튼이 붙습니다(일반
`remove`). 3칸이 모두 차 있고 그중 하나가 잠들어 있을 때 지정 안 된 태그를 누르면 묻습니다. 잠든 지정을
교체할지(`replace`가 붙은 `add` 한 번), 일반 지정으로 추가할지.

누군가 업로더가 지정한 태그를 전부 제거하면 업로더의 지정이 한꺼번에 잠듭니다. 업로더 지정은 하나도
보이지 않고 3칸은 모두 차 있는 상태로 남습니다. 잃는 것은 없습니다. 누가 되돌리든 태그가 포스트에
돌아오면 각 지정이 다시 보이고, 업로더는 다음 방문 때 잠든 지정 줄을 보고 태그를 복구하거나, 지정을
놓아주거나, 교체할 수 있습니다. 어떤 설계도 그런 지정을 태그 목록에 계속 보이게 할 수는 없습니다. 그려질
줄이 사라졌기 때문입니다. 태그 제거는 Danbooru의 태그 편집입니다. 포스트의 태그 이력에 편집자 이름과
함께 남고, 판단은 이 스크립트가 아니라 Danbooru의 몫입니다.

잠든 지정은 업로더만 봅니다(확정). 모두에게 보여주면 정당한 이유로 제거됐을 수 있는 태그를 계속 밀게
됩니다.

O10의 대안(기록용): 태그가 빠지면 칸을 비우고, 돌아온 지정이 4번째가 되게 한 뒤, 업로더가 다음 방문
때 하나를 빼거나 일반 지정으로 돌리게 하는 방식. 그 설계에서는 일반 제한 7이 독립적으로 유지되어야
합니다(4 + 7이 한동안 보일 수 있음). 아니면 업로더의 초과분 때문에 다른 유저가 칸을 잃습니다. 초과
상태가 업로더가 돌아올 때까지 이어지는데 돌아오지 않는 경우가 많아서 채택하지 않았습니다.

나중 옵션: 태그가 alias로 이름이 바뀌어 지정이 잠든 경우, alias를 따라가 지정을 새 이름으로 옮기기.
업로더의 잠든 지정 줄에, 그 포스트의 `/post_versions.json`을 읽어 각 태그를 누가 언제 제거했는지
표시하기.

### 1시간 창

Danbooru는 포스트의 직전 버전이 같은 유저의 것이고 1시간이 안 됐으면 포스트 수정을 그 버전에
병합합니다. 이 아이디어를 여기에 쓸 수 있는 방법 세 가지와 각각에 대한 결정:

1. **되돌리기는 지정을 원래대로 복원 (채택).** 클릭 한 번으로 켜고 끄다 보면 실수로 남의 지정을 해제하게
   되고, 다시 누르면 누른 사람 소유에 새 날짜인 새 지정이 됩니다. 그래서: 유저가 추가하려는 태그의
   마지막 기록이 1시간 안의 본인 해제라면, 그 기록에서 가져온 이전 소유자, 날짜, 종류 그대로 지정이
   돌아오고 cause `undo`로 기록됩니다. 해제된 업로더 지정은 업로더에게만 업로더 지정으로 돌아옵니다.
   그 사이 칸이 찼으면 평소의 `409 slots_full`이 적용됩니다.
2. **이력은 병합해서 표시 (채택).** `GET …/history`는 한 포스트에서 같은 유저의 연속된 기록 중 묶음의
   첫 기록으로부터 1시간 안에 있는 것을 묶어, 묶음당 한 건으로 최종 결과(추가, 해제, 전환된 태그)를
   돌려줍니다. 최종 결과가 없는 묶음(추가 후 해제, 해제 후 되돌리기)은 뺍니다. Danbooru처럼 중간에 다른
   유저의 기록이 끼면 묶음이 끝납니다.
3. **저장된 기록은 병합하지 않음 (미채택).** 클릭 하나는 `events`의 한 줄로 남습니다. 제한, 되돌리기,
   관리자 화면에는 정확한 순서가 필요하고, 모든 집계가 이 같은 줄에서 나오므로 "Post changes"와 post
   version 수의 차이 같은 것이 이 스크립트에는 생기지 않습니다.

6장의 제한에 미치는 영향: 본인이 1시간 안에 되돌린 해제는 "남이 지정한 것 해제"에 세지 않습니다(해제
수에서 되돌리기 수를 뺌). 쓰기 1회, 그리고 그 포스트의 그 태그에 대한 변경 1회로는 여전히 세므로 지정을
끝없이 뒤집을 수는 없습니다.

### 트랜잭션과 동시성

D1이 보장하는 것(Cloudflare 문서, 2026-12-01 검색): 데이터베이스 하나는 한 번에 쿼리 하나를 처리합니다.
문장 하나는 원자적입니다. `db.batch()` 하나에 든 문장들은 하나의 SQL 트랜잭션으로 실행되고, 하나라도
실패하면 전부 롤백됩니다. Worker의 여러 호출에 걸쳐 열려 있는 트랜잭션은 없어서, 서로 다른 두 호출
사이에는 다른 요청이 실행될 수 있습니다. 무료 플랜에서 Worker 호출 한 번은 D1 호출을 50번까지 할 수
있고 batch는 1번으로 셉니다. 문장 하나의 바인드 파라미터는 최대 100개입니다.

여기서 나오는 규칙:

1. **쓰기 하나는 batch 하나.** `important_tags` 변경, 그 `events` 줄, 포스트 상태의 마지막 `SELECT`가
   같은 batch에 들어갑니다. 지정과 이력이 어긋날 수 없고, 반환되는 상태는 변경 직후의 상태입니다.
2. **조건은 Worker 코드가 아니라 SQL 안에.** 앞선 호출에서 한 확인은 쓰기가 실행될 때쯤이면 낡았을 수
   있습니다. 그래서 변경하는 문장마다 자기 조건을 갖습니다. `INSERT`와 전환의 `UPDATE`에는 칸 수,
   `DELETE`에는 "일반 지정이거나 이 유저 소유". 마지막 칸을 두고 경쟁하는 두 유저는 차례로 실행되고
   두 번째는 아무것도 넣지 못합니다.
3. **기록은 변경과 같은 조건으로.** 해제나 전환에서는 batch가 먼저 변경과 같은 `WHERE`로 지정에서
   `INSERT … SELECT`해 이력을 넣고, 그다음 변경합니다. 둘이 같은 줄을 보므로 변경이 일어났을 때에만
   이력이 있습니다. 추가에서는 이력이 INSERT 뒤에 오고, 지정이 이 유저와 이 시각으로 지금 존재할 때만
   기록됩니다.
4. **결과 읽기.** batch 후 변경 문장의 `meta.changes`가 적용 여부를 알려줍니다. 추가에서 0행이면 칸이
   가득 찬 것입니다. 기본 키 충돌(태그가 이미 지정됨)은 그 문장을 실패시키고 batch 전체를 롤백합니다.
5. **Danbooru 요청은 트랜잭션 밖.** Worker는 포스트를 먼저 가져온 뒤 batch를 실행합니다. 포스트의
   태그는 그 직후 바뀔 수 있습니다. 그것은 위의 "잠든" 경우이지 오류가 아닙니다. 정리는 찾아낸 특정
   태그만 대상으로 하므로(`tag IN (…) AND slot = 'community'`) 그 사이 무슨 일이 있었든 옳습니다.
6. **횟수 제한은 batch 전에 세며 근사치.** 한 유저의 동시 요청은 제한을 한두 번 넘길 수 있습니다. 칸
   수와 잠금은 정확하고, 횟수 제한은 그럴 필요가 없습니다.
7. **모든 동작은 반복해도 안전.** 응답이 유실되어 스크립트가 요청을 다시 보내면: 이미 지정된 태그의
   추가는 `409 already_marked`와 현재 상태를, 지정되지 않은 태그의 해제는 상태를, 이미 그쪽에 있는
   지정의 전환은 상태를 돌려줍니다. 스크립트는 셋 다 완료로 처리합니다.
8. **되돌리기는 조각으로 실행.** 수백 개의 지정을 건드릴 수 있습니다. Worker는 `events`에서 변경 계획을
   세운 뒤 약 50문장씩 batch로 적용하고, 각 문장에는 지정이 되돌릴 유저가 남긴 그대로일 것이라는 조건을
   답니다. 요청 한 번은 정해진 양만 처리하고 남은 수를 돌려주며, 관리자 페이지가 남은 것이 없을 때까지
   반복합니다. 같은 조각이 두 번 실행되면 두 번째는 아무것도 바꾸지 않습니다.

쓰기에 대한 모든 응답은 거절을 포함해 포스트의 현재 상태를 담습니다(롤백된 batch 뒤에는 Worker가
`SELECT`를 한 번 더 해서 읽음). 스크립트는 그것으로 다시 그리고 거절을 토스트로 보여주므로, 화면이
낡았던 유저도 무슨 일이 있었는지 알게 됩니다. 두 사람이 같은 순간에 조작하는 경우와 한 사람이 몇 분
전에 연 페이지에서 조작하는 경우 모두 같은 방식으로 처리됩니다.

| 동시에 일어난 일 | 결과 |
|---|---|
| 업로더가 X를 업로더 지정으로, 유저가 Y를 일반 지정으로 추가 | 둘 다 성공. 두 종류는 칸이 따로라 경쟁하지 않음. |
| 둘이 같은 태그를 추가 | 먼저 실행된 쪽이 이김. 다른 쪽은 `409 already_marked`. 유저가 먼저였다면 그 태그는 일반 지정이고, 업로더는 클릭 한 번 더로 전환할 수 있음. |
| 업로더(3칸 사용 중)와 유저가 둘 다 마지막 일반 칸을 노림 | 먼저 쪽이 이기고 다른 쪽은 `409 slots_full`. |
| 업로더가 일반 지정을 업로더 지정으로 전환, 유저가 그것을 해제 | 전환이 먼저: 유저는 `403 uploader_slot_locked`. 해제가 먼저: 업로더는 `404 not_marked`를 받고 태그를 추가하면 됨. |
| 업로더가 업로더 지정을 일반으로 전환, 유저가 7번째 일반 지정을 추가 | 먼저 쪽이 이기고 다른 쪽은 `409 slots_full`. |

스크립트에서는: 낙관적으로 미리 그리지 않고, 태그 줄 하나당 진행 중인 요청은 하나(대기 상태)이며,
목록은 항상 서버가 돌려준 상태로 다시 그립니다. 그래서 두 탭이나 두 유저가 동시에 조작해도 결국 서버가
가진 상태를 보여주게 됩니다.

### 부하

부하는 지정하는 사람의 수가 아니라 **스크립트를 설치한 사람들의 포스트 페이지 조회 수**를 따릅니다.

푸시는 없습니다. Worker는 요청을 보낸 유저에게만 응답하고, WebSocket도 주기적 조회도 없습니다. 다른
유저는 그 포스트 페이지를 다음에 열 때, 어차피 하는 조회 한 번으로 변경을 받습니다. 그래서 클릭 한 번은
그 포스트를 몇 명이 보고 있든 요청 1건입니다. 대가는, 열려 있는 페이지가 새로고침하거나 유저가 뭔가를
누를 때까지 낡은 상태일 수 있다는 점입니다(누르면 응답에 현재 상태가 담겨 옵니다).

| 동작 | 시점 | Worker 요청 | D1 읽은 행 | D1 쓴 행 | Danbooru 요청 |
|---|---|---|---|---|---|
| 조회 | 스크립트가 설치된 상태로 포스트 페이지를 열 때마다 | 1 | 0–10 | 0 | 0 |
| 추가 | 클릭 | 1 | 약 20–50 | 약 4 | 1, Worker에서 |
| 해제 | 클릭 | 1 | 약 10–40 | 약 4 | 0 |
| 전환 | 업로더의 클릭 | 1 | 약 20–50 | 약 4 | `uploader`로 1, `community`로 0 |
| 인증 | 브라우저당 90일에 1회 | 2 | 약 10 | 약 3 | 브라우저에서 2, Worker에서 2 |

무료 플랜 한도(Cloudflare 문서, 2026-12-01 검색): Workers는 하루 10만 요청, 요청당 CPU 10 ms와 외부
요청 50건, 카운터는 00:00 UTC에 초기화, 초과 요청은 Error 1027로 실패. D1은 하루 500만 행 읽기와 10만
행 쓰기, 데이터베이스당 500 MB, 일일 한도를 넘으면 쿼리 실패. 조회가 요청 한도에 닿는 것이 D1 한도가
문제 되는 것보다 훨씬 먼저입니다. 조회 10만 건은 많아야 100만 행 읽기입니다.

| 스크립트 사용자 수 | 각자 하루 200페이지일 때 하루 조회 | 각자 1,000페이지일 때 | 무료 한도 대비 |
|---|---|---|---|
| 1 | 200 | 1,000 | 0.2–1% |
| 10 | 2,000 | 10,000 | 2–10% |
| 100 | 20,000 | 100,000 | 20–100% |
| 500 | 100,000 | — | 한도 도달 |

쓰기: 100명이 하루 50번씩 바꾸면 5,000번, 약 2만 행 쓰기로 한도의 5분의 1입니다. 저장: 지정 하나당
이력 포함 약 150–300바이트라, 100만 건이 무료 500 MB에 들어갑니다.

한도를 넘으면 스크립트는 초기화 때까지 하이라이트를 보여주지 않고 버튼을 비활성화합니다. Danbooru 페이지
자체는 계속 동작해야 합니다(Phase 2, 3에서 다룸).

### 저장 데이터의 증가

`important_tags`는 상한이 있습니다. 포스트당 최대 10줄, 줄당 약 70바이트입니다. `auth_events`는 30일에서
잘립니다. 끝없이 늘어나는 것은 `events`뿐이고, 클릭 한 번에 한 줄, 인덱스 두 개를 포함해 약 150바이트로
추정합니다(추정치이며 Phase 1에서 생성한 데이터로 실측). 무료 500 MB 중 400 MB를 쓸 수 있다고 보면 약
270만 번의 클릭입니다.

| 활동 유저 × 하루 클릭 | 하루 클릭 | 연간 증가 | 400 MB 도달까지 |
|---|---|---|---|
| 10명 × 20회 | 200 | 약 11 MB | 수십 년 |
| 100명 × 20회 | 2,000 | 약 110 MB | 약 4년 |
| 100명 × 50회 | 5,000 | 약 270 MB | 약 1년 반 |
| 500명 × 20회 | 10,000 | 약 550 MB | 약 9개월 |

저장 용량은 가장 먼저 닿는 한도가 아닙니다. 유저가 수백 명이면 하루 10만 요청이 먼저 바닥나고(위의 표),
데이터베이스가 차는 것은 그보다 한참 뒤입니다.

저장 용량이 가까워지면: 1년 넘은 기록은 공개 이력에만 필요하므로 파일로 내보내고 삭제합니다(제한은 하루,
되돌리기는 1시간, 관리자 되돌리기는 최근 기간만 봅니다). 무료 플랜은 데이터베이스 10개, 합계 5 GB도
허용하므로 `events`를 별도 데이터베이스로 옮길 수도 있습니다.

한도를 올리는 방법, 순서대로:

1. Workers Paid 플랜(Cloudflare 문서, 2026-12-01 검색): 계정 전체에 월 최소 5달러. 여기에 월 1천만 요청과
   CPU 3천만 ms가 포함되고, 초과분은 요청 100만 건당 0.30달러, CPU 100만 ms당 0.02달러. D1은 월 250억 행
   읽기, 5천만 행 쓰기, 5 GB가 포함되고, 초과분은 읽기 100만 행당 0.001달러, 쓰기 100만 행당 1.00달러,
   GB·월당 0.75달러. 데이터베이스 하나는 10 GB까지. 이 플랜에는 일일 한도가 없음. 1,000명이 하루 200페이지를
   볼 때(월 600만 요청) 요금은 최소 금액인 5달러에 머묾.
2. 존재 필터: Worker가 지정이 있는 포스트 id 집합을 공개하고, 스크립트가 약 1시간에 한 번 받아와서 그
   외의 포스트는 조회를 건너뜁니다. 지정된 포스트가 적은 동안에는 거의 모든 조회가 사라집니다. 대가: 새
   지정이 다른 유저에게 보이기까지 최대 1시간이 걸릴 수 있음. 트래픽이 요구하기 전에는 만들지 않습니다.

## 6. 악용과 관리

여기서의 악용: 일반 칸을 틀린 태그로 채우기, 남의 지정을 대량으로 해제하기, 두 유저가 같은 지정을
번갈아 뒤집기, 차단 후 새 계정으로 돌아오기. 업로더가 자기 3칸에 무엇을 넣는지는 업로더의 결정이지만,
관리자는 그런 지정도 해제할 수 있습니다.

접근: 한 계정이 하루에 바꿀 수 있는 양을 제한하고, 그 어떤 것이든 한 번에 되돌릴 수 있게 하며, 관리자
한 명이 스크립트 안에서 조치할 수 있게 합니다.

### 제한 (Worker가 강제, `events`에서 셈)

| 제한 | 값 | 막는 것 |
|---|---|---|
| 한 유저의 전체 쓰기 | 10분에 30회, 하루 300회 | API를 두드리는 스크립트 |
| **남이 지정한 것** 해제 | 시간당 20회, 하루 60회 | 대량 해제 |
| 한 유저가 같은 포스트의 같은 태그를 바꾸는 횟수 | 하루 4회 | 뒤집기 싸움 |
| 인증 시 계정 나이 | 7일 (O4) | 새 계정으로 복귀 |

따라서 한 계정이 하루에 해제할 수 있는 남의 지정은 최대 60개이고, 전부 이력에 남으며 되돌릴 수
있습니다.

### 유저에게 할 수 있는 조치

| 조치 | 효과 |
|---|---|
| 차단, N일 또는 해제할 때까지 | 쓰기마다 차단 목록을 읽으므로 유효한 토큰이 있어도 모든 쓰기가 즉시 거부됨. 조회는 계속 됨. 유저에게 사유와 종료일을 보여줌. |
| 되돌리기 | 특정 시점 이후 그 유저의 변경을 되돌림: 추가한 지정은 해제되고, 해제한 지정은 원래 소유자와 날짜로 돌아오며, 전환한 지정은 이전 소유자와 함께 원래 종류로 돌아감. 이후 다른 사람이 바꾼 태그는 그대로 둠. `dry_run`은 무엇이 바뀔지 먼저 나열. cause `revert`로 기록. |
| 지정 하나 해제 | 업로더 칸 포함 어떤 지정이든. |
| 동결 | 모든 유저의 쓰기를 거부. 진행 중인 공격용. |
| `TOKEN_SECRET` 교체 | 최후 수단. 모든 토큰이 무효가 되고 모두 다시 인증. |

차단은 Danbooru 유저 id에 묶입니다. 계정 나이 규칙이 차단 회피를 막아줍니다. 인증 후 Danbooru에서
밴된 유저는 토큰이 만료되거나 관리자가 차단할 때까지 토큰을 쓸 수 있습니다. 활동 중인 유저에 대해 하루
한 번 Danbooru의 밴 여부를 읽는 것은 나중 옵션입니다.

### 관리자 역할

- 관리자는 Worker 설정(`ADMIN_USER_IDS`)에 있는 Danbooru 유저 id이고, 처음에는 작성자뿐입니다. 별도의
  관리자 로그인은 없습니다. 역할은 같은 방식으로 인증된 유저 id에서 나오고, Worker가 요청마다
  판정합니다.
- 관리자 엔드포인트는 최근 24시간 안에 발급된 토큰을 요구합니다. 아니면 `401 fresh_token_required`이고
  스크립트가 인증을 다시 진행합니다. 그래서 유출된 옛 토큰으로는 관리 기능을 쓸 수 없습니다.
- 관리자가 한 일은 전부 기록됩니다. `events`의 cause `admin` 또는 `revert`, `blocks.created_by`.
- 나중 옵션(O7): 차단과 되돌리기만 할 수 있는 `moderator` 역할. 테이블에 두어 배포 없이 도와줄 사람을
  추가할 수 있게 함.

### 모니터링

- **포스트별 이력**, 누구나: 최근 50건의 병합된 항목(누가, 언제, 최종 결과). 태그 목록에서 엽니다.
  관리자는 항목의 병합 전 기록을 펼쳐 볼 수 있고, 각 항목에 "유저 차단"과 "이 유저의 변경 되돌리기"가
  붙습니다.
- **개요 페이지**, 관리자용: 일별 추가, 해제, 남의 지정 해제, 코드별 인증 결과. 쓰기가 가장 많은 유저와
  남의 지정 해제가 가장 많은 유저. 변경이 가장 많은 포스트. 현재 차단 목록. 스크립트가 Danbooru의 404
  페이지 위 `/important_tags`에 그립니다. PersonalFavoritePages가 `/favorite_pages`를 그리는 방식과
  같습니다.
- **시간별 알림**, 선택(O8): Cron Trigger가 다음 경우 Discord 웹훅으로 보냅니다. 한 유저가 24시간 동안
  남의 지정을 40개 이상 해제함, 한 포스트에 24시간 동안 변경이 10회 이상, 최근 1시간의 인증 시도가 5회
  이상인데 성공이 절반 미만. 무료 플랜은 계정당 Cron Trigger 5개, 각 CPU 10 ms를 허용합니다.

## 7. 유저스크립트

헤더: `@match`는 `danbooru.donmai.us/posts/*`와 `safebooru.donmai.us/posts/*`(같은 데이터베이스.
`testbooru`는 포스트 id가 달라서 제외), 그리고 관리자 개요용으로 같은 호스트의 `/important_tags`.
`@grant GM_xmlhttpRequest`, `GM_getValue`, `GM_setValue`, `GM_deleteValue`,
`@connect <Worker의 정확한 호스트명>`, `@run-at document-end`. `document.body.dataset.postId`가 숫자일
때만 실행.

로드 시:

1. `#tag-list li[data-tag-name]`를 태그 이름으로 매핑.
2. `GET /v1/posts/{id}` 조회(타임아웃 8초). 실패하면 아무것도 그리지 않고, 실패를 10분간 기억해서
   (`GM_setValue`) 한도를 넘은 백엔드를 계속 두드리지 않음.
3. 해당하는 `li`에 `hit-uploader` 또는 `hit-community`를 추가. 태그가 목록에 없는 지정은 잠든 것이므로
   그리지 않음. 보는 사람이 업로더면 본인의 잠든 지정을 태그 목록 위 한 줄에 표시하고 각각 "놓아주기"
   버튼을 붙임.
4. 지정된 모든 `li`에 아이콘을 붙임(포스트 수 뒤). 모든 보는 사람에게. 로그인 상태면 지정 안 된 모든
   `li`에도 호버 전까지 숨겨진 버튼을 붙임.

아이콘 클릭:

| 태그 상태 | 보는 사람 | 결과 |
|---|---|---|
| 지정 안 됨 | 업로더 칸이 남은 업로더 | 업로더 칸에 추가 |
| 지정 안 됨 | 3칸이 모두 차 있고 그중 하나가 잠든 업로더 | 질문: 잠든 지정을 교체할지, 일반 칸에 추가할지 |
| 지정 안 됨 | 그 외 누구나, 또는 3칸을 모두 쓰고 있는 업로더 | 일반 칸에 추가 |
| 지정됨, 일반 칸 | 업로더가 아닌 인증된 유저 | 해제 |
| 지정됨, 일반 칸 | 업로더 | 메뉴: "업로더 지정으로 전환" / "해제" |
| 지정됨, 업로더 칸 | 업로더 | 메뉴: "일반 지정으로 전환" / "해제" |
| 지정됨, 업로더 칸 | 그 외 누구나 | 동작 없음. 자물쇠는 클릭되지 않고 툴팁이 이유를 설명 |

메뉴는 업로더만, 그리고 두 가지 동작이 가능한 지정된 태그에서만 봅니다. 나머지는 모두 클릭 한 번으로
동작합니다. 옮겨갈 쪽이 가득 찬 메뉴 항목은 비활성화되고 이유를 표시합니다("일반 칸 가득 참, 7/7".
잠든 지정이 업로더 칸을 잡고 있으면 "잠든 지정을 먼저 놓아주세요").

토큰이 아직 없으면 → 인증 안내 창(4장)을 보여준 뒤 클릭한 동작을 수행. 요청은 낙관적으로 처리하지
않습니다. 별이 대기 상태를 보여준 뒤 서버가 돌려준 상태로 목록을 다시 그립니다. 오류는 서버 메시지를
담은 짧은 토스트로 나옵니다. 차단된 유저의 별은 비활성화되고 툴팁에 사유와 종료일이 나옵니다.

태그 목록 옆의 작은 "history" 링크가 포스트별 이력을 엽니다(6장).

모양과 위치:

- 별은 `li` 안에 있어서, GroupingTags가 Groups 보기로 목록을 다시 짤 때 `li`와 함께 움직입니다.
  GroupingTags는 원을 `li`의 왼쪽 끝에 둡니다(`position: absolute; left: 0`, `padding-left: 20px`).
  별은 오른쪽, 포스트 수 뒤에 두어 둘이 겹치지 않습니다.
- 지정 안 된 태그: 줄에 마우스를 올릴 때까지 별이 숨겨져 있습니다. 터치 화면(`@media (hover: none)`)
  에서는 항상 옅게 보이고 터치 영역은 24 px 이상입니다.
- 지정된 태그는 줄 배경과 아이콘을 갖습니다. 두 종류는 둘 다 다르게 해서 구분이 색에만 의존하지 않게
  합니다.

  | | 일반 지정 | 업로더 지정 |
  |---|---|---|
  | 아이콘 | 채워진 별 | 닫힌 자물쇠 |
  | 줄 색 | 한 가지 색조, 예: 초록 | 다른 색조, 예: 노랑 |
  | 툴팁 | `Important tag · added by user #123 on 2026-12-01` | `Important tag · chosen by the uploader · only the uploader can change it` |
  | 해제할 수 있는 사람이 볼 때 | 인증된 유저 누구나: 포인터 커서, 클릭하면 해제 | 업로더: 포인터 커서, 툴팁 끝에 `· click to remove` |
  | 해제할 수 없는 사람이 볼 때 | 로그인 안 함: 호버 효과 없음 | 그 외 모두: 호버 효과 없음 |

- 지정 안 된 태그의 아이콘은 클릭 결과를 미리 보여줍니다. 별 윤곽선, 또는 업로더 칸이 남아 있는
  업로더에게는 자물쇠 윤곽선.
- 아이콘은 이모지가 아니라 인라인 SVG라서 어느 시스템에서나 같게 보입니다. 색은 Danbooru의 테마 변수
  (`--yellow-*`, `--green-*`. 첨부된 "highlight recently added tags" 스크립트가
  `--wiki-page-versions-diff-ins-background`를 쓰는 것처럼)에서 가져와 라이트·다크 테마 모두에서
  동작하게 합니다.
- CSS는 전부 `GLOBAL_CSS` 상수 하나에. 태그 이름은 `textContent`와 `title`을 통해서만 DOM에 넣습니다.

## 8. 단계

### Phase 0 — 실현 가능성 확인 (가장 먼저)

- [x] **A. 브라우저에서 자기 자신에게 DMail.** 2026-12-02 통과 (결과는 스니펫 아래). `danbooru.donmai.us`에 로그인한 상태로 콘솔에서 실행:
  ```js
  const me = Number(document.body.dataset.currentUserId);
  const headers = {
    'Content-Type': 'application/json',
    'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content,
  };
  const made = await fetch('/dmails.json', {
    method: 'POST', headers,
    body: JSON.stringify({dmail: {to_id: me, title: 'HIT verification test', body: 'hit-verify:test-123'}}),
  });
  const dmail = await made.json();
  console.log(made.status, dmail);
  const seen = await fetch(`/dmails/${dmail.id}.json?key=${encodeURIComponent(dmail.key)}`, {credentials: 'omit'});
  console.log(seen.status, await seen.json());
  await fetch(`/dmails/${dmail.id}.json`, {method: 'PUT', headers, body: JSON.stringify({dmail: {is_deleted: true}})});
  ```
  기대 결과: 첫 호출이 성공하고 `id`와 `key`를 돌려주며 `from_id == to_id == owner_id == me`,
  `is_read: true`. 두 번째 호출이 200과 함께 같은 필드와 본문을 돌려줌. 읽지 않은 메일 알림이 뜨지
  않음.

  결과, 2026-12-02: 생성 `201`, `id`와 `key`, `from_id == to_id == owner_id`, `is_read: true`. 쿠키 없이 key로
  조회 `200`, 같은 필드와 본문(`key` 필드 자체는 이 응답에 없음). 삭제 `204`. Worker 구현 시 주의: 로그인한
  응답은 `created_at`을 유저의 시간대(`+09:00`)로, 익명 응답은 `-05:00`으로 줌. 시각은 문자열이 아니라
  시점(`Date.parse`)으로 비교할 것.
- [ ] **B. 빈 Worker 배포** (`wrangler deploy`), 호스트명 기록.
- [x] **C. Worker → Danbooru.** 2026-12-02, user agent에 운영자를 넣은 뒤 통과. 배포된 Worker에서 `/posts/1.json?only=id,uploader_id,tag_string`과
  확인 A의 DMail URL을, 용도를 알 수 있는 `User-Agent`로 조회. 둘 다 200이어야 함. Cloudflare가 막으면
  설계를 바꾸기 전에 `cf-ray` id를 가지고 관리자에게 문의(forum #464592).

  첫 시도, 2026-12-02, 대시보드 편집기의 미리보기: `403`과 Cloudflare 확인 페이지("Just a moment...").
  같은 요청이 2026-12-01 클라우드 컨테이너의 curl에서는 `200`이었으므로, 확인 페이지는 API 사용 전반이
  아니라 Workers에서 오는 요청을 겨냥한 것. 다음: 배포된 Worker에서 `cf-ray`와 `cf-mitigated`를 읽어
  관리자에게 문의. Worker가 보내는 요청에는 서브도메인을 담은 `CF-Worker` 헤더가 붙으므로, 관리자가
  허용 규칙을 좁게 걸 수 있음. 확인 페이지를 다른 방법으로 우회하려 하지 말 것.

  배포된 Worker, 2026-12-01 23:18–23:19 UTC, 3회: 모두 `403`, `cf-mitigated: challenge`, ray
  `a635d060ff3ae9dd-LAX`, `a635d0d9c89b0d8e-LAX`, `a635d1212e3a2a89-LAX`. 23:49–23:50 UTC에
  다시, 같은 결과: `a635fd89d8582a89-LAX`, `a635fdc0cad44fd6-LAX`, `a635fdf238d50d8e-LAX`. 관리자에게는 이 번호를 보냄.
  2026-12-02(08:53 KST) nonamethanks에게 DMail로 문의.

  답변, 2026-12-02: 호스팅 업체(Cloudflare Workers 포함)에서의 API 사용에 관한 nonamethanks의 포럼 글 안내.
  user agent에 운영자 계정 id를 `user #<id>` 형태로 넣을 것(예: `MyDanbooruBot/0.1.0; user #123`). 남의 id를
  쓰면 IP 대역 전체가 차단됨. 그래도 막히면 봇, user agent, 호스팅 업체를 보내면 허용 목록에 추가해 줌.
  Worker는 이제 `HighlightImportantTags/0.1.0; user #<OPERATOR_USER_ID>`를 보냄(`wrangler.toml`).

  재실행, 2026-12-02, `HighlightImportantTags/0.1.0; user #701499`: `200`. 통과.
- [x] **D. 유저스크립트 → Worker.** 2026-12-02 통과. 포스트 페이지에서 `GM_xmlhttpRequest`로 Worker를 호출하는 세 줄짜리
  스크립트가 Tampermonkey와 Violentmonkey, 데스크톱과 모바일에서 동작.

  스크립트 준비됨: `phase0/worker-check.user.js`. 테스트 Worker를 `GM_xmlhttpRequest`와 페이지의 `fetch()`
  (CSP에 막힐 것으로 예상)로 각각 호출하고 두 결과를 상자에 보여줌. 결과를 기록한 뒤 스크립트는 삭제.

  - 휴대폰, Android용 Firefox 160, 2026-12-02: 통과. `GM_xmlhttpRequest`는 567 ms에 `200`, 페이지의
    `fetch()`는 CSP 예상대로 차단(`TypeError`).
  - 데스크톱, Windows의 Chrome 158, 2026-12-02: 통과. `GM_xmlhttpRequest`는 `200`(Worker도 Danbooru에서
    `200`), 페이지의 `fetch()`는 차단. 처음에는 관리자의 외부 접근 허용 창이 떠 있는 동안이라 13.4초, 새로고침
    후 572 ms.
  - 관리자: 둘 다 Tampermonkey. Violentmonkey는 시험하지 않음.

  확인 후 스크립트는 저장소에서 지움(이력의 `phase0/worker-check.user.js`에 남아 있음). 테스트 Worker
  `dawn-cake-6c28`은 `hit-api`를 배포한 뒤 지워도 됨.

  휴대폰에서 본 것: 포스트 페이지 오른쪽 아래에 MobileNoteAssist의 둥근 버튼이 있음. 이 스크립트의 떠 있는
  UI(토스트, 안내 창)는 그 모서리를 피할 것.

A가 실패하면 4장을 대체 방안으로 바꿉니다. C가 실패하고 해결할 수 없으면 백엔드가 스스로 아무것도 확인할
수 없으므로 계획을 다시 생각해야 합니다. 중단하고 보고합니다.

### Phase 1 — 백엔드

- [x] `server/` 골격: wrangler, TypeScript, gts, `@cloudflare/vitest-plugin`(`@cloudflare/vitest-pool-workers`의
  새 이름)을 쓰는 vitest. npm 10이 vitest 5의 선택적 Vite devtools 피어에서 멈추므로 `.npmrc`에
  `legacy-peer-deps`를 설정.
- [x] 마이그레이션 `0001_init.sql`.
- [ ] 생성한 데이터로 채워서 기록 한 줄의 바이트 수를 "저장 데이터의 증가"의
  추정치와 비교해 실측.
- [x] `rules.ts`, `store.ts`와 테스트: 칸 제한, 업로더 잠금, 다른 유저의 해제, 중복 지정, 마지막 칸을
  두고 경쟁하는 두 추가. 태그가 포스트에서 빠지는 경우: 일반 지정은 다음 추가 때 정리, 업로더 지정은
  유지되고 계속 세며 업로더가 놓아줌. 양방향 전환: 업로더 전용, 대상 칸 가득 참, 전환 후 소유자와 날짜,
  마지막 칸을 두고 경쟁하는 두 전환.
- [x] `auth.ts`와 테스트: 챌린지와 토큰 왕복, 만료, 변조. DMail 확인이 `from_id != to_id`, 틀리거나 낡은
  챌린지, 다른 유저용 챌린지를 거부. 너무 새 계정. IP별·유저 id별 시도 제한이 Danbooru 호출 전에 확인됨.
- [x] `danbooru.ts`, fetch 모킹: 404, 403, Cloudflare 확인 페이지(`cf-mitigated`), 5xx, 네트워크 오류나 타임아웃.
- [x] 엔드포인트와 입력 검증: `GET /v1/posts/{id}`, `…/history`, `POST /v1/auth/challenge`,
  `POST /v1/auth/verify`, `POST /v1/posts/{id}/tags`(`writes.ts`). 오류 본문은 `{error, message, …, state}`,
  성공은 상태 자체.
- [x] "1시간 창"과 테스트: 되돌리기가 소유자, 날짜, 종류를 복원. 1시간 이후, 다른 유저가 그 태그를 바꾼
  뒤, 남이 업로더 지정을 되돌리려는 경우에는 복원 없음. 이력 묶기와 최종 결과 없는 묶음.
- [x] "트랜잭션과 동시성"의 규칙과 테스트: 이력 없는 지정이나 그 반대가 없음, 실패한 문장이 아무것도 남기지
  않음, `replace`가 붙은 `add`는 전부 아니면 전무, 반복 요청.
- [x] 6장의 제한과 테스트(`limits.ts`): 전체 쓰기, 남의 지정 해제, 같은 포스트의 같은 태그 변경. 되돌린 해제는 세지
  않음. 종료일이 있는 차단과 없는 차단. 동결.
- [x] `TOKEN_SECRET`은 Worker 시크릿에서, `ADMIN_USER_IDS`는 `[vars]`에서 읽음.
- [x] 실제 Worker에 둘 다 설정하고 배포. 2026-12-02 `https://hit-api.akaringop.workers.dev`로 배포, D1
  데이터베이스 `hit`(APAC). `GET /v1/posts/1`이 `{"post_id":1,"tags":[],…}`로 응답.

코딩하며 정한 것(위에 명시되지 않은 것):

- 관리자는 유저별 제한과 동결에 걸리지 않음.
- 일반 쓰기 경로에서의 관리자 권한(아무 지정이나 해제, 제한 면제)도 하루 안에 발급된 토큰이 필요. 그보다 오래된
  토큰이면 관리자도 일반 유저로 동작.
- 인증 시도는 거절된 것을 포함해 모두 IP별 제한에 셈. 막힌 상태에서 계속 시도하면 막힘이 이어짐.
- Danbooru에서 밴된 계정은 인증 시 `dmail_rejected`. 밴된 유저는 애초에 DMail을 보낼 수 없으므로, 그 사이에
  밴된 경우만 해당.

알려진 빈틈: 일반 칸으로의 전환은 정리(prune)를 하지 않으므로, 잠든 일반 지정이 그 포스트의 다음 추가 전까지
7칸에 계속 셈. 드물고, 다음 추가 때 사라짐.

### Phase 2 — 유저스크립트, 조회

- [ ] 헤더, 가드, `GLOBAL_CSS`, 타임아웃과 실패 기억이 있는 조회.
- [ ] 하이라이트와 툴팁. 두 테마. 모바일 레이아웃.
- [ ] 저장한 포스트 페이지와 모킹한 API를 대상으로 한 Playwright 검사. GroupingTags가 이미 원을 추가한
  페이지 포함.

### Phase 3 — 유저스크립트, 쓰기

- [ ] 인증 안내 창과 4단계 흐름. 유저 id별 토큰 저장. `401` 처리.
- [ ] "인증이 실패할 때"(4장)의 모든 줄: 메시지, 같은 DMail로의 재시도, 브라우저별 시도 횟수, 어떤
  경우에도 DMail 삭제.
- [ ] 별 버튼, 위의 클릭 표, 대기 상태, 토스트, 차단 상태.
- [ ] 업로더의 잠든 지정 줄, "놓아주기", 교체-또는-일반 질문.
- [ ] 지정된 태그에서 업로더의 2항목 메뉴와 비활성 상태.
- [ ] Playwright 검사: 추가, 해제, 잠긴 업로더 칸, 칸 가득 참, 횟수 제한, 차단, 백엔드 다운, 인증의 각
  실패 경우.

### Phase 4 — 관리

- [ ] 관리자 엔드포인트와 테스트: 새 토큰 규칙, 차단, 동결, 개요, 유저 상세.
- [ ] 되돌리기와 테스트: 추가 취소, 해제를 소유자·날짜와 함께 복원, 전환 원위치, 이후 다른 유저의 변경은
  그대로 둠, 가득 찬 칸 보고, `dry_run`. 조각으로 실행하고 같은 조각을 반복해도 아무것도 바뀌지 않음.
- [ ] 포스트별 이력 팝오버와 그 안의 관리자 컨트롤.
- [ ] 관리자용 `/important_tags` 개요 페이지.
- [ ] 선택: 웹훅으로 시간별 알림. 같은 Cron Trigger에서 30일 지난 `auth_events` 삭제.

### Phase 5 — 공개 전

- [ ] `README.md`(무엇을 하는지, 인증 DMail이 무엇인지, 제한, 서버가 저장하는 것: 유저 id, 포스트 id,
  태그, 시각, 그리고 인증 시도에 대해서는 매일 바뀌는 키로 만든 IP 해시), `CLAUDE.md`, `CHANGELOG.md`.
- [ ] README의 관리 안내: 차단, 되돌리기, 동결 방법과 시크릿 교체 방법.
- [ ] 루트 `README.md` 표의 줄과 루트 `CLAUDE.md` 프로젝트 목록의 줄.
- [ ] 선택: 상단 "Important tags" 블록(O2). 서비스가 사라져도 데이터가 남도록 매일 밤 테이블을 공개
  파일로 내보내기.
- [ ] topic #8502용 포럼 글 초안. 공유 백엔드를 쓰고 인증에 자기 자신에게 보내는 DMail을 쓴다는 점을
  숨김없이 밝힘.

## 9. 스크립트 작성자가 직접 해야 하는 것

2026-12-02 완료: Phase 0 확인 A, Cloudflare 계정, D1 데이터베이스, 첫 배포. `ADMIN_USER_IDS`와
`OPERATOR_USER_ID`는 작성자 id(701499).

다시 배포할 때, `npx wrangler login`된 컴퓨터의 `server/`에서:

```
npm ci
npx wrangler d1 migrations apply hit --remote   # 새 마이그레이션이 추가됐을 때만
npx wrangler deploy
```

처음부터 설정할 때는 이 순서: `npx wrangler d1 create hit`(id를 `wrangler.toml`에), 마이그레이션 적용, 그다음
`node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | npx wrangler secret put TOKEN_SECRET`,
그리고 배포. 시크릿이 설정되기 전까지 Worker는 모든 POST를 거절함.

아직 직접 해야 하는 것:

- 대시보드에서 테스트 Worker `dawn-cake-6c28` 삭제.
- GitHub Actions로 배포하려면 Cloudflare API 토큰을 저장소 시크릿으로 추가.
- 알림을 쓰려면 Discord 웹훅을 만들어 URL을 Worker 시크릿으로 저장.
- 기본값을 원치 않으면 O1–O10 결정.

## 10. Danbooru가 이 기능을 채택한다면

같은 규칙이 Rails 리소스에 그대로 대응됩니다. `post_important_tags` 테이블(`post_id`, `tag_name`,
`slot`, `creator_id`)과 버전 테이블, 업로더 칸에 `record.post.uploader_id == user.id`를 요구하는 정책,
그리고 `GET /post_important_tags.json?search[post_id]=`. 그러면 스크립트는 API 주소만 바꾸고 인증 단계를
빼면 됩니다. Worker의 테이블은 그 형태에 가깝게 유지하고, Phase 5의 내보내기가 가져올 파일을 제공합니다.
