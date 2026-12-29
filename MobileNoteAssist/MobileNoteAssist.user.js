// ==UserScript==
// @name         Danbooru Mobile Note Assist
// @namespace    http://tampermonkey.net/
// @version      6.9.2
// @author       AkaringoP with Claude Code
// @description  Touch-friendly translation note editor for Danbooru — multi-note batched Confirm.
// @icon         https://danbooru.donmai.us/favicon.ico
// @homepageURL  https://github.com/AkaringoP/Danbooru-Mobile-Note-Assist
// @downloadURL  https://github.com/AkaringoP/Danbooru-Mobile-Note-Assist/raw/build/MobileNoteAssist.user.js
// @updateURL    https://github.com/AkaringoP/Danbooru-Mobile-Note-Assist/raw/build/MobileNoteAssist.user.js
// @match        *://danbooru.donmai.us/posts/*
// @grant        none
// ==/UserScript==

(function() {
	"use strict";
	var APP_VERSION = "6.9.2";
	function rippledRingMask() {
		const steps = 160;
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#000" fill-rule="evenodd" d="M${Array.from({ length: steps }, (_, i) => {
			const angle = i / steps * 2 * Math.PI;
			const radius = 45.3 + 1.8 * Math.sin(angle * 16);
			const x = 50 + radius * Math.cos(angle);
			const y = 50 + radius * Math.sin(angle);
			return `${x.toFixed(1)} ${y.toFixed(1)}`;
		}).join("L")}Z M12 50A38 38 0 1 0 88 50A38 38 0 1 0 12 50Z"/></svg>`;
		return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
	}
	var CHROME_STYLES = `
    .dmna-hidden { display: none !important; }

    #dmna-float-btn {
      position: absolute; left: 0; top: 0;
      width: 40px; height: 40px; border-radius: 50%;
      background: rgba(0, 0, 0, 0.6); color: white; font-size: 21px;
      border: 2px solid rgba(255, 255, 255, 0.3);
      display: flex; align-items: center; justify-content: center;
      z-index: 11000; cursor: pointer; backdrop-filter: blur(2px);
      user-select: none; box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
      transform-origin: 0 0; will-change: transform; touch-action: none;
      transition: opacity 0.2s, visibility 0.2s,
          background 0.15s, border-color 0.15s;
    }
    #dmna-float-btn.expanded {
      background: rgba(0, 115, 255, 0.85);
      border-color: white;
      box-shadow: 0 0 12px rgba(0, 115, 255, 0.6);
    }
    #dmna-float-btn.dragging { background: #ff9800 !important; border-color: #ffe0b2 !important; transform: scale(1.2); }
    /* Unsent changes (v5.1): orange glow — not on the server yet.
       Glows like the menu-open state. Menu-open (blue), reposition
       (orange fill) and sending (⏳) win. */
    body.dmna-has-pending:not(.dmna-sending) #dmna-float-btn:not(.expanded):not(.dragging) {
      --dmna-highlight: #ff9800;
      border-color: #ff9800;
      box-shadow: 0 0 12px rgba(255, 152, 0, 0.75), 0 4px 8px rgba(0, 0, 0, 0.3);
    }
    /* Everything was sent: green until the page reloads. Same
       specificity as the pending rule, later in source. */
    body.dmna-send-success:not(.dmna-sending) #dmna-float-btn:not(.expanded):not(.dragging) {
      --dmna-highlight: #43a047;
      border-color: #43a047;
      box-shadow: 0 0 12px rgba(67, 160, 71, 0.85), 0 4px 8px rgba(0, 0, 0, 0.3);
    }
    /* Count of requests Confirm would send. */
    body:not(.dmna-sending) #dmna-float-btn[data-pending-count]:not(.dragging)::after {
      content: attr(data-pending-count);
      position: absolute;
      top: -6px;
      right: -6px;
      min-width: 18px;
      height: 18px;
      padding: 0 4px;
      border-radius: 9px;
      box-sizing: border-box;
      background: #ff9800;
      color: #1a1a1a;
      font-size: 11px;
      font-weight: bold;
      line-height: 18px;
      text-align: center;
      pointer-events: none;
    }

    /* Arc Menu */
    #dmna-menu {
      position: absolute; left: 0; top: 0;
      width: 40px; height: 40px;
      z-index: 10999;
      transform-origin: 0 0; will-change: transform;
      pointer-events: none;
    }
    .dmna-menu-item {
      --tx: 0px;
      --ty: 0px;
      position: absolute;
      left: 0; top: 0;
      width: 40px; height: 40px;
      border-radius: 50%;
      background: rgba(31, 35, 43, 0.92);
      border: 1.5px solid rgba(255, 255, 255, 0.25);
      display: flex; align-items: center; justify-content: center;
      font-size: 18px; color: white;
      cursor: pointer; user-select: none;
      box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
      pointer-events: none;
      opacity: 0;
      /* Closed state: stacked on the floating button at small scale. */
      transform: translate(0, 0) scale(0.4);
      transition: transform 0.2s ease-out, opacity 0.18s ease-out,
          background 0.15s;
      touch-action: manipulation;
    }
    #dmna-menu.open .dmna-menu-item {
      opacity: 1;
      /* Open state: slide out to per-item arc position (--tx, --ty). */
      transform: translate(var(--tx), var(--ty)) scale(1);
      pointer-events: auto;
    }
    body.dmna-has-pending .dmna-menu-item[data-action="confirm"] {
      --dmna-highlight: #ff9800;
      border-color: #ff9800;
      box-shadow: 0 0 12px rgba(255, 152, 0, 0.75), 0 4px 8px rgba(0, 0, 0, 0.3);
    }
    body.dmna-send-success .dmna-menu-item[data-action="confirm"] {
      --dmna-highlight: #43a047;
      border-color: #43a047;
      box-shadow: 0 0 12px rgba(67, 160, 71, 0.85), 0 4px 8px rgba(0, 0, 0, 0.3);
    }
    /* Rippled ring around the highlighted button. Only transform is
       animated, so the turn stays on the compositor. */
    body.dmna-has-pending:not(.dmna-sending) #dmna-float-btn:not(.expanded):not(.dragging)::before,
    body.dmna-send-success:not(.dmna-sending) #dmna-float-btn:not(.expanded):not(.dragging)::before,
    body.dmna-has-pending .dmna-menu-item[data-action="confirm"]::before,
    body.dmna-send-success .dmna-menu-item[data-action="confirm"]::before {
      content: '';
      position: absolute;
      /* Sits on the button's own border, so the edge itself ripples. */
      inset: -5px;
      background: var(--dmna-highlight);
      -webkit-mask: ${rippledRingMask()} center / 100% 100% no-repeat;
      mask: ${rippledRingMask()} center / 100% 100% no-repeat;
      pointer-events: none;
      animation: dmna-ripple 8.6s linear infinite;
    }
    /* The menu item's border is 0.5px thinner than the button's. */
    body.dmna-has-pending .dmna-menu-item[data-action="confirm"]::before,
    body.dmna-send-success .dmna-menu-item[data-action="confirm"]::before {
      inset: -4.5px;
    }
    @keyframes dmna-ripple {
      0% { transform: rotate(0deg) scale(1); }
      50% { transform: rotate(180deg) scale(1.05); }
      100% { transform: rotate(360deg) scale(1); }
    }
    @media (prefers-reduced-motion: reduce) {
      #dmna-float-btn::before,
      .dmna-menu-item::before {
        animation: none !important;
      }
      #dmna-note-chooser .dmna-chooser-card {
        transform: none;
        transition: opacity 0.12s linear;
      }
    }
    #dmna-menu.open .dmna-menu-item:active {
      transform: translate(var(--tx), var(--ty)) scale(0.88);
      background: rgba(0, 115, 255, 0.85);
    }
`;
	var SCRIPT_NAME = "MobileNoteAssist";
	var SCRIPT_VERSION = APP_VERSION;
	var REQUEST_TIMEOUT_MS = 2e4;
	var NOTE_BODY_MAX_LENGTH = 5e3;
	var PREVIEW_RATE_LIMIT_PAUSE_MS = 6e4;
	var PREVIEW_RETRY_MS = 5e3;
	var POS_KEY = "dmna_btn_margin_y";
	var POS_X_KEY = "dmna_btn_margin_x";
	var LEGACY_STATE_KEY = "dmna_enabled";
	var LONG_PRESS_DURATION = 1e3;
	var MSG_IMAGE_INFO_FAILED = "⚠️ Couldn't load image info — try again";
	var MSG_NOTES_LOADING = "Loading notes — tap again in a moment";
	var MSG_NATIVE_UI_ACTIVE = "Danbooru's native note UI is active — close it first";
	var INITIAL_SIZE_RATIO = .1;
	var DEFAULT_NOTE_BACKGROUND = "#ffffee";
	var ROTATE_SNAP_POINTS = [
		-180,
		-135,
		-90,
		-45,
		0,
		45,
		90,
		135,
		180
	];
	var MSG_ROTATE_TOO_LARGE = "⚠️ Box too large to turn that far — make it smaller first";
	var MSG_SHADOW_UNDER_STROKE = "⚠️ Stroke hides the shadow — raise Distance";
	var MSG_FLIP_SAME = "Nothing to flip — it looks the same flipped";
	var MSG_FLIP_UNREADABLE = "⚠️ Can’t flip this box — its corners or angle are custom";
	var ARC_CONFIRM_THETA = -100 * Math.PI / 180;
	var ICON_EMBED = "🎨";
	var ARC_STEP_THETA = -40.5 * Math.PI / 180;
	var TAG_OPTIONS = [
		"translated",
		"translation_request",
		"check_translation",
		"partially_translated"
	];
	var TAG_LABELS = {
		translated: "Translated",
		translation_request: "Translation request",
		check_translation: "Check translation",
		partially_translated: "Partially translated"
	};
	var FONT_SNAP_POINTS = [
		100,
		150,
		200
	];
	var SPACING_SNAP_POINTS = [0];
	var LINE_HEIGHT_SNAP_POINTS = [
		100,
		125,
		150
	];
	var SLANT_SNAP_POINTS = [0];
	var EMBED_PRESETS_KEY = "dmna_embed_presets";
	var PRESET_DEFAULTS = [
		{
			name: "Bubble",
			look: {
				backgroundColor: "#ffffff",
				gradient: null,
				borderRadius: "25px"
			}
		},
		{
			name: "Round",
			look: {
				backgroundColor: "#ffffff",
				gradient: null,
				borderRadius: "50%"
			}
		},
		{
			name: "Square",
			look: {
				backgroundColor: "#ffffff",
				gradient: null,
				borderRadius: null
			}
		}
	];
	var COVER_BACKGROUND = "#ffffff";
	var MSG_COVER_OVER_TEXT = "Covers a text note — put the text on top in Order";
	var STYLES = [
		CHROME_STYLES,
		`
    /* Note Boxes (v3.0 Phase 2) — color priority is encoded by source order:
       active (orange) > deleted (red dashed) > dirty (green) > default (blue).
       Multiple state classes can coexist on a box; later rules override
       earlier ones. */
    .dmna-note-box {
      position: absolute;
      /* Same box model as Danbooru's own div.note-box (content-box,
         1px border): the border sits outside the note's rectangle. As a
         border-box, a box looked 2 px narrower and shorter here than the
         saved note does on the page, which read as the note having
         moved after Confirm. */
      border: 1px solid #0073ff;
      background-color: rgba(0, 115, 255, 0.15);
      /* Per-box, set by renderNoteBox: smaller boxes stack higher.
         The whole on-image stack stays in the range of Danbooru's own
         notes (see BOX_Z_BASE in config). */
      z-index: var(--dmna-box-z, 100);
      box-sizing: content-box;
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.4);
      pointer-events: none;
      transition: border-color 0.15s, background-color 0.15s,
          border-style 0s;
    }
    .dmna-note-box.is-dirty {
      border-color: #43a047;
      background-color: rgba(67, 160, 71, 0.15);
    }
    .dmna-note-box.is-deleted {
      border-style: dashed;
      border-color: #e53935;
      background-color: rgba(229, 57, 53, 0.10);
    }
    .dmna-note-box.is-active {
      z-index: 200;
      border-style: solid;
      border-color: #ff9800;
      background-color: rgba(255, 152, 0, 0.15);
    }
    /* When a deleted box is also active (re-tapped to reveal the undo
       affordance), keep the red-dashed visual — masking it as orange
       would hide the very state the popover is asking the user to act on. */
    .dmna-note-box.is-deleted.is-active {
      border-style: dashed;
      border-color: #e53935;
      background-color: rgba(229, 57, 53, 0.18);
    }

    /* Active-mode cursor cue: tapping the image creates a new note. */
    body.dmna-mode-active #image { cursor: crosshair; }

    /* In active mode boxes accept their own click (to swap active selection)
       and stop propagation, so the underlying image handler doesn't also
       fire and spawn a duplicate note over the existing box.
       touch-action: only the selected box takes touch drags (none —
       otherwise the browser turns them into pan/scroll and pointermove
       never fires); on every other box a swipe scrolls the page and a
       tap selects it (v5.1). */
    body.dmna-mode-active .dmna-note-box {
      pointer-events: auto;
      cursor: pointer;
      touch-action: manipulation;
    }
    body.dmna-mode-active .dmna-note-box.is-active {
      touch-action: none;
    }

    /* Embed view (v6.0, ui/embed-preview): the preview layer shows the
       notes, so MNA's boxes keep taking taps but draw nothing, except
       the selected one — its unrotated rectangle (the saved x/y/w/h)
       with the handles. The state colors are outlines on the preview
       boxes, which follow their corners and rotation. */
    body.dmna-mode-active.dmna-view-embed .dmna-note-box {
      border-color: transparent;
      background-color: transparent;
      box-shadow: none;
    }
    body.dmna-mode-active.dmna-view-embed .dmna-note-box.is-active {
      border-style: dashed;
      border-color: #ff9800;
    }

    /* Drag-to-create ghost rect (PC mouse only). Shown while the user
       is dragging on the image; converted to a real note on pointerup.
       Dashed accent border + faint fill to read as "in progress". */
    #dmna-drag-ghost {
      position: absolute;
      border: 2px dashed rgba(255, 200, 0, 0.85);
      background: rgba(255, 200, 0, 0.12);
      pointer-events: none;
      z-index: 250;
      box-sizing: border-box;
    }

    /* "Create here" hint, left where a tap just missed a box. The
       outline takes no taps and sits below every box (100 and up), so
       a box it overlaps is still selected by tapping it. Only the "+"
       is a target; --dmna-hint-scale (1 / pinch scale) keeps it and the
       dashes a constant size on screen. */
    #dmna-create-hint {
      position: absolute;
      z-index: 99;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: calc(2px * var(--dmna-hint-scale, 1)) dashed rgba(255, 200, 0, 0.9);
      background: rgba(255, 200, 0, 0.12);
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }
    #dmna-create-hint .dmna-create-hint-target {
      width: min(100%, calc(44px * var(--dmna-hint-scale, 1)));
      height: min(100%, calc(44px * var(--dmna-hint-scale, 1)));
      display: flex;
      align-items: center;
      justify-content: center;
      color: rgba(255, 200, 0, 0.95);
      font-size: calc(24px * var(--dmna-hint-scale, 1));
      font-weight: bold;
      line-height: 1;
      text-shadow: 0 0 calc(2px * var(--dmna-hint-scale, 1)) rgba(0, 0, 0, 0.9);
      pointer-events: auto;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
    }
    #dmna-create-hint[hidden],
    body:not(.dmna-mode-active) #dmna-create-hint {
      display: none;
    }

    /* Note chooser: lists the notes near an ambiguous tap. Docked and
       counter-scaled by JS (transform), like the toast. */
    #dmna-note-chooser {
      position: absolute;
      left: 0;
      top: 0;
      z-index: 11001;
      transform-origin: 0 0;
      will-change: transform;
      /* Taps go through while it slides out. */
      pointer-events: none;
    }
    #dmna-note-chooser.is-open {
      pointer-events: auto;
    }
    #dmna-note-chooser.is-dock-top {
      --dmna-chooser-from: -24px;
    }
    /* Slides in from the screen edge it docks to. The card moves inside
       the counter-scaled panel, so the slide is 24 px on screen at any
       zoom. Closing reverses it (image-pointer waits for it before
       setting [hidden]). */
    #dmna-note-chooser .dmna-chooser-card {
      opacity: 0;
      transform: translateY(var(--dmna-chooser-from, 24px));
      transition: opacity 0.18s ease, transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
      box-sizing: border-box;
      width: 320px;
      max-width: calc(100vw - 24px);
      padding: 8px;
      border-radius: 12px;
      /* Opaque: it can sit over the toast and the floating button. */
      background: #1e1e1e;
      border: 1px solid rgba(255, 255, 255, 0.15);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
      color: #fff;
      font-size: 14px;
      line-height: 1.35;
      text-align: left;
      user-select: none;
    }
    #dmna-note-chooser.is-open .dmna-chooser-card {
      opacity: 1;
      transform: none;
    }
    #dmna-note-chooser[hidden],
    body:not(.dmna-mode-active) #dmna-note-chooser {
      display: none;
    }
    #dmna-note-chooser .dmna-chooser-title {
      padding: 4px 8px 8px;
      color: rgba(255, 255, 255, 0.55);
      font-size: 12px;
    }
    #dmna-note-chooser .dmna-chooser-item {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      box-sizing: border-box;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid transparent;
      cursor: pointer;
      touch-action: manipulation;
    }
    #dmna-note-chooser .dmna-chooser-item + .dmna-chooser-item {
      margin-top: 2px;
    }
    #dmna-note-chooser .dmna-chooser-item:active {
      background: rgba(255, 255, 255, 0.08);
    }
    #dmna-note-chooser .dmna-chooser-item.is-picked {
      background: rgba(255, 200, 0, 0.16);
      border-color: rgba(255, 200, 0, 0.9);
    }
    /* Same colors as the boxes: blue on the server, green new, red deleted. */
    #dmna-note-chooser .dmna-chooser-dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #0073ff;
    }
    #dmna-note-chooser .dmna-chooser-dot.is-new { background: #43a047; }
    #dmna-note-chooser .dmna-chooser-dot.is-deleted { background: #e53935; }
    #dmna-note-chooser .dmna-chooser-text {
      flex: 1;
      min-width: 0;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow: hidden;
      overflow-wrap: anywhere;
    }
    #dmna-note-chooser .dmna-chooser-again {
      display: none;
      flex: none;
      color: rgba(255, 200, 0, 0.95);
      font-size: 12px;
    }
    #dmna-note-chooser .dmna-chooser-item.is-picked .dmna-chooser-again {
      display: block;
    }
    #dmna-note-chooser .dmna-chooser-new {
      margin-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 0 0 8px 8px;
      color: rgba(255, 200, 0, 0.95);
      font-weight: bold;
    }
    /* The box whose row is picked in the chooser or the Order list.
       Above the other boxes so a covering neighbour can't hide it. */
    body.dmna-mode-active .dmna-note-box.is-chooser-pick {
      z-index: 199;
      outline: 3px solid rgba(255, 200, 0, 0.95);
      outline-offset: 2px;
      box-shadow: 0 0 10px 4px rgba(255, 200, 0, 0.75);
    }
    body.dmna-mode-active .dmna-note-box.is-order-pick {
      z-index: 199;
      outline: 3px solid rgba(255, 200, 0, 0.95);
      outline-offset: 2px;
      box-shadow: 0 0 10px 4px rgba(255, 200, 0, 0.75);
    }

    /* Hide Danbooru's native note overlay while our active mode is on.
       The script renders its own boxes on top of the same notes (loaded
       via fetchServerNotes) and clicking through to native popups would
       just be visual noise. The native UI returns when the user toggles
       back to idle (the body class drops).

       NB: do NOT hide .note-container — it is the wrapper that also
       contains the post image element itself, so hiding it nukes the
       image. Only the per-note overlays should disappear. The Embed
       preview boxes (.dmna-embed-box) carry the native class names on
       purpose and stay. */
    body.dmna-mode-active .note-box:not(.dmna-embed-box),
    body.dmna-mode-active .note-body { display: none !important; }

    /* Embed preview layer (v6.0, ui/embed-layer): inside .note-container
       like Danbooru's div.embedded-notes, clipped to the image the same
       way. Its boxes take no taps — MNA's own boxes on <body> do. */
    #dmna-embed-layer {
      position: absolute;
      inset: 0;
      overflow: hidden;
      contain: paint;
      pointer-events: none;
      z-index: 98;
    }
    /* Danbooru hides every .note-box while notes are toggled off
       (.note-container.hide-notes) and fades them to 0.4 while its own
       editor is open (.editing on every .note-box). The preview shows
       the note being edited, so neither applies. */
    #dmna-embed-layer > .note-box.dmna-embed-box {
      visibility: visible;
      opacity: 1;
      pointer-events: none;
    }
    /* Unconfirmed: the body's plain text, drawn while Danbooru's
       sanitized HTML for it is not known (TASK 3.4). Dimmed so it does
       not pass for the final look. */
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-unconfirmed > .note-box-inner-border {
      opacity: 0.6;
    }
    /* Note states, in the Edit view's colors and order (active >
       deleted > dirty > clean; a deleted note stays red when
       selected). Dashed except the selected note, so they don't read
       as the bubble's own border. Drawn over the box's 1px border
       ring, where Danbooru draws a hovered note's border. */
    #dmna-embed-layer > .dmna-embed-box {
      outline: 1px dashed #0073ff;
      outline-offset: -1px;
    }
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-dirty {
      outline-color: #43a047;
    }
    /* Deleted: the cover goes and the text fades; the red outline
       stays. The background is the copied inline style, hence the
       !important. */
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-deleted {
      outline-color: #e53935;
      background-color: transparent !important;
    }
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-deleted > .note-box-inner-border {
      opacity: 0.35;
    }
    /* Original view (D17): the selected note draws neither cover nor
       text, so the image shows through its outline. */
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-original {
      background-color: transparent !important;
    }
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-original > .note-box-inner-border {
      visibility: hidden;
    }
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-active {
      outline-style: solid;
      outline-color: #ff9800;
    }
    #dmna-embed-layer > .dmna-embed-box.dmna-embed-deleted.dmna-embed-active {
      outline-style: dashed;
      outline-color: #e53935;
    }

    /* Resize/Move handles (v3.0 Phase 3 Wave 3) — only shown on the
       active box. NW/SE are resize handles, NE/SW are move-only handles
       (a fine pointer gets eight resize handles instead: below).
       Each handle is a 32×32 invisible touch zone, counter-scaled per
       active frame against visualViewport.scale via the
       --dmna-handle-scale CSS custom property set on the active note
       element by updateActiveHandleScales in JS. At vv.scale=1 the
       handle fills its full 32 CSS px footprint; at higher pinch zoom
       the inverse-scale transform shrinks the CSS bounding box (and
       pointer-event hit region) while the visual/device-px size stays
       constant — so boxes can shrink below 32 CSS px without handle
       collision.

       Per-corner transform-origin anchors each handle to the box's
       actual corner so scale() collapses the handle TOWARD that corner.
       The anchor must be the point on the handle's bounding box that
       coincides with the box corner — which is NOT a CSS keyword corner
       for SE/SW because those handles are shifted up by half (their
       y-center is the box's bottom edge):

         NW  top:-32 left:-32   → bottom right (100% 100%) → box top-left
         NE  top:-32 right:-32  → bottom left  (0% 100%)   → box top-right
         SE  bottom:-16 right:-32 → left center  (0% 50%)  → box bottom-right
         SW  bottom:-16 left:-32  → right center (100% 50%) → box bottom-left

       NW/NE (top): fully outside the box at vv.scale=1, never collide
       with the popover (which is below).

       SE/SW (bottom): shifted UP by half — bottom:-16 instead of -32.
       Matches v2.6's pattern (a 15px shift on a 30px touch-outer): with
       POPOVER_OFFSET=12, the bottom 16px outside still has 12px visible
       above the popover top (4px hidden behind the popover, accepted).
       The other 16px sits INSIDE the box at vv.scale=1; at higher pinch
       zoom the inside extent shrinks proportionally with the handle. */
    .dmna-handle {
      display: none;
      position: absolute;
      width: 32px; height: 32px;
      box-sizing: border-box;
      background-color: transparent;
      border: 1px dashed transparent;
      pointer-events: auto;
      z-index: 1;
      touch-action: none;
      transform: scale(var(--dmna-handle-scale, 1));
      /* Fade-in/out for the debug-zone overlay (v2.6 carry-over pattern).
         Baseline is fully transparent so toggling the debug-zones body
         class only flips colors — transition then animates the swap.
         The 1px dashed border is reserved at baseline (transparent) so
         border-color can transition smoothly; switching border-style
         mid-animation would snap instead of fade. */
      transition: background-color 0.3s ease, border-color 0.3s ease;
    }
    .dmna-note-box.is-active .dmna-handle { display: block; }
    .dmna-handle-nw { top: -32px; left: -32px; cursor: nwse-resize; transform-origin: 100% 100%; }
    .dmna-handle-ne { top: -32px; right: -32px; cursor: move; transform-origin: 0% 100%; }
    .dmna-handle-se { bottom: -16px; right: -32px; cursor: nwse-resize; transform-origin: 0% 50%; }
    .dmna-handle-sw { bottom: -16px; left: -32px; cursor: move; transform-origin: 100% 50%; }

    /* SE corner triangle: visual resize affordance on active box. Color
       tracks the active border (orange). Fades out during drag/resize
       (.is-interacting set in onInteractionMove) so the user's view of
       the underlying art isn't obscured by chrome they're not aiming at —
       v2.6 carry-over pattern.
       Border-width is driven by --dmna-triangle-size (CSS px), set on
       the active note element by renderNoteBox in JS (proportional to
       box display: min(width,height) / 6, capped at 8 CSS px to match
       the v3.0 / v3.1.1 baseline visual). Pinch zoom is
       NOT counter-scaled here — the triangle is a fraction of the
       box's CSS-px size, so its on-screen device-px size scales with
       the box itself (smaller box → smaller triangle, bigger box →
       bigger triangle), constant ratio across pinch zoom levels. v3.1.1
       attempted to counter-scale the triangle by vv.scale (constant 8
       device px on screen); v3.1.4 swaps to box-proportional per user
       request — at MIN_BOX_SIZE_DISPLAY=48 device px the triangle is
       8 device px, matching the v3.1.1 default visual. */
    .dmna-note-box.is-active::after {
      content: '';
      position: absolute;
      bottom: 0; right: 0;
      width: 0; height: 0;
      border-style: solid;
      border-width: 0 0 var(--dmna-triangle-size, 8px) var(--dmna-triangle-size, 8px);
      border-color: transparent transparent #ff9800 transparent;
      pointer-events: none;
      opacity: 1;
      transition: opacity 0.2s ease;
    }
    .dmna-note-box.is-active.is-interacting::after {
      opacity: 0;
    }

    /* Touch-zone debug overlay: while the user holds the popover's zone
       button, paint each (otherwise invisible) corner handle in red so
       they can see exactly where the touch zones extend past the visible
       border. Only renders for the active box's handles since those are
       the only ones that actually receive input.

       The icon pseudo-element is always present (so its color can fade
       smoothly via transition); it just stays transparent until the
       debug-zones class flips on. The .dmna-handle baseline above
       handles the background/border fade. */
    .dmna-note-box.is-active .dmna-handle::before {
      content: attr(data-icon);
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      color: transparent;
      text-shadow: none;
      pointer-events: none;
      transition: color 0.3s ease, text-shadow 0.3s ease;
    }
    body.dmna-show-debug-zones .dmna-note-box.is-active .dmna-handle {
      background-color: rgba(229, 57, 53, 0.30);
      border-color: rgba(255, 120, 120, 0.95);
    }
    body.dmna-show-debug-zones .dmna-note-box.is-active .dmna-handle::before {
      color: white;
      text-shadow: 0 0 3px black;
    }
    .dmna-note-box.is-active .dmna-handle-edge { display: none; }

    /* Mouse handles (v6.1 Task 7.11): with a fine pointer the selected
       box gets eight small resize handles on its border instead of the
       four touch zones — a square on each corner and a strip along each
       side, drawn as a circle at its middle — and the box body moves it.
       Each handle is centred on the visible border, which sits 1 px
       outside the box's padding box. The marks hide during a gesture,
       like the SE triangle they replace. */
    @media (hover: hover) and (pointer: fine) {
      body.dmna-mode-active .dmna-note-box.is-active { cursor: move; }
      .dmna-note-box.is-active::after { display: none; }
      .dmna-note-box.is-active .dmna-handle-edge { display: block; }
      .dmna-handle {
        width: 12px; height: 12px;
        transform-origin: 50% 50%;
      }
      .dmna-handle-nw { top: -7px; left: -7px; }
      .dmna-handle-ne { top: -7px; right: -7px; left: auto; cursor: nesw-resize; }
      .dmna-handle-se { bottom: -7px; right: -7px; top: auto; }
      .dmna-handle-sw { bottom: -7px; left: -7px; top: auto; cursor: nesw-resize; }
      .dmna-handle-n, .dmna-handle-s {
        left: 5px; right: 5px; width: auto; height: 10px;
        cursor: ns-resize;
        transform: scaleY(var(--dmna-handle-scale, 1));
      }
      .dmna-handle-n { top: -6px; }
      .dmna-handle-s { bottom: -6px; }
      .dmna-handle-e, .dmna-handle-w {
        top: 5px; bottom: 5px; height: auto; width: 10px;
        cursor: ew-resize;
        transform: scaleX(var(--dmna-handle-scale, 1));
      }
      .dmna-handle-e { right: -6px; }
      .dmna-handle-w { left: -6px; }
      .dmna-note-box.is-active .dmna-handle::after {
        content: '';
        position: absolute;
        left: 50%; top: 50%;
        width: 7px; height: 7px;
        transform: translate(-50%, -50%);
        box-sizing: border-box;
        background: #fff;
        border: 1px solid #ff9800;
        box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
        pointer-events: none;
        transition: opacity 0.2s ease;
      }
      .dmna-note-box.is-active .dmna-handle-edge::after { border-radius: 50%; }
      .dmna-note-box.is-active.is-interacting .dmna-handle::after { opacity: 0; }
      .dmna-note-box.is-active .dmna-handle::before {
        content: attr(data-fine-icon);
        font-size: 10px;
      }
    }
`,
		`
    /* Popover (v3.0 Phase 3 Wave 3) — anchored under the active box,
       pinch-counter-scaled for mobile readability. */
    #dmna-popover {
      position: absolute;
      left: 0; top: 0;
      width: 343px;
      background: rgba(30, 30, 30, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 10px;
      padding: 10px;
      z-index: 10995;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
      display: none;
      transform-origin: 0 0;
      will-change: transform, opacity;
      box-sizing: border-box;
      transition: opacity 0.15s;
    }
    #dmna-popover.show { display: block; }
    /* While the page scrolls under a gesture that began outside the
       popover (interactions/scroll-fade, Task 7.18) it is all but
       clear, so what it covers can be seen; the transition above
       brings it back when the scrolling stops. */
    body.dmna-page-scrolling #dmna-popover.show { opacity: 0.12; }
    #dmna-popover-arrow {
      position: absolute;
      top: -8px;
      left: ${343 / 2 - 8}px;
      width: 0; height: 0;
      border-style: solid;
      border-width: 0 8px 8px 8px;
      border-color: transparent transparent rgba(30, 30, 30, 0.96) transparent;
      pointer-events: none;
    }
    /* Input row layout: 2-column grid — textarea soaks up the slack,
       sideStack pinned to a fixed width so its buttons stay roughly
       square (height 36 from .dmna-popover-side-btn min-height).
       Earlier this was a calc proportional to the popover width;
       Phase 4 polish widened the popover (POPOVER_WIDTH 260 → 343)
       to match action-row cell widths to the style sub-popover, and
       a proportional side stack would have ballooned into a wide
       rectangle. 40 px is just a hair above the 36 px button square
       so the buttons read as compact icons rather than stretched
       chips. */
    /* Header row (Phase 3, v4.2): hosts the Preview/Edit mode toggle
       on the left. justify-content keeps room for a future close /
       help affordance on the right. */
    #dmna-popover-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
    }
    /* Body length vs Danbooru's 5000 limit, left of "view help". */
    #dmna-popover-header .dmna-popover-count {
      margin-left: auto;
      color: rgba(255, 255, 255, 0.4);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      user-select: none;
    }
    #dmna-popover-header .dmna-popover-count.is-over {
      color: #ff8b8b;
    }
    /* Mode toggle + "view help" wiki link styled as inline text-links
       rather than chips — mirrors Danbooru's own Editing-note header
       (Preview affordance on the left, "view help" anchor on the
       right). Rest is a muted gray; hover/focus surfaces the blue
       accent + underline, matching Danbooru's native toolbar (icons
       read as recessive at rest, light up on intent).

       Scoped under #dmna-popover-header so the help <a>'s color isn't
       recoloured by Danbooru's own 'a { color: ... }' cascade — a bare
       .dmna-popover-help-link rule (0,1,0) loses to selectors like
       '#wrapper a' (0,1,1). Explicit transparent background +
       'outline: none' on the interactive states silence the UA button
       focus-fill / focus-ring that otherwise paints a white pill
       behind "Preview" once it's been clicked. The hover underline +
       color flip stays as the accessible focus indicator.

       The help link is an <a>, not a button, so :disabled handling is
       mode-toggle-only. */
    #dmna-popover-header .dmna-popover-mode-toggle,
    #dmna-popover-header .dmna-popover-help-link,
    #dmna-popover .dmna-popover-credit .dmna-popover-help-link {
      background: transparent;
      border: none;
      outline: none;
      color: rgba(255, 255, 255, 0.55);
      font-size: 13px;
      font-family: inherit;
      padding: 2px 0;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      text-decoration: none;
      box-shadow: none;
    }
    #dmna-popover-header .dmna-popover-mode-toggle:hover,
    #dmna-popover-header .dmna-popover-mode-toggle:focus,
    #dmna-popover-header .dmna-popover-mode-toggle:active,
    #dmna-popover-header .dmna-popover-help-link:hover,
    #dmna-popover-header .dmna-popover-help-link:focus,
    #dmna-popover-header .dmna-popover-help-link:active,
    #dmna-popover .dmna-popover-credit .dmna-popover-help-link:hover,
    #dmna-popover .dmna-popover-credit .dmna-popover-help-link:focus,
    #dmna-popover .dmna-popover-credit .dmna-popover-help-link:active {
      background: transparent;
      outline: none;
      color: #6bb6ff;
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    #dmna-popover-header .dmna-popover-mode-toggle:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
`,
		`
    /* Embed view (v6.0, TASK 3.2, ui/popover-tabs): the same popover
       with tabs for a header and one row of controls where the
       textarea is. Its size is the same for every tab and row: the
       Edit popover's width, a 27px header (the Edit
       header follows the page's line height: 19px by these rules,
       21.5px on Danbooru) so the tabs can be hit, and a taller input
       row. Every rule is
       under .is-embed (or switched off without it), so the Edit view
       is laid out exactly as before. */
    /* Outlines of the script's controls. Brighter in the Embed view
       (3:1 on the popover, Task 6.32); the Edit view keeps its own. */
    #dmna-popover {
      --dmna-ctl-line: rgba(255, 255, 255, 0.15);
      /* Warnings: yellow, apart from the orange of what is selected. */
      --dmna-warn: #ffe066;
    }
    #dmna-popover.is-embed { --dmna-ctl-line: rgba(255, 255, 255, 0.34); }
    #dmna-popover-embed-header {
      display: none;
      align-items: center;
      gap: 6px;
      height: 27px;
      margin-bottom: 8px;
    }
    #dmna-popover.is-embed #dmna-popover-embed-header { display: flex; }
    #dmna-popover.is-embed #dmna-popover-header { display: none; }
    #dmna-popover .dmna-tab-seg {
      position: relative;
      display: flex;
      flex: none;
      height: 100%;
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 6px;
    }
    /* Tab buttons are script buttons: id in the selector and their own
       background / color / cursor / box-shadow, so Danbooru's button
       rules don't repaint them (v5.3.2). ::after stretches the hit
       area into the popover's padding above and the gap below, to
       about 44px; nothing may clip it. */
    #dmna-popover .dmna-tab-btn,
    #dmna-popover .dmna-row-tab {
      position: relative;
      height: 100%;
      margin: 0;
      border: none;
      background: transparent;
      color: rgba(255, 255, 255, 0.6);
      font-family: inherit;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      box-shadow: none;
      outline: none;
    }
    #dmna-popover .dmna-tab-btn::after,
    #dmna-popover .dmna-row-tab::after {
      content: "";
      position: absolute;
      inset: -8px 0;
    }
    #dmna-popover .dmna-tab-btn {
      padding: 0 7px;
      min-width: 38px;
      font-size: 13px;
    }
    #dmna-popover .dmna-tab-btn:first-of-type { border-radius: 5px 0 0 5px; }
    #dmna-popover .dmna-tab-btn:last-of-type { border-radius: 0 5px 5px 0; }
    /* The marks under the picked names are thumbs that slide from
       name to name (popover-tabs.placeThumbs sets their place and
       width); the names stand over them. */
    #dmna-popover .dmna-tab-thumb,
    #dmna-popover .dmna-row-thumb {
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      pointer-events: none;
    }
    #dmna-popover .dmna-tab-thumb {
      background: #ff9800;
      border-radius: 5px 0 0 5px;
    }
    #dmna-popover .dmna-tab-thumb[data-at="text"] {
      border-radius: 0 5px 5px 0;
    }
    #dmna-popover .dmna-row-thumb {
      background: rgba(255, 255, 255, 0.16);
      border-radius: 5px;
    }
    #dmna-popover .dmna-tab-btn[aria-selected="true"] {
      color: #111;
    }
    /* Row names fill the rest of the header and share the spare width
       (wider targets). Items overflow to the right, so
       popover-tabs.fitEmbedTabs can tell by scrollWidth and step the
       font size down (the --dmna-row-font-* variables). */
    #dmna-popover .dmna-row-strip {
      position: relative;
      display: flex;
      flex: 1 1 0;
      min-width: 0;
      height: 100%;
      gap: 2px;
    }
    #dmna-popover .dmna-row-tab {
      flex: none;
      padding: 0 3px;
      border-radius: 5px;
    }
    #dmna-popover .dmna-row-tab[data-of="box"] {
      flex: 1 0 auto;
      font-size: var(--dmna-row-font-box, 12px);
    }
    #dmna-popover .dmna-row-tab[data-of="text"] {
      flex: 1 0 auto;
      font-size: var(--dmna-row-font-text, 12px);
    }
    #dmna-popover .dmna-row-tab[aria-selected="true"] {
      color: white;
    }
    #dmna-popover .dmna-row-tab:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-tab-btn:not([aria-selected="true"]):hover,
      #dmna-popover .dmna-row-tab:not([aria-selected="true"]):not(:disabled):hover {
        color: white;
      }
    }
    #dmna-popover .dmna-tab-btn:focus-visible,
    #dmna-popover .dmna-row-tab:focus-visible {
      outline: 2px solid #6bb6ff;
      outline-offset: 1px;
    }
    #dmna-popover[data-embed-tab="box"] .dmna-row-tab[data-of="text"],
    #dmna-popover[data-embed-tab="text"] .dmna-row-tab[data-of="box"] {
      display: none;
    }
    /* The input row is pinned, whatever the open row holds: taller
       than the Edit view's (Task 6.32), so controls can be 44px. */
    #dmna-popover.is-embed #dmna-popover-input-row {
      height: 150px;
    }
    #dmna-popover.is-embed:not([data-embed-row="text"]) #dmna-popover-input,
    #dmna-popover.is-embed:not([data-embed-row="text"]) #dmna-popover-highlight {
      display: none;
    }
    /* One pane per row, in the textarea's grid cell. A row's controls
       must fit: what doesn't is cut off, never grows the popover. */
    #dmna-popover .dmna-embed-pane {
      display: none;
      grid-column: 1;
      grid-row: 1;
      min-width: 0;
      min-height: 0;
      box-sizing: border-box;
      overflow: hidden;
      color: white;
      font-size: 13px;
      /* A drag that starts in a row never scrolls the page (Task 6.32):
         a slider's thumb missed by a few px moved the page, and the
         popover with it. Two fingers still zoom. */
      touch-action: pinch-zoom;
    }
    #dmna-popover.is-embed[data-embed-row="color"] .dmna-embed-pane[data-row="color"],
    #dmna-popover.is-embed[data-embed-row="corners"] .dmna-embed-pane[data-row="corners"],
    #dmna-popover.is-embed[data-embed-row="rotate"] .dmna-embed-pane[data-row="rotate"],
    #dmna-popover.is-embed[data-embed-row="order"] .dmna-embed-pane[data-row="order"],
    #dmna-popover.is-embed[data-embed-row="presets"] .dmna-embed-pane[data-row="presets"],
    #dmna-popover.is-embed[data-embed-row="size"] .dmna-embed-pane[data-row="size"],
    #dmna-popover.is-embed[data-embed-row="shape"] .dmna-embed-pane[data-row="shape"],
    #dmna-popover.is-embed[data-embed-row="align"] .dmna-embed-pane[data-row="align"],
    #dmna-popover.is-embed[data-embed-row="font"] .dmna-embed-pane[data-row="font"],
    #dmna-popover.is-embed[data-embed-row="shadow"] .dmna-embed-pane[data-row="shadow"] {
      display: block;
    }
    /* The row a tap left, while it slides out (popover-tabs.slide). A
       row laid out as a flexbox says so for its leaving state too, or
       its controls stack for the length of the slide. */
    #dmna-popover.is-embed .dmna-embed-pane.dmna-leaving,
    #dmna-popover.is-embed #dmna-popover-input.dmna-leaving {
      display: block;
      z-index: -1;
      pointer-events: none;
    }
    /* Changes fade instead of jumping (Task 6.32): the thumbs slide,
       names and the controls in a row change color, side buttons give
       under the finger and the original-view icon crossfades. Outlines
       that mark a pick are there, transparent, while not picked, so
       their color can fade too. */
    @media (prefers-reduced-motion: no-preference) {
      #dmna-popover .dmna-tab-thumb,
      #dmna-popover .dmna-row-thumb {
        transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1),
          width 0.3s cubic-bezier(0.2, 0.8, 0.2, 1),
          border-radius 0.3s ease;
      }
      #dmna-popover .dmna-tab-btn,
      #dmna-popover .dmna-row-tab {
        transition: color 0.25s ease, opacity 0.25s ease;
      }
      #dmna-popover .dmna-embed-pane button {
        transition: background-color 0.25s ease, border-color 0.25s ease,
          color 0.25s ease, outline-color 0.25s ease, opacity 0.25s ease;
      }
      #dmna-popover .dmna-box-swatch:not(.is-current),
      #dmna-popover .dmna-shadow-swatch:not(.is-on) {
        outline: 2px solid transparent;
        outline-offset: 2px;
      }
      #dmna-popover .dmna-pos-cell:not(.is-on),
      #dmna-popover .dmna-shadow-cell:not(.is-on) {
        outline: 2px solid transparent;
        outline-offset: -2px;
      }
      #dmna-popover.is-embed .dmna-popover-side-btn {
        transition: background-color 0.26s ease, border-color 0.26s ease,
          opacity 0.26s ease, transform 0.16s ease;
      }
      #dmna-popover.is-embed .dmna-popover-side-btn:not(:disabled):active {
        transform: scale(0.94);
      }
      #dmna-popover-orig .dmna-orig-covered,
      #dmna-popover-orig .dmna-orig-plain {
        transition: opacity 0.26s ease;
      }
    }
`,
		`
    /* Box › Color (ui/embed-color): chip and HEX field, then a strip
       of swatches seven wide (scrolled sideways for more, the default
       the seventh), then the Edge slider (ui/embed-box-edge, v6.3).
       Sized to the 150px input row: 2 + 44 + 6 + 44 + 6 + 44 = 146
       (the swatches are 32 in their 44 line: 12 between groups).
       Spacing (Task 6.32, every row): 8px or more between controls
       that are not one joined group, 12px between groups. */
    #dmna-popover .dmna-embed-pane[data-row="color"] {
      padding-top: 2px;
    }
    #dmna-popover .dmna-box-color-line {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 44px;
    }
    #dmna-popover .dmna-box-color-chip {
      flex: none;
      width: 44px;
      height: 44px;
      box-sizing: border-box;
      border: 1px solid #777;
      border-radius: 6px;
    }
    #dmna-popover .dmna-box-color-chip.is-default {
      border: 1px dashed #bbb;
    }
    #dmna-popover .dmna-box-color-chip.is-page {
      border: 2px dotted #bbb;
    }
    #dmna-popover .dmna-box-color-hex {
      flex: 1;
      min-width: 0;
      height: 44px;
      box-sizing: border-box;
      margin: 0;
      padding: 0 8px;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: #161616;
      color: white;
      font-family: monospace;
      font-size: 16px;
      line-height: normal;
      box-shadow: none;
    }
    #dmna-popover .dmna-box-color-hex::placeholder {
      color: #888;
    }
    #dmna-popover .dmna-box-color-hex:focus {
      outline: none;
      border-color: #4a9eff;
    }
    #dmna-popover .dmna-box-color-hex.is-invalid {
      border-color: #e53935;
    }
    /* Eyedropper (TASK 3.3), right of the HEX field. */
    #dmna-popover .dmna-box-eyedrop {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: white;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    #dmna-popover .dmna-box-eyedrop .dmna-eyedrop-icon {
      display: block;
      pointer-events: none;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-box-eyedrop:not(:disabled):hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-box-eyedrop:not(:disabled):active {
      background: rgba(74, 158, 255, 0.3);
    }
    /* Waiting for a tap on the image (v6.0.1): on, like a picked
       control — an orange outline over a tint. */
    #dmna-popover .dmna-box-eyedrop.is-on {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.16);
      box-shadow: inset 0 0 0 1px #ff9800;
    }
    /* Over the image while the eyedropper waits for a tap: takes the
       tap (a box would take it otherwise) and lets the page pan and
       zoom. Inside .note-container, like the Embed layer. */
    #dmna-eyedrop-layer {
      position: absolute;
      inset: 0;
      z-index: 240;
      background: transparent;
      cursor: crosshair;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }
    /* Loading the image (first press only). */
    #dmna-popover .dmna-box-eyedrop.is-busy {
      cursor: progress;
      opacity: 0.6;
    }
    #dmna-popover .dmna-box-eyedrop:disabled {
      cursor: not-allowed;
      opacity: 0.4;
    }
    /* Scrolls sideways inside a pane that scrolls nothing (pinch-zoom):
       pan-x here, and its end doesn't hand the swipe to the page. */
    #dmna-popover .dmna-box-swatch-row {
      display: flex;
      align-items: center;
      height: 44px;
      margin-top: 6px;
      overflow-x: auto;
      overflow-y: hidden;
      overscroll-behavior: contain;
      touch-action: pan-x pinch-zoom;
      scrollbar-width: none;
      user-select: none;
    }
    #dmna-popover .dmna-box-swatch-row::-webkit-scrollbar { display: none; }
    #dmna-popover .dmna-box-swatch-row.is-drag-scrolling,
    #dmna-popover .dmna-box-swatch-row.is-drag-scrolling .dmna-box-swatch {
      cursor: grabbing;
    }
    /* Seven to the strip's width: each in the middle of its seventh.
       With more than seven (.has-more) the cells are a little narrower
       and half of the eighth shows, so the strip is seen to go on. */
    #dmna-popover .dmna-box-swatch-row.has-more { --dmna-swatch-cols: 7.5; }
    #dmna-popover .dmna-box-swatch {
      position: relative;
      flex: none;
      width: 32px;
      height: 32px;
      min-width: 0;
      box-sizing: border-box;
      margin: 0 calc((100% / var(--dmna-swatch-cols, 7) - 32px) / 2);
      padding: 0;
      border: 1px solid rgba(255, 255, 255, 0.4);
      border-radius: 50%;
      background: transparent;
      color: inherit;
      cursor: pointer;
      box-shadow: none;
      touch-action: pan-x pinch-zoom;
    }
    /* A 39 x 44 target, as far as the cells go: wider would overlap
       the neighbours or leave the pane. */
    #dmna-popover .dmna-box-swatch::after {
      content: "";
      position: absolute;
      inset: -6px -3.5px;
    }
    #dmna-popover .dmna-box-swatch-row.has-more .dmna-box-swatch::after {
      inset: -6px -2.5px;
    }
    /* With fewer than six colors it still ends the line, as the
       seventh. */
    #dmna-popover .dmna-box-swatch.dmna-box-swatch-default:last-child {
      margin-left: auto;
    }
    #dmna-popover .dmna-box-swatch.dmna-box-swatch-default {
      border: 1px dashed #bbb;
      background: ${DEFAULT_NOTE_BACKGROUND};
    }
    #dmna-popover .dmna-box-swatch.is-current {
      outline: 2px solid #ff9800;
      outline-offset: 2px;
    }
    #dmna-popover .dmna-box-swatch:disabled {
      cursor: default;
      opacity: 0.4;
    }
    /* The Edge slider: its name and value over each other beside it. */
    #dmna-popover .dmna-edge-line {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 44px;
      margin-top: 6px;
    }
    #dmna-popover .dmna-edge-title {
      display: flex;
      flex: none;
      flex-direction: column;
      width: 84px;
      font-size: 11px;
      line-height: 14px;
      color: #ccc;
      white-space: nowrap;
    }
    #dmna-popover .dmna-edge-note {
      overflow: hidden;
      text-overflow: ellipsis;
      color: rgba(255, 255, 255, 0.6);
    }
    #dmna-popover .dmna-edge-note.is-warn { color: var(--dmna-warn); }
    #dmna-popover .dmna-edge-slider {
      flex: 1;
      min-width: 0;
      height: 44px;
      margin: 0;
      padding: 0;
      accent-color: #ff9800;
      touch-action: none;
      cursor: pointer;
    }
    #dmna-popover .dmna-edge-slider:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* The row's last line (Task 7.19): the Gradient switch, then the
       Edge slider or, with a gradient, its two colors, the direction
       and the swap: 44 + 8 + 4 x 44 + 3 x 8 = 252 px. */
    #dmna-popover .dmna-embed-pane[data-row="color"] {
      position: relative;
    }
    #dmna-popover .dmna-color-bottom {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 44px;
      margin-top: 6px;
    }
    #dmna-popover .dmna-color-bottom .dmna-edge-line {
      flex: 1;
      min-width: 0;
      margin-top: 0;
    }
    #dmna-popover .dmna-embed-pane.is-gradient .dmna-edge-line,
    #dmna-popover .dmna-embed-pane.is-custom-gradient .dmna-edge-line,
    #dmna-popover .dmna-embed-pane:not(.is-gradient) .dmna-gradient-stops,
    #dmna-popover .dmna-embed-pane:not(.is-custom-gradient) .dmna-gradient-note {
      display: none;
    }
    #dmna-popover .dmna-gradient-stops {
      display: flex;
      flex: 1;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    #dmna-popover .dmna-gradient-note {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      font-size: 11px;
      color: var(--dmna-warn);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #dmna-popover .dmna-gradient-toggle,
    #dmna-popover .dmna-gradient-stop,
    #dmna-popover .dmna-gradient-dir,
    #dmna-popover .dmna-gradient-swap,
    #dmna-popover .dmna-gradient-cell {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: white;
      font-size: 20px;
      line-height: 1;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    /* A color square, like the chip; its color is set inline. */
    #dmna-popover .dmna-gradient-stop {
      border-color: #777;
    }
    #dmna-popover .dmna-gradient-stop.is-current {
      outline: 2px solid #ff9800;
      outline-offset: 2px;
    }
    /* The gradient itself under the arrow (set inline). */
    #dmna-popover .dmna-gradient-dir {
      border-color: #777;
      text-shadow: 0 0 2px #000, 0 0 3px #000;
    }
    #dmna-popover .dmna-gradient-icon {
      display: block;
      width: 22px;
      height: 22px;
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, 0.6);
      border-radius: 4px;
      background: linear-gradient(to bottom, #ffffff, #4a6fa5);
      pointer-events: none;
    }
    #dmna-popover .dmna-gradient-toggle.is-on {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.2);
    }
    /* The direction pad, over the swatches and the last line until a
       cell is tapped: 3 x 44 + 2 x 4 = 140 px, in the row's 144. */
    #dmna-popover .dmna-gradient-pad {
      position: absolute;
      right: 0;
      bottom: 0;
      z-index: 2;
      display: grid;
      grid-template-columns: repeat(3, 44px);
      gap: 4px;
      padding: 0 0 0 8px;
      background: rgb(30, 30, 30);
    }
    #dmna-popover .dmna-gradient-pad[hidden] {
      display: none;
    }
    #dmna-popover .dmna-gradient-cell.is-on {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.2);
      color: #ffb74d;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-gradient-toggle:not(:disabled):not(.is-on):hover,
      #dmna-popover .dmna-gradient-swap:not(:disabled):hover,
      #dmna-popover .dmna-gradient-cell:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-gradient-toggle:not(:disabled):active,
    #dmna-popover .dmna-gradient-swap:not(:disabled):active,
    #dmna-popover .dmna-gradient-cell:not(:disabled):active {
      background: rgba(74, 158, 255, 0.3);
    }
    #dmna-popover .dmna-gradient-toggle:disabled,
    #dmna-popover .dmna-gradient-stop:disabled,
    #dmna-popover .dmna-gradient-dir:disabled,
    #dmna-popover .dmna-gradient-swap:disabled,
    #dmna-popover .dmna-gradient-cell:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* Box › Corners (ui/embed-corners): the 120 x 140 pick frame, then
       the two sliders and the link toggle. Picks are 24px squares on
       centers 48 / 58px apart, each with a 48px target. */
    #dmna-popover .dmna-embed-pane[data-row="corners"] {
      gap: 12px;
      padding-top: 1px;
    }
    #dmna-popover.is-embed[data-embed-row="corners"] .dmna-embed-pane[data-row="corners"],
    #dmna-popover.is-embed .dmna-embed-pane[data-row="corners"].dmna-leaving {
      display: flex;
    }
    /* Clips the picks' targets: past the frame they would reach under
       the pane's edge and into the sliders' column. */
    #dmna-popover .dmna-corner-frame {
      position: relative;
      flex: none;
      width: 120px;
      height: 140px;
      overflow: hidden;
      --dmna-corner-hw: 38px;
      --dmna-corner-hh: 48px;
      --dmna-corner-reach: 12px;
    }
    #dmna-popover .dmna-corner-shape {
      position: absolute;
      left: 50%;
      top: 50%;
      transform: translate(-50%, -50%);
      box-sizing: border-box;
      border: 1.5px solid rgba(255, 255, 255, 0.55);
      background: rgba(255, 255, 255, 0.08);
      pointer-events: none;
    }
    #dmna-popover .dmna-corner-pick {
      position: absolute;
      width: 20px;
      height: 20px;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: 2px solid #bbb;
      border-radius: 5px;
      background: #262626;
      color: inherit;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    /* The picks stand around the drawn box, 2 px off its outline and
       10 px from each other: a square outside each corner, a bar along
       each side, a circle in the middle. --dmna-corner-hw / -hh are
       half the drawn box (ui/embed-corners sets them); the frame is
       120 x 140 with the box at its center. Each pick's ::after reaches
       out to the frame's edge and halfway to its neighbours. */
    #dmna-popover .dmna-corner-pick::after {
      content: "";
      position: absolute;
    }
    #dmna-popover .dmna-corner-pick[data-pick="tl"],
    #dmna-popover .dmna-corner-pick[data-pick="bl"] {
      left: calc(38px - var(--dmna-corner-hw));
    }
    #dmna-popover .dmna-corner-pick[data-pick="tr"],
    #dmna-popover .dmna-corner-pick[data-pick="br"] {
      left: calc(62px + var(--dmna-corner-hw));
    }
    #dmna-popover .dmna-corner-pick[data-pick="tl"],
    #dmna-popover .dmna-corner-pick[data-pick="tr"] {
      top: calc(48px - var(--dmna-corner-hh));
    }
    #dmna-popover .dmna-corner-pick[data-pick="bl"],
    #dmna-popover .dmna-corner-pick[data-pick="br"] {
      top: calc(72px + var(--dmna-corner-hh));
    }
    #dmna-popover .dmna-corner-pick[data-pick="tl"]::after { inset: -12px -5px -5px -12px; }
    #dmna-popover .dmna-corner-pick[data-pick="tr"]::after { inset: -12px -12px -5px -5px; }
    #dmna-popover .dmna-corner-pick[data-pick="bl"]::after { inset: -5px -5px -12px -12px; }
    #dmna-popover .dmna-corner-pick[data-pick="br"]::after { inset: -5px -12px -12px -5px; }
    #dmna-popover .dmna-corner-pick[data-pick="t"],
    #dmna-popover .dmna-corner-pick[data-pick="b"] {
      left: calc(68px - var(--dmna-corner-hw));
      width: calc(2 * var(--dmna-corner-hw) - 16px);
      height: 12px;
    }
    #dmna-popover .dmna-corner-pick[data-pick="t"] { top: calc(56px - var(--dmna-corner-hh)); }
    #dmna-popover .dmna-corner-pick[data-pick="b"] { top: calc(72px + var(--dmna-corner-hh)); }
    #dmna-popover .dmna-corner-pick[data-pick="l"],
    #dmna-popover .dmna-corner-pick[data-pick="r"] {
      top: calc(78px - var(--dmna-corner-hh));
      width: 12px;
      height: calc(2 * var(--dmna-corner-hh) - 16px);
    }
    #dmna-popover .dmna-corner-pick[data-pick="l"] { left: calc(46px - var(--dmna-corner-hw)); }
    #dmna-popover .dmna-corner-pick[data-pick="r"] { left: calc(62px + var(--dmna-corner-hw)); }
    #dmna-popover .dmna-corner-pick[data-pick="t"]::after { inset: -14px -5px -10px; }
    #dmna-popover .dmna-corner-pick[data-pick="b"]::after { inset: -10px -5px -14px; }
    #dmna-popover .dmna-corner-pick[data-pick="l"]::after { inset: -5px -10px -5px -14px; }
    #dmna-popover .dmna-corner-pick[data-pick="r"]::after { inset: -5px -14px -5px -10px; }
    #dmna-popover .dmna-corner-pick[data-pick="all"] {
      left: 48px;
      top: 58px;
      width: 24px;
      height: 24px;
      border-radius: 50%;
    }
    #dmna-popover .dmna-corner-pick[data-pick="all"]::after {
      inset: calc(-1 * var(--dmna-corner-reach));
    }
    /* Picked like every other option: an orange outline over a tint
       (opaque, the drawn box runs under the picks), not a fill. */
    #dmna-popover .dmna-corner-pick.is-on {
      border-color: #ff9800;
      background: #5c421c;
    }
    #dmna-popover .dmna-corner-pick:disabled {
      cursor: default;
      opacity: 0.4;
    }
    #dmna-popover .dmna-corner-controls {
      flex: 1;
      min-width: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 40px;
      grid-template-rows: 16px 44px 16px 44px auto;
      column-gap: 8px;
      padding-top: 4px;
    }
    #dmna-popover .dmna-corner-label {
      grid-column: 1;
      font-size: 11px;
      line-height: 16px;
      color: #ccc;
    }
    #dmna-popover .dmna-corner-label[data-axis="v"] { grid-row: 3; }
    #dmna-popover .dmna-corner-slider {
      grid-column: 1;
      width: 100%;
      height: 44px;
      margin: 0;
      padding: 0;
      accent-color: #ff9800;
      touch-action: none;
      cursor: pointer;
    }
    #dmna-popover .dmna-corner-slider[data-axis="h"] { grid-row: 2; }
    #dmna-popover .dmna-corner-slider[data-axis="v"] { grid-row: 4; }
    /* The picked corners differ: the thumb shows the first of them. */
    #dmna-popover .dmna-corner-slider.is-mixed { opacity: 0.55; }
    #dmna-popover .dmna-corner-slider:disabled {
      cursor: default;
      opacity: 0.35;
    }
    #dmna-popover .dmna-corner-link {
      grid-column: 2;
      grid-row: 2 / 5;
      align-self: center;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      width: 40px;
      height: 44px;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: #888;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    #dmna-popover .dmna-corner-link.is-on {
      border-color: #ff9800;
      color: #ff9800;
    }
    /* A bracket from each slider's line to the button: what it links. */
    #dmna-popover .dmna-corner-link::before,
    #dmna-popover .dmna-corner-link::after {
      content: "";
      position: absolute;
      left: -9px;
      width: 28px;
      height: 8px;
      box-sizing: border-box;
      border: 0 solid var(--dmna-ctl-line);
      border-right-width: 1.5px;
      pointer-events: none;
    }
    #dmna-popover .dmna-corner-link::before {
      bottom: calc(100% + 1px);
      border-top-width: 1.5px;
      border-top-right-radius: 5px;
    }
    #dmna-popover .dmna-corner-link::after {
      top: calc(100% + 1px);
      border-bottom-width: 1.5px;
      border-bottom-right-radius: 5px;
    }
    #dmna-popover .dmna-corner-link.is-on::before,
    #dmna-popover .dmna-corner-link.is-on::after {
      border-color: #ff9800;
    }
    #dmna-popover .dmna-corner-link .dmna-corner-link-icon {
      display: block;
      pointer-events: none;
    }
    #dmna-popover .dmna-corner-link:disabled {
      cursor: default;
      opacity: 0.4;
    }
    #dmna-popover .dmna-corner-custom {
      grid-column: 1 / 3;
      grid-row: 5;
      /* Two lines in the 26 px under the sliders. */
      font-size: 11px;
      line-height: 13px;
      color: var(--dmna-warn);
    }
    #dmna-popover .dmna-corner-custom[hidden] { display: none; }
    /* Box › Rotate (ui/embed-rotate): the -1° · angle · +1° stepper
       and the flips, then the slider (and the custom note when the
       angle can't be read) — a stepper over its slider.
       2 + 44 + 8 + 36 + 8 + 44. */
    #dmna-popover .dmna-rotate-line {
      display: flex;
      align-items: center;
      gap: 12px;
      height: 44px;
      padding-top: 2px;
    }
    #dmna-popover .dmna-rotate-stepper {
      display: flex;
      flex: 1;
      min-width: 0;
      height: 44px;
    }
    #dmna-popover .dmna-rotate-step,
    #dmna-popover .dmna-rotate-flip,
    #dmna-popover .dmna-order-move {
      flex: none;
      height: 44px;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: white;
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    #dmna-popover .dmna-rotate-step {
      width: 40px;
      padding: 0;
    }
    #dmna-popover .dmna-rotate-step:first-child { border-radius: 6px 0 0 6px; }
    #dmna-popover .dmna-rotate-step:last-child { border-radius: 0 6px 6px 0; }
    /* One joined group: three segments sharing their borders. */
    #dmna-popover .dmna-rotate-flips {
      display: flex;
    }
    #dmna-popover .dmna-rotate-flip {
      width: 40px;
      padding: 0;
      border-radius: 0;
    }
    #dmna-popover .dmna-rotate-flip + .dmna-rotate-flip { margin-left: -1px; }
    #dmna-popover .dmna-rotate-flip:first-child { border-radius: 6px 0 0 6px; }
    #dmna-popover .dmna-rotate-flip:last-child { border-radius: 0 6px 6px 0; }
    #dmna-popover .dmna-rotate-flip svg {
      display: block;
      width: 20px;
      height: 20px;
      margin: auto;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-rotate-step:not(:disabled):hover {
        background: rgba(74, 158, 255, 0.18);
      }
      #dmna-popover .dmna-rotate-flip:not(:disabled):hover {
        background: rgba(74, 158, 255, 0.18);
      }
      #dmna-popover .dmna-order-move:not(:disabled):hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-rotate-step:not(:disabled):active,
    #dmna-popover .dmna-rotate-flip:not(:disabled):active,
    #dmna-popover .dmna-order-move:not(:disabled):active {
      background: rgba(74, 158, 255, 0.3);
    }
    /* Nothing to flip (the box looks the same turned over): dimmed, and
       a press still says why. */
    #dmna-popover .dmna-rotate-flip.is-same {
      opacity: 0.45;
    }
    #dmna-popover .dmna-rotate-step:disabled,
    #dmna-popover .dmna-rotate-flip:disabled,
    #dmna-popover .dmna-order-move:disabled {
      cursor: default;
      opacity: 0.35;
    }
    #dmna-popover .dmna-rotate-slider {
      display: block;
      width: 100%;
      height: 44px;
      margin: 8px 0 0;
      padding: 0;
      accent-color: #ff9800;
      touch-action: none;
      cursor: pointer;
    }
    /* The angle is beyond the slider's ±180°: the thumb sits at the end. */
    #dmna-popover .dmna-rotate-slider.is-beyond { opacity: 0.55; }
    #dmna-popover .dmna-rotate-slider:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* The stepper's middle: the angle and its unit in one dark cell
       between the two buttons. */
    #dmna-popover .dmna-rotate-label {
      display: flex;
      flex: 1;
      align-items: center;
      min-width: 0;
      height: 44px;
      box-sizing: border-box;
      padding-right: 8px;
      border: solid var(--dmna-ctl-line);
      border-width: 1px 0;
      background: #161616;
    }
    #dmna-popover .dmna-rotate-label:focus-within { border-color: #4a9eff; }
    #dmna-popover .dmna-rotate-field {
      flex: 1;
      min-width: 0;
      width: 0;
      height: 42px;
      box-sizing: border-box;
      margin: 0;
      padding: 0 1px 0 4px;
      border: none;
      border-radius: 0;
      background: transparent;
      color: white;
      font-size: 16px;
      line-height: normal;
      text-align: right;
      box-shadow: none;
      appearance: textfield;
      -moz-appearance: textfield;
    }
    #dmna-popover .dmna-rotate-field::-webkit-inner-spin-button,
    #dmna-popover .dmna-rotate-field::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    #dmna-popover .dmna-rotate-field:focus { outline: none; }
    #dmna-popover .dmna-rotate-field:disabled { opacity: 0.35; }
    #dmna-popover .dmna-rotate-unit {
      font-size: 16px;
      color: white;
    }
    #dmna-popover .dmna-rotate-custom {
      margin-top: 8px;
      font-size: 11px;
      line-height: 14px;
      color: var(--dmna-warn);
    }
    #dmna-popover .dmna-rotate-custom[hidden] { display: none; }
`,
		`
    /* Text › Size and Shape (ui/embed-text-size, v6.9, Task 7.62):
       three lines, each a name, a slider and a number, as tall and as
       far apart as the side buttons beside them (3 x 46 + 2 x 6). The
       last line of Shape is Mirror (ui/embed-text-mirror). */
    #dmna-popover.is-embed[data-embed-row="size"] .dmna-embed-pane[data-row="size"],
    #dmna-popover.is-embed .dmna-embed-pane[data-row="size"].dmna-leaving,
    #dmna-popover.is-embed[data-embed-row="shape"] .dmna-embed-pane[data-row="shape"],
    #dmna-popover.is-embed .dmna-embed-pane[data-row="shape"].dmna-leaving {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    #dmna-popover .dmna-measure-line {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      height: 46px;
    }
    #dmna-popover .dmna-measure-name {
      display: flex;
      flex: none;
      flex-direction: column;
      width: 52px;
      font-size: 13px;
      line-height: 16px;
      color: #ddd;
      white-space: nowrap;
    }
    /* Under the name: what the value is for, or why it is off. */
    #dmna-popover .dmna-measure-note {
      overflow: hidden;
      font-size: 10px;
      line-height: 12px;
      text-overflow: ellipsis;
      color: rgba(255, 255, 255, 0.6);
    }
    #dmna-popover .dmna-measure-note:empty { display: none; }
    #dmna-popover .dmna-measure-note.is-target {
      color: #ffb74d;
      font-weight: 600;
    }
    #dmna-popover .dmna-measure-note.is-warn { color: var(--dmna-warn); }
    /* Text › Align (ui/embed-text-align): the line alignment over No
       wrap, beside the position pad: 14 + 4 + 132. */
    #dmna-popover.is-embed[data-embed-row="align"] .dmna-embed-pane[data-row="align"],
    #dmna-popover.is-embed .dmna-embed-pane[data-row="align"].dmna-leaving {
      display: flex;
      gap: 12px;
    }
    #dmna-popover .dmna-align-left {
      display: flex;
      flex: none;
      flex-direction: column;
      width: 130px;
    }
    #dmna-popover .dmna-align-right {
      flex: 1;
      min-width: 0;
    }
    #dmna-popover .dmna-align-title {
      height: 14px;
      margin-bottom: 4px;
      overflow: hidden;
      font-size: 11px;
      line-height: 14px;
      color: #ccc;
      white-space: nowrap;
    }
    #dmna-popover .dmna-align-note { color: rgba(255, 255, 255, 0.6); }
    #dmna-popover .dmna-align-note::before { content: ' · '; }
    #dmna-popover .dmna-align-note:empty::before { content: none; }
    #dmna-popover .dmna-align-line {
      display: flex;
      height: 44px;
    }
    #dmna-popover .dmna-align-btn,
    #dmna-popover .dmna-nowrap-btn,
    #dmna-popover .dmna-pos-cell,
    #dmna-popover .dmna-shadow-cell {
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: white;
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    #dmna-popover .dmna-align-btn {
      flex: 1;
      height: 44px;
      position: relative;
      border-radius: 0;
    }
    #dmna-popover .dmna-align-btn + .dmna-align-btn { margin-left: -1px; }
    #dmna-popover .dmna-align-btn:first-child { border-radius: 6px 0 0 6px; }
    #dmna-popover .dmna-align-btn:last-child { border-radius: 0 6px 6px 0; }
    /* Over its neighbours' borders, so the orange one shows whole. */
    #dmna-popover .dmna-align-btn.is-on { z-index: 1; }
    #dmna-popover .dmna-nowrap-btn {
      flex: none;
      gap: 8px;
      height: 44px;
      margin-top: 12px;
      font-size: 13px;
    }
    #dmna-popover .dmna-align-btn svg,
    #dmna-popover .dmna-nowrap-btn svg {
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
      fill: none;
    }
    #dmna-popover .dmna-nowrap-btn .dmna-nowrap-side {
      stroke-width: 1.5;
      stroke-opacity: 0.55;
    }
    #dmna-popover .dmna-align-btn.is-on,
    #dmna-popover .dmna-nowrap-btn.is-on {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.2);
      color: #ffb74d;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-align-btn:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
      #dmna-popover .dmna-nowrap-btn:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
      #dmna-popover .dmna-pos-cell:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
      #dmna-popover .dmna-shadow-cell:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
      #dmna-popover .dmna-shadow-swatch:not(:disabled):hover {
        border-color: white;
      }
    }
    #dmna-popover .dmna-align-btn:not(:disabled):active,
    #dmna-popover .dmna-nowrap-btn:not(:disabled):active,
    #dmna-popover .dmna-pos-cell:not(:disabled):active,
    #dmna-popover .dmna-shadow-cell:not(:disabled):active {
      background: rgba(74, 158, 255, 0.3);
    }
    #dmna-popover .dmna-align-btn:disabled,
    #dmna-popover .dmna-nowrap-btn:disabled,
    #dmna-popover .dmna-pos-cell:disabled,
    #dmna-popover .dmna-shadow-cell:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* Text › Font (ui/embed-text-font, v6.1 Task 7.3): a title and a
       strip of fonts scrolled sideways, then the Soften slider under
       its title (ui/embed-text-soften, v6.3 Task 7.16).
       2 + 14 + 4 + 44 + 8 + 14 + 4 + 44 = 134. */
    #dmna-popover.is-embed[data-embed-row="font"] .dmna-embed-pane[data-row="font"],
    #dmna-popover.is-embed .dmna-embed-pane[data-row="font"].dmna-leaving {
      padding-top: 2px;
    }
    #dmna-popover .dmna-font-row-title,
    #dmna-popover .dmna-soften-title {
      display: flex;
      gap: 4px;
      height: 14px;
      overflow: hidden;
      font-size: 11px;
      line-height: 14px;
      color: #ccc;
      white-space: nowrap;
    }
    #dmna-popover .dmna-soften-col { margin-top: 8px; }
    #dmna-popover .dmna-font-row-target,
    #dmna-popover .dmna-soften-note {
      overflow: hidden;
      text-overflow: ellipsis;
      color: rgba(255, 255, 255, 0.6);
    }
    #dmna-popover .dmna-font-row-target::before,
    #dmna-popover .dmna-soften-note::before { content: '· '; }
    #dmna-popover .dmna-font-row-target:empty::before,
    #dmna-popover .dmna-soften-note:empty::before { content: none; }
    #dmna-popover .dmna-font-row-target.is-warn,
    #dmna-popover .dmna-soften-note.is-warn { color: var(--dmna-warn); }
    #dmna-popover .dmna-soften-slider {
      width: 100%;
      height: 44px;
      margin: 4px 0 0;
      padding: 0;
      accent-color: #ff9800;
      touch-action: none;
      cursor: pointer;
    }
    #dmna-popover .dmna-soften-slider:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* The strip scrolls sideways inside a pane that scrolls nothing
       (pinch-zoom): pan-x here, and its end doesn't hand the swipe to
       the page. */
    #dmna-popover .dmna-font-strip {
      display: flex;
      gap: 8px;
      margin-top: 4px;
      height: 44px;
      overflow-x: auto;
      overflow-y: hidden;
      overscroll-behavior: contain;
      touch-action: pan-x pinch-zoom;
      scrollbar-width: none;
      user-select: none;
    }
    #dmna-popover .dmna-font-strip::-webkit-scrollbar { display: none; }
    /* A mouse drag scrolling the strip (utils/strip-scroll): the button
       it began on doesn't look pressed. */
    #dmna-popover .dmna-font-strip.is-drag-scrolling,
    #dmna-popover .dmna-font-strip.is-drag-scrolling .dmna-font-pick {
      cursor: grabbing;
    }
    #dmna-popover .dmna-font-strip.is-drag-scrolling .dmna-font-pick:not(.is-on) {
      background: rgba(255, 255, 255, 0.06);
    }
    #dmna-popover .dmna-font-pick {
      flex: none;
      height: 44px;
      box-sizing: border-box;
      margin: 0;
      padding: 0 12px;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: white;
      font-size: 17px;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      box-shadow: none;
      touch-action: pan-x pinch-zoom;
    }
    #dmna-popover .dmna-font-pick.is-on {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.2);
      color: #ffb74d;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-font-pick:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-font-pick:not(:disabled):active {
      background: rgba(74, 158, 255, 0.3);
    }
    #dmna-popover .dmna-font-pick:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* Three joined buttons from the sliders' start to the numbers' end. */
    #dmna-popover .dmna-mirror-group {
      display: flex;
      flex: 1;
    }
    #dmna-popover .dmna-mirror-btn {
      position: relative;
      display: flex;
      flex: 1;
      align-items: center;
      justify-content: center;
      height: 44px;
      box-sizing: border-box;
      margin: 0;
      padding: 0 4px;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 0;
      background: rgba(255, 255, 255, 0.06);
      color: white;
      font-size: 12px;
      line-height: 14px;
      white-space: nowrap;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    #dmna-popover .dmna-mirror-btn + .dmna-mirror-btn { margin-left: -1px; }
    #dmna-popover .dmna-mirror-btn:first-child { border-radius: 6px 0 0 6px; }
    #dmna-popover .dmna-mirror-btn:last-child { border-radius: 0 6px 6px 0; }
    #dmna-popover .dmna-mirror-btn svg {
      display: block;
      flex: none;
      width: 22px;
      height: 22px;
      stroke: currentColor;
      stroke-width: 2.4;
      stroke-linecap: round;
      stroke-linejoin: round;
      fill: none;
      pointer-events: none;
    }
    /* Over its neighbours' borders, so the orange one shows whole. */
    #dmna-popover .dmna-mirror-btn.is-on {
      z-index: 1;
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.2);
      color: #ffb74d;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-mirror-btn:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-mirror-btn:not(:disabled):active {
      background: rgba(74, 158, 255, 0.3);
    }
    #dmna-popover .dmna-mirror-btn:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* Text › Shadow (ui/embed-text-shadow): the 3 x 3 direction pad
       (14 + 4 + 122) beside the distance and blur
       sliders and the color line: 14 + 4 + 32 + 4 + 32 + 8 + 44. */
    #dmna-popover.is-embed[data-embed-row="shadow"] .dmna-embed-pane[data-row="shadow"],
    #dmna-popover.is-embed .dmna-embed-pane[data-row="shadow"].dmna-leaving {
      display: flex;
      gap: 12px;
      padding-top: 2px;
    }
    #dmna-popover .dmna-shadow-left {
      display: flex;
      flex: none;
      flex-direction: column;
      gap: 4px;
      width: 103px;
    }
    #dmna-popover .dmna-shadow-right {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    #dmna-popover .dmna-shadow-title,
    #dmna-popover .dmna-shadow-note {
      height: 14px;
      font-size: 11px;
      line-height: 14px;
      color: #ccc;
      white-space: nowrap;
      overflow: hidden;
    }
    #dmna-popover .dmna-shadow-note { color: rgba(255, 255, 255, 0.6); }
    #dmna-popover .dmna-shadow-note.is-warn { color: var(--dmna-warn); }
    #dmna-popover .dmna-shadow-line {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 32px;
    }
    #dmna-popover .dmna-shadow-label {
      flex: none;
      width: 48px;
      font-size: 11px;
      color: #ccc;
    }
    /* 36 px to press in a 32 px line: it reaches 2 px into the gaps
       above and under it, never onto another control. */
    #dmna-popover .dmna-shadow-slider {
      flex: 1;
      min-width: 0;
      height: 36px;
      margin: -2px 0;
      padding: 0;
      accent-color: #ff9800;
      touch-action: none;
      cursor: pointer;
    }
    #dmna-popover .dmna-shadow-slider:disabled {
      cursor: default;
      opacity: 0.35;
    }
    #dmna-popover .dmna-shadow-colors {
      display: flex;
      align-items: center;
      gap: 10px;
      height: 44px;
      margin-top: 4px;
    }
    #dmna-popover .dmna-shadow-swatch {
      position: relative;
      flex: none;
      width: 28px;
      height: 28px;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: 1px solid rgba(255, 255, 255, 0.4);
      border-radius: 50%;
      background: var(--dmna-swatch);
      color: inherit;
      cursor: pointer;
      box-shadow: none;
    }
    /* A 38 x 44 target, up to the neighbours. */
    #dmna-popover .dmna-shadow-swatch::after {
      content: "";
      position: absolute;
      inset: -8px -5px;
    }
    #dmna-popover .dmna-shadow-swatch.is-on {
      outline: 2px solid #ff9800;
      outline-offset: 2px;
    }
    #dmna-popover .dmna-shadow-swatch:disabled {
      cursor: default;
      opacity: 0.4;
    }
    #dmna-popover .dmna-shadow-hex {
      flex: 1;
      min-width: 0;
      height: 44px;
      box-sizing: border-box;
      margin: 0;
      padding: 0 6px;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: #161616;
      color: white;
      font-family: monospace;
      font-size: 16px;
      line-height: normal;
      box-shadow: none;
    }
    #dmna-popover .dmna-shadow-hex:focus {
      outline: none;
      border-color: #4a9eff;
    }
    #dmna-popover .dmna-shadow-hex:disabled { opacity: 0.35; }
    /* The number and its unit in one dark cell, all of it a label. */
    #dmna-popover .dmna-measure-value {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      gap: 2px;
      width: 62px;
      height: 44px;
      box-sizing: border-box;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: #161616;
    }
    #dmna-popover .dmna-measure-value:focus-within { border-color: #4a9eff; }
    #dmna-popover .dmna-measure-field {
      width: 38px;
      height: 42px;
      box-sizing: border-box;
      margin: 0;
      padding: 0 1px;
      border: none;
      border-radius: 0;
      background: transparent;
      color: white;
      font-size: 16px;
      line-height: normal;
      text-align: right;
      box-shadow: none;
      appearance: textfield;
      -moz-appearance: textfield;
    }
    #dmna-popover .dmna-measure-field::-webkit-inner-spin-button,
    #dmna-popover .dmna-measure-field::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    #dmna-popover .dmna-measure-field:focus { outline: none; }
    #dmna-popover .dmna-measure-field:disabled { opacity: 0.35; }
    #dmna-popover .dmna-measure-unit {
      width: 13px;
      font-size: 13px;
      color: #ccc;
    }
    #dmna-popover .dmna-measure-slider {
      flex: 1;
      min-width: 0;
      height: 44px;
      margin: 0;
      padding: 0;
      accent-color: #ff9800;
      touch-action: none;
      cursor: pointer;
    }
    /* The value is past the slider's ends: the thumb sits at the end. */
    #dmna-popover .dmna-measure-slider.is-beyond { opacity: 0.55; }
    #dmna-popover .dmna-measure-slider:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* One joined 3 x 3 pad: the cells share the grid's border and
       are divided by lines. */
    #dmna-popover .dmna-pos-grid,
    #dmna-popover .dmna-shadow-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      grid-template-rows: repeat(3, 40px);
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      overflow: hidden;
    }
    #dmna-popover .dmna-pos-grid {
      height: 132px;
      box-sizing: border-box;
      grid-template-rows: repeat(3, 1fr);
    }
    #dmna-popover .dmna-pos-cell,
    #dmna-popover .dmna-shadow-cell {
      border: none;
      border-radius: 0;
    }
    #dmna-popover .dmna-pos-cell:not(:nth-child(3n)),
    #dmna-popover .dmna-shadow-cell:not(:nth-child(3n)) {
      border-right: 1px solid var(--dmna-ctl-line);
    }
    #dmna-popover .dmna-pos-cell:nth-child(-n + 6),
    #dmna-popover .dmna-shadow-cell:nth-child(-n + 6) {
      border-bottom: 1px solid var(--dmna-ctl-line);
    }
    #dmna-popover .dmna-pos-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.45);
    }
    #dmna-popover .dmna-pos-cell.is-on,
    #dmna-popover .dmna-shadow-cell.is-on {
      color: #ffb74d;
      background: rgba(255, 152, 0, 0.2);
      outline: 2px solid #ff9800;
      outline-offset: -2px;
    }
    #dmna-popover .dmna-pos-cell.is-on .dmna-pos-dot {
      width: 10px;
      height: 10px;
      background: #ff9800;
    }
`,
		`
    /* Box › Presets (ui/embed-presets): four slots (Recent and three of
       the user's) over Save · Clear · Copy · Apply to others.
       2 + 76 + 12 + 44 in the 150px pane. */
    #dmna-popover.is-embed[data-embed-row="presets"] .dmna-embed-pane[data-row="presets"],
    #dmna-popover.is-embed .dmna-embed-pane[data-row="presets"].dmna-leaving {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 2px;
    }
    #dmna-popover .dmna-preset-slots,
    #dmna-popover .dmna-preset-actions {
      display: flex;
      gap: 8px;
    }
    #dmna-popover .dmna-preset-slot,
    #dmna-popover .dmna-preset-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      border: 1px solid var(--dmna-ctl-line);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: white;
      line-height: 1;
      cursor: pointer;
      box-shadow: none;
      touch-action: manipulation;
    }
    /* Four slots fill the line; with more, each is 58 px, the fifth
       shows its edge and the line scrolls sideways (Task 6.32). The
       line is its own scroller, so it pans inside the pane, which
       doesn't. */
    #dmna-popover .dmna-preset-slots {
      overflow-x: auto;
      overscroll-behavior: contain;
      touch-action: pan-x pinch-zoom;
      scrollbar-width: none;
    }
    #dmna-popover .dmna-preset-slots::-webkit-scrollbar { display: none; }
    /* A mouse drag scrolling the line (utils/strip-scroll), Task 7.10. */
    #dmna-popover .dmna-preset-slots.is-drag-scrolling,
    #dmna-popover .dmna-preset-slots.is-drag-scrolling .dmna-preset-slot {
      cursor: grabbing;
    }
    #dmna-popover .dmna-preset-slots.is-drag-scrolling .dmna-preset-slot:not(:disabled) {
      background: rgba(255, 255, 255, 0.06);
    }
    #dmna-popover .dmna-preset-slot {
      flex: 1 0 58px;
      flex-direction: column;
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
      gap: 6px;
      height: 76px;
      padding: 4px 2px;
    }
    #dmna-popover .dmna-preset-btn {
      flex: auto;
      height: 44px;
      padding: 0 6px;
      font-size: 13px;
      white-space: nowrap;
    }
    #dmna-popover .dmna-preset-thumb {
      display: flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 52px;
      height: 38px;
      box-sizing: border-box;
      padding: 2px 4px;
      border: 1px solid rgba(255, 255, 255, 0.5);
      overflow: hidden;
    }
    #dmna-popover .dmna-preset-thumb.is-empty {
      border-style: dashed;
      background: transparent;
    }
    #dmna-popover .dmna-preset-thumb.is-empty .dmna-preset-aa { display: none; }
    /* Readable on any box color, like the Order row's. */
    #dmna-popover .dmna-preset-aa {
      font-size: 11px;
      font-weight: bold;
      line-height: 1;
      color: white;
      mix-blend-mode: difference;
    }
    #dmna-popover .dmna-preset-name {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 12px;
      color: #ccc;
    }
    #dmna-popover .dmna-preset-slot.is-current {
      border-color: #ff9800;
    }
    #dmna-popover .dmna-preset-btn.is-on {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.2);
      color: #ffb74d;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-preset-slot:not(:disabled):hover {
        background: rgba(74, 158, 255, 0.18);
      }
      #dmna-popover .dmna-preset-btn:not(:disabled):not(.is-on):hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-preset-slot:not(:disabled):active,
    #dmna-popover .dmna-preset-btn:not(:disabled):active {
      background: rgba(74, 158, 255, 0.3);
    }
    #dmna-popover .dmna-preset-slot:disabled,
    #dmna-popover .dmna-preset-btn:disabled {
      cursor: default;
      opacity: 0.35;
    }
    /* Box › Order (ui/embed-order): 52px rows with 44px buttons, two
       whole and most of a third in the 150px pane; the list scrolls,
       not the pane. */
    #dmna-popover .dmna-order-list {
      position: relative;
      height: 100%;
      overflow-y: auto;
      overscroll-behavior: contain;
      touch-action: pan-y;
    }
    #dmna-popover .dmna-order-list[hidden],
    #dmna-popover .dmna-order-empty[hidden] { display: none; }
    #dmna-popover .dmna-order-row {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 52px;
      box-sizing: border-box;
      padding: 0 2px 0 4px;
      border-left: 3px solid transparent;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      cursor: pointer;
      /* A row is held to drag it (Task 7.4): no text selection, no
         callout under the finger. */
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }
    /* The lifted row follows the pointer over the others, opaque, and
       picked or not (the list in the selector outranks .is-picked). */
    #dmna-popover .dmna-order-list .dmna-order-row.is-lifted {
      position: relative;
      z-index: 1;
      background: rgb(30, 30, 30);
      box-shadow: inset 0 0 0 2px #ff9800, 0 4px 12px rgba(0, 0, 0, 0.6);
      cursor: grabbing;
    }
    #dmna-popover .dmna-order-list .dmna-order-row.is-self.is-lifted {
      background: linear-gradient(rgba(255, 152, 0, 0.12), rgba(255, 152, 0, 0.12)),
        rgb(30, 30, 30);
    }
    #dmna-popover .dmna-order-list.is-sorting .dmna-order-row:not(.is-lifted) {
      transition: transform 150ms ease;
    }
    @media (prefers-reduced-motion: reduce) {
      #dmna-popover .dmna-order-list.is-sorting .dmna-order-row:not(.is-lifted) {
        transition: none;
      }
    }
    #dmna-popover .dmna-order-row.is-self {
      border-left-color: #ff9800;
      background: rgba(255, 152, 0, 0.12);
    }
    #dmna-popover .dmna-order-row.is-picked {
      background: rgba(255, 200, 0, 0.24);
    }
    #dmna-popover .dmna-order-slot {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 26px;
    }
    #dmna-popover .dmna-order-thumb {
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, 0.5);
    }
    /* Readable on any box color. */
    #dmna-popover .dmna-order-aa {
      font-size: 10px;
      font-weight: bold;
      line-height: 1;
      color: white;
      mix-blend-mode: difference;
    }
    #dmna-popover .dmna-order-text {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 13px;
    }
    #dmna-popover .dmna-order-warn {
      margin-right: 4px;
      color: var(--dmna-warn);
    }
    /* ▲ ▼ are one joined pair (the row's 8px gap taken back). */
    #dmna-popover .dmna-order-move {
      width: 44px;
      padding: 0;
      border-radius: 6px 0 0 6px;
    }
    #dmna-popover .dmna-order-move + .dmna-order-move {
      margin-left: -9px;
      border-radius: 0 6px 6px 0;
    }
    #dmna-popover .dmna-order-empty {
      padding-top: 10px;
      font-size: 13px;
      color: #aaa;
    }
`,
		`
    /* Side buttons, top to bottom. Edit: touch zones, undo, Aa. Embed:
       original view, undo, then touch zones on the Box tab or Aa on
       the Text tab — undo and Aa where they are in Edit. */
    #dmna-popover #dmna-popover-orig { display: none; }
    #dmna-popover.is-embed #dmna-popover-orig { display: flex; }
    #dmna-popover.is-embed #dmna-popover-eye { order: 1; }
    #dmna-popover.is-embed[data-embed-tab="text"] #dmna-popover-eye,
    #dmna-popover.is-embed[data-embed-tab="box"] #dmna-popover-style-toggle {
      display: none;
    }
    #dmna-popover #dmna-popover-orig.is-on {
      border-color: #4a9eff;
      background: rgba(74, 158, 255, 0.30);
    }
    /* The icon says what a tap leaves: the note's box over the picture
       while the note is drawn, the picture alone while it is not. */
    #dmna-popover-orig .dmna-orig-plain,
    #dmna-popover-orig.is-on .dmna-orig-covered { opacity: 0; }
    #dmna-popover-orig.is-on .dmna-orig-plain { opacity: 1; }
    /* "view help" moves from the header to the left end of the credit
       line, which otherwise takes no taps. */
    #dmna-popover.is-embed .dmna-popover-credit {
      display: flex;
      justify-content: space-between;
      align-items: center;
      color: rgba(255, 255, 255, 0.6);
    }
    #dmna-popover .dmna-popover-credit .dmna-popover-help-link {
      position: relative;
      padding: 0;
      font-size: 11px;
      line-height: 10px;
      pointer-events: auto;
    }
    /* The body length follows "view help"; the version stays right. */
    #dmna-popover .dmna-popover-credit .dmna-popover-count {
      margin: 0 auto 0 12px;
      color: rgba(255, 255, 255, 0.6);
      font-size: 11px;
      line-height: 10px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    #dmna-popover .dmna-popover-credit .dmna-popover-count.is-over {
      color: #ff8b8b;
    }
    #dmna-popover .dmna-popover-credit .dmna-popover-help-link::after {
      content: "";
      position: absolute;
      inset: -10px -12px -8px -8px;
    }
    #dmna-popover-input-row {
      /* Containing block for #dmna-popover-highlight. */
      position: relative;
      display: grid;
      grid-template-columns: 1fr 40px;
      gap: 8px;
      align-items: stretch;
    }
    /* Mirror of the textarea's text, laid exactly over it, that tints
       the rendered text while the blocked Aa button is held
       (ui/text-highlight). Absolutely positioned inside the grid, so
       its box is the textarea's grid area and its content can't size
       the row. Both end lines are named: for an absolutely positioned
       grid child an "auto" line means the container's edge, which
       made the mirror as wide as the whole row. Font, padding and
       border widths are copied from the textarea when it is shown. */
    #dmna-popover-highlight {
      position: absolute;
      grid-column: 1 / 2;
      grid-row: 1 / 2;
      top: 0;
      right: 0;
      bottom: 0;
      left: 0;
      margin: 0;
      box-sizing: border-box;
      border-style: solid;
      border-color: transparent;
      overflow: hidden;
      pointer-events: none;
      color: transparent;
      white-space: pre-wrap;
      overflow-wrap: break-word;
      opacity: 0;
      transition: opacity 320ms ease-out;
    }
    #dmna-popover-highlight.is-shown {
      opacity: 1;
      transition: opacity 140ms ease-out;
    }
    /* No padding or border: either would move the text off the
       textarea's. box-shadow draws the outline without taking space. */
    .dmna-text-mark {
      background: rgba(255, 213, 79, 0.4);
      box-shadow: 0 0 0 1px rgba(255, 213, 79, 0.85);
      border-radius: 3px;
      -webkit-box-decoration-break: clone;
      box-decoration-break: clone;
    }
    /* The tag dim (ui/text-highlight, v6.0.1): a second mirror over
       the textarea (the Embed view's text row; the Edit view too since
       v6.1, Task 7.8), which lays a block of
       the textarea's own background (the popover's 30,30,30 under its
       0.4 black, 18,18,18) over every tag, so tags read faint and the
       text stands out. Laid out like #dmna-popover-highlight. Only
       backgrounds: the letters, caret and selection are the
       textarea's, so a 1px drift on a phone only shows at a tag's
       edge. */
    #dmna-popover-tagdim {
      display: none;
      position: absolute;
      grid-column: 1 / 2;
      grid-row: 1 / 2;
      top: 0;
      right: 0;
      bottom: 0;
      left: 0;
      margin: 0;
      box-sizing: border-box;
      border-style: solid;
      border-color: transparent;
      overflow: hidden;
      pointer-events: none;
      color: transparent;
      white-space: pre-wrap;
      overflow-wrap: break-word;
    }
    #dmna-popover:not(.is-embed) #dmna-popover-tagdim.is-on,
    #dmna-popover.is-embed[data-embed-row="text"] #dmna-popover-tagdim.is-on {
      display: block;
    }
    /* No padding or border, as .dmna-text-mark. */
    .dmna-tag-dim {
      background: rgba(18, 18, 18, 0.6);
      -webkit-box-decoration-break: clone;
      box-decoration-break: clone;
    }
    #dmna-popover-input,
    #dmna-popover-preview {
      grid-column: 1;
      grid-row: 1;
    }
    #dmna-popover-input {
      min-width: 0;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(0, 0, 0, 0.4);
      color: white;
      /* 16px: iOS Safari zooms the page when a focused field is
         smaller. Applies to every text field and select (v5.1). */
      font-size: 16px;
      font-family: inherit;
      line-height: 1.4;
      box-sizing: border-box;
      outline: none;
      resize: none;
      /* Scrolled to its end, the text stops: the page under the
         popover doesn't take over (Task 6.32). */
      overscroll-behavior: contain;
    }
    /* Preview-mode read-only sibling of the textarea (Phase 3, v4.2).
       Matches the textarea's padding/border/font so the swap looks
       like a mode change rather than a layout shift. overflow-wrap
       guards against unbroken markup pushing the popover wider. */
    /* Inside-preview styling that Danbooru applies via its own
       notes.scss but that we'd otherwise miss — the sanitizer keeps
       <tn> as a raw element (NoteSanitizer ALLOWED_ELEMENTS includes
       "tn") and Danbooru styles it via .tn class. We cover both
       the bare-element form and the explicit class form because the
       sanitizer accepts either when the user types markup by hand.
       Color resolves through --note-tn-color → --muted-text-color →
       --grey-4 (#9192a7). */
    #dmna-popover-preview tn,
    #dmna-popover-preview .tn {
      font-size: 0.8em;
      color: #9192a7;
    }
    #dmna-popover-preview {
      /* Containment: note markup may carry position / inset / z-index
         (NoteSanitizer allows them). Without a positioned, paint-
         contained box a previewed note could cover the popover's own
         buttons (v5.1). */
      position: relative;
      isolation: isolate;
      contain: paint;
      min-width: 0;
      /* Matches Danbooru's div.note-body (notes.scss line 13-15) so
         the preview reads as a faithful screenshot of how the note
         will render on the post page: same beige background, black
         text + border, 14 px / 1.25 line-height, 4 px padding. The
         Edit textarea keeps the dark popover theme — only Preview
         crosses over. min-height keeps the cell a roughly textarea-
         sized rectangle so toggling Edit ↔ Preview doesn't visibly
         shift the popover height under the user. */
      min-height: calc(1.25em * 3 + 8px);
      max-height: 240px;
      padding: 4px;
      border: 1px solid #000;
      border-radius: 0;
      background: #ffffee;
      color: #000;
      font-size: 14px;
      font-family: inherit;
      line-height: 1.25;
      box-sizing: border-box;
      overflow-wrap: anywhere;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    /* Preview is display-only: a tap on a rendered link must not
       navigate away from unsaved work. */
    #dmna-popover-preview a { pointer-events: none; }
    #dmna-popover-input:focus { border-color: #0073ff; }
    #dmna-popover-side-stack {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    #dmna-popover.is-embed #dmna-popover-side-stack { gap: 8px; }
    #dmna-popover .dmna-popover-side-btn {
      flex: 1;
      border-radius: 6px;
      border: 1px solid var(--dmna-ctl-line);
      background: rgba(255, 255, 255, 0.06);
      color: white;
      font-size: 18px;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      box-shadow: none;
      /* min-height anchors each side-stack button to its 2-button-era
         size so adding the 3rd button (Aa, v4.2 Phase 4) grows the
         input row vertically instead of shrinking the existing
         buttons. The textarea sits in the same grid row with
         align-items: stretch, so it follows the side stack's height
         and the user gets a taller writing area for free. */
      min-height: 36px;
    }
    /* Generic press feedback for side-stack buttons (covers Aa; the
       eye and undo IDs below override with their own variants).
       Uses the popover's blue accent rather than a white tint so the
       white "Aa" / undo icons stay legible at peak press. */
    @media (hover: hover) {
      #dmna-popover .dmna-popover-side-btn:hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-popover-side-btn:active {
      background: rgba(74, 158, 255, 0.26);
    }
    /* Eye uses pointer events for press-and-hold, so it overrides
       touch-action to disable scroll/zoom while held. */
    #dmna-popover #dmna-popover-eye { touch-action: none; }
    #dmna-popover-eye .dmna-zone-icon,
    #dmna-popover-orig .dmna-orig-icon,
    #dmna-popover-undo .dmna-undo-icon {
      display: block;
      margin: 0 auto;
      pointer-events: none;
    }
    #dmna-popover #dmna-popover-eye:active,
    #dmna-popover #dmna-popover-eye.is-pressed {
      background: rgba(74, 158, 255, 0.30);
    }
    #dmna-popover #dmna-popover-undo:active {
      background: rgba(74, 158, 255, 0.30);
    }
    /* Disabled state for the popover's interactive controls — used when
       the active note is soft-deleted, leaving only undo (highlighted) live. */
    #dmna-popover-input:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    #dmna-popover .dmna-popover-side-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    #dmna-popover .dmna-popover-side-btn:disabled:hover,
    #dmna-popover .dmna-popover-side-btn:disabled:active {
      background: rgba(255, 255, 255, 0.06);
    }
    /* Aa with a selection that cuts into a tag: reads as off, but it
       still takes a press, which marks the rendered text. No panning
       under the finger while it is held, like the touch-zone button. */
    #dmna-popover #dmna-popover-style-toggle.is-blocked {
      opacity: 0.4;
      cursor: help;
      touch-action: none;
    }
    /* Aa with nothing selected: off to the eye as well, but a press
       still arrives and says to select some text first. */
    #dmna-popover #dmna-popover-style-toggle.is-empty {
      opacity: 0.4;
      cursor: help;
    }
    #dmna-popover #dmna-popover-style-toggle.is-empty:active,
    #dmna-popover #dmna-popover-style-toggle.is-blocked:active {
      opacity: 0.75;
    }
    /* Overrides Danbooru's global button:disabled (cursor: wait + hover
       background), which would read as "busy" rather than "unavailable". */
    .dmna-popover-btn:disabled,
    .dmna-popover-btn:disabled:active {
      background: var(--form-button-background, #e8e8ec);
      color: var(--form-button-disabled-text-color, #777892);
      opacity: 0.6;
      cursor: not-allowed;
      box-shadow: none;
    }
    /* Highlighted undo on a soft-deleted note — accents the only live
       action so the user knows their next move is "undo to restore." */
    #dmna-popover #dmna-popover-undo.is-highlighted {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.22);
      color: #ffb74d;
    }
    #dmna-popover #dmna-popover-undo.is-highlighted:active {
      background: rgba(255, 152, 0, 0.36);
    }
    #dmna-popover-buttons {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr 1fr;
      gap: 8px;
      margin-top: 10px;
    }
    /* Text buttons in Danbooru's form-button colors (follow the site
       theme; fallbacks are the light-theme values) so the popover reads
       like the native note dialog. Height stays a touch target — the
       native 24 px buttons are too small for thumbs (v5.1). */
    .dmna-popover-btn {
      min-height: 36px;
      padding: 0;
      border-radius: 3px;
      border: 1px solid var(--form-button-border-color, #d1d1da);
      background: var(--form-button-background, #e8e8ec);
      color: var(--form-button-text-color, #1e1e2c);
      font-size: 13px;
      font-family: inherit;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
    }
    .dmna-popover-btn:active {
      background: var(--form-button-active-background, #d1d1da);
    }

    /* Footer credit line — script identity at popover bottom. 10px is
       intentionally below typical body-text minimums; this is glance-
       only "what is this?" info, not something we expect users to read
       during their typing flow. Right-aligned + muted so it sits out
       of the way of the action buttons just above. */
    .dmna-popover-credit {
      font-size: 10px;
      color: rgba(255, 255, 255, 0.4);
      text-align: right;
      margin-top: 6px;
      line-height: 1;
      user-select: none;
      pointer-events: none;
    }
    /* Delete sits next to Cancel; a dark red label (≥ 4.5:1 on both
       theme button greys) marks the destructive one. */
    .dmna-popover-btn[data-action="delete"]:not(:disabled) {
      color: #b71c1c;
    }
    /* christmas_night's buttons are dark red themselves (red-7, red-6
       hovered, red-8 pressed): a light red label, ≥ 4.5:1 on all three. */
    body[data-current-user-theme="christmas_night"]
      .dmna-popover-btn[data-action="delete"]:not(:disabled) {
      color: #ffd6d6;
    }
`,
		`
    /* Phase 4 (D11): Confirm in-flight UI lock. Pointer events off on
       boxes + popover + floating button so any stray tap/drag is a
       no-op while requests are in flight. The ⏳ icon stays visible
       (pointer-events: none doesn't hide). */
    body.dmna-sending .dmna-note-box,
    body.dmna-sending #dmna-popover,
    body.dmna-sending #dmna-float-btn {
      pointer-events: none !important;
    }

    /* Hide the floating button while a note popover is open so an
       accidental tap on the button (which on mobile sits at the same
       bottom-right region as the popover's lower-right buttons) can't
       open the arc menu and let the user fire ✓ Confirm prematurely.
       Reuses the existing opacity/visibility transition on the button. */
    body.dmna-note-popover-open #dmna-float-btn {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }

    /* Phase 4 (D9): tag popover — anchored to the LEFT of the floating
       button with a rightward-pointing arrow. The earlier "above Confirm"
       anchor overflowed the right edge of the viewport when the floating
       button sat near the screen edge (which it does by default), so the
       anchor was moved to the floating button itself. Counter-scaled by
       visualViewport like the active-note popover so the visual size
       stays constant across pinch zoom. */
    #dmna-tag-popover {
      position: absolute;
      left: 0; top: 0;
      width: 240px;
      --dmna-tp-bg: rgba(30, 30, 30, 0.96);
      --dmna-tp-border: rgba(255, 255, 255, 0.18);
      --dmna-tp-shadow: rgba(0, 0, 0, 0.6);
      --dmna-tp-text: #ffffff;
      --dmna-tp-muted: #dddddd;
      --dmna-tp-new: #81c784;
      --dmna-tp-edited: #ffd54f;
      --dmna-tp-moved: #64b5f6;
      --dmna-tp-deleted: #ff8b8b;
      --dmna-tp-embed: #ce93d8;
      --dmna-tp-row-bg: rgba(255, 255, 255, 0.06);
      --dmna-tp-track: rgba(255, 255, 255, 0.22);
      --dmna-tp-track-on: rgba(46, 204, 113, 0.85);
      --dmna-tp-btn-bg: rgba(255, 255, 255, 0.13);
      --dmna-tp-btn-border: rgba(255, 255, 255, 0.32);
      background: var(--dmna-tp-bg);
      border: 1px solid var(--dmna-tp-border);
      border-radius: 10px;
      padding: 12px;
      z-index: 11500;
      box-shadow: 0 8px 24px var(--dmna-tp-shadow);
      color: var(--dmna-tp-text);
      display: none;
      box-sizing: border-box;
      font-size: 14px;
      transform-origin: 0 0;
      will-change: transform;
    }
    #dmna-tag-popover.show { display: block; }
    /* The Confirm popover follows the site theme (v5.2.1): dark above
       by default, light on Danbooru's light themes. "auto" never reaches
       here, Danbooru resolves it to one of the others on the body.
       Every label color keeps 4.5:1 on its background. */
    body[data-current-user-theme="light"] #dmna-tag-popover,
    body[data-current-user-theme="pumpkin_spice"] #dmna-tag-popover,
    body[data-current-user-theme="candy_cane"] #dmna-tag-popover {
      --dmna-tp-bg: rgba(255, 255, 255, 0.97);
      --dmna-tp-border: rgba(0, 0, 0, 0.2);
      --dmna-tp-shadow: rgba(0, 0, 0, 0.28);
      --dmna-tp-text: #000000;
      --dmna-tp-muted: #555555;
      --dmna-tp-new: #2e7d32;
      --dmna-tp-edited: #9a5b00;
      --dmna-tp-moved: #1565c0;
      --dmna-tp-deleted: #c62828;
      --dmna-tp-embed: #7b1fa2;
      --dmna-tp-row-bg: rgba(0, 0, 0, 0.04);
      --dmna-tp-track: rgba(0, 0, 0, 0.25);
      --dmna-tp-track-on: #27ae60;
      --dmna-tp-btn-bg: rgba(0, 0, 0, 0.06);
      --dmna-tp-btn-border: rgba(0, 0, 0, 0.3);
    }

    /* Right-pointing arrow at popover bottom-right, aligned with the
       floating button's vertical center. Offset 12px from popover
       bottom = (BTN_SIZE/2) − arrow_half = 20 − 8: when the popover's
       bottom edge sits at the floating button's bottom edge, this puts
       the arrow's vertical midpoint at the button's vertical midpoint. */
    #dmna-tag-popover-arrow {
      position: absolute;
      right: -8px;
      bottom: 12px;
      width: 0; height: 0;
      border-style: solid;
      border-width: 8px 0 8px 8px;
      border-color: transparent transparent transparent var(--dmna-tp-bg);
      pointer-events: none;
    }

    /* Send summary (v5.1): what Confirm is about to do, above the tags. */
    .dmna-tag-popover-summary {
      font-size: 13px;
      color: var(--dmna-tp-muted);
      margin-bottom: 10px;
    }
    /* One color per kind of change, on the label only: the counts keep
       the popover's own text color (white on dark, black on light).
       Deleted stays the only bold one, so the destructive part of a
       send still stands out. */
    .dmna-tag-popover-summary-new { color: var(--dmna-tp-new); }
    .dmna-tag-popover-summary-edited { color: var(--dmna-tp-edited); }
    .dmna-tag-popover-summary-moved { color: var(--dmna-tp-moved); }
    .dmna-tag-popover-summary-deleted {
      color: var(--dmna-tp-deleted);
      font-weight: bold;
    }
    .dmna-tag-popover-summary-count { color: var(--dmna-tp-text); }
    /* The post's flag and the notes that only got a box (v6.0): each a
       line of its own under the note counts. */
    .dmna-tag-popover-summary-flag { margin-top: 2px; }
    .dmna-tag-popover-summary-flag:first-child { margin-top: 0; }
    .dmna-tag-popover-summary-embed { color: var(--dmna-tp-embed); }
    .dmna-tag-popover-summary-box { color: var(--dmna-tp-embed); }
    /* A Confirm for the flag alone (v6.0). */
    .dmna-tag-popover-summary-none { color: var(--dmna-tp-muted); }

    /* Embed notes switch (v6.0 §3.5), above the tags. */
    .dmna-tag-popover-embed { margin-bottom: 12px; }
    .dmna-tag-popover-embed-notice {
      margin-top: 4px;
      font-size: 12px;
      color: var(--dmna-tp-muted);
    }

    .dmna-tag-popover-header {
      font-size: 14px;
      font-weight: bold;
      margin-bottom: 10px;
      color: var(--dmna-tp-text);
    }

    #dmna-tag-popover-toggles {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 12px;
    }

    /* Tag toggle row — label on the left, iOS-style pill switch on the
       right. The whole row is a <button>, so clicks anywhere on it flip
       the state. Inner spans use pointer-events: none so the click
       target is always the button itself. */
    /* Tag row container — non-interactive div, NOT a button. v3.1.9 +
       v3.1.10 tried to fight native <button> rendering on Android via
       appearance: none + tap-highlight + outline; some browsers still
       leaked a bright-white background on tap/focus that hid the white
       label text. v3.1.11 sidesteps the whole class of issues by
       moving the click target onto the inner pill button only — the
       row itself never receives :focus / :active / tap-highlight. */
    .dmna-tag-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      padding: 8px 12px;
      border-radius: 6px;
      border: 1px solid var(--dmna-tp-border);
      background: var(--dmna-tp-row-bg);
      color: var(--dmna-tp-text);
      font-size: 13px;
      user-select: none;
      box-sizing: border-box;
    }
    /* Forced-on state: rule 3 (check_translation or partially_translated
       implies translation_request) locks translation_request ON. The
       inner switch button itself carries the disabled attr; this class on the
       row drives the visual cue (reduced opacity). */
    .dmna-tag-row.is-disabled {
      opacity: 0.7;
    }
    .dmna-tag-label {
      flex: 1;
      text-align: left;
    }
    /* Pill switch button — the actual click target. Padding expands the
       hit area beyond the 36x20 visual pill (final hit zone ~52x36);
       not quite the 44x44 mobile guideline but sized for a popover
       used briefly during the Confirm flow, not a primary action.
       The id is there for its weight: Danbooru paints every hovered,
       pressed or disabled \`button\` (button:not(:disabled):hover), and
       that outranks a class. */
    #dmna-tag-popover .dmna-tag-switch-btn {
      appearance: none;
      -webkit-appearance: none;
      -webkit-tap-highlight-color: transparent;
      outline: none;
      border: none;
      background: transparent;
      color: inherit;
      box-shadow: none;
      padding: 8px;
      margin: -8px -8px -8px 0;
      cursor: pointer;
      touch-action: manipulation;
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
    }
    #dmna-tag-popover .dmna-tag-switch-btn:disabled {
      cursor: not-allowed;
    }
    /* Pill switch: 36x20 track + 16x16 thumb. ON = green track + thumb
       slides to the right; OFF = neutral track + thumb on the left. */
    .dmna-tag-switch {
      position: relative;
      width: 36px;
      height: 20px;
      border-radius: 999px;
      background: var(--dmna-tp-track);
      transition: background 0.14s;
      pointer-events: none;
    }
    .dmna-tag-row.is-on .dmna-tag-switch {
      background: var(--dmna-tp-track-on);
    }
    .dmna-tag-switch-thumb {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
      transition: transform 0.14s;
      pointer-events: none;
    }
    .dmna-tag-row.is-on .dmna-tag-switch-thumb {
      transform: translateX(16px);
    }

    #dmna-tag-popover-buttons {
      display: flex;
      gap: 6px;
      justify-content: flex-end;
    }
    #dmna-tag-popover .dmna-tag-popover-btn {
      padding: 6px 14px;
      border-radius: 6px;
      border: 1px solid var(--dmna-tp-btn-border);
      background: var(--dmna-tp-btn-bg);
      color: var(--dmna-tp-text);
      font-size: 13px;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      box-shadow: none;
    }
    @media (hover: hover) {
      #dmna-tag-popover .dmna-tag-popover-btn:hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-tag-popover .dmna-tag-popover-btn:active {
      background: rgba(74, 158, 255, 0.36);
    }
    /* Primary action (Submit) — Danbooru convention: primary first. */
    #dmna-tag-popover .dmna-tag-popover-btn[data-action="submit"] {
      border-color: rgba(0, 115, 255, 0.6);
      background: rgba(0, 115, 255, 0.45);
    }
    @media (hover: hover) {
      #dmna-tag-popover .dmna-tag-popover-btn[data-action="submit"]:hover {
        background: rgba(0, 115, 255, 0.55);
      }
    }
    #dmna-tag-popover .dmna-tag-popover-btn[data-action="submit"]:active {
      background: rgba(0, 115, 255, 0.65);
    }
    /* v6.6: nothing to send yet (no note changes, Embed notes as on
       the server). Pressed, it says so; listed with :hover and
       :active so neither tints it. */
    #dmna-tag-popover .dmna-tag-popover-btn[data-action="submit"].is-disabled,
    #dmna-tag-popover
      .dmna-tag-popover-btn[data-action="submit"].is-disabled:hover,
    #dmna-tag-popover
      .dmna-tag-popover-btn[data-action="submit"].is-disabled:active {
      background: rgba(0, 115, 255, 0.45);
      opacity: 0.4;
      cursor: default;
    }

    /* Phase 4 (D12): error modal — same backdrop/card pattern as tag
       modal. Shows failure summary + Retry / Cancel. */
    #dmna-error-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.5);
      z-index: 11500;
      display: none;
    }
    #dmna-error-modal-backdrop.show { display: block; }

    #dmna-error-modal {
      position: fixed;
      left: 50%;
      top: 50%;
      transform: translate(-50%, -50%);
      width: 360px;
      max-width: calc(100vw - 32px);
      max-height: calc(100vh - 64px);
      background: rgba(30, 30, 30, 0.96);
      border: 1px solid rgba(229, 57, 53, 0.4);
      border-radius: 10px;
      padding: 16px;
      z-index: 11501;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
      color: white;
      display: none;
      box-sizing: border-box;
      font-size: 13px;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    #dmna-error-modal.show { display: block; }

    .dmna-error-modal-header {
      font-size: 15px;
      font-weight: bold;
      color: #ff8b8b;
      margin-bottom: 8px;
    }
    .dmna-error-modal-summary {
      color: #cccccc;
      margin-bottom: 12px;
    }
    .dmna-error-modal-list {
      max-height: 240px;
      overflow-y: auto;
      overscroll-behavior: contain;
      margin-bottom: 16px;
      padding: 8px;
      background: rgba(0, 0, 0, 0.3);
      border-radius: 6px;
      font-family: ui-monospace, Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 1.5;
    }
    .dmna-error-modal-list-item {
      color: #f0c0c0;
      word-break: break-word;
    }
    .dmna-error-modal-list-item + .dmna-error-modal-list-item {
      margin-top: 4px;
    }
    #dmna-error-modal-buttons {
      display: flex;
      gap: 8px;
      justify-content: flex-end;
    }
    #dmna-error-modal .dmna-error-modal-btn {
      padding: 8px 18px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: white;
      font-size: 14px;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      box-shadow: none;
    }
    @media (hover: hover) {
      #dmna-error-modal .dmna-error-modal-btn:hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-error-modal .dmna-error-modal-btn:active {
      background: rgba(74, 158, 255, 0.36);
    }
    #dmna-error-modal .dmna-error-modal-btn[data-action="retry"] {
      border-color: rgba(0, 115, 255, 0.6);
      background: rgba(0, 115, 255, 0.45);
    }
    @media (hover: hover) {
      #dmna-error-modal .dmna-error-modal-btn[data-action="retry"]:hover {
        background: rgba(0, 115, 255, 0.55);
      }
    }
    #dmna-error-modal .dmna-error-modal-btn[data-action="retry"]:active {
      background: rgba(0, 115, 255, 0.65);
    }
`,
		`
    /* Toast (v5.3). Dark on every site theme, like the note popover.
       The width is capped in on-screen px (the toast is counter-scaled,
       so 100vw is the screen at any zoom): a long message wraps with a
       margin on both sides instead of running edge to edge. The border
       and shadow are its only edge on Danbooru's dark background.
       It takes taps while it is up (a tap closes it), so it stacks
       below the floating button and its menu: a long toast reaches the
       button's corner and must not take the button's taps. */
    #dmna-toast {
      visibility: hidden; box-sizing: border-box;
      min-width: 160px; max-width: min(380px, calc(100vw - 32px));
      background-color: rgba(30, 30, 30, 0.97); color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 22px; padding: 10px 20px;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
      text-align: center; text-wrap: balance;
      position: absolute; left: 0; top: 0; z-index: 10998;
      font-size: 14px; line-height: 1.4; opacity: 0;
      transition: opacity 0.3s ease-in, visibility 0.3s ease-in;
      pointer-events: none; transform-origin: 0 0;
      will-change: transform, opacity;
    }
    #dmna-toast.show {
      visibility: visible; opacity: 1;
      pointer-events: auto; cursor: pointer;
      transition: opacity 0.15s ease-out, visibility 0s;
    }
    /* Level accents: the whole border takes the level's color, so the
       severity reads without the text. A left-only accent turned into
       a crescent on the rounded shape. */
    #dmna-toast.dmna-toast-success {
      border-color: rgba(46, 204, 113, 0.9);
    }
    #dmna-toast.dmna-toast-warning {
      border-color: rgba(240, 180, 50, 0.9);
    }
    #dmna-toast.dmna-toast-error {
      border-color: rgba(235, 90, 90, 0.95);
      background-color: rgba(60, 28, 28, 0.97);
    }
    /* Two-button variant (v4.1, restore-draft prompt). The has-actions
       modifier reshapes the alarm-pill into a left-aligned card so the
       button row reads naturally beneath the message, and re-enables
       pointer events so the buttons are tappable. */
    .dmna-toast-actions { display: none; }
    #dmna-toast.has-actions {
      border-radius: 14px; text-align: left; padding: 14px 16px;
      cursor: default; min-width: 240px;
      max-width: min(340px, calc(100vw - 32px));
    }
    #dmna-toast.has-actions .dmna-toast-msg {
      margin-bottom: 12px; text-align: left;
      white-space: pre-line;
    }
    #dmna-toast.has-actions .dmna-toast-actions {
      display: flex; gap: 8px; justify-content: flex-end;
    }
    #dmna-toast .dmna-toast-btn {
      background: rgba(255, 255, 255, 0.12); color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.18);
      min-height: 40px; padding: 0 16px; border-radius: 6px;
      font-size: 14px; font-family: inherit;
      cursor: pointer; touch-action: manipulation;
      box-shadow: none;
    }
    #dmna-toast .dmna-toast-btn:hover, #dmna-toast .dmna-toast-btn:focus {
      background: rgba(255, 255, 255, 0.2);
    }
    #dmna-toast .dmna-toast-btn:focus-visible {
      outline: 2px solid #4a9eff; outline-offset: 2px;
    }
    #dmna-toast .dmna-toast-btn.is-primary {
      background: rgba(46, 204, 113, 0.55);
      border-color: rgba(46, 204, 113, 0.7);
    }
    #dmna-toast .dmna-toast-btn.is-primary:hover,
    #dmna-toast .dmna-toast-btn.is-primary:focus {
      background: rgba(46, 204, 113, 0.75);
    }
`,
		`
    /* Style popover (Phase 4, v4.2) — sibling of the note popover,
       attached to its right (or left when overflowing). Same dark
       chrome / shadow / scale-from-origin as the note popover so the
       two look like one widget. Width is hard-coded in the TS module
       (STYLE_POPOVER_WIDTH = 224) to match the 7-column grid;
       changing one without the other will skew the right-overflow
       flip math. */
    /* Style popover (v4.2 Phase 4). Outer is always laid out so the
       attach math (transform: translate(x,y) scale(invScale)) can run
       even while the popover is invisible — we fade via opacity, not
       display. The inner wrapper handles the slide motion separately
       so it composes cleanly with the outer's pinch-zoom counter-
       scale (transforms don't fight).
       Width matches POPOVER_WIDTH in config (260) so flip-left math
       is a clean width subtraction; STYLE_POPOVER_WIDTH in
       style-popover.ts imports POPOVER_WIDTH for the same reason. */
    #dmna-style-popover {
      position: absolute;
      left: 0; top: 0;
      width: 260px;
      background: rgba(30, 30, 30, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 10px;
      padding: 10px;
      z-index: 10996;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
      transform-origin: 0 0;
      will-change: transform, opacity;
      box-sizing: border-box;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.18s ease;
    }
    #dmna-style-popover.show {
      opacity: 1;
      pointer-events: auto;
    }
    /* Fades with the note popover while the page scrolls (Task 7.18). */
    body.dmna-page-scrolling #dmna-style-popover.show { opacity: 0.12; }
    /* Inner wrapper carries the slide motion. translateX in the
       closed state nudges it toward the note popover's right edge
       (the default attach side); the .show flip releases it to its
       computed position. */
    #dmna-style-popover-inner {
      /* The font list is placed against it. */
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 8px;
      transform: translateX(-12px);
      transition: transform 0.18s ease;
    }
    #dmna-style-popover.show #dmna-style-popover-inner {
      transform: translateX(0);
    }
    /* Left of the note popover the panel slides in from the right;
       when neither side fits (utils/popover-placement) it stacks under
       the note popover and slides up. Source order matters — these
       rules come AFTER the .show rule so the .is-left.show /
       .is-below.show pairs (same specificity, written later) win the
       cascade. No max-height / overflow here: the popover keeps its natural size and the page
       scrolls to reveal any portion that lands under the keyboard, the
       same way the user already scrolls to reveal off-screen note
       boxes. */
    #dmna-style-popover.is-left #dmna-style-popover-inner {
      transform: translateX(12px);
    }
    #dmna-style-popover.is-below #dmna-style-popover-inner {
      transform: translateY(20px);
    }
    #dmna-style-popover.is-left.show #dmna-style-popover-inner,
    #dmna-style-popover.is-below.show #dmna-style-popover-inner {
      transform: translateX(0);
    }
    .dmna-style-row {
      display: grid;
      gap: 8px;
    }
    .dmna-style-row-3 { grid-template-columns: 1fr 1fr 1fr; }
    .dmna-style-row-2 { grid-template-columns: 1fr 1fr; }
    /* Buttons share the action-button dimensions (padding/font/border/
       radius) from .dmna-popover-btn so the visual weight matches
       what's already on the note popover's bottom row. */
    #dmna-style-popover .dmna-style-btn {
      padding: 10px 0;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: white;
      font-size: 20px;
      font-family: inherit;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      min-width: 0;
      box-sizing: border-box;
      box-shadow: none;
    }
    /* Hover / press feedback uses the popover's blue accent rather
       than a white tint. White text glyphs (B/I/U/S/sub/sup) wash out
       against a bright white-tint bg; the blue family keeps contrast
       intact AND ties the press feedback to the same accent color used
       for .is-active highlights, .dmna-popover-help-link, and the link
       button. */
    @media (hover: hover) {
      #dmna-style-popover .dmna-style-btn:hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-style-popover .dmna-style-btn:active {
      background: rgba(74, 158, 255, 0.40);
    }
    #dmna-style-popover .dmna-style-btn:disabled,
    .dmna-style-select:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    #dmna-style-popover .dmna-style-btn:disabled:hover,
    #dmna-style-popover .dmna-style-btn:disabled:active {
      background: rgba(255, 255, 255, 0.13);
    }
    /* Active highlight = "this tag currently wraps the selection."
       Tap to unwrap that layer. The blue echoes the Preview-link
       color so the popover's active affordances read as one family. */
    #dmna-style-popover .dmna-style-btn.is-active {
      background: rgba(74, 158, 255, 0.28);
      border-color: rgba(74, 158, 255, 0.70);
      box-shadow: inset 0 0 0 1px rgba(74, 158, 255, 0.45);
    }
    @media (hover: hover) {
      #dmna-style-popover .dmna-style-btn.is-active:hover {
        background: rgba(74, 158, 255, 0.36);
      }
    }
    /* Per-tag preview rendering — each button styles its glyph the
       way the tag would render so the user knows the effect before
       tapping. */
    #dmna-style-popover .dmna-style-btn-bold { font-weight: 700; }
    #dmna-style-popover .dmna-style-btn-italic { font-style: italic; }
    #dmna-style-popover .dmna-style-btn-underline { text-decoration: underline; }
    #dmna-style-popover .dmna-style-btn-strike { text-decoration: line-through; }
    /* tn / link / code / ruby — semantic-tag labels share a single
       16px size so the four colored chips read as one weight class,
       with hue / underline / monospace doing the per-tag distinction. */
    #dmna-style-popover .dmna-style-btn-tn {
      font-size: 16px;
      color: rgba(150, 200, 255, 0.95);
    }
    #dmna-style-popover .dmna-style-btn-link {
      font-size: 16px;
      color: #4a9eff;
      text-decoration: underline;
    }
    /* sub / sup — Phase 5 v4.2 additions. The label text itself
       ("sub" / "sup") is shrunk and shifted via asymmetric padding so
       it lands low (sub) or high (sup) inside the same-row S button
       as the centered reference, mirroring the tag's actual rendering. */
    #dmna-style-popover .dmna-style-btn-sub,
    #dmna-style-popover .dmna-style-btn-sup {
      font-size: 11px;
    }
    #dmna-style-popover .dmna-style-btn-sub { padding: 16px 0 4px; }
    #dmna-style-popover .dmna-style-btn-sup { padding: 4px 0 16px; }
    #dmna-style-popover .dmna-style-btn-code {
      font-family: ui-monospace, Menlo, Consolas, monospace;
      font-size: 16px;
      color: rgba(255, 200, 130, 0.95);
    }
    #dmna-style-popover .dmna-style-btn-ruby {
      font-size: 16px;
      color: rgba(180, 220, 180, 0.95);
    }
    /* Color row: button is a label + swatch pair in inline-flex.
       Padding tightens vertically vs tag buttons since two pieces of
       content share the same row. */
    #dmna-style-popover .dmna-style-color-text,
    #dmna-style-popover .dmna-style-color-stroke,
    #dmna-style-popover .dmna-style-color-bg {
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px;
      font-size: 13px;
      gap: 8px;
    }
    .dmna-style-color-label {
      font-weight: 500;
    }
    .dmna-style-color-swatch {
      display: inline-block;
      width: 22px;
      height: 22px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      box-sizing: border-box;
    }
    /* Transparent swatch = the page's background showing through, with
       a diagonal slash so the user can tell at a glance it's not just
       black. */
    .dmna-style-color-transparent {
      background:
        linear-gradient(
          to top right,
          transparent 47%,
          rgba(255, 80, 80, 0.85) 47%,
          rgba(255, 80, 80, 0.85) 53%,
          transparent 53%
        );
    }
    /* The opened list is drawn by the browser, on a light background
       unless told otherwise, while the options inherit the select's
       white text. color-scheme asks for a dark list; the option rule
       covers browsers that ignore it. Phones show their own picker. */
    .dmna-style-select {
      color-scheme: dark;
      width: 100%;
      padding: 10px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: white;
      font-size: 16px;
      /* Height pinned so the 16px text (iOS zoom fix) doesn't grow
         the style popover. */
      height: 38px;
      font-family: inherit;
      cursor: pointer;
      box-sizing: border-box;
      appearance: none;
      -webkit-appearance: none;
      background-image:
        linear-gradient(45deg, transparent 50%, rgba(255,255,255,0.7) 50%),
        linear-gradient(135deg, rgba(255,255,255,0.7) 50%, transparent 50%);
      background-position:
        calc(100% - 16px) 50%,
        calc(100% - 10px) 50%;
      background-size: 6px 6px;
      background-repeat: no-repeat;
    }
    .dmna-style-select:hover { background-color: rgba(255, 255, 255, 0.20); }
    .dmna-style-select option {
      background-color: #1e1e1e;
      color: white;
    }
    /* Labeled select row — small inline label on the left ("Size" /
       "Font") plus the dropdown on the right. The dropdown now
       reflects the currently applied value rather than a placeholder,
       so the label is the only persistent cue for what the menu is. */
    .dmna-style-labeled-select-row {
      display: grid;
      grid-template-columns: 56px 1fr;
      gap: 8px;
      align-items: center;
    }
    /* The Embed view sets sizes with the Size row (D20) and
       fonts with the Font row (v6.1, Task 7.3). */
    body.dmna-view-embed #dmna-style-popover .dmna-style-labeled-select-row[data-control="size"],
    body.dmna-view-embed #dmna-style-popover .dmna-style-labeled-select-row[data-control="font"] {
      display: none;
    }
    .dmna-style-select-label {
      font-size: 13px;
      color: rgba(255, 255, 255, 0.7);
      font-weight: 500;
      user-select: none;
    }
    /* Font control (style-popover.buildFontControl): a button that
       looks like the Size select, and a list of its own whose rows are
       drawn in their fonts — a phone's picker shows none of them. */
    #dmna-style-popover .dmna-font-trigger {
      display: block;
      width: 100%;
      height: 38px;
      margin: 0;
      padding: 0 30px 0 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background-color: rgba(255, 255, 255, 0.13);
      background-image:
        linear-gradient(45deg, transparent 50%, rgba(255,255,255,0.7) 50%),
        linear-gradient(135deg, rgba(255,255,255,0.7) 50%, transparent 50%);
      background-position:
        calc(100% - 16px) 50%,
        calc(100% - 10px) 50%;
      background-size: 6px 6px;
      background-repeat: no-repeat;
      color: white;
      font-size: 16px;
      line-height: 36px;
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      box-shadow: none;
      box-sizing: border-box;
    }
    @media (hover: hover) {
      #dmna-style-popover .dmna-font-trigger:not(:disabled):hover {
        background-color: rgba(255, 255, 255, 0.20);
      }
      #dmna-style-popover .dmna-font-option:hover {
        background: rgba(255, 255, 255, 0.10);
      }
    }
    #dmna-style-popover .dmna-font-trigger:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    #dmna-style-popover .dmna-font-list {
      position: absolute;
      left: 0;
      right: 0;
      z-index: 1;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 4px 0;
      background: #1e1e1e;
      border: 1px solid rgba(255, 255, 255, 0.32);
      border-radius: 8px;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
      box-sizing: border-box;
    }
    #dmna-style-popover .dmna-font-list[hidden] {
      display: none;
    }
    #dmna-style-popover .dmna-font-option {
      display: block;
      width: 100%;
      min-height: 40px;
      margin: 0;
      padding: 4px 12px;
      border: 0;
      border-radius: 0;
      background: transparent;
      color: white;
      font-size: 18px;
      line-height: 1.3;
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      box-shadow: none;
      box-sizing: border-box;
    }
    #dmna-style-popover .dmna-font-option[aria-selected="true"] {
      background: rgba(74, 158, 255, 0.30);
    }
    #dmna-style-popover .dmna-font-option:active {
      background: rgba(74, 158, 255, 0.40);
    }
`,
		`
    /* Link sub-popover (Phase 5, v4.2) — inline modal mounted as a
       child of #dmna-popover so it inherits the popover's transform/
       scale automatically. Triggered from the style popover's <a>
       button to collect a URL for wrapping the textarea selection.
       The dim overlay covers the note popover area only, not the
       full viewport — the user's focus stays on the note they were
       editing rather than the whole page being dimmed for a single
       link prompt. */
    #dmna-link-overlay {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      border-radius: 9px;
      z-index: 1;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
    }
    #dmna-link-overlay.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-link-modal {
      position: absolute;
      left: 16px;
      right: 16px;
      top: 50%;
      transform: translateY(-50%);
      display: grid;
      grid-template-columns: 1fr 40px;
      gap: 8px;
      align-items: stretch;
      background: rgba(40, 40, 40, 0.98);
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 8px;
      padding: 10px;
      z-index: 2;
      box-sizing: border-box;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
    }
    #dmna-link-modal.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-link-modal-input {
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(0, 0, 0, 0.4);
      color: white;
      font-size: 16px;
      font-family: inherit;
      line-height: 1.4;
      box-sizing: border-box;
      outline: none;
      width: 100%;
      min-width: 0;
    }
    #dmna-link-modal-input:focus {
      border-color: #0073ff;
    }
    #dmna-link-modal-confirm {
      padding: 10px 0;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: #f0f0f0;
      font-size: 20px;
      font-family: inherit;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      min-height: 36px;
      box-sizing: border-box;
      box-shadow: none;
    }
    #dmna-link-modal-confirm:active {
      background: rgba(74, 158, 255, 0.36);
    }

    /* Color picker (Phase 5, v4.2) — inline modal mounted as a child
       of #dmna-popover, mirroring the link-popover pattern. 14-swatch
       grid (7×2) + HEX input row. z-index above the link modal so the
       two layer cleanly when both are wired (in practice only one is
       shown at a time — the user picks color OR enters a link, not
       both in the same gesture). */
    #dmna-color-overlay {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      border-radius: 9px;
      z-index: 3;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
    }
    #dmna-color-overlay.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-color-modal {
      position: absolute;
      left: 16px;
      right: 16px;
      top: 50%;
      transform: translateY(-50%);
      background: rgba(40, 40, 40, 0.98);
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 8px;
      padding: 12px;
      z-index: 4;
      box-sizing: border-box;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
    }
    #dmna-color-modal.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-color-swatches {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 6px;
      margin-bottom: 10px;
    }
    #dmna-popover .dmna-color-swatch {
      width: 100%;
      aspect-ratio: 1;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      cursor: pointer;
      padding: 0;
      color: inherit;
      box-sizing: border-box;
      box-shadow: none;
      transition: transform 0.08s ease;
    }
    #dmna-popover .dmna-color-swatch:hover {
      transform: scale(1.08);
      border-color: rgba(255, 255, 255, 0.6);
    }
    #dmna-popover .dmna-color-swatch:active {
      transform: scale(0.92);
    }
    /* Transparent swatch — diagonal red slash on a transparent ground,
       matching the style popover's color-row button. Used as the
       "remove this property" swatch in the BG and Stroke pickers. */
    .dmna-color-swatch-transparent {
      background:
        linear-gradient(
          to top right,
          transparent 47%,
          rgba(255, 80, 80, 0.85) 47%,
          rgba(255, 80, 80, 0.85) 53%,
          transparent 53%
        ) !important;
    }
    /* It stands left of the HEX field, as tall as the field. */
    #dmna-popover .dmna-color-swatch.dmna-color-swatch-transparent {
      flex: none;
      width: 40px;
      aspect-ratio: auto;
      border-radius: 6px;
    }
    #dmna-color-input-row {
      display: flex;
      gap: 8px;
      align-items: stretch;
    }
    #dmna-color-hex {
      flex: 1;
      min-width: 0;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(0, 0, 0, 0.4);
      color: white;
      font-family: ui-monospace, Menlo, Consolas, monospace;
      font-size: 16px;
      line-height: 1.4;
      box-sizing: border-box;
      outline: none;
      width: 100%;
      min-width: 0;
    }
    #dmna-color-hex:focus {
      border-color: #0073ff;
    }
    #dmna-color-hex.is-invalid {
      border-color: #e53935;
    }
    #dmna-color-apply {
      flex: none;
      width: 40px;
      padding: 10px 0;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: #f0f0f0;
      font-size: 20px;
      font-family: inherit;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      min-height: 36px;
      box-sizing: border-box;
      box-shadow: none;
    }
    #dmna-color-apply:active {
      background: rgba(74, 158, 255, 0.36);
    }
    #dmna-color-apply:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    /* Stroke picker (Phase 5, v4.2 D19) — same overlay/modal pattern
       as color-picker plus a collapsible Advanced section for thickness
       and per-side controls. Swatch tiles reuse .dmna-color-swatch so
       the two pickers share visual rhythm. */
    #dmna-stroke-overlay {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      border-radius: 9px;
      z-index: 3;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
    }
    #dmna-stroke-overlay.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-stroke-modal {
      position: absolute;
      left: 16px;
      right: 16px;
      top: 50%;
      transform: translateY(-50%);
      background: rgba(40, 40, 40, 0.98);
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 8px;
      padding: 12px;
      z-index: 4;
      box-sizing: border-box;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
      max-height: calc(100% - 32px);
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    #dmna-stroke-modal.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-stroke-swatches {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 6px;
      margin-bottom: 10px;
    }
    #dmna-stroke-input-row {
      display: flex;
      gap: 8px;
      align-items: stretch;
      margin-bottom: 8px;
    }
    #dmna-stroke-hex {
      flex: 1;
      min-width: 0;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(0, 0, 0, 0.4);
      color: white;
      font-family: ui-monospace, Menlo, Consolas, monospace;
      font-size: 16px;
      line-height: 1.4;
      box-sizing: border-box;
      outline: none;
      width: 100%;
      min-width: 0;
    }
    #dmna-stroke-hex:focus {
      border-color: #0073ff;
    }
    #dmna-stroke-hex.is-invalid {
      border-color: #e53935;
    }
    #dmna-stroke-apply {
      flex: none;
      width: 40px;
      padding: 10px 0;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: #f0f0f0;
      font-size: 20px;
      font-family: inherit;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      min-height: 36px;
      box-sizing: border-box;
      box-shadow: none;
    }
    #dmna-stroke-apply:active {
      background: rgba(74, 158, 255, 0.36);
    }
    #dmna-stroke-apply:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    #dmna-stroke-advanced-toggle {
      background: transparent;
      border: none;
      color: #4a9eff;
      font-size: 13px;
      font-family: inherit;
      padding: 4px 0;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      text-decoration: none;
      width: 100%;
      text-align: left;
      box-shadow: none;
    }
    #dmna-stroke-advanced-toggle:hover {
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    #dmna-stroke-advanced {
      display: none;
      margin-top: 4px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
    }
    #dmna-stroke-advanced.is-open {
      display: block;
    }
    .dmna-stroke-advanced-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 8px;
    }
    .dmna-stroke-custom {
      margin-top: 4px;
      font-size: 13px;
      color: #ffe066;
    }
    .dmna-stroke-custom[hidden] {
      display: none;
    }
    .dmna-stroke-advanced-label {
      flex: 0 0 70px;
      font-size: 13px;
      color: rgba(255, 255, 255, 0.7);
    }
    .dmna-stroke-thickness-group {
      display: flex;
      gap: 4px;
    }
    #dmna-stroke-modal .dmna-stroke-thickness-btn {
      padding: 6px 12px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.24);
      background: rgba(255, 255, 255, 0.06);
      color: rgba(255, 255, 255, 0.85);
      font-size: 12px;
      font-family: inherit;
      cursor: pointer;
      touch-action: manipulation;
      box-shadow: none;
    }
    #dmna-stroke-modal .dmna-stroke-thickness-btn.is-active {
      background: rgba(74, 158, 255, 0.28);
      border-color: rgba(74, 158, 255, 0.7);
      color: white;
    }
    .dmna-stroke-sides-group {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 4px 12px;
      flex: 1;
    }
    .dmna-stroke-side-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: rgba(255, 255, 255, 0.85);
      cursor: pointer;
      user-select: none;
    }
    .dmna-stroke-side-label input[type="checkbox"] {
      cursor: pointer;
      margin: 0;
    }

    /* Ruby modal (Phase 5, v4.2) — inline modal mounted as a child of
       #dmna-popover, mirroring link-popover layout (single-line input
       + ✔ Apply button). Collects the reading text (furigana /
       pronunciation gloss) used inside the <rt> annotation. z-index
       5/6 places it above stroke (3/4) and color (3/4); pickers are
       mutually exclusive in practice so the stacking just keeps the
       ordering unambiguous. */
    #dmna-ruby-overlay {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      border-radius: 9px;
      z-index: 5;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
    }
    #dmna-ruby-overlay.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-ruby-modal {
      position: absolute;
      left: 16px;
      right: 16px;
      top: 50%;
      transform: translateY(-50%);
      display: grid;
      grid-template-columns: 1fr 40px;
      gap: 8px;
      align-items: stretch;
      background: rgba(40, 40, 40, 0.98);
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 8px;
      padding: 10px;
      z-index: 6;
      box-sizing: border-box;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.08s ease;
    }
    #dmna-ruby-modal.show {
      opacity: 1;
      pointer-events: auto;
    }
    #dmna-ruby-modal-input {
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(0, 0, 0, 0.4);
      color: white;
      font-size: 16px;
      font-family: inherit;
      line-height: 1.4;
      box-sizing: border-box;
      outline: none;
      width: 100%;
      min-width: 0;
    }
    #dmna-ruby-modal-input:focus {
      border-color: #0073ff;
    }
    #dmna-ruby-modal-confirm {
      padding: 10px 0;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: #f0f0f0;
      font-size: 20px;
      font-family: inherit;
      cursor: pointer;
      user-select: none;
      touch-action: manipulation;
      min-height: 36px;
      box-sizing: border-box;
      box-shadow: none;
    }
    #dmna-ruby-modal-confirm:active {
      background: rgba(74, 158, 255, 0.36);
    }

    /* Eyedropper of the color and stroke pickers (v6.6, Task 7.28),
       left of the HEX field, as wide as the ✔ beside it. Waiting for
       a tap on the image it is on, like the Embed Color row's. */
    #dmna-popover .dmna-picker-eyedrop {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      min-height: 36px;
      margin: 0;
      padding: 0;
      box-sizing: border-box;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.13);
      color: #f0f0f0;
      cursor: pointer;
      box-shadow: none;
      user-select: none;
      touch-action: manipulation;
    }
    #dmna-popover .dmna-picker-eyedrop .dmna-eyedrop-icon {
      display: block;
      pointer-events: none;
    }
    @media (hover: hover) {
      #dmna-popover .dmna-picker-eyedrop:not(:disabled):hover {
        background: rgba(74, 158, 255, 0.18);
      }
    }
    #dmna-popover .dmna-picker-eyedrop:not(:disabled):active {
      background: rgba(74, 158, 255, 0.36);
    }
    #dmna-popover .dmna-picker-eyedrop.is-on {
      border-color: #ff9800;
      background: rgba(255, 152, 0, 0.16);
      box-shadow: inset 0 0 0 1px #ff9800;
    }
    #dmna-popover .dmna-picker-eyedrop.is-busy {
      cursor: progress;
      opacity: 0.6;
    }
    #dmna-popover .dmna-picker-eyedrop:disabled {
      cursor: not-allowed;
      opacity: 0.4;
    }
`
	].join("");
	function distanceToRect(x, y, rect) {
		const dx = Math.max(rect.left - x, 0, x - (rect.left + rect.width));
		const dy = Math.max(rect.top - y, 0, y - (rect.top + rect.height));
		return Math.hypot(dx, dy);
	}
	function clamp$2(v, lo, hi) {
		return Math.max(lo, Math.min(hi, v));
	}
	function getPostId() {
		const m = window.location.pathname.match(/^\/posts\/(\d+)/);
		return m ? m[1] : null;
	}
	function getImageDisplayRect(img) {
		const r = img.getBoundingClientRect();
		if (r.width === 0 || r.height === 0) return null;
		return {
			left: r.left + window.pageXOffset,
			top: r.top + window.pageYOffset,
			width: r.width,
			height: r.height
		};
	}
	function imageToScreenRect(state, displayRect, originalWidth) {
		const scale = originalWidth ? displayRect.width / originalWidth : 1;
		return {
			left: displayRect.left + state.x * scale,
			top: displayRect.top + state.y * scale,
			width: state.w * scale,
			height: state.h * scale
		};
	}
	function screenToImageRect(r, displayRect, originalWidth) {
		if (!originalWidth) return null;
		const scale = displayRect.width / originalWidth;
		return {
			x: (r.left - displayRect.left) / scale,
			y: (r.top - displayRect.top) / scale,
			w: r.width / scale,
			h: r.height / scale
		};
	}
	var DRAFT_KEY_PREFIX = "dmna_draft_";
	var NOTE_ID_RE = /^(?:\d+|temp-[A-Za-z0-9-]+)$/;
	var SERVER_NOTE_ID_RE = /^\d+$/;
	function isNoteIdString(v) {
		return typeof v === "string" && NOTE_ID_RE.test(v);
	}
	function draftKey() {
		const id = getPostId();
		return id ? DRAFT_KEY_PREFIX + id : null;
	}
	function safeSetItem(key, value) {
		try {
			localStorage.setItem(key, value);
			return true;
		} catch (err) {
			console.warn(`[MobileNoteAssist] localStorage.setItem("${key}") failed`, err);
			return false;
		}
	}
	function safeGetItem(key) {
		try {
			return localStorage.getItem(key);
		} catch (err) {
			console.warn(`[MobileNoteAssist] localStorage.getItem("${key}") failed`, err);
			return null;
		}
	}
	function safeRemoveItem(key) {
		try {
			localStorage.removeItem(key);
		} catch (err) {
			console.warn(`[MobileNoteAssist] localStorage.removeItem("${key}") failed`, err);
		}
	}
	function saveDraft(snapshot) {
		const key = draftKey();
		if (!key) return;
		const payload = {
			schemaVersion: 1,
			savedAt: Date.now(),
			...snapshot
		};
		safeSetItem(key, JSON.stringify(payload));
	}
	function loadDraft() {
		const key = draftKey();
		if (!key) return null;
		const raw = safeGetItem(key);
		if (!raw) return null;
		let parsed;
		try {
			parsed = JSON.parse(raw);
		} catch {
			safeRemoveItem(key);
			return null;
		}
		if (!isPersistedDraftV1(parsed)) {
			safeRemoveItem(key);
			return null;
		}
		if (Date.now() - parsed.savedAt > 864e5) {
			safeRemoveItem(key);
			return null;
		}
		return {
			mode: parsed.mode,
			activeNoteId: parsed.activeNoteId,
			notes: parsed.notes,
			actionLog: parsed.actionLog,
			...parsed.embedSwitch !== void 0 && { embedSwitch: parsed.embedSwitch }
		};
	}
	function sweepExpiredDrafts(now = Date.now()) {
		try {
			const stale = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => !!k && k.startsWith(DRAFT_KEY_PREFIX)).filter((k) => !isLiveDraft(localStorage.getItem(k), now));
			stale.forEach((k) => localStorage.removeItem(k));
			return stale.length;
		} catch (err) {
			console.warn("[MobileNoteAssist] draft sweep skipped", err);
			return 0;
		}
	}
	function isLiveDraft(raw, now) {
		if (!raw) return false;
		try {
			const parsed = JSON.parse(raw);
			return isPersistedDraftV1(parsed) && now - parsed.savedAt <= 864e5;
		} catch {
			return false;
		}
	}
	function clearDraft() {
		const key = draftKey();
		if (key) safeRemoveItem(key);
	}
	function isPersistedDraftV1(v) {
		if (typeof v !== "object" || v === null) return false;
		const o = v;
		if (o.schemaVersion !== 1) return false;
		if (typeof o.savedAt !== "number") return false;
		if (o.mode !== "idle" && o.mode !== "active") return false;
		if (o.activeNoteId !== null && !isNoteIdString(o.activeNoteId)) return false;
		if (!Array.isArray(o.notes) || !Array.isArray(o.actionLog)) return false;
		if (!o.notes.every(isNotesEntry)) return false;
		if (!o.actionLog.every(isActionLogStackEntry)) return false;
		if (o.embedSwitch !== void 0 && typeof o.embedSwitch !== "boolean") return false;
		return true;
	}
	function isFiniteNumber(v) {
		return typeof v === "number" && Number.isFinite(v);
	}
	function isNoteState(v) {
		if (typeof v !== "object" || v === null) return false;
		const o = v;
		return isFiniteNumber(o.x) && isFiniteNumber(o.y) && isFiniteNumber(o.w) && isFiniteNumber(o.h) && typeof o.text === "string";
	}
	function isSerializedNote(v) {
		if (typeof v !== "object" || v === null) return false;
		const o = v;
		return isNoteState(o.current) && isNoteState(o.initialState) && isNoteState(o.confirmedState) && typeof o.isDeleted === "boolean" && typeof o.isServerNote === "boolean" && typeof o.everConfirmed === "boolean" && (o.uncertainPosts === void 0 || Array.isArray(o.uncertainPosts) && o.uncertainPosts.every(isNoteState));
	}
	function isNotesEntry(v) {
		if (!Array.isArray(v) || v.length !== 2) return false;
		const [id, note] = v;
		return isNoteIdString(id) && isSerializedNote(note) && note.isServerNote === SERVER_NOTE_ID_RE.test(id);
	}
	function isTextSnapshot(v) {
		if (typeof v !== "object" || v === null) return false;
		const o = v;
		return typeof o.text === "string" && isFiniteNumber(o.selectionStart) && isFiniteNumber(o.selectionEnd);
	}
	function isPoint(v) {
		if (typeof v !== "object" || v === null) return false;
		const o = v;
		return isFiniteNumber(o.x) && isFiniteNumber(o.y);
	}
	function isTextPair(v) {
		if (typeof v !== "object" || v === null) return false;
		const o = v;
		return typeof o.current === "string" && typeof o.confirmed === "string";
	}
	function isOthers(v) {
		return v === void 0 || Array.isArray(v) && v.every((o) => typeof o === "object" && o !== null && isNoteIdString(o.id) && isTextPair(o.before) && isTextPair(o.after));
	}
	function isActionLogEntry(v) {
		if (typeof v !== "object" || v === null) return false;
		const o = v;
		if (!isNoteIdString(o.noteId)) return false;
		switch (o.type) {
			case "create": return o.prevState === null;
			case "edit": return isNoteState(o.prevState) && isOthers(o.others);
			case "delete":
			case "transform": return isNoteState(o.prevState);
			case "text": return isTextSnapshot(o.prevState) && isOthers(o.others) && (o.at === void 0 || isPoint(o.at));
			default: return false;
		}
	}
	function isActionLogStackEntry(v) {
		if (!Array.isArray(v) || v.length !== 2) return false;
		if (!isNoteIdString(v[0]) || !Array.isArray(v[1])) return false;
		return v[1].every(isActionLogEntry);
	}
	function asServerNoteId(id) {
		return String(id);
	}
	function asTempNoteId(s) {
		return s;
	}
	function isServerNoteId(id) {
		return !id.startsWith("temp-");
	}
	var ApiError = class extends Error {
		kind;
		status;
		detail;
		constructor(message, kind, status, detail = "") {
			super(message);
			this.kind = kind;
			this.status = status;
			this.detail = detail;
			this.name = "ApiError";
		}
	};
	async function timedFetch(url, init, read) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
		const timedOut = () => new ApiError(`Request timed out after ${REQUEST_TIMEOUT_MS / 1e3} s`, "timeout", null);
		try {
			let r;
			try {
				r = await fetch(url, {
					...init,
					signal: controller.signal
				});
			} catch (err) {
				if (controller.signal.aborted) throw timedOut();
				if (err instanceof TypeError) throw new ApiError(err.message || "Network error", "network", null);
				throw err;
			}
			try {
				return await read(r);
			} catch (err) {
				if (!(err instanceof ApiError) && controller.signal.aborted) throw timedOut();
				throw err;
			}
		} finally {
			clearTimeout(timer);
		}
	}
	function getJson(url) {
		return timedFetch(url, { credentials: "same-origin" }, (r) => {
			if (!r.ok) throw new ApiError(`HTTP ${r.status}`, "http", r.status);
			return r.json();
		});
	}
	function getCsrfToken() {
		const meta = document.querySelector("meta[name=\"csrf-token\"]");
		return meta ? meta.getAttribute("content") || "" : "";
	}
	async function apiCall(method, url, body) {
		const headers = {
			Accept: "application/json",
			"X-CSRF-Token": getCsrfToken()
		};
		const opts = {
			method,
			credentials: "same-origin",
			headers
		};
		if (body !== void 0 && body !== null) {
			headers["Content-Type"] = "application/json";
			opts.body = JSON.stringify(body);
		}
		return timedFetch(url, opts, async (r) => {
			if (!r.ok) {
				let detail = "";
				try {
					const errText = await r.text();
					if (errText) try {
						const errJson = JSON.parse(errText);
						detail = errJson.message || errJson.error || (Array.isArray(errJson.reasons) ? errJson.reasons.join("; ") : "") || (errJson.errors ? JSON.stringify(errJson.errors) : "") || errText;
					} catch (_parseErr) {
						detail = errText;
					}
				} catch (_readErr) {}
				const head = `HTTP ${r.status} ${r.statusText}`.trim();
				const truncated = detail.length > 200 ? detail.slice(0, 197) + "..." : detail;
				throw new ApiError(truncated ? `${head} — ${truncated}` : head, "http", r.status, truncated);
			}
			const text = await r.text();
			return text ? JSON.parse(text) : null;
		});
	}
	var postOriginalWidth = 0;
	var postOriginalHeight = 0;
	var postMetaPromise = null;
	function getOriginalWidth() {
		return postOriginalWidth;
	}
	function getOriginalHeight() {
		return postOriginalHeight;
	}
	function setPostMeta(width, height) {
		postOriginalWidth = width;
		postOriginalHeight = height;
	}
	function getPostMetaPromise() {
		return postMetaPromise;
	}
	function setPostMetaPromise(p) {
		postMetaPromise = p;
	}
	var serverEmbedded = null;
	var embedSwitch = null;
	var view = "note";
	function getServerEmbedded() {
		return serverEmbedded;
	}
	function setServerEmbedded(value) {
		serverEmbedded = value;
	}
	function getEmbedSwitch() {
		return embedSwitch;
	}
	function setEmbedSwitch(value) {
		embedSwitch = value;
	}
	function getView() {
		return view;
	}
	function setView(next) {
		view = next;
	}
	function embeddedFromBitFlags(bitFlags) {
		const n = typeof bitFlags === "string" ? Number(bitFlags) : bitFlags;
		if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) return null;
		return (n & 1) === 1;
	}
	function noteEmbedded(bitFlags) {
		const embedded = embeddedFromBitFlags(bitFlags);
		if (embedded !== null) setServerEmbedded(embedded);
		return embedded;
	}
	function fetchPostMeta() {
		const cachedW = getOriginalWidth();
		const cachedH = getOriginalHeight();
		if (cachedW && cachedH) return Promise.resolve({
			width: cachedW,
			height: cachedH
		});
		const inFlight = getPostMetaPromise();
		if (inFlight) return inFlight;
		const id = getPostId();
		if (!id) return Promise.reject(new Error("No post id in URL"));
		const p = getJson(`/posts/${id}.json?only=image_width,image_height,bit_flags`).then((data) => {
			const w = Number(data.image_width) || 0;
			const h = Number(data.image_height) || 0;
			if (!w || !h) throw new Error("Image dimensions missing in response");
			noteEmbedded(data.bit_flags);
			setPostMeta(w, h);
			return {
				width: w,
				height: h
			};
		}).catch((err) => {
			setPostMetaPromise(null);
			throw err;
		});
		setPostMetaPromise(p);
		return p;
	}
	function fetchPostEditBase() {
		const id = getPostId();
		if (!id) return Promise.reject(new Error("No post id in URL"));
		return getJson(`/posts/${id}.json?only=tag_string,bit_flags`).then((data) => ({
			tagString: String(data.tag_string || ""),
			hasEmbeddedNotes: noteEmbedded(data.bit_flags)
		}));
	}
	async function apiUpdatePost({ tags, hasEmbeddedNotes }) {
		const post = {};
		if (tags) {
			const next = new Set(tags.baseTagString.split(/\s+/).filter(Boolean));
			tags.tagsToAdd.forEach((t) => next.add(t));
			tags.tagsToRemove.forEach((t) => next.delete(t));
			post.old_tag_string = tags.baseTagString;
			post.tag_string = [...next].join(" ");
		}
		if (hasEmbeddedNotes !== void 0) post.has_embedded_notes = hasEmbeddedNotes;
		if (Object.keys(post).length === 0) throw new Error("Nothing to update");
		const response = await apiCall("PUT", `/posts/${getPostId()}.json`, { post });
		if (hasEmbeddedNotes !== void 0) {
			if (noteEmbedded(response?.bit_flags) === null) setServerEmbedded(hasEmbeddedNotes);
		}
		return response;
	}
	var visualsListener = null;
	function setNoteVisualsListener(fn) {
		visualsListener = fn;
	}
	var notes = new Map();
	var actionLog = new Map();
	function genNoteId() {
		if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return asTempNoteId("temp-" + crypto.randomUUID());
		return asTempNoteId("temp-" + Math.random().toString(36).slice(2) + Date.now().toString(36));
	}
	function isDirty(note) {
		if (!note.isServerNote) return true;
		const a = note.current;
		const b = note.initialState;
		return a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h || a.text !== b.text;
	}
	function pushAction(noteId, type, prevState) {
		let stack = actionLog.get(noteId);
		if (!stack) {
			stack = [];
			actionLog.set(noteId, stack);
		}
		if (type === "create") stack.push({
			noteId,
			type,
			prevState: null
		});
		else if (prevState !== null) stack.push({
			noteId,
			type,
			prevState
		});
	}
	function pushTextAction(noteId, prevState, others = [], at) {
		let stack = actionLog.get(noteId);
		if (!stack) {
			stack = [];
			actionLog.set(noteId, stack);
		}
		stack.push({
			noteId,
			type: "text",
			prevState,
			...others.length > 0 && { others },
			...at && { at: { ...at } }
		});
	}
	function rewriteNoteTexts(edits) {
		const changed = [];
		for (const [id, edit] of edits) {
			const note = notes.get(id);
			if (!note) continue;
			const before = {
				current: note.current.text,
				confirmed: note.confirmedState.text
			};
			const after = {
				current: edit(before.current),
				confirmed: edit(before.confirmed)
			};
			if (after.current === before.current && after.confirmed === before.confirmed) continue;
			note.current.text = after.current;
			note.confirmedState.text = after.confirmed;
			changed.push({
				id,
				before,
				after
			});
			visualsListener?.(id);
		}
		return changed;
	}
	function restoreNoteTexts(others) {
		for (const { id, before, after } of [...others].reverse()) {
			const note = notes.get(id);
			if (!note) continue;
			if (note.current.text === after.current) note.current.text = before.current;
			if (note.confirmedState.text === after.confirmed) note.confirmedState.text = before.confirmed;
			visualsListener?.(id);
		}
	}
	function clearTextActionsForNote(noteId) {
		const stack = actionLog.get(noteId);
		if (!stack) return;
		for (const e of [...stack].reverse()) if (e.type === "text" && e.others) restoreNoteTexts(e.others);
		const filtered = stack.filter((e) => e.type !== "text");
		if (filtered.length === 0) actionLog.delete(noteId);
		else actionLog.set(noteId, filtered);
	}
	function differsFromConfirmed(note) {
		const a = note.current;
		const b = note.confirmedState;
		return a.text !== b.text || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;
	}
	function hasPendingOthers(noteId) {
		return (actionLog.get(noteId) ?? []).some((e) => e.type === "text" && !!e.others?.length);
	}
	function isFreshNote(note) {
		return !note.isServerNote && !note.everConfirmed;
	}
	function isCover(note) {
		return note.initialState.text !== "";
	}
	function isUntouchedCover(note) {
		return isFreshNote(note) && isCover(note) && !freshNoteHasWork(note);
	}
	function freshNoteHasWork(note) {
		if (!isCover(note)) return note.current.text.trim() !== "";
		const a = note.current;
		const b = note.initialState;
		return a.text !== b.text || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;
	}
	function commitCheckpoint(noteId, note) {
		const others = takeOthersFromTextActions(noteId);
		let stack = actionLog.get(noteId);
		if (!stack) {
			stack = [];
			actionLog.set(noteId, stack);
		}
		stack.push({
			noteId,
			type: "edit",
			prevState: { ...note.confirmedState },
			...others.length > 0 && { others }
		});
		note.confirmedState = { ...note.current };
		note.everConfirmed = true;
	}
	function takeOthersFromTextActions(noteId) {
		const taken = [];
		for (const e of actionLog.get(noteId) ?? []) if (e.type === "text" && e.others) {
			taken.push(...e.others);
			delete e.others;
		}
		return taken;
	}
	var NOTES_PAGE_SIZE = 1e3;
	var NOTES_MAX_PAGES = 5;
	var serverNotesInFlight = null;
	function fetchServerNotes() {
		if (serverNotesInFlight) return serverNotesInFlight;
		const id = getPostId();
		if (!id) return Promise.reject(new Error("No post id in URL"));
		const p = fetchAllPages(id).finally(() => {
			serverNotesInFlight = null;
		});
		serverNotesInFlight = p;
		return p;
	}
	async function fetchAllPages(postId) {
		const base = `/notes.json?search%5Bpost_id%5D=${postId}&search%5Bis_active%5D=true&limit=${NOTES_PAGE_SIZE}`;
		let all = [];
		let cursor = "";
		for (let i = 0; i < NOTES_MAX_PAGES; i++) {
			const page = await getJson(base + cursor);
			all = all.concat(page);
			if (page.length < NOTES_PAGE_SIZE) break;
			cursor = `&page=b${Math.min(...page.map((n) => n.id))}`;
		}
		return all;
	}
	async function apiPostNote(state) {
		return apiCall("POST", "/notes.json", newNoteParams(state));
	}
	function newNoteParams(state) {
		return { note: {
			post_id: Number(getPostId()),
			x: Math.round(state.x),
			y: Math.round(state.y),
			width: Math.round(state.w),
			height: Math.round(state.h),
			body: state.text || ""
		} };
	}
	function assertServerNoteId(serverId) {
		if (!/^\d+$/.test(serverId)) throw new Error(`Refusing request: invalid server note id ${JSON.stringify(serverId)}`);
	}
	async function apiPutNote(serverId, state) {
		assertServerNoteId(serverId);
		const payload = { note: {
			x: Math.round(state.x),
			y: Math.round(state.y),
			width: Math.round(state.w),
			height: Math.round(state.h),
			body: state.text || ""
		} };
		return apiCall("PUT", `/notes/${serverId}.json`, payload);
	}
	async function apiDeleteNote(serverId) {
		assertServerNoteId(serverId);
		return apiCall("DELETE", `/notes/${serverId}.json`, null);
	}
	async function apiPreviewNote(state) {
		const res = await apiCall("POST", "/notes/preview.json", newNoteParams(state));
		if (res === null) throw new Error("Empty preview response");
		if (typeof res.sanitized_body !== "string") throw new Error("Malformed preview response: sanitized_body missing");
		return res;
	}
	var NATIVE_TRANSLATION_CLASS = "mode-translation";
	var NATIVE_EDITING_BOX_SELECTOR = ".note-box.editing";
	var NATIVE_EDIT_DIALOG_SELECTOR = "dialog.note-edit-dialog[open]";
	var isNativeActive = false;
	var observer = null;
	var subscribers = new Set();
	function detectEditDialog() {
		return document.querySelector(NATIVE_EDITING_BOX_SELECTOR) !== null || document.querySelector(NATIVE_EDIT_DIALOG_SELECTOR) !== null;
	}
	function detect() {
		return document.body.classList.contains(NATIVE_TRANSLATION_CLASS) || detectEditDialog();
	}
	function recompute() {
		const next = detect();
		if (next === isNativeActive) return;
		isNativeActive = next;
		for (const cb of subscribers) cb(next);
	}
	function getIsNativeActive() {
		return isNativeActive;
	}
	function onNativeStateChanged(callback) {
		subscribers.add(callback);
		return () => {
			subscribers.delete(callback);
		};
	}
	function initNativeConflictWatch() {
		if (observer !== null) return;
		isNativeActive = detect();
		observer = new MutationObserver(recompute);
		observer.observe(document.body, {
			attributes: true,
			attributeFilter: ["class", "open"],
			childList: true,
			subtree: true
		});
	}
	var CSS_NAMED_COLORS = {
		aliceblue: "#f0f8ff",
		antiquewhite: "#faebd7",
		aqua: "#00ffff",
		aquamarine: "#7fffd4",
		azure: "#f0ffff",
		beige: "#f5f5dc",
		bisque: "#ffe4c4",
		black: "#000000",
		blanchedalmond: "#ffebcd",
		blue: "#0000ff",
		blueviolet: "#8a2be2",
		brown: "#a52a2a",
		burlywood: "#deb887",
		cadetblue: "#5f9ea0",
		chartreuse: "#7fff00",
		chocolate: "#d2691e",
		coral: "#ff7f50",
		cornflowerblue: "#6495ed",
		cornsilk: "#fff8dc",
		crimson: "#dc143c",
		cyan: "#00ffff",
		darkblue: "#00008b",
		darkcyan: "#008b8b",
		darkgoldenrod: "#b8860b",
		darkgray: "#a9a9a9",
		darkgreen: "#006400",
		darkgrey: "#a9a9a9",
		darkkhaki: "#bdb76b",
		darkmagenta: "#8b008b",
		darkolivegreen: "#556b2f",
		darkorange: "#ff8c00",
		darkorchid: "#9932cc",
		darkred: "#8b0000",
		darksalmon: "#e9967a",
		darkseagreen: "#8fbc8f",
		darkslateblue: "#483d8b",
		darkslategray: "#2f4f4f",
		darkslategrey: "#2f4f4f",
		darkturquoise: "#00ced1",
		darkviolet: "#9400d3",
		deeppink: "#ff1493",
		deepskyblue: "#00bfff",
		dimgray: "#696969",
		dimgrey: "#696969",
		dodgerblue: "#1e90ff",
		firebrick: "#b22222",
		floralwhite: "#fffaf0",
		forestgreen: "#228b22",
		fuchsia: "#ff00ff",
		gainsboro: "#dcdcdc",
		ghostwhite: "#f8f8ff",
		gold: "#ffd700",
		goldenrod: "#daa520",
		gray: "#808080",
		green: "#008000",
		greenyellow: "#adff2f",
		grey: "#808080",
		honeydew: "#f0fff0",
		hotpink: "#ff69b4",
		indianred: "#cd5c5c",
		indigo: "#4b0082",
		ivory: "#fffff0",
		khaki: "#f0e68c",
		lavender: "#e6e6fa",
		lavenderblush: "#fff0f5",
		lawngreen: "#7cfc00",
		lemonchiffon: "#fffacd",
		lightblue: "#add8e6",
		lightcoral: "#f08080",
		lightcyan: "#e0ffff",
		lightgoldenrodyellow: "#fafad2",
		lightgray: "#d3d3d3",
		lightgreen: "#90ee90",
		lightgrey: "#d3d3d3",
		lightpink: "#ffb6c1",
		lightsalmon: "#ffa07a",
		lightseagreen: "#20b2aa",
		lightskyblue: "#87cefa",
		lightslategray: "#778899",
		lightslategrey: "#778899",
		lightsteelblue: "#b0c4de",
		lightyellow: "#ffffe0",
		lime: "#00ff00",
		limegreen: "#32cd32",
		linen: "#faf0e6",
		magenta: "#ff00ff",
		maroon: "#800000",
		mediumaquamarine: "#66cdaa",
		mediumblue: "#0000cd",
		mediumorchid: "#ba55d3",
		mediumpurple: "#9370db",
		mediumseagreen: "#3cb371",
		mediumslateblue: "#7b68ee",
		mediumspringgreen: "#00fa9a",
		mediumturquoise: "#48d1cc",
		mediumvioletred: "#c71585",
		midnightblue: "#191970",
		mintcream: "#f5fffa",
		mistyrose: "#ffe4e1",
		moccasin: "#ffe4b5",
		navajowhite: "#ffdead",
		navy: "#000080",
		oldlace: "#fdf5e6",
		olive: "#808000",
		olivedrab: "#6b8e23",
		orange: "#ffa500",
		orangered: "#ff4500",
		orchid: "#da70d6",
		palegoldenrod: "#eee8aa",
		palegreen: "#98fb98",
		paleturquoise: "#afeeee",
		palevioletred: "#db7093",
		papayawhip: "#ffefd5",
		peachpuff: "#ffdab9",
		peru: "#cd853f",
		pink: "#ffc0cb",
		plum: "#dda0dd",
		powderblue: "#b0e0e6",
		purple: "#800080",
		rebeccapurple: "#663399",
		red: "#ff0000",
		rosybrown: "#bc8f8f",
		royalblue: "#4169e1",
		saddlebrown: "#8b4513",
		salmon: "#fa8072",
		sandybrown: "#f4a460",
		seagreen: "#2e8b57",
		seashell: "#fff5ee",
		sienna: "#a0522d",
		silver: "#c0c0c0",
		skyblue: "#87ceeb",
		slateblue: "#6a5acd",
		slategray: "#708090",
		slategrey: "#708090",
		snow: "#fffafa",
		springgreen: "#00ff7f",
		steelblue: "#4682b4",
		tan: "#d2b48c",
		teal: "#008080",
		thistle: "#d8bfd8",
		tomato: "#ff6347",
		turquoise: "#40e0d0",
		violet: "#ee82ee",
		wheat: "#f5deb3",
		white: "#ffffff",
		whitesmoke: "#f5f5f5",
		yellow: "#ffff00",
		yellowgreen: "#9acd32"
	};
	var HEX_RE = /^#?[0-9a-fA-F]{6}$/;
	var HEX_ANY = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/;
	var RGB_FUNCTION = /^rgba?\((.*)\)$/;
	var NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)%?$/;
	function normalizeHex(input) {
		const trimmed = input.trim();
		if (!HEX_RE.test(trimmed)) return null;
		return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
	}
	function cssColorToHex(value) {
		const v = value.trim().toLowerCase();
		const named = Object.prototype.hasOwnProperty.call(CSS_NAMED_COLORS, v) ? CSS_NAMED_COLORS[v] : void 0;
		if (named) return named;
		const hex = HEX_ANY.exec(v);
		if (hex) {
			let digits = hex[1];
			if (digits.length <= 4) digits = [...digits].map((d) => d + d).join("");
			if (digits.length === 8) {
				if (digits.slice(6) !== "ff") return null;
				digits = digits.slice(0, 6);
			}
			return `#${digits}`;
		}
		const fn = RGB_FUNCTION.exec(v);
		const args = fn ? rgbArguments(fn[1]) : null;
		if (!args) return null;
		if (args.length === 4 && channel(args[3], 1) !== 1) return null;
		const parts = args.slice(0, 3).map((c) => channel(c, 255));
		if (parts.some((n) => n === null)) return null;
		return `#${parts.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
	}
	function rgbArguments(inner) {
		let args;
		if (inner.includes(",")) args = inner.split(",").map((a) => a.trim());
		else {
			const [color, alpha, ...rest] = inner.split("/");
			if (rest.length > 0) return null;
			args = color.trim().split(/\s+/);
			if (alpha !== void 0) args.push(alpha.trim());
		}
		return (args.length === 3 || args.length === 4) && args.every((a) => NUMBER.test(a)) ? args : null;
	}
	function channel(s, max) {
		const n = parseFloat(s);
		if (!Number.isFinite(n)) return null;
		const scaled = s.endsWith("%") ? n / 100 * max : n;
		return Math.min(max, Math.max(0, scaled));
	}
	var VOID_TAGS = new Set([
		"br",
		"hr",
		"img",
		"wbr"
	]);
	var OPTIONAL_END_TAGS = new Set([
		"p",
		"li",
		"rb",
		"rt",
		"rp",
		"rtc"
	]);
	var TAG_NAME_AT = /<(\/?)([a-zA-Z][^\s/>]*)/y;
	var isSpace = (ch) => ch === " " || ch === "\n" || ch === "	" || ch === "\r" || ch === "\f";
	function tagEnd(text, from) {
		let state = "name";
		for (let i = from; i < text.length; i++) {
			const ch = text[i];
			if (state === "\"" || state === "'") {
				if (ch === state) state = "name";
			} else if (ch === ">") return i + 1;
			else if (state === "name") {
				if (ch === "=") state = "beforeValue";
			} else if (state === "unquoted") {
				if (isSpace(ch)) state = "name";
			} else if (ch === "\"" || ch === "'") state = ch;
			else if (!isSpace(ch)) state = "unquoted";
		}
		return -1;
	}
	function scanTags(text) {
		const tags = [];
		let from = 0;
		for (;;) {
			const start = text.indexOf("<", from);
			if (start === -1) return tags;
			if (text.startsWith("<!--", start)) {
				let end;
				if (text.startsWith(">", start + 4)) end = start + 5;
				else if (text.startsWith("->", start + 4)) end = start + 6;
				else {
					const close = text.indexOf("-->", start + 4);
					end = close === -1 ? text.length : close + 3;
				}
				tags.push({
					start,
					end,
					name: "",
					nameEnd: start + 4,
					kind: "void"
				});
				from = end;
				continue;
			}
			TAG_NAME_AT.lastIndex = start;
			const m = TAG_NAME_AT.exec(text);
			if (!m) {
				from = start + 1;
				continue;
			}
			const end = tagEnd(text, start + m[0].length);
			if (end === -1) {
				tags.push({
					start,
					end: text.length,
					name: "",
					nameEnd: start + m[0].length,
					kind: "void"
				});
				return tags;
			}
			const name = m[2].toLowerCase();
			const kind = m[1] ? "close" : VOID_TAGS.has(name) ? "void" : "open";
			tags.push({
				start,
				end,
				name,
				nameEnd: start + m[0].length,
				kind
			});
			from = end;
		}
	}
	var CHAR_REF = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(quot|amp|apos|lt|gt|nbsp));/g;
	var NAMED_REFS = {
		quot: "\"",
		amp: "&",
		apos: "'",
		lt: "<",
		gt: ">",
		nbsp: "\xA0"
	};
	function decodeCharRefs(value) {
		return value.replace(CHAR_REF, (whole, dec, hex, name) => {
			if (name) return NAMED_REFS[name];
			const code = dec ? Number(dec) : parseInt(hex, 16);
			return code > 0 && code <= 1114111 && (code < 55296 || code > 57343) ? String.fromCodePoint(code) : whole;
		});
	}
	function readTagAttributes(text, tag) {
		const attrs = [];
		const seen = new Set();
		const last = tag.end - 1;
		let i = tag.nameEnd;
		const skipSpaces = () => {
			while (i < last && isSpace(text[i])) i++;
		};
		while (i < last) {
			if (isSpace(text[i]) || text[i] === "/") {
				i++;
				continue;
			}
			const start = i;
			i++;
			while (i < last && !isSpace(text[i]) && text[i] !== "/" && text[i] !== "=") i++;
			const name = text.slice(start, i).toLowerCase();
			let end = i;
			let value = "";
			skipSpaces();
			if (i < last && text[i] === "=") {
				i++;
				skipSpaces();
				const quote = text[i];
				if (quote === "\"" || quote === "'") {
					const close = text.indexOf(quote, i + 1);
					const valueEnd = close === -1 || close > last ? last : close;
					value = text.slice(i + 1, valueEnd);
					i = valueEnd + 1;
				} else {
					const valueStart = i;
					while (i < last && !isSpace(text[i])) i++;
					value = text.slice(valueStart, i);
				}
				end = Math.min(i, last);
			} else i = end;
			if (!seen.has(name)) {
				seen.add(name);
				attrs.push({
					name,
					start,
					end,
					value: decodeCharRefs(value)
				});
			}
		}
		return attrs;
	}
	function renderedTextRanges(text) {
		const ranges = [];
		let from = 0;
		for (const tag of scanTags(text)) {
			if (tag.start > from) ranges.push({
				start: from,
				end: tag.start
			});
			from = tag.end;
		}
		if (text.length > from) ranges.push({
			start: from,
			end: text.length
		});
		return ranges;
	}
	function firstTextOffset(text) {
		for (const range of renderedTextRanges(text)) for (let i = range.start; i < range.end; i++) if (!/\s/.test(text[i])) return i;
		return null;
	}
	function plainNoteText(text) {
		return renderedTextRanges(text).map((r) => decodeCharRefs(text.slice(r.start, r.end))).join("");
	}
	function noteSnippet(text, empty = "(empty)") {
		return renderedTextRanges(text).map((r) => text.slice(r.start, r.end)).join(" ").replace(/\s+/g, " ").trim() || empty;
	}
	function hasTextOutsideTags(text) {
		return renderedTextRanges(text).some((r) => text.slice(r.start, r.end).trim() !== "");
	}
	function isStylableSelection(text, start, end) {
		if (start >= end) return false;
		const open = [];
		let tagChars = 0;
		for (const tag of scanTags(text)) {
			if (tag.end <= start || tag.start >= end) continue;
			if (tag.start < start || tag.end > end) return false;
			tagChars += tag.end - tag.start;
			if (tag.kind === "open") open.push(tag.name);
			else if (tag.kind === "close") {
				while (open.length > 0 && open[open.length - 1] !== tag.name && OPTIONAL_END_TAGS.has(open[open.length - 1])) open.pop();
				if (open.pop() !== tag.name) return false;
			}
		}
		return open.every((name) => OPTIONAL_END_TAGS.has(name)) && tagChars < end - start;
	}
	function stylableRange(text, start, end) {
		if (start >= end) return null;
		if (isStylableSelection(text, start, end)) return {
			start,
			end
		};
		const tags = scanTags(text);
		for (const tag of tags) {
			if (tag.start < start && start < tag.end) start = tag.end;
			if (tag.start < end && end < tag.end) end = tag.start;
		}
		const inside = tags.filter((t) => t.start >= start && t.end <= end);
		const shown = visibleTextSpan(text, inside, start, end);
		if (!shown) return null;
		for (const tag of unpairedTags(inside)) if (tag.end <= shown.first) start = Math.max(start, tag.end);
		else if (tag.start >= shown.last) end = Math.min(end, tag.start);
		else return null;
		return isStylableSelection(text, start, end) ? {
			start,
			end
		} : null;
	}
	function unpairedTags(tags) {
		const unpaired = new Set();
		const open = [];
		for (const tag of tags) if (tag.kind === "open") open.push(tag);
		else if (tag.kind === "close") {
			while (open.length > 0 && open[open.length - 1].name !== tag.name && OPTIONAL_END_TAGS.has(open[open.length - 1].name)) open.pop();
			if (open.length > 0 && open[open.length - 1].name === tag.name) open.pop();
			else unpaired.add(tag);
		}
		for (const tag of open) if (!OPTIONAL_END_TAGS.has(tag.name)) unpaired.add(tag);
		return unpaired;
	}
	function visibleTextSpan(text, tags, start, end) {
		let first = -1;
		let last = -1;
		let at = start;
		const seeText = (from, to) => {
			for (let i = from; i < to; i++) if (!/\s/.test(text[i])) {
				if (first < 0) first = i;
				last = i + 1;
			}
		};
		for (const tag of tags) {
			seeText(at, tag.start);
			at = tag.end;
		}
		seeText(at, end);
		return first < 0 ? null : {
			first,
			last
		};
	}
	function quoteAttr(value) {
		const escaped = value.replace(/&/g, "&amp;");
		if (escaped.includes("\"") && !escaped.includes("'")) return `'${escaped}'`;
		return `"${escaped.replace(/"/g, "&quot;")}"`;
	}
	function matchTagPairs(tags) {
		const pairs = new Map();
		const open = [];
		const openCount = new Map();
		tags.forEach((tag, i) => {
			if (tag.kind === "open") {
				open.push(i);
				openCount.set(tag.name, (openCount.get(tag.name) ?? 0) + 1);
			} else if (tag.kind === "close" && (openCount.get(tag.name) ?? 0) > 0) for (;;) {
				const o = open.pop();
				const name = tags[o].name;
				openCount.set(name, openCount.get(name) - 1);
				if (name === tag.name) {
					pairs.set(o, i);
					break;
				}
			}
		});
		return pairs;
	}
	function parseStyleAttr(s) {
		const result = new StyleMap();
		if (!s) return result;
		const decls = [];
		const lastAt = new Map();
		for (const decl of splitDeclarations(stripComments(s))) {
			const colonIdx = findFirstUnquoted(decl, ":");
			if (colonIdx === -1) continue;
			const name = decl.slice(0, colonIdx).trim().toLowerCase();
			const value = decl.slice(colonIdx + 1).trim();
			if (!name || !value) continue;
			lastAt.set(name, decls.length);
			decls.push([name, value]);
		}
		decls.forEach(([name, value], i) => {
			result.set(lastAt.get(name) === i ? name : `${name}${EARLIER}${i}`, value);
		});
		return result;
	}
	var EARLIER = "\0";
	var StyleMap = class extends Map {
		set(name, value) {
			if (this.has(name) && this.get(name) !== value) this.dropEarlier(name);
			return super.set(name, value);
		}
		delete(name) {
			const had = super.delete(name);
			if (had) this.dropEarlier(name);
			return had;
		}
		dropEarlier(name) {
			const prefix = name + EARLIER;
			for (const key of [...this.keys()]) if (key.startsWith(prefix)) super.delete(key);
		}
	};
	function serializeStyleAttr(m) {
		const parts = [];
		const open = [];
		for (const [k, v] of m) {
			if (!k || !v) continue;
			const at = k.indexOf(EARLIER);
			const name = at === -1 ? k : k.slice(0, at);
			if (at !== -1 && !m.has(name)) continue;
			(leavesOpen(v) ? open : parts).push(`${name}: ${v}`);
		}
		return [...parts, ...open].join("; ");
	}
	function leavesOpen(value) {
		let depth = 0;
		let quote = null;
		for (let i = 0; i < value.length; i++) {
			const c = value[i];
			if (quote) {
				if (c === quote && value[i - 1] !== "\\") quote = null;
			} else if (c === "\"" || c === "'") quote = c;
			else if (c === "(") depth++;
			else if (c === ")") depth = Math.max(0, depth - 1);
		}
		return depth > 0 || quote !== null;
	}
	function stripComments(s) {
		if (!s.includes("/*")) return s;
		let out = "";
		let quote = null;
		let from = 0;
		for (let i = 0; i < s.length; i++) {
			const c = s[i];
			if (quote) {
				if (c === quote && s[i - 1] !== "\\") quote = null;
			} else if (c === "\"" || c === "'") quote = c;
			else if (c === "/" && s[i + 1] === "*") {
				const close = s.indexOf("*/", i + 2);
				out += s.slice(from, i) + " ";
				if (close === -1) return out;
				from = close + 2;
				i = close + 1;
			}
		}
		return out + s.slice(from);
	}
	function splitDeclarations(s) {
		const result = [];
		let depth = 0;
		let quote = null;
		let start = 0;
		for (let i = 0; i < s.length; i++) {
			const c = s[i];
			if (quote) {
				if (c === quote && s[i - 1] !== "\\") quote = null;
			} else if (c === "\"" || c === "'") quote = c;
			else if (c === "(") depth++;
			else if (c === ")") depth = Math.max(0, depth - 1);
			else if (c === ";" && depth === 0) {
				const seg = s.slice(start, i).trim();
				if (seg) result.push(seg);
				start = i + 1;
			}
		}
		const last = s.slice(start).trim();
		if (last) result.push(last);
		return result;
	}
	function findFirstUnquoted(s, target) {
		let depth = 0;
		let quote = null;
		for (let i = 0; i < s.length; i++) {
			const c = s[i];
			if (quote) {
				if (c === quote && s[i - 1] !== "\\") quote = null;
			} else if (c === "\"" || c === "'") quote = c;
			else if (c === "(") depth++;
			else if (c === ")") depth = Math.max(0, depth - 1);
			else if (c === target && depth === 0) return i;
		}
		return -1;
	}
	var BOX_ATTRS_CLASS = "note-box-attributes";
	var BOX_PROPERTIES = [
		"background-color",
		"border-radius",
		"transform",
		"justify-content",
		"align-items"
	];
	var CLASS_TAGS = new Set([
		"div",
		"span",
		"p"
	]);
	var LEVEL_CLASS = /^level-([1-5])$/;
	var isHtmlSpace = (ch) => ch === " " || ch === "\n" || ch === "	" || ch === "\r" || ch === "\f";
	function hasNonSpace(text, from, to) {
		for (let i = from; i < to; i++) if (!isHtmlSpace(text[i])) return true;
		return false;
	}
	var isBlank = (ch) => ch === " " || ch === "	" || ch === "\f";
	function holdsContent(text, tags, first, last, from, to) {
		let at = from;
		for (let j = first; j < last; j++) {
			const tag = tags[j];
			if (tag.kind === "open" || tag.kind === "void" && tag.name) return true;
			for (let i = at; i < tag.start; i++) if (!isBlank(text[i])) return true;
			at = tag.end;
		}
		for (let i = at; i < to; i++) if (!isBlank(text[i])) return true;
		return false;
	}
	function hasText(text, tags) {
		let at = 0;
		for (const tag of tags) {
			if (hasNonSpace(text, at, tag.start)) return true;
			at = tag.end;
		}
		return hasNonSpace(text, at, text.length);
	}
	function contentEnd(text, tags) {
		const last = tags[tags.length - 1];
		return last && !last.name && last.end === text.length ? last.start : text.length;
	}
	function isBoxAttrsTag(text, tag) {
		if (tag.kind !== "open" || !CLASS_TAGS.has(tag.name)) return null;
		const attrs = readTagAttributes(text, tag);
		const classAttr = attrs.find((a) => a.name === "class");
		return classAttr && splitClasses(classAttr.value).includes("note-box-attributes") ? attrs : null;
	}
	function splitClasses(value) {
		return value.split(/[ \n\t\r\f]+/).filter(Boolean);
	}
	function levelOf(classes) {
		for (const c of classes) {
			const m = LEVEL_CLASS.exec(c);
			if (m) return Number(m[1]);
		}
		return 0;
	}
	function matchingClose(tags, index) {
		const name = tags[index].name;
		let depth = 0;
		for (let j = index + 1; j < tags.length; j++) {
			const tag = tags[j];
			if (tag.name !== name) continue;
			if (tag.kind === "open") depth++;
			else if (tag.kind === "close") {
				if (depth === 0) return j;
				depth--;
			}
		}
		return -1;
	}
	function locate(text, tags) {
		for (let i = 0; i < tags.length; i++) {
			const tag = tags[i];
			const attrs = isBoxAttrsTag(text, tag);
			if (!attrs) continue;
			const classes = splitClasses(attrs.find((a) => a.name === "class").value);
			const styleAttr = attrs.find((a) => a.name === "style");
			const close = matchingClose(tags, i);
			const closeStart = close === -1 ? text.length : tags[close].start;
			return {
				tagName: tag.name,
				start: tag.start,
				openEnd: tag.end,
				closeStart,
				end: close === -1 ? text.length : tags[close].end,
				style: parseStyleAttr(styleAttr ? styleAttr.value : ""),
				classes,
				level: levelOf(classes),
				hasContent: holdsContent(text, tags, i + 1, close === -1 ? tags.length : close, tag.end, closeStart),
				tag,
				index: i,
				attrs
			};
		}
		return null;
	}
	function hasLaterBoxAttrs(text, tags, after) {
		for (let i = after + 1; i < tags.length; i++) if (isBoxAttrsTag(text, tags[i])) return true;
		return false;
	}
	function findBoxAttrs(text) {
		const found = locate(text, scanTags(text));
		if (!found) return null;
		return {
			tagName: found.tagName,
			start: found.start,
			openEnd: found.openEnd,
			closeStart: found.closeStart,
			end: found.end,
			style: found.style,
			classes: found.classes,
			level: found.level,
			hasContent: found.hasContent
		};
	}
	function isBoxAddedOnly(before, after) {
		if (before === after || findBoxAttrs(before) !== null) return false;
		const tags = scanTags(after);
		const found = locate(after, tags);
		if (!found || found.hasContent) return false;
		let end = found.end;
		const close = matchingClose(tags, found.index);
		const next = close === -1 ? -1 : close + 1;
		if (next > 0 && isUnderlayPair(after, tags, next, end)) end = tags[next + 1].end;
		return after.slice(0, found.start) + after.slice(end) === before;
	}
	function isUnderlayPair(text, tags, i, from) {
		const open = tags[i];
		const close = tags[i + 1];
		if (!open || !close || open.start !== from || open.kind !== "open" || open.name !== "div" || close.kind !== "close" || close.name !== "div" || hasNonSpace(text, open.end, close.start)) return false;
		const attrs = readTagAttributes(text, open);
		const style = attrs.length === 1 && attrs[0].name === "style" ? parseStyleAttr(attrs[0].value) : null;
		return style?.get("position")?.trim().toLowerCase() === "absolute" && style.get("z-index")?.trim() === "-1";
	}
	function rewriteOpenTag(text, tag, attrs, changes) {
		const edits = [];
		let insertAt = tag.end - 1;
		if (text[insertAt - 1] === "/") insertAt--;
		for (const name of Object.keys(changes)) {
			const value = changes[name];
			if (value === void 0) continue;
			const attr = attrs.find((a) => a.name === name);
			if (attr) {
				if (value === null) {
					let from = attr.start;
					const next = text[attr.end];
					if (attr.end >= insertAt || isHtmlSpace(next)) while (from > tag.nameEnd && isHtmlSpace(text[from - 1])) from--;
					edits.push({
						from,
						to: attr.end,
						insert: ""
					});
				} else edits.push({
					from: attr.start,
					to: attr.end,
					insert: `${name}=${quoteAttr(value)}`
				});
			} else if (value !== null) {
				const space = isHtmlSpace(text[insertAt - 1]) ? "" : " ";
				edits.push({
					from: insertAt,
					to: insertAt,
					insert: `${space}${name}=${quoteAttr(value)}`
				});
			}
		}
		edits.sort((x, y) => y.from - x.from);
		let out = text.slice(tag.start, tag.end);
		for (const edit of edits) out = out.slice(0, edit.from - tag.start) + edit.insert + out.slice(edit.to - tag.start);
		return out;
	}
	var RADIUS_LENGTH = /^\+?(\d+(?:\.\d*)?|\.\d+)(px|%|em)?$/i;
	function parseRadiusLength(s) {
		const m = RADIUS_LENGTH.exec(s);
		if (!m) return null;
		const value = Number(m[1]);
		if (value === 0) return {
			value: 0,
			unit: null
		};
		return m[2] ? {
			value,
			unit: m[2].toLowerCase()
		} : null;
	}
	function expandCorners(values) {
		const [a, b = a, c = a, d = b] = values;
		return [
			a,
			b,
			c,
			d
		];
	}
	function parseBorderRadius(value) {
		const sides = value.split("/");
		if (sides.length > 2) return null;
		const lengths = [];
		for (const side of sides) {
			const parts = side.trim().split(/\s+/).filter(Boolean);
			if (parts.length < 1 || parts.length > 4) return null;
			const parsed = parts.map(parseRadiusLength);
			if (parsed.some((p) => p === null)) return null;
			lengths.push(parsed);
		}
		const horizontal = expandCorners(lengths[0]);
		return {
			horizontal,
			vertical: lengths[1] ? expandCorners(lengths[1]) : [...horizontal]
		};
	}
	function formatRadiusLength(l) {
		if (!Number.isFinite(l.value) || l.value < 0) throw new RangeError(`Invalid radius: ${l.value}`);
		const value = Math.round(l.value * 1e3) / 1e3;
		if (value === 0) return "0";
		if (!l.unit) throw new RangeError(`Radius without a unit: ${l.value}`);
		return `${value}${l.unit}`;
	}
	function compressCorners(corners) {
		const [tl, tr, br, bl] = corners.map(formatRadiusLength);
		if (tr !== bl) return `${tl} ${tr} ${br} ${bl}`;
		if (tl !== br) return `${tl} ${tr} ${br}`;
		return tl === tr ? tl : `${tl} ${tr}`;
	}
	function formatBorderRadius(radii) {
		const horizontal = compressCorners(radii.horizontal);
		return radii.horizontal.every((h, i) => formatRadiusLength(h) === formatRadiusLength(radii.vertical[i])) ? horizontal : `${horizontal} / ${compressCorners(radii.vertical)}`;
	}
	var ROTATE = /rotate\([^)]+\)/;
	var TRANSFORM_LIST = /^(?:\s*(?:matrix(?:3d)?|translate(?:[xyz]|3d)?|scale(?:[xyz]|3d)?|rotate(?:[xyz]|3d)?|skew[xy]?|perspective)\((?:[^()]|\([^()]*\))+\))+\s*$/i;
	var HEX_ALPHA = /^#(?:[0-9a-f]{3}([0-9a-f])|[0-9a-f]{6}([0-9a-f]{2}))$/;
	var COLOR_FUNCTION$1 = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((.*)\)$/;
	var CSS_WIDE_KEYWORD = /^(?:initial|inherit|unset|revert|revert-layer)$/;
	var CORNER_LONGHANDS = [
		"border-top-left-radius",
		"border-top-right-radius",
		"border-bottom-right-radius",
		"border-bottom-left-radius"
	];
	var FOLDED_WITH = {
		"background-color": "background",
		"justify-content": "align-content",
		"align-items": "justify-items"
	};
	var PAGE_BACKGROUND = "var(--body-background-color)";
	var PAGE_BACKGROUND_VALUE = /^[vV][aA][rR]\(\s*--body-background-color\s*\)$/;
	function isPageBackground(value) {
		return value !== void 0 && PAGE_BACKGROUND_VALUE.test(value.trim());
	}
	function isTranslucentColor(value) {
		const v = value.trim().toLowerCase();
		if (v === "transparent" || CSS_WIDE_KEYWORD.test(v)) return true;
		const hex = HEX_ALPHA.exec(v);
		if (hex) {
			const alpha = hex[1] ?? hex[2];
			return alpha !== "f" && alpha !== "ff";
		}
		const fn = COLOR_FUNCTION$1.exec(v);
		if (!fn) return false;
		const args = fn[1];
		const slash = args.lastIndexOf("/");
		let alpha;
		if (slash !== -1) alpha = args.slice(slash + 1);
		else if (!v.startsWith("color(")) alpha = args.split(",")[3];
		if (alpha === void 0) return false;
		alpha = alpha.trim();
		if (alpha === "none") return true;
		const n = parseFloat(alpha);
		if (Number.isNaN(n)) return false;
		return alpha.endsWith("%") ? n < 100 : n < 1;
	}
	function mergedBorderRadius(style) {
		const shorthand = style.get("border-radius");
		if (shorthand === void 0) return null;
		const order = [...style.keys()];
		const at = order.indexOf("border-radius");
		const later = CORNER_LONGHANDS.filter((c) => order.indexOf(c) > at);
		if (later.length === 0) return shorthand;
		const radii = parseBorderRadius(shorthand);
		if (!radii) return null;
		for (const corner of later) {
			const parts = style.get(corner).trim().split(/\s+/);
			const h = parts.length <= 2 ? parseRadiusLength(parts[0]) : null;
			const v = parts.length === 2 ? parseRadiusLength(parts[1]) : h;
			if (!h || !v) return null;
			const i = CORNER_LONGHANDS.indexOf(corner);
			radii.horizontal[i] = h;
			radii.vertical[i] = v;
		}
		return formatBorderRadius(radii);
	}
	function readBoxSettings(text) {
		const found = findBoxAttrs(text);
		const values = {};
		if (!found) return {
			values,
			level: 0
		};
		const style = found.style;
		for (const prop of BOX_PROPERTIES) {
			let value = style.get(prop);
			const partner = FOLDED_WITH[prop];
			if (!value || partner && style.has(partner)) continue;
			if (prop === "background-color" && isTranslucentColor(value)) continue;
			if (prop === "border-radius") value = mergedBorderRadius(style) ?? value;
			values[prop] = value;
		}
		return {
			values,
			level: found.level
		};
	}
	var ANGLE$1 = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(deg|grad|rad|turn)?$/i;
	var DEGREES_PER = {
		deg: 1,
		grad: .9,
		rad: 180 / Math.PI,
		turn: 360
	};
	function readRotation(text) {
		return rotationOf$1(readBoxSettings(text).values.transform);
	}
	function rotationOf$1(transform) {
		const { value } = splitImportant(transform ?? "");
		const rotate = TRANSFORM_LIST.test(value) ? ROTATE.exec(value) : null;
		if (!rotate) return {
			declared: false,
			degrees: 0
		};
		const m = ANGLE$1.exec(rotate[0].slice(7, -1).trim());
		if (!m || !m[2] && Number(m[1]) !== 0) return {
			declared: true,
			degrees: null
		};
		const degrees = Number(m[1]) * (m[2] ? DEGREES_PER[m[2].toLowerCase()] : 1);
		return Number.isFinite(degrees) ? {
			declared: true,
			degrees: Math.round(degrees * 100) / 100 || 0
		} : {
			declared: true,
			degrees: null
		};
	}
	var PLACE_START = new Set([
		"start",
		"flex-start",
		"self-start",
		"left"
	]);
	var PLACE_END = new Set([
		"end",
		"flex-end",
		"self-end",
		"right"
	]);
	function placeOf(value) {
		if (value === void 0) return 1;
		const v = value.trim().toLowerCase().replace(/^(?:safe|unsafe)\s+/, "");
		if (v === "center") return 1;
		if (PLACE_START.has(v)) return 0;
		if (PLACE_END.has(v)) return 2;
		return null;
	}
	function readBoxPosition(text) {
		const { values } = readBoxSettings(text);
		return {
			h: placeOf(values["justify-content"]),
			v: placeOf(values["align-items"])
		};
	}
	function splitImportant(declared) {
		const trimmed = declared.trimEnd();
		if (trimmed.slice(-9).toLowerCase() === "important") {
			const rest = trimmed.slice(0, -9).trimEnd();
			if (rest.endsWith("!")) return {
				value: rest.slice(0, -1).trimEnd(),
				important: true
			};
		}
		return {
			value: trimmed,
			important: false
		};
	}
	var normalizeValue = (v) => v.trim().replace(/\s+/g, " ").toLowerCase();
	function effectiveSettings(text) {
		const { values, level } = readBoxSettings(text);
		const out = new Map();
		for (const prop of BOX_PROPERTIES) {
			const raw = values[prop];
			if (!raw) continue;
			if (prop === "transform") {
				const rotate = ROTATE.exec(raw);
				if (rotate) out.set(prop, normalizeValue(rotate[0]));
			} else if (prop === "border-radius") {
				const radii = parseBorderRadius(raw);
				out.set(prop, radii ? formatBorderRadius(radii) : normalizeValue(raw));
			} else out.set(prop, normalizeValue(raw));
		}
		if (level) out.set("level", String(level));
		return out;
	}
	function hasBoxSettings(text) {
		return effectiveSettings(text).size > 0;
	}
	function boxSettingsDiffer(a, b) {
		const x = effectiveSettings(a);
		const y = effectiveSettings(b);
		if (x.size !== y.size) return true;
		for (const [key, value] of x) if (y.get(key) !== value) return true;
		return false;
	}
	var FEATHER_KEYS = new Set([
		"position",
		"inset",
		"z-index",
		"border-radius",
		"box-shadow"
	]);
	var FEATHER_SHADOW = /^0(?:px|em)?\s+0(?:px|em)?\s+(\d*\.?\d+)em\s+(\d*\.?\d+)em\s+(\S[^;]*)$/i;
	var SAFE_COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([0-9a-z.,%\s/+-]*\))$/i;
	var SAFE_RADIUS = /^[0-9a-z.%\s/+-]+$/i;
	function isFeatherPair(text, tags, i) {
		const open = tags[i];
		const close = tags[i + 1];
		if (!open || !close || open.kind !== "open" || open.name !== "div" || close.kind !== "close" || close.name !== "div" || hasNonSpace(text, open.end, close.start)) return false;
		const attrs = readTagAttributes(text, open);
		if (attrs.length !== 1 || attrs[0].name !== "style") return false;
		const style = parseStyleAttr(attrs[0].value);
		const value = (key) => style.get(key)?.trim().toLowerCase();
		return [...style.keys()].every((k) => FEATHER_KEYS.has(k)) && value("position") === "absolute" && /^0(?:px)?$/.test(value("inset") ?? "") && value("z-index") === "-1" && style.has("box-shadow");
	}
	function find$1(text, tags) {
		const box = locate(text, tags);
		const close = box ? matchingClose(tags, box.index) : -1;
		if (!box || close === -1) return null;
		const next = close + 1;
		if (next < tags.length && !hasNonSpace(text, box.end, tags[next].start) && isFeatherPair(text, tags, next)) {
			const attrs = readTagAttributes(text, tags[next]);
			return {
				at: box.end,
				feather: {
					start: tags[next].start,
					end: tags[next + 1].end,
					shadow: parseStyleAttr(attrs[0].value).get("box-shadow") ?? ""
				}
			};
		}
		return {
			at: box.end,
			feather: null
		};
	}
	function widthOf(shadow) {
		const m = FEATHER_SHADOW.exec(shadow.trim());
		return m ? Number(m[1]) + Number(m[2]) : void 0;
	}
	function readFeather(text) {
		const feather = find$1(text, scanTags(text))?.feather;
		if (!feather) return null;
		const width = widthOf(feather.shadow);
		return width === void 0 ? void 0 : width > 0 ? width : null;
	}
	function featherBlock(text) {
		const found = find$1(text, scanTags(text));
		if (!found) return "no-box";
		if (found.feather && widthOf(found.feather.shadow) === void 0) return "custom";
		const { values } = readBoxSettings(text);
		const color = values["background-color"];
		const radius = values["border-radius"];
		if (!color) return "no-color";
		if (isPageBackground(color)) return "page";
		if (!SAFE_COLOR.test(color.trim()) || radius && !SAFE_RADIUS.test(radius)) return "custom";
		return null;
	}
	var round$1 = (n) => Math.round(n * 1e4) / 1e4;
	function patchFeather(text, width) {
		if (width !== null && (!Number.isFinite(width) || width < 0)) throw new RangeError(`Invalid feather width: ${width}`);
		const found = find$1(text, scanTags(text));
		if (!found) return text;
		const { feather } = found;
		const remove = () => feather ? text.slice(0, feather.start) + text.slice(feather.end) : text;
		if (!width) return remove();
		const block = featherBlock(text);
		if (block === "no-color" || block === "page") return remove();
		if (block) return text;
		const { values } = readBoxSettings(text);
		const color = values["background-color"].trim();
		const radius = values["border-radius"]?.trim();
		const element = `<div style="${[
			"position: absolute",
			"inset: 0",
			"z-index: -1",
			...radius ? [`border-radius: ${radius}`] : [],
			`box-shadow: 0 0 ${round$1(width * 2 / 3)}em ${round$1(width / 3)}em ${color}`
		].join("; ")}"></div>`;
		return feather ? text.slice(0, feather.start) + element + text.slice(feather.end) : text.slice(0, found.at) + element + text.slice(found.at);
	}
	var PX_PER = {
		"": 0,
		px: 1,
		em: 14,
		rem: 16,
		pt: 4 / 3
	};
	var LENGTH = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|em|rem|pt)?$/i;
	var HEX$2 = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
	var NAME = /^[a-z]+$/i;
	var COLOR_FUNCTION = /^(?:rgba?|hsla?)\([^()]*\)$/i;
	var SIX_HEX = /^#[0-9a-f]{6}$/i;
	var BEYOND = 1.2;
	var STROKE_SPREAD = 1.5;
	function splitList(value) {
		const parts = [];
		let depth = 0;
		let from = 0;
		for (let i = 0; i < value.length; i++) {
			const ch = value[i];
			if (ch === "(") depth++;
			else if (ch === ")") depth = Math.max(0, depth - 1);
			else if (ch === "," && depth === 0) {
				parts.push(value.slice(from, i));
				from = i + 1;
			}
		}
		parts.push(value.slice(from));
		return parts.map((p) => p.trim());
	}
	function splitTokens(entry) {
		const tokens = [];
		let depth = 0;
		let cur = "";
		for (const ch of entry) {
			if (ch === "(") depth++;
			else if (ch === ")") depth = Math.max(0, depth - 1);
			if (depth === 0 && /\s/.test(ch)) {
				if (cur) tokens.push(cur);
				cur = "";
			} else cur += ch;
		}
		if (cur) tokens.push(cur);
		return tokens;
	}
	function parseLength(token) {
		const m = LENGTH.exec(token);
		if (!m) return null;
		const value = Number(m[1]);
		const unit = m[2]?.toLowerCase() ?? "";
		if (!Number.isFinite(value) || unit === "" && value !== 0) return null;
		return {
			value,
			unit
		};
	}
	function isColor(token) {
		return HEX$2.test(token) || COLOR_FUNCTION.test(token) || NAME.test(token);
	}
	function parseEntry(entry) {
		const tokens = splitTokens(entry);
		let color = null;
		if (tokens.length && isColor(tokens[0]) && !parseLength(tokens[0])) color = tokens.shift();
		else if (tokens.length && isColor(tokens[tokens.length - 1])) color = tokens.pop();
		if (tokens.length < 2 || tokens.length > 3) return null;
		const lengths = tokens.map(parseLength);
		if (lengths.some((l) => l === null)) return null;
		const [x, y, blur = null] = lengths;
		if (blur && blur.value < 0) return null;
		return {
			x,
			y,
			blur,
			color
		};
	}
	function parseTextShadow(value) {
		const v = value.trim();
		if (v === "" || v.toLowerCase() === "none") return [];
		const entries = [];
		for (const part of splitList(v)) {
			const entry = part ? parseEntry(part) : null;
			if (!entry) return null;
			entries.push(entry);
		}
		return entries;
	}
	var px = (l) => l ? l.value * PX_PER[l.unit] : 0;
	var reach = (e) => Math.max(Math.abs(px(e.x)), Math.abs(px(e.y)));
	function splitTextShadow(value) {
		const entries = parseTextShadow(value);
		if (!entries) return null;
		if (entries.length === 0) return {
			stroke: [],
			shadow: null
		};
		if (entries.length === 1) return {
			stroke: [],
			shadow: entries[0]
		};
		const last = entries[entries.length - 1];
		const rest = entries.slice(0, -1);
		const reaches = rest.map(reach);
		if (reaches.some((r) => r === 0)) return null;
		const most = Math.max(...reaches);
		const least = Math.min(...reaches);
		if (most > least * STROKE_SPREAD) return null;
		const lastReach = reach(last);
		if (lastReach > most * BEYOND || lastReach === 0 && px(last.blur) > 0 || standsOut(last, rest)) return {
			stroke: rest,
			shadow: last
		};
		if (lastReach >= least / STROKE_SPREAD && lastReach <= most * BEYOND) return {
			stroke: entries,
			shadow: null
		};
		return null;
	}
	var SAME_PLACE_PX = .25;
	var colorKey = (e) => e.color === null ? "" : cssColorToHex(e.color) ?? e.color.toLowerCase();
	var axial = (e) => px(e.x) === 0 || px(e.y) === 0;
	function standsOut(last, rest) {
		const first = rest[0];
		const alike = (e) => colorKey(e) === colorKey(first) && px(e.blur) === px(first.blur);
		if (!rest.every(alike)) return false;
		return !alike(last) || keepApart(rest) && rest.some((e) => samePlace(e, last)) || rest.every(axial) && !axial(last);
	}
	var samePlace = (a, b) => Math.abs(px(a.x) - px(b.x)) < SAME_PLACE_PX && Math.abs(px(a.y) - px(b.y)) < SAME_PLACE_PX;
	function keepApart(entries) {
		const cell = (v) => Math.floor(v / SAME_PLACE_PX);
		const seen = new Map();
		for (const e of entries) {
			const cx = cell(px(e.x));
			const cy = cell(px(e.y));
			for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
				const near = seen.get(`${cx + dx},${cy + dy}`);
				if (near && samePlace(near, e)) return false;
			}
			seen.set(`${cx},${cy}`, e);
		}
		return true;
	}
	function textShadowFits(stroke, shadow) {
		const split = splitTextShadow(joinTextShadow(stroke, shadow));
		return split !== null && split.shadow !== null && formatShadowEntry(split.shadow) === formatShadowEntry(shadow);
	}
	function formatLength(l) {
		return l.value === 0 ? "0" : `${l.value}${l.unit}`;
	}
	function formatShadowEntry(e) {
		const parts = [formatLength(e.x), formatLength(e.y)];
		if (e.blur) parts.push(formatLength(e.blur));
		if (e.color) parts.push(e.color);
		return parts.join(" ");
	}
	function joinTextShadow(stroke, shadow) {
		return [...stroke, ...shadow ? [shadow] : []].map(formatShadowEntry).join(", ");
	}
	function recolorShadows(entries, color) {
		return entries.map((e) => ({
			...e,
			color
		}));
	}
	var round = (n) => Math.round(n * 100) / 100;
	function effectEntry(effect) {
		if (![
			effect.x,
			effect.y,
			effect.blur
		].every(Number.isFinite) || effect.blur < 0 || !SIX_HEX.test(effect.color)) throw new RangeError("Invalid shadow");
		const em = (value) => ({
			value: round(value),
			unit: "em"
		});
		return {
			x: em(effect.x),
			y: em(effect.y),
			blur: effect.blur > 0 ? em(effect.blur) : null,
			color: effect.color.toLowerCase()
		};
	}
	function entryEffect(e) {
		const em = (l) => l ? round(px(l) / PX_PER.em) : 0;
		const color = e.color ? cssColorToHex(e.color) : null;
		return {
			x: em(e.x),
			y: em(e.y),
			blur: em(e.blur),
			color
		};
	}
	function readStrokeShape(stroke) {
		const hexes = stroke.map((e) => e.color ? cssColorToHex(e.color) : null);
		return {
			color: hexes.length > 0 && hexes[0] !== null && hexes.every((h) => h === hexes[0]) ? hexes[0] : null,
			shape: pickerShape(stroke)
		};
	}
	function pickerShape(stroke) {
		const sides = new Set();
		let thickness = null;
		for (const e of stroke) {
			const lengths = [e.x, e.y].filter((l) => l.value !== 0);
			if (lengths.length !== 1 || lengths[0].unit !== "px" || px(e.blur) !== 0) return null;
			const x = px(e.x);
			const y = px(e.y);
			const t = Math.abs(x || y);
			if (thickness !== null && t !== thickness) return null;
			thickness = t;
			const side = y < 0 ? "top" : x > 0 ? "right" : y > 0 ? "bottom" : "left";
			if (sides.has(side)) return null;
			sides.add(side);
		}
		if (thickness !== 1 && thickness !== 2 && thickness !== 3) return null;
		return {
			thickness,
			sides: [
				"top",
				"right",
				"bottom",
				"left"
			].filter((s) => sides.has(s))
		};
	}
	var SHOWS_PAST_PX = .5;
	function shadowHiddenByStroke(stroke, shadow, emPx) {
		if (stroke.length === 0 || !(emPx > 0)) return false;
		const len = (l) => !l ? 0 : l.unit === "em" ? l.value * emPx : l.value * PX_PER[l.unit];
		const reach = {
			right: 0,
			left: 0,
			down: 0,
			up: 0
		};
		for (const e of stroke) {
			const x = len(e.x);
			const y = len(e.y);
			reach.right = Math.max(reach.right, x);
			reach.left = Math.max(reach.left, -x);
			reach.down = Math.max(reach.down, y);
			reach.up = Math.max(reach.up, -y);
		}
		const x = len(shadow.x);
		const y = len(shadow.y);
		const spill = Math.abs(len(shadow.blur)) / 2;
		const sides = [];
		if (x === 0 && y === 0) sides.push(["right", spill], ["left", spill], ["down", spill], ["up", spill]);
		else {
			if (x !== 0) sides.push([x > 0 ? "right" : "left", Math.abs(x) + spill]);
			if (y !== 0) sides.push([y > 0 ? "down" : "up", Math.abs(y) + spill]);
		}
		return sides.every(([side, extent]) => extent <= reach[side] + SHOWS_PAST_PX);
	}
	var GRADIENT_KEYS = new Set([
		"position",
		"inset",
		"z-index",
		"border-radius",
		"background-image"
	]);
	var HEX$1 = /^#[0-9a-f]{6}$/;
	var SIDE = "(top|bottom|left|right)";
	var LINEAR = new RegExp(`^linear-gradient\\(\\s*to\\s+${SIDE}(?:\\s+${SIDE})?\\s*,\\s*(#[0-9a-f]{6})\\s*,\\s*(#[0-9a-f]{6})\\s*\\)$`, "i");
	var RADIAL = /^radial-gradient\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)$/i;
	function isGradientPair(text, tags, i) {
		const open = tags[i];
		const close = tags[i + 1];
		if (!open || !close || open.kind !== "open" || open.name !== "div" || close.kind !== "close" || close.name !== "div" || hasNonSpace(text, open.end, close.start)) return false;
		const attrs = readTagAttributes(text, open);
		if (attrs.length !== 1 || attrs[0].name !== "style") return false;
		const style = parseStyleAttr(attrs[0].value);
		const value = (key) => style.get(key)?.trim().toLowerCase();
		return [...style.keys()].every((k) => GRADIENT_KEYS.has(k)) && value("position") === "absolute" && value("z-index") === "-1" && style.has("background-image");
	}
	function find(text, tags) {
		const box = locate(text, tags);
		const close = box ? matchingClose(tags, box.index) : -1;
		if (!box || close === -1) return null;
		const next = close + 1;
		if (next < tags.length && !hasNonSpace(text, box.end, tags[next].start) && isGradientPair(text, tags, next)) {
			const attrs = readTagAttributes(text, tags[next]);
			return {
				at: box.end,
				gradient: {
					start: tags[next].start,
					end: tags[next + 1].end,
					style: parseStyleAttr(attrs[0].value)
				}
			};
		}
		return {
			at: box.end,
			gradient: null
		};
	}
	var STEP_OF = {
		left: {
			axis: "h",
			step: -1
		},
		right: {
			axis: "h",
			step: 1
		},
		top: {
			axis: "v",
			step: -1
		},
		bottom: {
			axis: "v",
			step: 1
		}
	};
	function gradientOf(style) {
		const inset = style.get("inset")?.trim().toLowerCase();
		if (inset !== void 0 && !/^(?:0|-1px)$/.test(inset)) return;
		const image = (style.get("background-image") ?? "").trim();
		const radial = RADIAL.exec(image);
		if (radial) return {
			from: radial[1].toLowerCase(),
			to: radial[2].toLowerCase(),
			toward: {
				h: 0,
				v: 0
			}
		};
		const linear = LINEAR.exec(image);
		if (!linear) return;
		const toward = {
			h: 0,
			v: 0
		};
		const words = [linear[1], linear[2]].filter((w) => w !== void 0);
		const axes = new Set();
		for (const word of words) {
			const { axis, step } = STEP_OF[word.toLowerCase()];
			if (axes.has(axis)) return;
			axes.add(axis);
			toward[axis] = step;
		}
		return {
			from: linear[3].toLowerCase(),
			to: linear[4].toLowerCase(),
			toward
		};
	}
	function readGradient(text) {
		const gradient = find(text, scanTags(text))?.gradient;
		return gradient ? gradientOf(gradient.style) : null;
	}
	function gradientBlock(text) {
		const found = find(text, scanTags(text));
		if (!found) return "no-box";
		if (found.gradient && gradientOf(found.gradient.style) === void 0) return "custom";
		const { values } = readBoxSettings(text);
		const radius = values["border-radius"];
		if (radius && !SAFE_RADIUS.test(radius)) return "custom";
		return !found.gradient && isPageBackground(values["background-color"]) ? "page" : null;
	}
	function sameGradient(a, b) {
		if (!a || !b) return a === b;
		return a.from === b.from && a.to === b.to && a.toward.h === b.toward.h && a.toward.v === b.toward.v;
	}
	function gradientImage(gradient) {
		const { h, v } = gradient.toward;
		if (h === 0 && v === 0) return `radial-gradient(${gradient.from}, ${gradient.to})`;
		return `linear-gradient(to ${[...v ? [v < 0 ? "top" : "bottom"] : [], ...h ? [h < 0 ? "left" : "right"] : []].join(" ")}, ${gradient.from}, ${gradient.to})`;
	}
	function checked(gradient) {
		const steps = [
			-1,
			0,
			1
		];
		if (!HEX$1.test(gradient.from) || !HEX$1.test(gradient.to) || !steps.includes(gradient.toward.h) || !steps.includes(gradient.toward.v)) throw new RangeError(`Invalid gradient: ${JSON.stringify(gradient)}`);
	}
	function patchGradient(text, gradient) {
		if (gradient) checked(gradient);
		const found = find(text, scanTags(text));
		if (!found) return text;
		const current = found.gradient;
		if (!gradient) return current ? text.slice(0, current.start) + text.slice(current.end) : text;
		if (gradientBlock(text)) return text;
		const radius = readBoxSettings(text).values["border-radius"]?.trim();
		const element = `<div style="${[
			"position: absolute",
			"inset: -1px",
			"z-index: -1",
			...radius ? [`border-radius: ${radius}`] : [],
			`background-image: ${gradientImage(gradient)}`
		].join("; ")}"></div>`;
		return current ? text.slice(0, current.start) + element + text.slice(current.end) : text.slice(0, found.at) + element + text.slice(found.at);
	}
	function mirrorToward(toward, axis) {
		const flip = (s) => s === 0 ? 0 : s === 1 ? -1 : 1;
		return {
			h: axis === "v" ? toward.h : flip(toward.h),
			v: axis === "h" ? toward.v : flip(toward.v)
		};
	}
	function fontSizePercent(value) {
		const v = value.replace(/!\s*important\s*$/i, "").trim().toLowerCase();
		const m = FONT_LENGTH.exec(v);
		let percent;
		if (m) {
			const n = Number(m[1]);
			percent = m[2] === "px" ? n / BASE_FONT_PX * 100 : m[2] === "pt" ? n * 4 / 3 / BASE_FONT_PX * 100 : m[2] === "em" ? n * 100 : n;
		} else if (FONT_KEYWORD_PX.has(v)) percent = FONT_KEYWORD_PX.get(v) / BASE_FONT_PX * 100;
		else return null;
		return Math.round(percent * 10) / 10;
	}
	function isEmptyBoxAttrs(text, tags, open) {
		const tag = tags[open];
		const close = tags[open + 1];
		return close !== void 0 && close.kind === "close" && close.name === tag.name && !hasNonSpace(text, tag.end, close.start) && isBoxAttrsTag(text, tag) !== null;
	}
	function isBoxPart(text, tags, i) {
		return isEmptyBoxAttrs(text, tags, i) || isFeatherPair(text, tags, i) || isGradientPair(text, tags, i);
	}
	function contentRange(text, tags) {
		let start = 0;
		let end = contentEnd(text, tags);
		let first = 0;
		let last = tags.length - 1;
		while (last >= 0 && tags[last].end > end) last--;
		for (;;) {
			while (start < end && isHtmlSpace(text[start])) start++;
			if (first < last && tags[first].start === start && isBoxPart(text, tags, first)) {
				start = tags[first + 1].end;
				first += 2;
				continue;
			}
			break;
		}
		for (;;) {
			while (end > start && isHtmlSpace(text[end - 1])) end--;
			if (last < first || tags[last].end !== end) break;
			if (tags[last].kind === "open" && isBoxAttrsTag(text, tags[last])) {
				end = tags[last].start;
				last--;
				continue;
			}
			if (last > first && isBoxPart(text, tags, last - 1)) {
				end = tags[last - 1].start;
				last -= 2;
				continue;
			}
			break;
		}
		return {
			start,
			end
		};
	}
	function pastCloseTags(text, tags, at, i, to) {
		while (i < tags.length && tags[i].kind === "close" && tags[i].start < to && !hasNonSpace(text, at, tags[i].start)) {
			at = tags[i].end;
			i++;
		}
		return {
			at,
			i
		};
	}
	function endsWithCloseTags(text, tags, close, to) {
		const { at, i } = pastCloseTags(text, tags, tags[close].end, close + 1, to);
		return !(i < tags.length && tags[i].start < to) && !hasNonSpace(text, at, to);
	}
	function findWrapper(text, tags, element, range) {
		const first = tags.findIndex((t) => t.start >= range.start);
		if (first === -1) return null;
		const { at, i } = pastCloseTags(text, tags, range.start, first, range.end);
		const tag = tags[i];
		if (!tag || tag.start >= range.end || tag.kind !== "open" || tag.name !== "div" || hasNonSpace(text, at, tag.start)) return null;
		const close = matchingClose(tags, i);
		if (close !== -1 && !endsWithCloseTags(text, tags, close, range.end)) return null;
		return {
			...holderOf(text, tag),
			close: close === -1 ? null : tags[close],
			isBoxAttrs: element !== null && element.start === tag.start
		};
	}
	var BASE_FONT_PX = 14;
	var FONT_KEYWORD_PX = new Map([
		["xx-small", 9],
		["x-small", 10],
		["small", 13],
		["medium", 16],
		["large", 18],
		["x-large", 24],
		["xx-large", 32],
		["xxx-large", 48]
	]);
	var FONT_ATTR_PX = [
		10,
		13,
		16,
		18,
		24,
		32,
		48
	];
	var TAG_FONT_FACTOR = new Map([
		["h1", 2],
		["h2", 1.5],
		["h3", 1.17],
		["h5", .83],
		["h6", .67],
		["small", 1 / 1.2],
		["big", 1.2]
	]);
	var FONT_LENGTH = /^(\d*\.?\d+)(px|pt|em|%)$/;
	var FONT_ATTR = /^\s*([+-]?)(\d+)/;
	var BLOCK_TAGS = new Set([
		"div",
		"p",
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6",
		"blockquote",
		"li",
		"td",
		"th"
	]);
	function pairTags(tags) {
		const closeOf = new Int32Array(tags.length).fill(-1);
		const paired = new Uint8Array(tags.length);
		const open = new Map();
		tags.forEach((tag, i) => {
			if (tag.kind === "open") {
				const stack = open.get(tag.name);
				if (stack) stack.push(i);
				else open.set(tag.name, [i]);
			} else if (tag.kind === "close") {
				const j = open.get(tag.name)?.pop();
				if (j !== void 0) {
					closeOf[j] = i;
					paired[i] = 1;
				}
			}
		});
		return {
			closeOf,
			paired
		};
	}
	function scanTagsForHolders(text, tags) {
		const { closeOf, paired } = pairTags(tags);
		const openOf = new Int32Array(tags.length).fill(-1);
		closeOf.forEach((c, k) => {
			if (c !== -1) openOf[c] = k;
		});
		const textBefore = new Int32Array(tags.length);
		let count = 0;
		let at = 0;
		tags.forEach((tag, k) => {
			for (let x = at; x < tag.start; x++) if (!isHtmlSpace(text[x])) count++;
			textBefore[k] = count;
			at = tag.end;
		});
		return {
			text,
			tags,
			closeOf,
			openOf,
			paired,
			textBefore
		};
	}
	function skippable(s, j) {
		const tag = s.tags[j];
		if (tag.kind === "void" || tag.kind === "close" && !s.paired[j]) return 1;
		const c = s.closeOf[j];
		if (tag.kind === "open" && c !== -1 && s.textBefore[c] === s.textBefore[j]) return c - j + 1;
		return 0;
	}
	function skipBlank(s, at, i, to, alsoSkip = () => false) {
		const { text, tags } = s;
		for (;;) {
			while (at < to && isHtmlSpace(text[at])) at++;
			const here = i < tags.length && tags[i].start === at && at < to;
			let n = here ? skippable(s, i) : 0;
			if (!n && here && alsoSkip(i)) n = 1;
			if (n && tags[i + n - 1].end <= to) {
				at = tags[i + n - 1].end;
				i += n;
				continue;
			}
			return {
				at,
				i
			};
		}
	}
	function holderOf(text, tag) {
		const attrs = readTagAttributes(text, tag);
		const styleAttr = attrs.find((a) => a.name === "style");
		return {
			tag,
			attrs,
			style: parseStyleAttr(styleAttr ? styleAttr.value : "")
		};
	}
	function holderChain(text, tags, from, to) {
		const s = scanTagsForHolders(text, tags);
		const chain = [];
		let i = tags.findIndex((t) => t.start >= from);
		while (i !== -1 && i < tags.length) {
			const before = skipBlank(s, from, i, to);
			i = before.i;
			const tag = tags[i];
			if (!tag || tag.start !== before.at || before.at >= to || tag.kind !== "open") break;
			const c = s.closeOf[i];
			const closed = c !== -1 && tags[c].end <= to;
			const open = i;
			if (skipBlank(s, closed ? tags[c].end : to, closed ? c + 1 : tags.length, to, (j) => closed && tags[j].kind === "close" && s.openOf[j] > open && s.openOf[j] < c).at < to) break;
			chain.push(holderOf(text, tag));
			from = tag.end;
			to = closed ? tags[c].start : to;
			i++;
		}
		return chain;
	}
	function chainFontPercent(chain) {
		const percent = chainFontScale(chain);
		return percent === null ? null : Math.round(percent * 10) / 10;
	}
	function chainFontScale(chain) {
		let percent = 100;
		for (const { tag, attrs, style } of chain) {
			const declared = style.get("font-size");
			let px = null;
			let factor = null;
			if (declared !== void 0) {
				const v = declared.replace(/!\s*important\s*$/i, "").trim().toLowerCase();
				const m = FONT_LENGTH.exec(v);
				if (m) {
					const n = Number(m[1]);
					if (m[2] === "px") px = n;
					else if (m[2] === "pt") px = n * 4 / 3;
					else factor = m[2] === "em" ? n : n / 100;
				} else if (FONT_KEYWORD_PX.has(v)) px = FONT_KEYWORD_PX.get(v);
				else if (v === "smaller" || v === "larger") factor = v === "smaller" ? 1 / 1.2 : 1.2;
				else return null;
			} else if (tag.name === "font") {
				const size = attrs.find((a) => a.name === "size");
				const m = size && FONT_ATTR.exec(size.value);
				if (m) {
					const n = m[1] ? 3 + (m[1] === "-" ? -1 : 1) * Number(m[2]) : Number(m[2]);
					px = FONT_ATTR_PX[Math.min(7, Math.max(1, n)) - 1];
				}
			} else if (TAG_FONT_FACTOR.has(tag.name)) factor = TAG_FONT_FACTOR.get(tag.name);
			if (px !== null) percent = px / BASE_FONT_PX * 100;
			else if (factor !== null) percent *= factor;
		}
		return percent;
	}
	function chainTextAlign(chain) {
		for (let k = chain.length - 1; k >= 0; k--) {
			const { tag, attrs, style } = chain[k];
			if (!BLOCK_TAGS.has(tag.name)) continue;
			const declared = style.get("text-align");
			if (declared) return declared.trim().toLowerCase();
			const align = attrs.find((a) => a.name === "align");
			if (align && (tag.name === "div" || tag.name === "p") && align.value) return align.value.trim().toLowerCase();
		}
		return null;
	}
	var SPACE_LENGTH = /^([+-]?(?:\d+\.?\d*|\.\d+))(em|px)$/;
	function innermostDeclared(chain, prop) {
		for (let k = chain.length - 1; k >= 0; k--) {
			const declared = chain[k].style.get(prop);
			if (declared !== void 0) {
				const percent = chainFontScale(chain.slice(0, k + 1));
				return {
					value: declared.replace(/!\s*important\s*$/i, "").trim().toLowerCase(),
					scale: percent === null ? null : percent / 100
				};
			}
		}
		return null;
	}
	function lengthOfShown(chain, value, scale) {
		const m = SPACE_LENGTH.exec(value);
		const shown = chainFontScale(chain);
		if (!m || !shown || m[2] === "em" && scale === null) return;
		const base = m[2] === "em" ? Number(m[1]) * scale : Number(m[1]) / BASE_FONT_PX;
		return Math.round(base / (shown / 100) * 1e4) / 1e4;
	}
	function chainLetterSpacing(chain) {
		const declared = innermostDeclared(chain, "letter-spacing");
		if (!declared || /^(?:normal|[+-]?0+(?:\.0*)?)$/.test(declared.value)) return 0;
		return lengthOfShown(chain, declared.value, declared.scale);
	}
	var NORMAL_LINE_HEIGHT = 125 / 100;
	var LINE_HEIGHT_RESET = new Set("h1 h2 h3 h4 h5 h6 a span div blockquote p ul li ol em strong small big b i font u s code center".split(" "));
	function lineHeightFactor(value, scale) {
		const m = /^\+?(\d+\.?\d*|\.\d+)(%|em|px)?$/.exec(value.replace(/!\s*important\s*$/i, "").trim().toLowerCase());
		if (!m || m[2] === "px" && !scale) return;
		const n = Number(m[1]);
		const factor = m[2] === "%" ? n / 100 : m[2] === "px" ? n / BASE_FONT_PX / scale : n;
		return factor > 0 ? Math.round(factor * 1e4) / 1e4 : void 0;
	}
	function chainLineHeight(chain) {
		if (!chain.some((holder) => holder.style.has("line-height"))) return null;
		let tallest = 0;
		for (let k = chain.length - 1; k >= 0; k--) {
			const { tag, style } = chain[k];
			const declared = style.get("line-height");
			if (declared !== void 0) {
				const percent = chainFontScale(chain.slice(0, k + 1));
				const factor = lineHeightFactor(declared, percent === null ? null : percent / 100);
				if (factor === void 0) return;
				tallest = Math.max(tallest, factor);
			} else if (LINE_HEIGHT_RESET.has(tag.name)) tallest = Math.max(tallest, NORMAL_LINE_HEIGHT);
			if (BLOCK_TAGS.has(tag.name)) return tallest;
		}
		return Math.max(tallest, NORMAL_LINE_HEIGHT);
	}
	function chainFontFamily(chain) {
		for (let k = chain.length - 1; k >= 0; k--) {
			const { tag, attrs, style } = chain[k];
			const declared = style.get("font-family")?.trim();
			if (declared) return declared;
			const face = attrs.find((a) => a.name === "face");
			if (tag.name === "font" && face?.value.trim()) return face.value.trim();
		}
		return null;
	}
	function holderScale(wrapper, inner) {
		const chain = [];
		if (wrapper) chain.push(wrapper);
		if (inner && inner !== wrapper) chain.push(inner);
		const percent = chainFontScale(chain);
		return percent === null ? null : percent / 100;
	}
	function innerWrapper(text, tags, wrapper, range) {
		const inside = {
			start: wrapper.tag.end,
			end: wrapper.close ? wrapper.close.start : range.end
		};
		return {
			wrapper: findWrapper(text, tags, null, inside),
			range: inside
		};
	}
	var TRANSFORM_FUNCTION = /[a-z0-9]+\([^()]*\)/y;
	var SCALE_FACTOR = /^([+-]?(?:\d+\.?\d*|\.\d+))(%?)$/;
	var ANGLE = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|grad|rad|turn)?$/;
	var ANGLE_UNIT_DEGREES = {
		deg: 1,
		grad: .9,
		rad: 180 / Math.PI,
		turn: 360
	};
	var NO_STRETCH = {
		x: 1,
		y: 1
	};
	var round4 = (n) => Math.round(n * 1e4) / 1e4;
	var RADIANS = Math.PI / 180;
	function textTransform(flip, stretch = NO_STRETCH, slant = 0) {
		const x = round4(stretch.x) * (flip === "h" || flip === "both" ? -1 : 1);
		const y = round4(stretch.y) * (flip === "v" || flip === "both" ? -1 : 1);
		const angle = round4(slant);
		const parts = [];
		if (angle) parts.push(`skewY(${angle}deg)`);
		if (y === 1) {
			if (x !== 1) parts.push(`scaleX(${x})`);
		} else if (x === 1) parts.push(`scaleY(${y})`);
		else parts.push(x === y ? `scale(${x})` : `scale(${x}, ${y})`);
		return parts.join(" ") || null;
	}
	function readTextTransform(transform) {
		const value = (transform ?? "").toLowerCase().replace(/\s+/g, "");
		if (value === "" || value === "none") return {
			flip: null,
			stretch: NO_STRETCH,
			slant: 0
		};
		let x = 1;
		let y = 1;
		let drop = 0;
		for (let at = 0; at < value.length; at = TRANSFORM_FUNCTION.lastIndex) {
			TRANSFORM_FUNCTION.lastIndex = at;
			const m = TRANSFORM_FUNCTION.exec(value);
			const step = m && uprightStep(m[0]);
			if (!step) return;
			drop = drop * step.x + y * step.drop;
			x *= step.x;
			y *= step.y;
		}
		if (!(x && y && [
			x,
			y,
			drop
		].every(Number.isFinite))) return;
		return {
			flip: x < 0 ? y < 0 ? "both" : "h" : y < 0 ? "v" : null,
			stretch: {
				x: round4(Math.abs(x)),
				y: round4(Math.abs(y))
			},
			slant: round4(Math.atan(drop / x) / RADIANS) || 0
		};
	}
	function uprightStep(fn) {
		const open = fn.indexOf("(");
		const name = fn.slice(0, open);
		const args = fn.slice(open + 1, -1).split(",");
		if (name === "skewy") {
			const angle = args.length === 1 ? angleDegrees(args[0]) : null;
			return angle === null || Math.abs(angle) >= 90 ? null : {
				x: 1,
				y: 1,
				drop: Math.tan(angle * RADIANS)
			};
		}
		if (args.length > (name === "scale" ? 2 : 1)) return null;
		const factors = [];
		for (const arg of args) {
			const m = SCALE_FACTOR.exec(arg);
			if (!m) return null;
			factors.push(Number(m[1]) / (m[2] ? 100 : 1));
		}
		const [a, b = a] = factors;
		switch (name) {
			case "scale": return {
				x: a,
				y: b,
				drop: 0
			};
			case "scalex": return {
				x: a,
				y: 1,
				drop: 0
			};
			case "scaley": return {
				x: 1,
				y: a,
				drop: 0
			};
			default: return null;
		}
	}
	function angleDegrees(value) {
		const m = ANGLE.exec(value);
		const n = m ? Number(m[1]) : NaN;
		if (!m || !(m[2] || n === 0)) return null;
		return n * (ANGLE_UNIT_DEGREES[m[2]] ?? 1);
	}
	function innerChain(text) {
		const tags = scanTags(text);
		const range = contentRange(text, tags);
		const wrapper = findWrapper(text, tags, locate(text, tags), range);
		const chain = wrapper ? holderChain(text, tags, wrapper.tag.end, wrapper.close ? wrapper.close.start : range.end) : holderChain(text, tags, range.start, range.end);
		return {
			chain,
			percent: chainFontScale(chain)
		};
	}
	function writeWrapperStyle(text, updates, insideBoxAttrs) {
		const tags = scanTags(text);
		const element = locate(text, tags);
		let range = contentRange(text, tags);
		let wrapper = findWrapper(text, tags, element, range);
		if (insideBoxAttrs && wrapper?.isBoxAttrs) ({wrapper, range} = innerWrapper(text, tags, wrapper, range));
		return wrapper ? restyleWrapper(text, wrapper, updates) : wrapInNewDiv(text, tags, range, updates);
	}
	function wrapInNewDiv(text, tags, range, updates) {
		const style = new Map();
		for (const [prop, value] of updates) if (value) style.set(prop, value);
		if (style.size === 0) return text;
		const open = `<div style=${quoteAttr(serializeStyleAttr(style))}>`;
		if (!hasText(text, tags)) return open + "</div>" + text;
		const { inner, leftOpen } = withoutStrayDivCloses(text, tags, range);
		return text.slice(0, range.start) + open + inner + (leftOpen ? "" : "</div>") + text.slice(range.end);
	}
	function withoutStrayDivCloses(text, tags, range) {
		let inner = "";
		let at = range.start;
		let depth = 0;
		for (const tag of tags) {
			if (tag.start < range.start || tag.end > range.end || tag.name !== "div") continue;
			if (tag.kind === "open") depth++;
			else if (tag.kind === "close" && depth > 0) depth--;
			else if (tag.kind === "close") {
				inner += text.slice(at, tag.start);
				at = tag.end;
			}
		}
		inner += text.slice(at, range.end);
		return {
			inner,
			leftOpen: depth > 0
		};
	}
	function restyleWrapper(text, wrapper, updates) {
		const style = new StyleMap(wrapper.style);
		let changed = false;
		for (const [prop, value] of updates) {
			if ((style.get(prop) ?? null) === value) continue;
			changed = true;
			if (value) style.set(prop, value);
			else style.delete(prop);
		}
		if (!changed) return text;
		const { tag, close } = wrapper;
		if (style.size === 0 && !wrapper.isBoxAttrs && wrapper.attrs.every((a) => a.name === "style")) return close ? text.slice(0, tag.start) + text.slice(tag.end, close.start) + text.slice(close.end) : text.slice(0, tag.start) + text.slice(tag.end);
		return text.slice(0, tag.start) + rewriteOpenTag(text, tag, wrapper.attrs, { style: style.size ? serializeStyleAttr(style) : null }) + text.slice(tag.end);
	}
	function writeLetterSpacing(text, spacing) {
		if (!Number.isFinite(spacing)) throw new RangeError(`Invalid letter-spacing: ${spacing}`);
		const em = round4(spacing * ((innerChain(text).percent ?? 100) / 100));
		return writeWrapperStyle(text, [["letter-spacing", em ? `${em}em` : null]], false);
	}
	function spreadLineHeight(text, had, next) {
		const tags = scanTags(text);
		const range = contentRange(text, tags);
		const wrapper = findWrapper(text, tags, locate(text, tags), range);
		const start = wrapper ? wrapper.tag.end : range.start;
		const end = wrapper?.close ? wrapper.close.start : range.end;
		let out = "";
		let at = 0;
		for (const tag of tags) {
			if (tag.kind !== "open" || tag.start < start || tag.end > end || !LINE_HEIGHT_RESET.has(tag.name)) continue;
			const attrs = readTagAttributes(text, tag);
			if (isBoxAttrsTag(text, tag)) continue;
			const style = parseStyleAttr(attrs.find((a) => a.name === "style")?.value ?? "");
			const own = style.get("line-height");
			if (own === void 0) {
				if (next === null) continue;
			} else {
				const factor = lineHeightFactor(own, null);
				if (factor !== had && factor !== NORMAL_LINE_HEIGHT) continue;
				style.delete("line-height");
			}
			if (next !== null) style.set("line-height", String(round4(next)));
			out += text.slice(at, tag.start) + rewriteOpenTag(text, tag, attrs, { style: style.size ? serializeStyleAttr(style) : null });
			at = tag.end;
		}
		return out + text.slice(at);
	}
	var THEME_TEXT_COLOR = "var(--text-color)";
	var THEME_TEXT_COLOR_VALUE = /^[vV][aA][rR]\(\s*--text-color\s*\)$/;
	function isThemeTextColor(value) {
		return typeof value === "string" && THEME_TEXT_COLOR_VALUE.test(value.trim());
	}
	var PERCENT$1 = /^\d+(?:\.\d+)?%$/;
	var FONT_FAMILY = /^[A-Za-z0-9 ,'"-]+$/;
	var SOFTEN_FILTER = /^blur\(\s*(\d*\.?\d+)em\s*\)$/;
	var TEXT_ALIGN = new Set([
		"left",
		"right",
		"center",
		"justify",
		"start",
		"end"
	]);
	var WHITE_SPACE = new Set([
		"normal",
		"nowrap",
		"wrap",
		"pre",
		"pre-wrap",
		"pre-line",
		"break-spaces"
	]);
	function readWholeNoteStyle(text) {
		const tags = scanTags(text);
		const range = contentRange(text, tags);
		const wrapper = findWrapper(text, tags, locate(text, tags), range);
		const chain = holderChain(text, tags, range.start, range.end);
		const flipOn = wrapper?.isBoxAttrs ? innerWrapper(text, tags, wrapper, range).wrapper : wrapper;
		const scale = readTextTransform(flipOn?.style.get("transform"));
		return {
			fontSize: wrapper?.style.get("font-size") ?? null,
			fontPercent: chainFontPercent(chain),
			textAlign: chainTextAlign(chain),
			fontFamily: chainFontFamily(chain),
			whiteSpace: wrapper?.style.get("white-space")?.trim().toLowerCase() ?? null,
			flip: scale && scale.flip,
			stretch: scale?.stretch ?? NO_STRETCH,
			slant: scale?.slant ?? 0,
			innerTransform: chain.some(({ tag, style }) => tag.start !== wrapper?.tag.start && tag.start !== flipOn?.tag.start && (style.get("transform") ?? "none").trim().toLowerCase() !== "none"),
			letterSpacing: chainLetterSpacing(chain),
			lineHeight: chainLineHeight(chain),
			soften: readSoften(flipOn?.style.get("filter"), wrapper, flipOn),
			color: wrapper?.style.get("color")?.trim() ?? null
		};
	}
	function addThemeTextColor(text) {
		return readWholeNoteStyle(text).color ? text : setWrapperStyle(text, { color: THEME_TEXT_COLOR });
	}
	function removeThemeTextColor(text) {
		return isThemeTextColor(readWholeNoteStyle(text).color) ? setWrapperStyle(text, { color: null }) : text;
	}
	function blankNoteCaret(text) {
		const tags = scanTags(text);
		if (hasText(text, tags)) return null;
		const range = contentRange(text, tags);
		const wrapper = findWrapper(text, tags, locate(text, tags), range);
		return wrapper && !wrapper.isBoxAttrs && wrapper.tag.start === 0 ? wrapper.tag.end : 0;
	}
	function readSoften(filter, wrapper, flipOn) {
		const value = (filter ?? "").trim().toLowerCase();
		if (value === "" || value === "none") return null;
		const m = SOFTEN_FILTER.exec(value);
		const scale = m && holderScale(wrapper, flipOn);
		if (!m || !scale) return;
		const soften = Number(m[1]) * scale;
		return soften > 0 ? soften : null;
	}
	function softenTargetScale(text) {
		const tags = scanTags(text);
		const range = contentRange(text, tags);
		const wrapper = findWrapper(text, tags, locate(text, tags), range);
		return holderScale(wrapper, wrapper?.isBoxAttrs ? innerWrapper(text, tags, wrapper, range).wrapper : null);
	}
	function patchWholeNoteStyle(text, asked) {
		let patch = asked;
		if (asked.fontSize !== void 0) {
			const { soften, letterSpacing } = readWholeNoteStyle(text);
			if (soften && asked.soften === void 0) patch = {
				...patch,
				soften
			};
			if (letterSpacing && asked.letterSpacing === void 0) patch = {
				...patch,
				letterSpacing
			};
		}
		const stripped = stripInnerValues(text, patch);
		if (patch.lineHeight !== void 0) {
			const { lineHeight, ...rest } = patch;
			const had = readWholeNoteStyle(text).lineHeight ?? NORMAL_LINE_HEIGHT;
			const out = spreadLineHeight(setWrapperStyle(stripped, { lineHeight }), had, lineHeight ?? null);
			return Object.keys(rest).length ? patchWholeNoteStyle(out, rest) : out;
		}
		if (!patch.fontSize || !PERCENT$1.test(patch.fontSize)) return setWrapperStyle(stripped, patch);
		const factor = (innerChain(stripped).percent ?? 100) / 100;
		const wanted = parseFloat(patch.fontSize);
		const fontSize = factor === 1 ? patch.fontSize : `${Math.round(wanted / factor * 100) / 100}%`;
		return setWrapperStyle(stripped, {
			...patch,
			fontSize
		});
	}
	function stripInnerValues(text, patch) {
		const { chain } = innerChain(text);
		const props = [];
		if (patch.fontSize !== void 0) props.push(["font-size", "size"]);
		if (patch.textAlign !== void 0) props.push(["text-align", "align"]);
		if (patch.fontFamily !== void 0) props.push(["font-family", "face"]);
		if (patch.letterSpacing !== void 0) props.push(["letter-spacing", null]);
		if (patch.lineHeight !== void 0) props.push(["line-height", null]);
		let out = text;
		for (let k = chain.length - 1; k >= 0; k--) {
			const { tag, attrs, style } = chain[k];
			const changes = {};
			let styleChanged = false;
			for (const [prop, attr] of props) {
				if (style.delete(prop)) styleChanged = true;
				const legacy = attr === "align" ? tag.name === "div" || tag.name === "p" : tag.name === "font";
				if (attr && legacy && attrs.some((a) => a.name === attr)) changes[attr] = null;
			}
			if (styleChanged) changes.style = style.size ? serializeStyleAttr(style) : null;
			if (Object.keys(changes).length) out = out.slice(0, tag.start) + rewriteOpenTag(text, tag, attrs, changes) + out.slice(tag.end);
		}
		return out;
	}
	var WRAPPER_VALUES = [
		[
			"fontSize",
			"font-size",
			(v) => PERCENT$1.test(v)
		],
		[
			"textAlign",
			"text-align",
			(v) => TEXT_ALIGN.has(v)
		],
		[
			"fontFamily",
			"font-family",
			(v) => FONT_FAMILY.test(v)
		],
		[
			"whiteSpace",
			"white-space",
			(v) => WHITE_SPACE.has(v)
		],
		[
			"textShadow",
			"text-shadow",
			(v) => v === "none" || !!parseTextShadow(v)?.length
		],
		[
			"color",
			"color",
			(v) => v === THEME_TEXT_COLOR
		]
	];
	function setWrapperStyle(text, patch) {
		const updates = wrapperUpdates(patch);
		let out = updates.length ? writeWrapperStyle(text, updates, false) : text;
		if (patch.letterSpacing !== void 0) out = writeLetterSpacing(out, patch.letterSpacing ?? 0);
		const inside = insideUpdates(patch, out);
		return inside.length ? writeWrapperStyle(out, inside, true) : out;
	}
	function wrapperUpdates(patch) {
		const updates = [];
		for (const [key, prop, valid] of WRAPPER_VALUES) {
			const value = patch[key];
			if (value === void 0) continue;
			if (value !== null && !valid(value)) throw new RangeError(`Invalid ${prop}: ${value}`);
			updates.push([prop, value]);
		}
		if (patch.lineHeight !== void 0) {
			const factor = patch.lineHeight;
			if (factor !== null && !(Number.isFinite(factor) && factor > 0)) throw new RangeError(`Invalid line-height: ${factor}`);
			updates.push(["line-height", factor === null ? null : String(round4(factor))]);
		}
		return updates;
	}
	function insideUpdates(patch, text) {
		const inside = [];
		if (patch.flip !== void 0 || patch.stretchY !== void 0 || patch.slant !== void 0) {
			const now = readWholeNoteStyle(text);
			const y = patch.stretchY === void 0 ? now.stretch.y : patch.stretchY;
			if (y !== null && !(Number.isFinite(y) && y > 0)) throw new RangeError(`Invalid stretch: ${y}`);
			const slant = (patch.slant === void 0 ? now.slant : patch.slant) ?? 0;
			if (!(Math.abs(slant) < 90)) throw new RangeError(`Invalid slant: ${slant}`);
			inside.push(["transform", textTransform(patch.flip === void 0 ? now.flip ?? null : patch.flip, {
				x: now.stretch.x,
				y: y ?? 1
			}, slant)]);
		}
		if (patch.soften !== void 0) {
			const soften = patch.soften ?? 0;
			if (!Number.isFinite(soften) || soften < 0) throw new RangeError(`Invalid soften: ${patch.soften}`);
			if (soften === 0) inside.push(["filter", null]);
			else {
				const scale = softenTargetScale(text);
				if (scale) {
					const em = Math.round(soften / scale * 1e4) / 1e4;
					inside.push(["filter", `blur(${em}em)`]);
				}
			}
		}
		return inside;
	}
	var HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
	var JUSTIFY_CONTENT = new Set([
		"normal",
		"start",
		"end",
		"flex-start",
		"flex-end",
		"center",
		"left",
		"right",
		"space-between",
		"space-around",
		"space-evenly",
		"stretch"
	]);
	var ALIGN_ITEMS = new Set([
		"normal",
		"stretch",
		"center",
		"start",
		"end",
		"flex-start",
		"flex-end",
		"self-start",
		"self-end",
		"baseline"
	]);
	function boxPositionPatch(h, v) {
		const value = (p) => p === 1 ? null : p === 0 ? "flex-start" : "flex-end";
		return {
			justifyContent: value(h),
			alignItems: value(v)
		};
	}
	var MIRRORED_CORNER = {
		h: [
			1,
			0,
			3,
			2
		],
		v: [
			3,
			2,
			1,
			0
		],
		both: [
			2,
			3,
			0,
			1
		]
	};
	function mirrorBoxPatch(text, axis) {
		const { values } = readBoxSettings(text);
		const patch = {};
		if (axis !== "both") {
			const { declared, degrees } = readRotation(text);
			if (degrees === null) return null;
			if (declared && degrees !== 0) patch.rotate = -degrees;
		}
		const radius = values["border-radius"];
		if (radius !== void 0) {
			const radii = parseBorderRadius(radius);
			if (!radii) return null;
			const to = MIRRORED_CORNER[axis];
			const flip = (c) => to.map((i) => c[i]);
			const flipped = formatBorderRadius({
				horizontal: flip(radii.horizontal),
				vertical: flip(radii.vertical)
			});
			if (flipped !== formatBorderRadius(radii)) patch.borderRadius = flipped;
		}
		const swap = (p) => p === 0 ? "flex-end" : p === 2 ? "flex-start" : void 0;
		const { h, v } = readBoxPosition(text);
		if (axis !== "v" && swap(h)) patch.justifyContent = swap(h);
		if (axis !== "h" && swap(v)) patch.alignItems = swap(v);
		const gradient = readGradient(text);
		if (gradient === void 0) return null;
		if (gradient) {
			const toward = mirrorToward(gradient.toward, axis);
			if (toward.h !== gradient.toward.h || toward.v !== gradient.toward.v) patch.gradient = {
				...gradient,
				toward
			};
		}
		return patch;
	}
	function withRotate(current, rotate) {
		const { value, important } = splitImportant(current ?? "");
		if (!value || !TRANSFORM_LIST.test(value)) return rotate;
		let out = value;
		if (ROTATE.test(value)) out = value.replace(ROTATE, rotate).replace(/\s+/g, " ").trim();
		else if (rotate) out = `${value} ${rotate}`;
		return out && important ? `${out} !important` : out;
	}
	function formatDegrees(degrees) {
		const rounded = Math.round(degrees * 100) / 100;
		return rounded === 0 ? "" : `rotate(${rounded}deg)`;
	}
	function checkedUpdates(patch) {
		const updates = new Map();
		const set = (prop, value, valid, format = (v) => v) => {
			if (value === void 0) return;
			if (value !== null && !valid(value)) throw new RangeError(`Invalid ${prop}: ${value}`);
			const written = value === null ? "" : format(value);
			updates.set(prop, () => written);
		};
		set("background-color", patch.backgroundColor, (v) => HEX_COLOR.test(v) || v === "var(--body-background-color)", (v) => v.toLowerCase());
		set("border-radius", patch.borderRadius, (v) => parseBorderRadius(v) !== null, (v) => formatBorderRadius(parseBorderRadius(v)));
		set("justify-content", patch.justifyContent, (v) => JUSTIFY_CONTENT.has(v));
		set("align-items", patch.alignItems, (v) => ALIGN_ITEMS.has(v));
		if (patch.rotate !== void 0) {
			if (patch.rotate !== null && !Number.isFinite(patch.rotate)) throw new RangeError(`Invalid rotate: ${patch.rotate}`);
			const rotate = patch.rotate === null ? "" : formatDegrees(patch.rotate);
			updates.set("transform", (current) => rotate && current && formatDegrees(rotationOf$1(current).degrees ?? NaN) === rotate ? current : withRotate(current, rotate));
		}
		const level = patch.level;
		if (level !== void 0 && (!Number.isInteger(level) || level < 0 || level > 5)) throw new RangeError(`Invalid level: ${level}`);
		return updates;
	}
	function sameBoxValue(prop, style, value) {
		const current = style.get(prop);
		const partner = FOLDED_WITH[prop];
		if (!current || partner && style.has(partner)) return false;
		if (prop === "background-color") {
			if (isPageBackground(value)) return isPageBackground(current);
			return !isTranslucentColor(current) && cssColorToHex(current) === value;
		}
		if (prop === "border-radius") {
			const radii = parseBorderRadius(mergedBorderRadius(style) ?? "");
			return radii !== null && formatBorderRadius(radii) === value;
		}
		if (prop === "justify-content" || prop === "align-items") {
			const place = placeOf(value);
			return place !== null && placeOf(current) === place;
		}
		return false;
	}
	function patchBoxAttrs(text, patch) {
		const out = patchBoxLayers(text, patch.backgroundColor === "var(--body-background-color)" ? {
			...patch,
			gradient: null
		} : patch);
		if (out === text) return text;
		const wasPage = isPageBackground(readBoxSettings(text).values["background-color"]);
		const isPage = isPageBackground(readBoxSettings(out).values["background-color"]);
		if (isPage && !wasPage) return addThemeTextColor(patchFeather(out, null));
		return wasPage && !isPage ? removeThemeTextColor(out) : out;
	}
	function patchBoxLayers(text, patch) {
		const gradient = readGradient(text);
		const width = readFeather(text);
		if (gradient === void 0 || !gradient && !width && patch.gradient === void 0) return patchBoxElement(text, patch);
		let want;
		if (patch.gradient !== void 0) want = patch.gradient;
		else if (gradient && patch.backgroundColor === null) want = null;
		else if (gradient && patch.backgroundColor) want = {
			...gradient,
			from: patch.backgroundColor.toLowerCase()
		};
		else want = gradient;
		const boxPatch = { ...patch };
		delete boxPatch.gradient;
		if (want) boxPatch.backgroundColor = want.from;
		const bare = patchFeather(patchGradient(text, null), null);
		const next = patchBoxElement(bare, boxPatch);
		if (next === bare && sameGradient(want, gradient)) return text;
		if (want) return patchGradient(next, want);
		return width && !gradient ? patchFeather(next, width) : next;
	}
	function patchBoxElement(text, patch) {
		const updates = checkedUpdates(patch);
		const tags = scanTags(text);
		const found = locate(text, tags);
		if (!found) return insertBoxElement(text, tags, updates, patch.level ?? 0);
		const style = new StyleMap(found.style);
		const styleChanged = applyStyleUpdates(style, updates);
		const classes = levelClasses(found.classes, patch.level);
		const classesChanged = classes !== found.classes;
		if (!styleChanged && !classesChanged) return text;
		if (style.size === 0 && levelOf(classes) === 0 && hasText(text, tags) && !hasLaterBoxAttrs(text, tags, found.index)) return removeBoxSettings(text, found, classes);
		const tag = rewriteOpenTag(text, found.tag, found.attrs, {
			class: classesChanged ? classes.join(" ") : void 0,
			style: styleChanged ? serializeStyleAttr(style) : void 0
		});
		return text.slice(0, found.start) + tag + text.slice(found.openEnd);
	}
	function insertBoxElement(text, tags, updates, level) {
		const style = new Map();
		for (const [prop, update] of updates) {
			const value = update(void 0);
			if (value) style.set(prop, value);
		}
		if (style.size === 0 && level === 0) return text;
		const classes = level ? `${BOX_ATTRS_CLASS} level-${level}` : BOX_ATTRS_CLASS;
		const at = contentEnd(text, tags);
		return text.slice(0, at) + `<div class=${quoteAttr(classes)} style=${quoteAttr(serializeStyleAttr(style))}></div>` + text.slice(at);
	}
	function applyStyleUpdates(style, updates) {
		let changed = false;
		for (const [prop, update] of updates) {
			const current = style.get(prop);
			const value = update(current);
			if (value && sameBoxValue(prop, style, value)) continue;
			const hiding = prop === "border-radius" ? CORNER_LONGHANDS.filter((c) => style.has(c)) : value && FOLDED_WITH[prop] && style.has(FOLDED_WITH[prop]) ? [FOLDED_WITH[prop]] : [];
			for (const name of hiding) {
				style.delete(name);
				changed = true;
			}
			if (value === (current ?? "")) continue;
			changed = true;
			if (value) style.set(prop, value);
			else style.delete(prop);
		}
		return changed;
	}
	function levelClasses(classes, level) {
		if (level === void 0) return classes;
		const kept = classes.filter((c) => !LEVEL_CLASS.test(c));
		if (level) kept.push(`level-${level}`);
		return kept.join(" ") !== classes.join(" ") ? kept : classes;
	}
	function removeBoxSettings(text, found, classes) {
		if (!found.hasContent) {
			const unclosed = found.closeStart === found.end;
			return text.slice(0, found.start) + text.slice(unclosed ? found.openEnd : found.end);
		}
		const rest = classes.filter((c) => c !== BOX_ATTRS_CLASS);
		const tag = rewriteOpenTag(text, found.tag, found.attrs, {
			class: rest.length ? rest.join(" ") : null,
			style: null
		});
		return text.slice(0, found.start) + tag + text.slice(found.openEnd);
	}
	function shadowHolders(text, tags, range) {
		const holders = [];
		for (const tag of tags) {
			if (tag.kind !== "open" || tag.start < range.start || tag.start >= range.end || !/text-shadow/i.test(text.slice(tag.start, tag.end))) continue;
			const attrs = readTagAttributes(text, tag);
			const styleAttr = attrs.find((a) => a.name === "style");
			const style = parseStyleAttr(styleAttr ? styleAttr.value : "");
			const value = style.get("text-shadow");
			if (value !== void 0) holders.push({
				tag,
				attrs,
				style,
				value,
				split: splitTextShadow(value)
			});
		}
		return holders;
	}
	function readTextShadow(text) {
		const tags = scanTags(text);
		let shadow = null;
		let custom = false;
		for (const h of shadowHolders(text, tags, contentRange(text, tags))) if (!h.split) custom = true;
		else if (!shadow && h.split.shadow) shadow = h.split.shadow;
		return {
			shadow,
			custom
		};
	}
	function textShadowFitsNote(text, shadow) {
		const tags = scanTags(text);
		return shadowHolders(text, tags, contentRange(text, tags)).every((h) => !h.split || textShadowFits(h.split.stroke, shadow));
	}
	function textShadowHidden(text, emPx) {
		const tags = scanTags(text);
		return shadowHolders(text, tags, contentRange(text, tags)).some((h) => h.split !== null && h.split.shadow !== null && shadowHiddenByStroke(h.split.stroke, h.split.shadow, emPx));
	}
	function patchTextShadow(text, shadow) {
		const tags = scanTags(text);
		const range = contentRange(text, tags);
		const wrapper = findWrapper(text, tags, locate(text, tags), range);
		const holders = shadowHolders(text, tags, range);
		if (holders.some((h) => !h.split || shadow && h.split.stroke.length > 0 && !textShadowFits(h.split.stroke, shadow))) return text;
		const valueFor = (h) => !shadow && h.value.trim().toLowerCase() === "none" ? "none" : joinTextShadow(h.split.stroke, shadow);
		let out = text;
		let wrapperValue = shadow ? joinTextShadow([], shadow) : void 0;
		for (let k = holders.length - 1; k >= 0; k--) {
			const h = holders[k];
			const next = valueFor(h);
			if (wrapper && h.tag.start === wrapper.tag.start) {
				wrapperValue = next || null;
				continue;
			}
			if (next === h.value) continue;
			const style = new StyleMap(h.style);
			if (next) style.set("text-shadow", next);
			else style.delete("text-shadow");
			out = out.slice(0, h.tag.start) + rewriteOpenTag(text, h.tag, h.attrs, { style: style.size ? serializeStyleAttr(style) : null }) + out.slice(h.tag.end);
		}
		return wrapperValue === void 0 ? out : setWrapperStyle(out, { textShadow: wrapperValue });
	}
	function textShadowAt(text, start, end) {
		const tags = scanTags(text);
		const { closeOf } = pairTags(tags);
		let found = null;
		tags.forEach((tag, i) => {
			if (tag.kind !== "open" || tag.end > start) return;
			const close = closeOf[i];
			if (close !== -1 && tags[close].start < end || !/text-shadow/i.test(text.slice(tag.start, tag.end))) return;
			const styleAttr = readTagAttributes(text, tag).find((a) => a.name === "style");
			const value = parseStyleAttr(styleAttr ? styleAttr.value : "").get("text-shadow");
			if (value !== void 0) found = value;
		});
		return found;
	}
	var MAX_RADIUS = 1e3;
	var HEX = /^#[0-9a-f]{6}$/;
	var ALIGNS$1 = new Set([
		"left",
		"center",
		"right"
	]);
	function readBoxLook(text) {
		const look = {};
		const { values } = readBoxSettings(text);
		const color = values["background-color"];
		const gradient = readGradient(text);
		if (gradient) {
			look.backgroundColor = gradient.from;
			look.gradient = {
				to: gradient.to,
				toward: { ...gradient.toward }
			};
		} else if (color === void 0) {
			look.backgroundColor = null;
			look.gradient = null;
		} else if (isPageBackground(color) && gradient === null) {
			look.backgroundColor = PAGE_BACKGROUND;
			look.gradient = null;
		} else {
			const hex = cssColorToHex(color);
			if (hex) {
				look.backgroundColor = hex;
				if (gradient === null) look.gradient = null;
			}
		}
		const radius = values["border-radius"];
		if (radius === void 0) look.borderRadius = null;
		else {
			const shortest = checkedRadius(radius);
			if (shortest !== null) look.borderRadius = shortest;
		}
		const { h, v } = readBoxPosition(text);
		if (h !== null && v !== null) look.position = {
			h,
			v
		};
		if (hasNoteText(text)) {
			const whole = readWholeNoteStyle(text);
			const align = alignOf(whole.textAlign);
			if (align) look.textAlign = align;
			if (whole.fontPercent !== null) {
				const size = Math.round(whole.fontPercent * 10) / 10;
				if (size >= 10 && size <= 999) look.fontSize = size;
			}
		}
		return look;
	}
	function alignOf(value) {
		switch (value) {
			case null:
			case "center": return "center";
			case "left":
			case "start": return "left";
			case "right":
			case "end": return "right";
			default: return null;
		}
	}
	function boxPartOf(look) {
		const part = {};
		if (look.backgroundColor !== void 0) part.backgroundColor = look.backgroundColor;
		if (look.gradient !== void 0) part.gradient = look.gradient;
		if (look.borderRadius !== void 0) part.borderRadius = look.borderRadius;
		if (look.position) part.position = look.position;
		return part;
	}
	function othersPartOf(look) {
		const part = boxPartOf(look);
		if (part.backgroundColor === "var(--body-background-color)") {
			delete part.backgroundColor;
			delete part.gradient;
		}
		return part;
	}
	function clearBoxLook(text) {
		return patchBoxAttrs(text, {
			backgroundColor: null,
			borderRadius: null,
			justifyContent: null,
			alignItems: null
		});
	}
	function applyBoxLook(text, look) {
		return applyWholeNoteLook(patchBoxAttrs(text, boxPatchFor(look, readBoxLook(text))), look);
	}
	function boxPatchFor(look, now) {
		const patch = {};
		if (look.backgroundColor !== void 0 && look.backgroundColor !== now.backgroundColor) patch.backgroundColor = look.backgroundColor;
		if (look.gradient !== void 0 && now.gradient !== void 0) {
			const from = look.backgroundColor ?? now.backgroundColor;
			const want = look.gradient && from && from !== "var(--body-background-color)" ? {
				from,
				to: look.gradient.to,
				toward: { ...look.gradient.toward }
			} : null;
			if (!sameLookGradient(want, now, from)) patch.gradient = want;
		}
		if (look.borderRadius !== void 0 && look.borderRadius !== now.borderRadius) patch.borderRadius = look.borderRadius;
		if (look.position) {
			const want = boxPositionPatch(look.position.h, look.position.v);
			if (now.position?.h !== look.position.h) patch.justifyContent = want.justifyContent;
			if (now.position?.v !== look.position.v) patch.alignItems = want.alignItems;
		}
		return patch;
	}
	function applyWholeNoteLook(text, look) {
		if (look.textAlign === void 0 && look.fontSize === void 0 || !hasNoteText(text)) return text;
		const whole = readWholeNoteStyle(text);
		const wantAlign = look.textAlign !== void 0 && alignOf(whole.textAlign) !== look.textAlign;
		const wantSize = look.fontSize !== void 0 && whole.fontPercent !== look.fontSize;
		if (!wantAlign && !wantSize) return text;
		return patchWholeNoteStyle(text, {
			...wantAlign ? { textAlign: look.textAlign === "center" ? null : look.textAlign } : {},
			...wantSize ? { fontSize: look.fontSize === 100 ? null : `${look.fontSize}%` } : {}
		});
	}
	function sameLookGradient(want, now, from) {
		const have = now.gradient;
		if (!want || !have) return !want && !have;
		return from === now.backgroundColor && want.to === have.to && want.toward.h === have.toward.h && want.toward.v === have.toward.v;
	}
	function coverText(backgroundColor, borderRadius) {
		return patchBoxAttrs("", {
			backgroundColor,
			borderRadius
		});
	}
	function hasNoteText(text) {
		const found = findBoxAttrs(text);
		if (found?.hasContent) return true;
		return hasTextOutsideTags(found ? text.slice(0, found.start) + text.slice(found.end) : text);
	}
	function checkedRadius(value) {
		const radii = parseBorderRadius(value);
		if (!radii) return null;
		if ([...radii.horizontal, ...radii.vertical].some((l) => !Number.isFinite(l.value) || l.value < 0 || l.value > (l.unit === "%" ? 100 : MAX_RADIUS))) return null;
		return formatBorderRadius(radii);
	}
	function isPlace(value) {
		return value === 0 || value === 1 || value === 2;
	}
	function sameBoxLook(a, b) {
		const key = (look) => JSON.stringify([
			"backgroundColor" in look ? [look.backgroundColor] : 0,
			"gradient" in look ? [look.gradient] : 0,
			"borderRadius" in look ? [look.borderRadius] : 0,
			look.position ? [look.position.h, look.position.v] : 0,
			look.textAlign ?? 0,
			look.fontSize ?? 0
		]);
		return key(a) === key(b);
	}
	var INVALID = Symbol("invalid");
	function parseBoxLook(raw) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
		const r = raw;
		const look = {};
		return readKey(r, look, "backgroundColor", parseLookColor) && readKey(r, look, "gradient", parseLookGradient) && readKey(r, look, "borderRadius", parseLookRadius) && readKey(r, look, "position", parseLookPosition) && readKey(r, look, "textAlign", parseLookAlign) && readKey(r, look, "fontSize", parseLookSize) ? look : null;
	}
	function readKey(r, look, key, parse) {
		if (!(key in r)) return true;
		const value = parse(r[key], look);
		if (value === INVALID) return false;
		look[key] = value;
		return true;
	}
	function parseLookColor(c) {
		return c === null || typeof c === "string" && (HEX.test(c) || c === "var(--body-background-color)") ? c : INVALID;
	}
	function parseLookGradient(raw, look) {
		if (raw === null) return null;
		if (!look.backgroundColor || look.backgroundColor === "var(--body-background-color)" || typeof raw !== "object" || Array.isArray(raw)) return INVALID;
		const { to, toward } = raw;
		const step = (s) => s === -1 || s === 0 || s === 1;
		if (typeof to !== "string" || !HEX.test(to) || typeof toward !== "object" || toward === null || !step(toward.h) || !step(toward.v)) return INVALID;
		return {
			to,
			toward: {
				h: toward.h,
				v: toward.v
			}
		};
	}
	function parseLookRadius(b) {
		if (b === null) return null;
		return (typeof b === "string" ? checkedRadius(b) : null) ?? INVALID;
	}
	function parseLookPosition(p) {
		if (typeof p !== "object" || p === null || !isPlace(p.h) || !isPlace(p.v)) return INVALID;
		return {
			h: p.h,
			v: p.v
		};
	}
	function parseLookAlign(a) {
		return typeof a === "string" && ALIGNS$1.has(a) ? a : INVALID;
	}
	function parseLookSize(s) {
		if (typeof s !== "number" || !Number.isFinite(s) || s < 10 || s > 999) return INVALID;
		return Math.round(s * 10) / 10;
	}
	function hasBoxPart(look) {
		const pos = look.position;
		return !!look.backgroundColor || !!look.borderRadius || !!pos && (pos.h !== 1 || pos.v !== 1);
	}
	var cache = null;
	function parseLooks(list) {
		if (!Array.isArray(list)) return [];
		const out = [];
		for (const item of list) {
			if (out.length >= 10) break;
			const look = item === null ? null : parseBoxLook(item);
			if (look && !out.some((other) => sameBoxLook(other, look))) out.push(look);
		}
		return out;
	}
	function load() {
		if (cache) return cache;
		const out = {
			recent: null,
			saved: []
		};
		const raw = safeGetItem(EMBED_PRESETS_KEY);
		if (raw !== null) {
			let parsed = null;
			try {
				parsed = JSON.parse(raw);
			} catch {
				parsed = null;
			}
			if (typeof parsed === "object" && parsed !== null) {
				const p = parsed;
				out.recent = parseBoxLook(p.recent);
				out.saved = parseLooks(p.saved ?? p.slots);
			}
		}
		cache = out;
		return out;
	}
	function save() {
		if (cache) safeSetItem(EMBED_PRESETS_KEY, JSON.stringify(cache));
	}
	function getRecentLook() {
		return load().recent;
	}
	function setRecentLook(look) {
		const stored = load();
		if (stored.recent && sameBoxLook(stored.recent, look)) return false;
		stored.recent = look;
		save();
		return true;
	}
	function getDefaultLook(i) {
		return { ...PRESET_DEFAULTS[i].look };
	}
	function getSavedLooks() {
		return load().saved;
	}
	function addSavedLook(look) {
		const { saved } = load();
		const at = saved.findIndex((other) => sameBoxLook(other, look));
		if (at !== -1) return {
			status: "exists",
			index: at
		};
		if (saved.length >= 10) return { status: "full" };
		saved.push(look);
		save();
		return {
			status: "added",
			index: saved.length - 1
		};
	}
	function removeSavedLook(i) {
		const { saved } = load();
		if (i >= 0 && i < saved.length) {
			saved.splice(i, 1);
			save();
		}
	}
	var coverRadius = null;
	function getCoverRadius() {
		return coverRadius;
	}
	function setCoverRadius(radius) {
		coverRadius = radius;
	}
	function overlaps(a, b) {
		const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
		const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
		if (w <= 0 || h <= 0) return false;
		const smaller = Math.min(a.w * a.h, b.w * b.h);
		return smaller > 0 && w * h / smaller >= .05;
	}
	function paintsOver(a, b) {
		return a.level > b.level || a.level === b.level && a.paint > b.paint;
	}
	function layerList(all, id) {
		const self = all.find((n) => n.id === id);
		if (!self) return [];
		const listed = all.filter((n) => n === self || overlaps(n, self));
		listed.sort((a, b) => paintsOver(a, b) ? -1 : paintsOver(b, a) ? 1 : 0);
		return listed.map((n) => n.id);
	}
	function unfixedIds(all, list) {
		const listed = list.map((id) => all.find((n) => n.id === id));
		const out = new Set();
		for (const a of listed) for (const b of listed) if (a !== b && a.level === b.level && overlaps(a, b)) out.add(a.id);
		return out;
	}
	function moveLayer(all, list, id, step) {
		const i = list.indexOf(id);
		const j = i + step;
		if (i < 0 || j < 0 || j >= list.length) return null;
		const byId = new Map(all.map((n) => [n.id, n]));
		const rules = swapRules(all, byId, list, i, j, id);
		const levels = new Map(all.map((n) => [n.id, n.level]));
		const found = movedAlone(rules, levels, id, step) ?? settleLevels(rules, levels, true) ?? settleLevels(rules, levels, false) ?? settleBothWays(rules, levels);
		return found ? new Map([...found].filter(([k, v]) => byId.get(k).level !== v)) : null;
	}
	function swapRules(all, byId, list, i, j, id) {
		const order = [...list];
		[order[i], order[j]] = [order[j], order[i]];
		const upper = order[Math.min(i, j)];
		const lower = order[Math.max(i, j)];
		const swapped = (a, b) => a === upper && b === lower || a === lower && b === upper;
		const rules = [{
			hi: upper,
			lo: lower,
			strict: true
		}];
		for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length; b++) if (!swapped(order[a], order[b])) {
			const hi = byId.get(order[a]);
			const lo = byId.get(order[b]);
			rules.push({
				hi: hi.id,
				lo: lo.id,
				strict: hi.paint < lo.paint
			});
		}
		const group = overlapGroup(all, byId.get(id));
		for (const a of group) for (const b of group) if (a.level > b.level && overlaps(a, b) && !swapped(a.id, b.id)) rules.push({
			hi: a.id,
			lo: b.id,
			strict: true
		});
		return rules;
	}
	function needed(rule, l) {
		return l.get(rule.lo) + (rule.strict ? 1 : 0);
	}
	function allHold(rules, l) {
		return rules.every((r) => l.get(r.hi) >= needed(r, l));
	}
	function movedAlone(rules, levels, id, step) {
		const own = levels.get(id);
		const tries = [...Array(6).keys()].filter((c) => c !== own).sort((a, b) => Math.abs(a - own) - Math.abs(b - own) || (step < 0 ? b - a : a - b));
		for (const c of tries) {
			const l = new Map(levels).set(id, c);
			if (allHold(rules, l)) return l;
		}
		return null;
	}
	function settleLevels(rules, from, raise) {
		const l = new Map(from);
		for (let changed = true; changed;) {
			changed = false;
			for (const r of rules) {
				if (l.get(r.hi) >= needed(r, l)) continue;
				const to = raise ? needed(r, l) : l.get(r.hi) - (r.strict ? 1 : 0);
				if (to < 0 || to > 5) return null;
				l.set(raise ? r.hi : r.lo, to);
				changed = true;
			}
		}
		return l;
	}
	function settleBothWays(rules, levels) {
		const named = new Set(rules.flatMap((r) => [r.hi, r.lo]));
		for (let down = 1; down <= 5; down++) {
			const from = new Map(levels);
			for (const n of named) from.set(n, Math.max(0, levels.get(n) - down));
			const l = settleLevels(rules, from, true);
			if (l) {
				backTowardHome(rules, l, levels, named);
				return l;
			}
		}
		return null;
	}
	function backTowardHome(rules, l, levels, named) {
		for (let changed = true; changed;) {
			changed = false;
			for (const n of named) {
				const was = l.get(n);
				const home = levels.get(n);
				for (let c = home; c !== was; c += Math.sign(was - home)) {
					if (allHold(rules, l.set(n, c))) {
						changed = true;
						break;
					}
					l.set(n, was);
				}
			}
		}
	}
	function moveLayerTo(all, anchor, id, to) {
		let notes = [...all];
		let list = layerList(notes, anchor);
		let i = list.indexOf(id);
		if (i < 0 || to < 0 || to >= list.length) return null;
		while (i !== to) {
			const step = to > i ? 1 : -1;
			const levels = moveLayer(notes, list, id, step);
			if (!levels) return null;
			notes = notes.map((n) => levels.has(n.id) ? {
				...n,
				level: levels.get(n.id)
			} : n);
			list = layerList(notes, anchor);
			if (list.indexOf(id) !== i + step) return null;
			i += step;
		}
		const was = new Map(all.map((n) => [n.id, n.level]));
		return new Map(notes.filter((n) => n.level !== was.get(n.id)).map((n) => [n.id, n.level]));
	}
	function overlapGroup(all, start) {
		const seen = new Set([start]);
		const queue = [start];
		while (queue.length) {
			const a = queue.pop();
			for (const b of all) if (!seen.has(b) && overlaps(a, b)) {
				seen.add(b);
				queue.push(b);
			}
		}
		return [...seen];
	}
	function serverNoteBodyLength(body) {
		return [...body.normalize("NFC").replace(/[\u180E\u200B\u200C\u2060\uFEFF]/g, "").replace(/[\p{Zs}\t]/gu, " ").replace(/\r?\n|\r|\v|\f|\u0085|\u2028|\u2029/g, "\r\n").replace(/^[\0\t\n\v\f\r ]+|[\0\t\n\v\f\r ]+$/g, "")].length;
	}
	function normalizeLineBreaks(body) {
		return body.replace(/\r\n?/g, "\n");
	}
	var MSG_OVER_LENGTH_LIMIT = `⚠️ Over ${NOTE_BODY_MAX_LENGTH} characters — shorten and Commit, or Cancel / Delete`;
	var hooks$5 = null;
	function notesStoreHooks$1() {
		return hooks$5;
	}
	function initNotesStore(h) {
		hooks$5 = h;
		setNoteVisualsListener(h.onNoteVisualsChanged);
	}
	var mode = "idle";
	var activeNoteId = null;
	var selectionLocked = false;
	var notesLoading = false;
	var pickHandler = null;
	var lastPick = null;
	var PICK_TRAILING_MS = 500;
	var activeModeGen = 0;
	function getMode() {
		return mode;
	}
	function getActiveNoteId() {
		return activeNoteId;
	}
	function discardAll() {
		for (const id of [...notes.keys()]) hooks$5.onNoteRemoved(id);
		notes.clear();
		actionLog.clear();
		setActiveNote(null);
		setEmbedSwitch(null);
	}
	function setMode(newMode) {
		if (mode === newMode) return;
		if (newMode === "active" && getIsNativeActive()) {
			hooks$5.onToast(MSG_NATIVE_UI_ACTIVE, "info");
			return;
		}
		mode = newMode;
		if (newMode === "idle") setView("note");
		hooks$5.onModeChanged(newMode);
		if (newMode === "active") {
			document.body.classList.add("dmna-mode-active");
			activeModeGen++;
			notesLoading = true;
			enterActiveMode(activeModeGen);
		} else {
			activeModeGen++;
			notesLoading = false;
			discardAll();
			document.body.classList.remove("dmna-mode-active");
			const noteContainer = document.querySelector(".note-container");
			if (noteContainer) noteContainer.classList.remove("hide-notes");
		}
	}
	async function enterActiveMode(gen) {
		try {
			await loadPostNotes(gen);
		} finally {
			if (gen === activeModeGen) notesLoading = false;
		}
	}
	async function loadPostNotes(gen) {
		try {
			await fetchPostMeta();
		} catch (err) {
			if (gen !== activeModeGen) return;
			hooks$5.onToast(MSG_IMAGE_INFO_FAILED, "error", err);
			return;
		}
		if (gen !== activeModeGen || mode !== "active") return;
		let serverNotes;
		try {
			serverNotes = await fetchServerNotes();
		} catch (err) {
			if (gen !== activeModeGen) return;
			hooks$5.onToast("⚠️ Couldn't load notes — try again", "error", err);
			return;
		}
		if (gen !== activeModeGen || mode !== "active") return;
		const added = serverNotes.flatMap((sn) => {
			const id = insertServerNote(sn);
			return id ? [id] : [];
		});
		if (added.length > 0) hooks$5.onNotesAdded(added);
	}
	function toggleEditMode() {
		if (getMode() === "active") turnOff();
		else turnOn("note");
	}
	var VIEW_LABEL = {
		note: "Edit",
		embed: "Embed"
	};
	function selectView(next) {
		if (getMode() !== "active") turnOn(next);
		else if (getView() === next) turnOff();
		else switchView(next);
	}
	function turnOn(next) {
		setView(next);
		setMode("active");
		if (getMode() === "active") hooks$5.onToast(`${VIEW_LABEL[next]} mode on`, "info");
		else setView("note");
	}
	function turnOff() {
		const label = VIEW_LABEL[getView()];
		tryDeactivate();
		if (getMode() === "idle") hooks$5.onToast(`${label} mode off`, "info");
	}
	function switchView(next) {
		const prev = activeNoteId;
		if (prev !== null) {
			if (isOverLengthLimit(prev)) {
				hooks$5.onToast(MSG_OVER_LENGTH_LIMIT, "warning");
				return;
			}
			settleFreshNoteOnSwitch(prev);
			activeNoteId = null;
			hooks$5.onActiveChanged(prev, null);
		}
		setView(next);
		hooks$5.onViewChanged(next);
		hooks$5.onToast(`${VIEW_LABEL[next]} mode on`, "info");
	}
	function tryDeactivate() {
		if (hooks$5.hasPendingChanges()) {
			if (window.confirm("Discard all changes and turn off?")) setMode("idle");
			else hooks$5.onReopenMenuRequested();
		} else setMode("idle");
	}
	function setActiveNote(noteId) {
		if (activeNoteId === noteId) return;
		if (noteId !== null && selectionLocked) return;
		if (activeNoteId !== null && noteId !== null) {
			if (lastPick?.id === noteId && Date.now() - lastPick.at < PICK_TRAILING_MS) return;
			if (pickHandler) {
				const handler = pickHandler;
				pickHandler = null;
				lastPick = {
					id: noteId,
					at: Date.now()
				};
				handler(noteId);
				return;
			}
			if (isOverLengthLimit(activeNoteId)) {
				hooks$5.onToast(MSG_OVER_LENGTH_LIMIT, "warning");
				return;
			}
			settleFreshNoteOnSwitch(activeNoteId);
		}
		const prev = activeNoteId;
		activeNoteId = noteId;
		hooks$5.onActiveChanged(prev, noteId);
	}
	function setSelectionLocked(on) {
		selectionLocked = on;
	}
	function isSelectionLocked() {
		return selectionLocked;
	}
	function areNotesLoading() {
		return notesLoading;
	}
	function setNotePick(handler) {
		pickHandler = handler;
		if (handler) lastPick = null;
	}
	function isPickingNote() {
		return pickHandler !== null;
	}
	function isOverLengthLimit(id) {
		const note = notes.get(id);
		return !!note && !note.isDeleted && serverNoteBodyLength(note.current.text) > 5e3;
	}
	function settleFreshNoteOnSwitch(id) {
		const note = notes.get(id);
		if (!note || note.isServerNote || note.everConfirmed) return;
		if (freshNoteHasWork(note)) commitCheckpoint(id, note);
		else discardFreshNote(id);
	}
	function keepActiveNoteEdits() {
		const id = activeNoteId;
		if (id === null) return false;
		const note = notes.get(id);
		if (!note) {
			setActiveNote(null);
			return false;
		}
		if (isOverLengthLimit(id)) {
			hooks$5.onToast(MSG_OVER_LENGTH_LIMIT, "warning");
			return false;
		}
		let kept = false;
		if (isFreshNote(note)) {
			kept = freshNoteHasWork(note);
			settleFreshNoteOnSwitch(id);
		} else if (!note.isDeleted && (differsFromConfirmed(note) || hasPendingOthers(id))) {
			commitCheckpoint(id, note);
			kept = true;
		} else clearTextActionsForNote(id);
		setActiveNote(null);
		return kept;
	}
	function settleFreshCover(id) {
		const note = notes.get(id);
		if (!note || !isFreshNote(note) || !isCover(note)) return;
		settleFreshNoteOnSwitch(id);
		setActiveNote(null);
	}
	function popoverUndo(noteId) {
		const stack = actionLog.get(noteId);
		if (!stack || stack.length === 0) {
			hooks$5.onToast("Nothing to undo for this note", "info");
			return;
		}
		const entry = stack.pop();
		if (stack.length === 0) actionLog.delete(noteId);
		if (entry.type === "create") {
			hardDeleteNote(noteId);
			return;
		}
		const note = notes.get(noteId);
		if (!note) return;
		if (entry.type === "edit") {
			note.current = { ...entry.prevState };
			note.confirmedState = { ...entry.prevState };
			if (entry.others) restoreNoteTexts(entry.others);
			hooks$5.onNoteRenderRequested(noteId);
		} else if (entry.type === "delete") {
			note.isDeleted = false;
			note.current = { ...entry.prevState };
			hooks$5.onNoteRenderRequested(noteId);
		} else if (entry.type === "transform") {
			note.current.x = entry.prevState.x;
			note.current.y = entry.prevState.y;
			note.current.w = entry.prevState.w;
			note.current.h = entry.prevState.h;
			hooks$5.onNoteRenderRequested(noteId);
		} else if (entry.type === "text") {
			note.current.text = entry.prevState.text;
			if (entry.others) restoreNoteTexts(entry.others);
			if (entry.at) {
				note.current.x = entry.at.x;
				note.current.y = entry.at.y;
				hooks$5.onNoteRenderRequested(noteId);
			}
			hooks$5.onTextUndo(noteId, entry.prevState);
		}
	}
	function popoverConfirm(noteId) {
		const note = notes.get(noteId);
		if (!note) return;
		commitCheckpoint(noteId, note);
		setActiveNote(null);
	}
	function popoverCancel(noteId) {
		const note = notes.get(noteId);
		if (!note) return;
		if (!note.isServerNote && !note.everConfirmed) {
			discardFreshNote(noteId);
			return;
		}
		note.current = { ...note.confirmedState };
		clearTextActionsForNote(noteId);
		hooks$5.onNoteRenderRequested(noteId);
		setActiveNote(null);
	}
	function popoverDelete(noteId) {
		const note = notes.get(noteId);
		if (!note) return;
		if (!note.isServerNote && !note.everConfirmed) discardFreshNote(noteId);
		else {
			pushAction(noteId, "delete", { ...note.current });
			note.isDeleted = true;
			setActiveNote(null);
		}
	}
	function discardFreshNote(id) {
		clearTextActionsForNote(id);
		hardDeleteNote(id);
	}
	function hardDeleteNote(id) {
		if (activeNoteId === id) setActiveNote(null);
		hooks$5.onNoteRemoved(id);
		notes.delete(id);
		actionLog.delete(id);
	}
	function insertServerNote(sn) {
		const id = asServerNoteId(sn.id);
		if (notes.has(id)) return null;
		const state = {
			x: sn.x,
			y: sn.y,
			w: sn.width,
			h: sn.height,
			text: sn.body || ""
		};
		const note = {
			current: { ...state },
			initialState: { ...state },
			confirmedState: { ...state },
			isDeleted: false,
			isServerNote: true,
			everConfirmed: false,
			domElement: null
		};
		notes.set(id, note);
		return id;
	}
	function createNewNote(rect) {
		if (selectionLocked || notesLoading) return null;
		pickHandler = null;
		const text = getView() === "embed" ? coverText(COVER_BACKGROUND, getCoverRadius()) : "";
		const id = createTempNote({
			...rect,
			text
		});
		setActiveNote(id);
		if (activeNoteId !== id) {
			hardDeleteNote(id);
			return null;
		}
		if (text && coversTextNote(id)) hooks$5.onToast(MSG_COVER_OVER_TEXT, "info");
		return id;
	}
	function coversTextNote(id) {
		const cover = notes.get(id);
		if (!cover) return false;
		const level = readBoxSettings(cover.current.text).level;
		for (const [otherId, other] of notes) if (otherId !== id && !other.isDeleted && overlaps(cover.current, other.current) && hasNoteText(other.current.text) && readBoxSettings(other.current.text).level <= level) return true;
		return false;
	}
	function createTempNote(state) {
		const id = genNoteId();
		const note = {
			current: { ...state },
			initialState: { ...state },
			confirmedState: { ...state },
			isDeleted: false,
			isServerNote: false,
			everConfirmed: false,
			domElement: null
		};
		notes.set(id, note);
		pushAction(id, "create", null);
		hooks$5.onNoteRenderRequested(id);
		return id;
	}
	function hasContentToSave() {
		if (getMode() !== "active") return false;
		if (notes.size === 0) return false;
		if (notesStoreHooks$1().hasPendingChanges()) return true;
		for (const note of notes.values()) if (isFreshNote(note) && !note.isDeleted && freshNoteHasWork(note)) return true;
		return false;
	}
	function serializeForDraft() {
		const serializedNotes = [];
		for (const [id, note] of notes.entries()) serializedNotes.push([id, {
			current: { ...note.current },
			initialState: { ...note.initialState },
			confirmedState: { ...note.confirmedState },
			isDeleted: note.isDeleted,
			isServerNote: note.isServerNote,
			everConfirmed: note.everConfirmed,
			...note.uncertainPosts?.length ? { uncertainPosts: note.uncertainPosts.map((s) => ({ ...s })) } : {}
		}]);
		const serializedActionLog = [];
		for (const [id, stack] of actionLog.entries()) serializedActionLog.push([id, stack.map((e) => ({ ...e }))]);
		const embedSwitch = getEmbedSwitch();
		return {
			mode: getMode(),
			activeNoteId: getActiveNoteId(),
			notes: serializedNotes,
			actionLog: serializedActionLog,
			...embedSwitch !== null && { embedSwitch }
		};
	}
	async function applyDraftSnapshot(snapshot) {
		discardAll();
		setEmbedSwitch(snapshot.embedSwitch ?? null);
		for (const [rawId, snote] of snapshot.notes) {
			const noteId = rebrandNoteId(rawId);
			const note = {
				current: { ...snote.current },
				initialState: { ...snote.initialState },
				confirmedState: { ...snote.confirmedState },
				isDeleted: snote.isDeleted,
				isServerNote: snote.isServerNote,
				everConfirmed: snote.everConfirmed,
				...snote.uncertainPosts?.length ? { uncertainPosts: snote.uncertainPosts.map((s) => ({ ...s })) } : {},
				domElement: null
			};
			notes.set(noteId, note);
		}
		for (const [rawId, entries] of snapshot.actionLog) {
			const noteId = rebrandNoteId(rawId);
			const rebranded = entries.map((e) => {
				switch (e.type) {
					case "create": return {
						noteId,
						type: "create",
						prevState: null
					};
					case "edit": return {
						noteId,
						type: "edit",
						prevState: e.prevState,
						...rebrandOthers(e.others)
					};
					case "delete": return {
						noteId,
						type: "delete",
						prevState: e.prevState
					};
					case "transform": return {
						noteId,
						type: "transform",
						prevState: e.prevState
					};
					case "text": return {
						noteId,
						type: "text",
						prevState: e.prevState,
						...rebrandOthers(e.others),
						...e.at && { at: { ...e.at } }
					};
				}
			});
			actionLog.set(noteId, rebranded);
		}
		if (snapshot.mode === "active") try {
			await fetchPostMeta();
		} catch (err) {
			notesStoreHooks$1().onToast(MSG_IMAGE_INFO_FAILED, "error", err);
		}
		setMode(snapshot.mode);
		if (notes.size > 0) notesStoreHooks$1().onNotesAdded([...notes.keys()]);
		if (snapshot.activeNoteId !== null) {
			const activeId = rebrandNoteId(snapshot.activeNoteId);
			if (notes.has(activeId)) setActiveNote(activeId);
		}
	}
	function rebrandNoteId(rawId) {
		return rawId.startsWith("temp-") ? asTempNoteId(rawId) : asServerNoteId(rawId);
	}
	function rebrandOthers(others) {
		if (!others?.length) return {};
		return { others: others.map((o) => ({
			id: rebrandNoteId(o.id),
			before: { ...o.before },
			after: { ...o.after }
		})) };
	}
	var articleHtml = new Map();
	var previewHtml = new Map();
	var queue = new Map();
	var hooks$4 = null;
	var inFlight = false;
	var generation = 0;
	var lastStart = -Infinity;
	var pausedUntil = 0;
	var timer$1 = null;
	var retryTimers = new Map();
	var retrying = new Set();
	function setSanitizedHtmlHooks(next) {
		hooks$4 = next;
	}
	function readArticles() {
		articleHtml.clear();
		for (const article of document.querySelectorAll("#notes article[data-id]")) {
			const body = article.getAttribute("data-body");
			if (body === null) continue;
			const key = normalizeLineBreaks(body);
			if (!articleHtml.has(key)) articleHtml.set(key, article.innerHTML);
		}
	}
	function knownSanitizedHtml(body) {
		const key = normalizeLineBreaks(body);
		return articleHtml.get(key) ?? previewHtml.get(key) ?? null;
	}
	function requestSanitizedHtml(id, state) {
		dropRetry(id);
		const html = knownSanitizedHtml(state.text);
		if (html !== null) {
			queue.delete(id);
			hooks$4?.onResult(id, {
				kind: "html",
				body: state.text,
				html
			});
			return;
		}
		if (serverNoteBodyLength(state.text) > 5e3) {
			queue.delete(id);
			hooks$4?.onResult(id, {
				kind: "failed",
				body: state.text,
				error: new Error("Note body over the length limit")
			});
			return;
		}
		queue.delete(id);
		queue.set(id, { ...state });
		pump();
	}
	function cancelSanitizedRequests() {
		queue.clear();
		generation++;
		for (const pendingTimer of retryTimers.values()) clearTimeout(pendingTimer);
		retryTimers.clear();
		retrying.clear();
		if (timer$1 !== null) {
			clearTimeout(timer$1);
			timer$1 = null;
		}
	}
	function pump() {
		if (inFlight || timer$1 !== null || queue.size === 0) return;
		const now = Date.now();
		const wait = Math.max(pausedUntil - now, lastStart + 500 - now);
		if (wait > 0) {
			timer$1 = setTimeout(() => {
				timer$1 = null;
				pump();
			}, wait);
			return;
		}
		const [id, state] = queue.entries().next().value;
		queue.delete(id);
		const isRetry = retrying.delete(id);
		const html = knownSanitizedHtml(state.text);
		if (html !== null) {
			hooks$4?.onResult(id, {
				kind: "html",
				body: state.text,
				html
			});
			pump();
			return;
		}
		send(id, state, isRetry);
	}
	function dropRetry(id) {
		clearTimeout(retryTimers.get(id));
		retryTimers.delete(id);
		retrying.delete(id);
	}
	function worthRetrying(error) {
		return error instanceof ApiError && (error.kind !== "http" || (error.status ?? 0) >= 500);
	}
	function retryLater(id, state) {
		dropRetry(id);
		retryTimers.set(id, setTimeout(() => {
			retryTimers.delete(id);
			retrying.add(id);
			queue.set(id, state);
			pump();
		}, PREVIEW_RETRY_MS));
	}
	async function send(id, state, isRetry) {
		const myGeneration = generation;
		inFlight = true;
		lastStart = Date.now();
		let outcome;
		try {
			const res = await apiPreviewNote(state);
			remember(state.text, res.sanitized_body);
			outcome = {
				kind: "html",
				body: state.text,
				html: res.sanitized_body
			};
		} catch (error) {
			if (error instanceof ApiError && error.status === 429) {
				pausedUntil = Date.now() + PREVIEW_RATE_LIMIT_PAUSE_MS;
				if (myGeneration === generation && !queue.has(id)) {
					queue.set(id, state);
					if (isRetry) retrying.add(id);
				}
				inFlight = false;
				if (myGeneration === generation) hooks$4?.onPaused(pausedUntil);
				pump();
				return;
			}
			outcome = {
				kind: "failed",
				body: state.text,
				error
			};
			if (!isRetry && myGeneration === generation && worthRetrying(error)) retryLater(id, state);
		}
		inFlight = false;
		if (myGeneration === generation) hooks$4?.onResult(id, outcome);
		pump();
	}
	function remember(body, html) {
		const key = normalizeLineBreaks(body);
		previewHtml.delete(key);
		previewHtml.set(key, html);
		if (previewHtml.size > 200) {
			const oldest = previewHtml.keys().next().value;
			previewHtml.delete(oldest);
		}
	}
	var MAY_STAY_OPEN = new Set([
		"p",
		"li",
		"rb",
		"rt",
		"rp",
		"rtc"
	]);
	var MAX_TAGS = 250;
	var RUBY_PARTS = new Set([
		"rb",
		"rt",
		"rp",
		"rtc"
	]);
	var HEADINGS = new Set([
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6"
	]);
	var ENDS_P = new Set([...[
		"blockquote",
		"center",
		"div",
		"hr",
		"li",
		"ol",
		"p",
		"pre",
		"ul"
	], ...HEADINGS]);
	var FORMATTING = new Set("a b big code em font i s small strong u".split(" "));
	function readOpenTags(tags) {
		const open = [];
		let misplaced = false;
		const popTo = (at) => {
			if (open.slice(at + 1).some((name) => !MAY_STAY_OPEN.has(name))) misplaced = true;
			open.length = at;
		};
		for (const { name, kind } of tags) {
			if (kind === "close") {
				const at = open.lastIndexOf(name);
				if (at !== -1) {
					misplaced ||= FORMATTING.has(name) && at < open.length - 1;
					popTo(at);
				}
				continue;
			}
			if (name === "li") {
				const at = open.lastIndexOf("li");
				if (at > Math.max(open.lastIndexOf("ul"), open.lastIndexOf("ol"))) popTo(at);
			}
			if (ENDS_P.has(name)) {
				const at = open.lastIndexOf("p");
				if (at !== -1) popTo(at);
			}
			if (RUBY_PARTS.has(name) && open.includes("ruby")) {
				const keepsRtc = name === "rt" || name === "rp";
				for (;;) {
					const top = open[open.length - 1];
					if (!MAY_STAY_OPEN.has(top) || keepsRtc && top === "rtc") break;
					open.pop();
				}
			}
			if (HEADINGS.has(name) && HEADINGS.has(open[open.length - 1]) || name === "a" && open.includes("a")) misplaced = true;
			if (kind === "open") open.push(name);
		}
		return {
			open,
			misplaced
		};
	}
	function closeNoteTags(text) {
		const tags = scanTags(text);
		if (tags.filter((t) => t.kind === "open").length > MAX_TAGS) return text;
		const { open, misplaced } = readOpenTags(tags);
		if (!misplaced && open.every((name) => MAY_STAY_OPEN.has(name))) return text;
		const last = tags[tags.length - 1];
		const endsInTag = last.name === "" && last.end === text.length;
		const parsed = parseAndWrite(text);
		const closed = misplaced || endsInTag ? parsed : text + open.reverse().map((name) => `</${name}>`).join("");
		return parseAndWrite(closed) === parsed ? closed : text;
	}
	function parseAndWrite(html) {
		const body = document.implementation.createHTMLDocument("").body;
		body.innerHTML = html;
		return body.innerHTML;
	}
	function hasPendingChanges() {
		if (pendingEmbedFlag() !== null) return true;
		for (const note of notes.values()) if (note.isServerNote) {
			if (note.isDeleted) return true;
			const a = note.current;
			const b = note.initialState;
			if (a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h || a.text !== b.text) return true;
		} else if (note.everConfirmed && !note.isDeleted) return true;
		return false;
	}
	function classifyChanges() {
		const posts = [];
		const puts = [];
		const deletes = [];
		const dropped = {
			uncommittedTemps: [],
			softDeletedTemps: [],
			unchangedServer: []
		};
		for (const [noteId, note] of notes.entries()) if (note.isServerNote) {
			if (!isServerNoteId(noteId)) continue;
			if (note.isDeleted) {
				deletes.push({
					noteId,
					serverId: noteId
				});
				continue;
			}
			const a = note.current;
			const b = note.initialState;
			const geomChanged = a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;
			const textChanged = a.text !== b.text;
			if (geomChanged || textChanged) puts.push({
				noteId,
				serverId: noteId,
				state: { ...a },
				textChanged
			});
			else dropped.unchangedServer.push(noteId);
		} else if (note.isDeleted) dropped.softDeletedTemps.push(noteId);
		else if (!note.everConfirmed) dropped.uncommittedTemps.push(noteId);
		else posts.push({
			noteId,
			state: { ...note.current }
		});
		return {
			posts,
			puts,
			deletes,
			dropped,
			hasChanges: posts.length > 0 || puts.length > 0 || deletes.length > 0
		};
	}
	function pendingEmbedFlag() {
		const value = getEmbedSwitch();
		return value !== null && value !== getServerEmbedded() ? value : null;
	}
	function summarizeChanges(c, tagsClosed = 0) {
		const textChanged = c.puts.filter((p) => p.textChanged);
		const boxAdded = textChanged.filter((p) => {
			const base = notes.get(p.noteId)?.initialState.text;
			return base !== void 0 && (isBoxAddedOnly(base, p.state.text) || isBoxAddedOnly(closeNoteTags(base), p.state.text));
		}).length;
		return {
			created: c.posts.length,
			textEdited: textChanged.length - boxAdded,
			boxAdded,
			movedOnly: c.puts.length - textChanged.length,
			deleted: c.deletes.length,
			tagsClosed,
			embedWork: hasEmbedWork(c)
		};
	}
	function hasEmbedWork(c) {
		if (c.posts.some((p) => hasBoxSettings(p.state.text))) return true;
		return c.puts.some((p) => {
			const base = notes.get(p.noteId)?.initialState.text;
			return p.textChanged && base !== void 0 && hasBoxSettings(p.state.text) && boxSettingsDiffer(base, p.state.text);
		});
	}
	function needsTagPopover(c) {
		if (c.posts.length > 0) return true;
		if (c.deletes.length > 0) return true;
		return c.puts.some((p) => p.textChanged);
	}
	function closeTagsToSend() {
		const { posts, puts } = classifyChanges();
		const changed = [];
		for (const { noteId } of [...posts, ...puts.filter((p) => p.textChanged)]) {
			const note = notes.get(noteId);
			const text = note.current.text;
			const closed = closeNoteTags(text);
			if (closed === text || serverNoteBodyLength(closed) > 5e3) continue;
			note.current.text = closed;
			if (note.confirmedState.text === text) note.confirmedState.text = closed;
			changed.push(noteId);
		}
		return changed;
	}
	function postUpdateKind(delta) {
		if (!delta) return null;
		const tags = delta.tagsToAdd.length > 0 || delta.tagsToRemove.length > 0;
		const flag = delta.hasEmbeddedNotes !== void 0;
		return tags && flag ? "both" : tags ? "tags" : flag ? "flag" : null;
	}
	var POST_UPDATE_LABELS = {
		tags: "Tag PATCH",
		flag: "Embed notes flag",
		both: "Tags and Embed notes flag"
	};
	function buildFailureLines(result) {
		const lines = [];
		for (const f of result.failed.deletes) lines.push(`DELETE note ${f.serverId}: ${f.error}`);
		for (const f of result.failed.puts) lines.push(`PUT note ${f.serverId}: ${f.error}`);
		for (const f of result.failed.posts) {
			const suffix = f.unverified ? " (server state unverified)" : "";
			lines.push(`POST new note: ${f.error}${suffix}`);
		}
		if (result.failed.tagPatch) {
			const label = POST_UPDATE_LABELS[result.postUpdate ?? "tags"];
			lines.push(`${label}: ${result.failed.tagPatch}`);
		}
		return lines;
	}
	function countSendResult(result) {
		const s = result.successful;
		const f = result.failed;
		return {
			successCount: s.posts.length + s.puts.length + s.deletes.length,
			failureCount: f.posts.length + f.puts.length + f.deletes.length + (f.tagPatch ? 1 : 0)
		};
	}
	function emptyResult() {
		return {
			successful: {
				posts: [],
				puts: [],
				deletes: []
			},
			failed: {
				posts: [],
				puts: [],
				deletes: [],
				tagPatch: null
			}
		};
	}
	var RATE_LIMIT_NOTE = "Rate limited by Danbooru — wait about a minute, then Retry.";
	var errorModalElement = null;
	var errorModalBackdropElement = null;
	var pendingErrorModalResolver = null;
	function createErrorModal() {
		if (errorModalElement) return;
		errorModalBackdropElement = document.createElement("div");
		errorModalBackdropElement.id = "dmna-error-modal-backdrop";
		errorModalBackdropElement.addEventListener("click", () => {
			submitErrorModal("cancel");
		});
		errorModalElement = document.createElement("div");
		errorModalElement.id = "dmna-error-modal";
		errorModalElement.addEventListener("click", (e) => e.stopPropagation());
		const header = document.createElement("div");
		header.className = "dmna-error-modal-header";
		header.textContent = "Confirm — partial failure";
		errorModalElement.appendChild(header);
		const summary = document.createElement("div");
		summary.className = "dmna-error-modal-summary";
		summary.id = "dmna-error-modal-summary";
		errorModalElement.appendChild(summary);
		const list = document.createElement("div");
		list.className = "dmna-error-modal-list";
		list.id = "dmna-error-modal-list";
		errorModalElement.appendChild(list);
		const buttons = document.createElement("div");
		buttons.id = "dmna-error-modal-buttons";
		const retryBtn = document.createElement("button");
		retryBtn.type = "button";
		retryBtn.className = "dmna-error-modal-btn";
		retryBtn.dataset.action = "retry";
		retryBtn.textContent = "Retry";
		retryBtn.addEventListener("click", () => submitErrorModal("retry"));
		const cancelBtn = document.createElement("button");
		cancelBtn.type = "button";
		cancelBtn.className = "dmna-error-modal-btn";
		cancelBtn.dataset.action = "cancel";
		cancelBtn.textContent = "Cancel";
		cancelBtn.addEventListener("click", () => submitErrorModal("cancel"));
		buttons.appendChild(retryBtn);
		buttons.appendChild(cancelBtn);
		errorModalElement.appendChild(buttons);
		document.body.appendChild(errorModalBackdropElement);
		document.body.appendChild(errorModalElement);
	}
	function openErrorModal(result) {
		createErrorModal();
		const { successCount, failureCount } = countSendResult(result);
		const total = successCount + failureCount;
		const summaryEl = errorModalElement.querySelector("#dmna-error-modal-summary");
		if (summaryEl) summaryEl.textContent = `${successCount} of ${total} operation(s) succeeded; ${failureCount} failed.` + (result.rateLimited ? ` ${RATE_LIMIT_NOTE}` : "");
		const listEl = errorModalElement.querySelector("#dmna-error-modal-list");
		if (listEl) {
			listEl.textContent = "";
			buildFailureLines(result).forEach((line) => {
				const div = document.createElement("div");
				div.className = "dmna-error-modal-list-item";
				div.textContent = line;
				listEl.appendChild(div);
			});
		}
		document.body.classList.add("dmna-error-modal-open");
		errorModalBackdropElement.classList.add("show");
		errorModalElement.classList.add("show");
		document.addEventListener("keydown", errorModalKeyHandler, true);
	}
	function closeErrorModal() {
		document.body.classList.remove("dmna-error-modal-open");
		if (errorModalBackdropElement) errorModalBackdropElement.classList.remove("show");
		if (errorModalElement) errorModalElement.classList.remove("show");
		document.removeEventListener("keydown", errorModalKeyHandler, true);
	}
	function submitErrorModal(choice) {
		const resolver = pendingErrorModalResolver;
		if (!resolver) return;
		pendingErrorModalResolver = null;
		closeErrorModal();
		resolver(choice);
	}
	function errorModalKeyHandler(e) {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			submitErrorModal("cancel");
		} else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
			e.preventDefault();
			e.stopPropagation();
			submitErrorModal("retry");
		}
	}
	function showErrorModal(result) {
		return new Promise((resolve) => {
			if (pendingErrorModalResolver) {
				const stale = pendingErrorModalResolver;
				pendingErrorModalResolver = null;
				stale("cancel");
			}
			pendingErrorModalResolver = resolve;
			openErrorModal(result);
		});
	}
	function normalizeNoteBody(body) {
		return body.normalize("NFC").replace(/[\u180E\u200B\u200C\u2060\uFEFF]/g, "").replace(/[\s\u0085]+/g, " ").trim();
	}
	function sameNote(state, sn) {
		return Math.round(state.x) === sn.x && Math.round(state.y) === sn.y && Math.round(state.w) === sn.width && Math.round(state.h) === sn.height && normalizeNoteBody(state.text || "") === normalizeNoteBody(sn.body || "");
	}
	function matchCommittedPosts(failedPosts, serverNotes, knownServerIds) {
		const candidates = serverNotes.filter((sn) => !knownServerIds.has(String(sn.id)));
		const used = new Set();
		return failedPosts.flatMap((post) => {
			const serverNote = candidates.find((sn) => !used.has(sn) && sameNote(post.state, sn));
			if (!serverNote) return [];
			used.add(serverNote);
			return [{
				post,
				serverNote
			}];
		});
	}
	async function findCommittedPosts(posts, extraKnownIds) {
		let serverNotes;
		try {
			serverNotes = await fetchServerNotes();
		} catch (err) {
			console.warn(`[${SCRIPT_NAME}] could not verify failed POSTs`, err);
			return null;
		}
		const known = new Set([...[...notes.keys()].filter(isServerNoteId), ...extraKnownIds.map(String)]);
		const pairs = matchCommittedPosts(posts, serverNotes, known);
		const matched = new Set(pairs.map((p) => p.post));
		return {
			committed: pairs.map(({ post, serverNote }) => ({
				noteId: post.noteId,
				state: post.state,
				serverResponse: serverNote
			})),
			rest: posts.filter((p) => !matched.has(p))
		};
	}
	async function reconcileFailedPosts(result) {
		const uncertain = result.failed.posts.filter((p) => p.unverified && !p.skipped);
		if (uncertain.length === 0) return result;
		const found = await findCommittedPosts(uncertain, result.successful.posts.flatMap((p) => typeof p.serverResponse?.id === "number" ? [p.serverResponse.id] : []));
		if (!found || found.committed.length === 0) return result;
		const adopted = new Set(found.committed.map((c) => c.noteId));
		return {
			...result,
			successful: {
				...result.successful,
				posts: [...result.successful.posts, ...found.committed]
			},
			failed: {
				...result.failed,
				posts: result.failed.posts.filter((p) => !adopted.has(p.noteId))
			}
		};
	}
	function sameState$1(a, b) {
		return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.text === b.text;
	}
	async function findStoredPosts(flagged) {
		let serverNotes;
		try {
			serverNotes = await fetchServerNotes();
		} catch (err) {
			console.warn(`[${SCRIPT_NAME}] could not check unverified POSTs`, err);
			return null;
		}
		const excluded = new Set([...notes.entries()].filter(([id, n]) => isServerNoteId(id) && (n.isDeleted || isDirty(n))).map(([id]) => id));
		const pairs = matchCommittedPosts(flagged.flatMap((p) => (notes.get(p.noteId)?.uncertainPosts ?? []).map((state) => ({
			noteId: p.noteId,
			state
		}))), serverNotes, excluded);
		return pairs.filter((m, i) => pairs.findIndex((o) => o.post.noteId === m.post.noteId) === i).map(({ post, serverNote }) => ({
			noteId: post.noteId,
			sent: post.state,
			serverNote
		}));
	}
	function adoptStoredPost({ noteId, sent, serverNote: sn }) {
		const temp = notes.get(noteId);
		if (!temp) return null;
		const serverId = asServerNoteId(sn.id);
		const stored = {
			x: sn.x,
			y: sn.y,
			w: sn.width,
			h: sn.height,
			text: sn.body ?? ""
		};
		const edited = !sameState$1(temp.current, sent);
		const note = notes.get(serverId) ?? {
			current: { ...stored },
			initialState: { ...stored },
			confirmedState: { ...stored },
			isDeleted: false,
			isServerNote: true,
			everConfirmed: true,
			domElement: null
		};
		if (edited) {
			note.current = { ...temp.current };
			note.confirmedState = { ...temp.current };
			note.everConfirmed = true;
		}
		hardDeleteNote(noteId);
		notes.set(serverId, note);
		return serverId;
	}
	var hooks$3 = null;
	function initConfirmFlow(h) {
		hooks$3 = h;
	}
	var isSending = false;
	var isInConfirmPipeline = false;
	var draftSaveBlocked = false;
	function getIsSending() {
		return isSending;
	}
	function getIsDraftSaveBlocked() {
		return draftSaveBlocked;
	}
	function errMessage(err) {
		return String(err?.message || err);
	}
	function startSendingUI() {
		isSending = true;
		document.body.classList.add("dmna-sending");
		hooks$3.onSendStart();
	}
	function endSendingUI() {
		isSending = false;
		document.body.classList.remove("dmna-sending");
		hooks$3.onSendEnd();
	}
	async function sendBatch(classified, tagDelta) {
		const result = emptyResult();
		let rateLimited = false;
		const noteFailure = (label, err) => {
			console.error(`[${SCRIPT_NAME}] ${label} failed`, err);
			if (err instanceof ApiError && err.status === 429) rateLimited = true;
			return errMessage(err);
		};
		startSendingUI();
		try {
			for (const item of classified.deletes) {
				if (rateLimited) {
					result.failed.deletes.push({
						...item,
						error: RATE_LIMIT_SKIP,
						skipped: true
					});
					continue;
				}
				try {
					await apiDeleteNote(item.serverId);
					result.successful.deletes.push(item);
				} catch (err) {
					const error = noteFailure(`DELETE note ${item.serverId}`, err);
					result.failed.deletes.push({
						...item,
						error
					});
				}
			}
			for (const item of classified.puts) {
				if (rateLimited) {
					result.failed.puts.push({
						...item,
						error: RATE_LIMIT_SKIP,
						skipped: true
					});
					continue;
				}
				try {
					await apiPutNote(item.serverId, item.state);
					result.successful.puts.push(item);
				} catch (err) {
					const error = noteFailure(`PUT note ${item.serverId}`, err);
					result.failed.puts.push({
						...item,
						error
					});
				}
			}
			for (const item of classified.posts) {
				if (rateLimited) {
					result.failed.posts.push({
						...item,
						error: RATE_LIMIT_SKIP,
						skipped: true
					});
					continue;
				}
				try {
					const serverResponse = await apiPostNote(item.state);
					result.successful.posts.push({
						...item,
						serverResponse
					});
				} catch (err) {
					const error = noteFailure(`POST temp ${item.noteId}`, err);
					result.failed.posts.push({
						...item,
						error,
						unverified: !isRefusal(err)
					});
				}
			}
			const kind = postUpdateKind(tagDelta);
			if (tagDelta && kind) {
				result.postUpdate = kind;
				if (rateLimited) result.failed.tagPatch = RATE_LIMIT_SKIP;
				else try {
					await apiUpdatePost({
						...kind !== "flag" && { tags: tagDelta },
						...kind !== "tags" && { hasEmbeddedNotes: tagDelta.hasEmbeddedNotes }
					});
				} catch (err) {
					result.failed.tagPatch = noteFailure(POST_UPDATE_LABELS[kind], err);
				}
			}
			result.rateLimited = rateLimited;
		} finally {
			endSendingUI();
		}
		return result;
	}
	function applyServerStateToLocal(result) {
		for (const item of result.successful.posts) {
			const sr = item.serverResponse;
			if (!sr || typeof sr.id !== "number") continue;
			const serverId = asServerNoteId(sr.id);
			const baselineState = {
				x: typeof sr.x === "number" ? sr.x : Math.round(item.state.x),
				y: typeof sr.y === "number" ? sr.y : Math.round(item.state.y),
				w: typeof sr.width === "number" ? sr.width : Math.round(item.state.w),
				h: typeof sr.height === "number" ? sr.height : Math.round(item.state.h),
				text: typeof sr.body === "string" ? sr.body : item.state.text || ""
			};
			hardDeleteNote(item.noteId);
			const newNote = {
				current: { ...baselineState },
				initialState: { ...baselineState },
				confirmedState: { ...baselineState },
				isDeleted: false,
				isServerNote: true,
				everConfirmed: true,
				domElement: null
			};
			notes.set(serverId, newNote);
			hooks$3.onNoteRenderRequested(serverId);
		}
		for (const item of result.successful.puts) {
			const note = notes.get(item.noteId);
			if (!note) continue;
			note.initialState = { ...note.current };
			note.confirmedState = { ...note.current };
			actionLog.delete(item.noteId);
			hooks$3.onNoteVisualsChanged(item.noteId);
		}
		for (const item of result.successful.deletes) hardDeleteNote(item.noteId);
	}
	function isRefusal(err) {
		return err instanceof ApiError && err.kind === "http" && err.status !== null && err.status < 500;
	}
	var RATE_LIMIT_SKIP = "Skipped — rate limited";
	var NOT_RESENT = "not re-sent — the server could not be checked";
	var UNVERIFIED_TOAST = "⚠️ Can't check the server — try again";
	async function sendChecked(classified, tagDelta) {
		const flagged = classified.posts.filter((p) => notes.get(p.noteId)?.uncertainPosts?.length);
		let batch = classified;
		let heldBack = [];
		if (flagged.length > 0) {
			startSendingUI();
			let found;
			try {
				found = await findStoredPosts(flagged);
			} finally {
				endSendingUI();
			}
			if (!found) {
				hooks$3.onToast(UNVERIFIED_TOAST, "warning");
				heldBack = flagged.map((p) => ({
					...p,
					error: NOT_RESENT,
					unverified: true,
					skipped: true
				}));
				batch = {
					...classified,
					posts: classified.posts.filter((p) => !flagged.includes(p))
				};
			} else if (found.length > 0) {
				for (const stored of found) {
					const id = adoptStoredPost(stored);
					if (id) hooks$3.onNoteRenderRequested(id);
				}
				batch = classifyChanges();
			}
		}
		const result = batch.posts.length > 0 || batch.puts.length > 0 || batch.deletes.length > 0 || postUpdateKind(tagDelta) !== null ? await sendBatch(batch, tagDelta) : emptyResult();
		result.failed.posts.push(...heldBack);
		return result;
	}
	async function handleSendResult(sent, tagDelta) {
		const result = await reconcileFailedPosts(sent);
		applyServerStateToLocal(result);
		for (const p of result.failed.posts) {
			const note = notes.get(p.noteId);
			if (note && p.unverified && !p.skipped) {
				const known = note.uncertainPosts ?? [];
				if (!known.some((s) => sameState$1(s, p.state))) note.uncertainPosts = [...known, { ...p.state }];
			}
		}
		if (!(result.failed.posts.length > 0 || result.failed.puts.length > 0 || result.failed.deletes.length > 0 || result.failed.tagPatch !== null)) {
			actionLog.clear();
			clearDraft();
			document.body.classList.add("dmna-send-success");
			hooks$3.onToast("✓ Saved", "success");
			setTimeout(() => {
				setMode("idle");
				window.location.reload();
			}, 1e3);
			return;
		}
		if (await showErrorModal(result) !== "retry") return;
		const classified = classifyChanges();
		const retryTagDelta = result.failed.tagPatch ? tagDelta : null;
		if (!classified.hasChanges && !retryTagDelta) {
			hooks$3.onToast("Nothing left to retry", "info");
			return;
		}
		await handleSendResult(await sendChecked(classified, retryTagDelta), retryTagDelta);
	}
	async function runConfirmFlow() {
		if (isSending || isInConfirmPipeline) return;
		isInConfirmPipeline = true;
		try {
			setActiveNote(null);
			setSelectionLocked(true);
			const closed = closeTagsToSend();
			closed.forEach((id) => hooks$3.onNoteVisualsChanged(id));
			const classified = classifyChanges();
			if (!classified.hasChanges && getView() !== "embed" && pendingEmbedFlag() === null) {
				hooks$3.onToast("No changes to send", "info");
				return;
			}
			const tagDelta = await hooks$3.showTagPopover(summarizeChanges(classified, closed.length), needsTagPopover(classified));
			if (tagDelta === null) return;
			if (!classified.hasChanges && postUpdateKind(tagDelta) === null) {
				hooks$3.onToast("No changes to send", "info");
				return;
			}
			clearDraft();
			draftSaveBlocked = true;
			await handleSendResult(await sendChecked(classified, tagDelta), tagDelta);
		} finally {
			isInConfirmPipeline = false;
			draftSaveBlocked = false;
			setSelectionLocked(false);
		}
	}
	function isTextInputElement(el) {
		if (!el) return false;
		if (el.isContentEditable === true) return true;
		return el.tagName === "TEXTAREA" || el.tagName === "INPUT" && ![
			"checkbox",
			"radio",
			"button",
			"submit",
			"image",
			"file",
			"range",
			"color"
		].includes(el.type);
	}
	function getImageElement() {
		return document.getElementById("image");
	}
	var TOAST_PRESETS = {
		info: {
			className: "",
			duration: 4e3
		},
		success: {
			className: "dmna-toast-success",
			duration: 4e3
		},
		warning: {
			className: "dmna-toast-warning",
			duration: 4e3
		},
		error: {
			className: "dmna-toast-error",
			duration: 4500
		}
	};
	var READ_BASE_MS = 1e3;
	var READ_MS_PER_CHAR = 60;
	var MAX_DURATION_MS = 8e3;
	function toastDuration(msg, type) {
		const preset = TOAST_PRESETS[type] || TOAST_PRESETS.info;
		const readTime = READ_BASE_MS + READ_MS_PER_CHAR * [...msg].length;
		return Math.min(MAX_DURATION_MS, Math.max(preset.duration, readTime));
	}
	var OBSTACLE_GAP = 8;
	function pickToastSide(layout) {
		const { viewportHeight, toastHeight, margin, obstacles } = layout;
		const blocked = (band) => obstacles.some((o) => o.top < band.bottom + OBSTACLE_GAP && o.bottom > band.top - OBSTACLE_GAP);
		if (!blocked({
			top: viewportHeight - margin - toastHeight,
			bottom: viewportHeight - margin
		})) return "bottom";
		return blocked({
			top: margin,
			bottom: margin + toastHeight
		}) ? "bottom" : "top";
	}
	var OBSTACLE_SELECTOR = "#dmna-popover.show, #dmna-style-popover.show";
	var toastElement = null;
	var toastMsgElement = null;
	var toastActionsElement = null;
	var toastTimer = null;
	var toastSerial = 0;
	function ensureToastDOM() {
		if (toastElement) return;
		toastElement = document.createElement("div");
		toastElement.id = "dmna-toast";
		toastMsgElement = document.createElement("div");
		toastMsgElement.className = "dmna-toast-msg";
		toastActionsElement = document.createElement("div");
		toastActionsElement.className = "dmna-toast-actions";
		toastElement.appendChild(toastMsgElement);
		toastElement.appendChild(toastActionsElement);
		document.body.appendChild(toastElement);
		listenForToastTap(toastElement);
	}
	function isOnPlainToast(target) {
		return !!toastElement && toastElement.classList.contains("show") && !toastElement.classList.contains("has-actions") && target instanceof Node && toastElement.contains(target);
	}
	function listenForToastTap(el) {
		let pressedOnToast = false;
		window.addEventListener("pointerdown", (e) => {
			pressedOnToast = isOnPlainToast(e.target);
		}, true);
		window.addEventListener("pointerup", (e) => {
			if (pressedOnToast && isOnPlainToast(e.target)) e.stopPropagation();
			pressedOnToast = false;
		}, true);
		window.addEventListener("click", (e) => {
			if (isOnPlainToast(e.target)) {
				e.stopPropagation();
				hideToast();
			}
		}, true);
		el.addEventListener("mousedown", (e) => {
			if (isOnPlainToast(e.target)) e.preventDefault();
		});
	}
	function showToast(msg, type = "info", err) {
		const preset = TOAST_PRESETS[type] || TOAST_PRESETS.info;
		ensureToastDOM();
		toastSerial++;
		setLiveRegion(type === "error");
		toastMsgElement.textContent = msg;
		toastActionsElement.textContent = "";
		toastElement.className = "";
		toastElement.offsetWidth;
		toastElement.className = `show ${preset.className}`.trim();
		updateToastPosition();
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			if (toastElement) toastElement.className = "";
		}, toastDuration(msg, type));
		if (type === "error" || type === "warning") {
			const logFn = type === "error" ? console.error : console.warn;
			const tag = `[${SCRIPT_NAME}]`;
			if (err !== void 0) logFn(tag, msg, err);
			else logFn(tag, msg);
		}
	}
	function showToastWithActions(msg, actions) {
		ensureToastDOM();
		const serial = ++toastSerial;
		setLiveRegion(false);
		toastMsgElement.textContent = msg;
		toastActionsElement.textContent = "";
		for (const action of actions) {
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = `dmna-toast-btn${action.primary ? " is-primary" : ""}`;
			btn.textContent = action.label;
			btn.addEventListener("click", () => {
				hideToast();
				action.onClick();
			});
			toastActionsElement.appendChild(btn);
		}
		toastElement.className = "";
		toastElement.offsetWidth;
		toastElement.className = "show has-actions";
		updateToastPosition();
		if (toastTimer) {
			clearTimeout(toastTimer);
			toastTimer = null;
		}
		return () => {
			if (serial === toastSerial) hideToast();
		};
	}
	function hideToast() {
		if (toastElement) toastElement.className = "";
		if (toastTimer) {
			clearTimeout(toastTimer);
			toastTimer = null;
		}
	}
	function setLiveRegion(urgent) {
		toastElement.setAttribute("role", urgent ? "alert" : "status");
		toastElement.setAttribute("aria-live", urgent ? "assertive" : "polite");
	}
	function obstacleSpans(scale, offsetTop) {
		return Array.from(document.querySelectorAll(OBSTACLE_SELECTOR)).map((el) => {
			const r = el.getBoundingClientRect();
			return {
				top: (r.top - offsetTop) * scale,
				bottom: (r.bottom - offsetTop) * scale
			};
		});
	}
	function updateToastPosition() {
		if (!toastElement || !toastElement.classList.contains("show")) return;
		const vv = window.visualViewport;
		const scale = vv ? vv.scale : 1;
		const invScale = 1 / scale;
		const left = vv ? vv.pageLeft : window.pageXOffset;
		const top = vv ? vv.pageTop : window.pageYOffset;
		const width = vv ? vv.width : window.innerWidth;
		const height = vv ? vv.height : window.innerHeight;
		const side = pickToastSide({
			viewportHeight: height * scale,
			toastHeight: toastElement.offsetHeight,
			margin: 20,
			obstacles: obstacleSpans(scale, vv ? vv.offsetTop : 0)
		});
		const tx = left + width / 2;
		const ty = side === "top" ? top + 20 * invScale : top + height - 20 * invScale;
		toastElement.style.transform = `translate(${tx}px, ${ty}px) scale(${invScale}) translate(-50%, ${side === "top" ? "0" : "-100%"})`;
	}
	var ICON_IDLE = "📝";
	var ICON_ACTIVE = "✏️";
	var floatBtnElement = null;
	var initialStoredX = parseInt(safeGetItem("dmna_btn_margin_x") ?? "", 10);
	var userBtnMarginX = Number.isFinite(initialStoredX) ? initialStoredX : 20;
	var initialStoredY = parseInt(safeGetItem("dmna_btn_margin_y") ?? "", 10);
	var userBtnMarginY = Number.isFinite(initialStoredY) ? initialStoredY : 80;
	safeRemoveItem(LEGACY_STATE_KEY);
	var nativeActiveHide = false;
	var isDraggingBtn = false;
	var isPressing = false;
	var longPressTimer = null;
	var dragStartX = 0;
	var dragStartY = 0;
	var dragStartMarginX = 0;
	var dragStartMarginY = 0;
	var lastBtnTapTime = 0;
	function getButtonMargins() {
		return {
			marginX: userBtnMarginX,
			marginY: userBtnMarginY
		};
	}
	function setFloatingButtonIcon(icon) {
		if (floatBtnElement) floatBtnElement.textContent = icon;
	}
	function setFloatingButtonIconForMode() {
		if (getMode() !== "active") setFloatingButtonIcon(ICON_IDLE);
		else setFloatingButtonIcon(getView() === "embed" ? ICON_EMBED : ICON_ACTIVE);
	}
	function setFloatingButtonPendingCount(count) {
		if (!floatBtnElement) return;
		if (count > 0) floatBtnElement.dataset.pendingCount = count > 99 ? "99+" : String(count);
		else delete floatBtnElement.dataset.pendingCount;
	}
	function createFloatingButton() {
		if (document.getElementById("dmna-float-btn")) return;
		const btn = document.createElement("div");
		btn.id = "dmna-float-btn";
		btn.textContent = ICON_IDLE;
		setupButtonInteractions(btn);
		document.body.appendChild(btn);
		floatBtnElement = btn;
		document.addEventListener("focus", () => updateHiddenState(), true);
		document.addEventListener("blur", () => {
			setTimeout(updateHiddenState, 100);
		}, true);
		new MutationObserver(updateHiddenState).observe(document.body, { childList: true });
	}
	function updateHiddenState() {
		if (!floatBtnElement) return;
		if (isTextInputElement(document.activeElement) || nativeActiveHide || document.querySelector(".pfp-overlay") !== null) floatBtnElement.classList.add("dmna-hidden");
		else floatBtnElement.classList.remove("dmna-hidden");
	}
	function setNativeActiveHide(active) {
		nativeActiveHide = active;
		updateHiddenState();
	}
	function updateFloatingButtonPosition() {
		if (!floatBtnElement) return;
		const vv = window.visualViewport;
		if (!vv) {
			const scrollX = window.pageXOffset;
			const scrollY = window.pageYOffset;
			const bx = scrollX + window.innerWidth - userBtnMarginX - 40;
			const by = scrollY + window.innerHeight - userBtnMarginY - 40;
			floatBtnElement.style.transform = `translate(${bx}px, ${by}px)`;
			return;
		}
		const invScale = 1 / vv.scale;
		const bx = vv.pageLeft + vv.width - (userBtnMarginX + 40) * invScale;
		const by = vv.pageTop + vv.height - (userBtnMarginY + 40) * invScale;
		floatBtnElement.style.transform = `translate(${bx}px, ${by}px) scale(${invScale})`;
	}
	function setupButtonInteractions(btn) {
		const handleStart = (e) => {
			if (e.type === "touchstart") e.preventDefault();
			isDraggingBtn = false;
			isPressing = true;
			const isTouch = e.type.startsWith("touch");
			const clientX = isTouch ? e.touches[0].clientX : e.clientX;
			const clientY = isTouch ? e.touches[0].clientY : e.clientY;
			dragStartX = clientX;
			dragStartY = clientY;
			dragStartMarginX = userBtnMarginX;
			dragStartMarginY = userBtnMarginY;
			longPressTimer = setTimeout(() => {
				if (isPressing) {
					isDraggingBtn = true;
					closeMenu();
					btn.classList.add("dragging");
					if (navigator.vibrate) navigator.vibrate(50);
					showToast("Drag to reposition", "info");
				}
			}, LONG_PRESS_DURATION);
		};
		const handleMove = (e) => {
			if (e.type === "touchmove") {
				e.preventDefault();
				e.stopPropagation();
			}
			if (!isPressing) return;
			const isTouch = e.type.startsWith("touch");
			const clientX = isTouch ? e.touches[0].clientX : e.clientX;
			const clientY = isTouch ? e.touches[0].clientY : e.clientY;
			if (isDraggingBtn) {
				const dx = clientX - dragStartX;
				const dy = clientY - dragStartY;
				const screenW = window.innerWidth;
				const screenH = window.innerHeight;
				let newMarginX = dragStartMarginX - dx;
				let newMarginY = dragStartMarginY - dy;
				newMarginX = Math.max(25, Math.min(screenW - 110, newMarginX));
				newMarginY = Math.max(20, Math.min(screenH - 110, newMarginY));
				userBtnMarginX = newMarginX;
				userBtnMarginY = newMarginY;
				updateFloatingButtonPosition();
				return;
			}
			const dx = clientX - dragStartX;
			const dy = clientY - dragStartY;
			if (Math.hypot(dx, dy) > 10) {
				if (longPressTimer) {
					clearTimeout(longPressTimer);
					longPressTimer = null;
				}
				isPressing = false;
			}
		};
		const releasePress = () => {
			if (longPressTimer) {
				clearTimeout(longPressTimer);
				longPressTimer = null;
			}
			isPressing = false;
			if (!isDraggingBtn) return false;
			isDraggingBtn = false;
			btn.classList.remove("dragging");
			safeSetItem(POS_X_KEY, String(userBtnMarginX));
			safeSetItem(POS_KEY, String(userBtnMarginY));
			return true;
		};
		const handleEnd = (e) => {
			if (e.type === "touchend") e.preventDefault();
			if (!releasePress()) {
				const isTouch = e.type.startsWith("touch");
				const endX = isTouch ? e.changedTouches[0].clientX : e.clientX;
				const endY = isTouch ? e.changedTouches[0].clientY : e.clientY;
				const dx = endX - dragStartX;
				const dy = endY - dragStartY;
				if (Math.hypot(dx, dy) < 10) {
					const now = Date.now();
					if (now - lastBtnTapTime < 300) {
						closeMenu();
						lastBtnTapTime = 0;
						toggleEditMode();
					} else {
						lastBtnTapTime = now;
						toggleMenu();
					}
				}
			}
		};
		btn.addEventListener("touchstart", handleStart, { passive: false });
		btn.addEventListener("touchmove", handleMove, { passive: false });
		btn.addEventListener("touchend", handleEnd);
		btn.addEventListener("touchcancel", () => {
			releasePress();
		});
		btn.addEventListener("mousedown", handleStart);
		document.addEventListener("mousemove", (e) => {
			if (isPressing) handleMove(e);
		});
		btn.addEventListener("mouseup", handleEnd);
	}
	var hooks$2 = null;
	function initArcMenu(h) {
		hooks$2 = h;
	}
	var menuElement = null;
	var isMenuOpen = false;
	var outsideClickListenerBound = false;
	function createArcMenu() {
		if (document.getElementById("dmna-menu")) return;
		const m = document.createElement("div");
		m.id = "dmna-menu";
		const items = [
			{
				action: "confirm",
				icon: "✅",
				label: "Confirm"
			},
			{
				action: "embed",
				icon: ICON_EMBED,
				label: "Embed"
			},
			{
				action: "edit",
				icon: "✏️",
				label: "Edit"
			}
		];
		const r = 70;
		const half = 20;
		const center = 20;
		const angleStart = ARC_CONFIRM_THETA;
		const stepAngle = ARC_STEP_THETA;
		items.forEach((item, i) => {
			const theta = angleStart + stepAngle * i;
			const cx = center + r * Math.cos(theta);
			const cy = center + r * Math.sin(theta);
			const tx = cx - half;
			const ty = cy - half;
			const el = document.createElement("div");
			el.className = "dmna-menu-item";
			el.dataset.action = item.action;
			el.setAttribute("aria-label", item.label);
			el.textContent = item.icon;
			el.style.setProperty("--tx", `${tx}px`);
			el.style.setProperty("--ty", `${ty}px`);
			el.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				closeMenu();
				handleMenuAction(item.action);
			});
			m.appendChild(el);
		});
		document.body.appendChild(m);
		menuElement = m;
	}
	function openMenu() {
		if (isMenuOpen || !menuElement) return;
		updateArcMenuPosition();
		isMenuOpen = true;
		menuElement.classList.add("open");
		const btn = document.getElementById("dmna-float-btn");
		if (btn) btn.classList.add("expanded");
		if (!outsideClickListenerBound) {
			document.addEventListener("click", outsideClickHandler, true);
			document.addEventListener("keydown", escHandler);
			outsideClickListenerBound = true;
		}
	}
	function closeMenu() {
		if (!isMenuOpen) return;
		isMenuOpen = false;
		if (menuElement) menuElement.classList.remove("open");
		const btn = document.getElementById("dmna-float-btn");
		if (btn) btn.classList.remove("expanded");
		if (outsideClickListenerBound) {
			document.removeEventListener("click", outsideClickHandler, true);
			document.removeEventListener("keydown", escHandler);
			outsideClickListenerBound = false;
		}
	}
	function toggleMenu() {
		if (isMenuOpen) closeMenu();
		else openMenu();
	}
	function updateArcMenuPosition() {
		if (!menuElement) return;
		const { marginX, marginY } = getButtonMargins();
		const vv = window.visualViewport;
		if (!vv) {
			const scrollX = window.pageXOffset;
			const scrollY = window.pageYOffset;
			const bx = scrollX + window.innerWidth - marginX - 40;
			const by = scrollY + window.innerHeight - marginY - 40;
			menuElement.style.transform = `translate(${bx}px, ${by}px)`;
			return;
		}
		const invScale = 1 / vv.scale;
		const bx = vv.pageLeft + vv.width - (marginX + 40) * invScale;
		const by = vv.pageTop + vv.height - (marginY + 40) * invScale;
		menuElement.style.transform = `translate(${bx}px, ${by}px) scale(${invScale})`;
	}
	function handleMenuAction(action) {
		switch (action) {
			case "edit":
				selectView("note");
				break;
			case "embed":
				selectView("embed");
				break;
			case "confirm": hooks$2.onConfirm();
		}
	}
	function outsideClickHandler(e) {
		const target = e.target;
		if (target instanceof Element && (target.closest("#dmna-menu") || target.closest("#dmna-float-btn"))) return;
		e.stopPropagation();
		closeMenu();
	}
	function escHandler(e) {
		if (e.key === "Escape") {
			e.preventDefault();
			closeMenu();
		}
	}
	var viewportRaf = null;
	var pendingFn = null;
	function getInvScale() {
		return window.visualViewport ? 1 / window.visualViewport.scale : 1;
	}
	function scheduleVisualViewportUpdate(fn) {
		pendingFn = fn;
		if (!viewportRaf) viewportRaf = requestAnimationFrame(() => {
			const f = pendingFn;
			viewportRaf = null;
			pendingFn = null;
			if (f) f();
		});
	}
	function computePopoverPlacement({ boxCenterX, visW }) {
		const fit = clamp$2((visW - 20) / 343, .25, 1);
		const popW = 343 * fit;
		const left = Math.max(10, Math.min(boxCenterX - popW / 2, visW - popW - 10));
		return {
			left,
			fit,
			arrowLeft: clamp$2((boxCenterX - left) / fit - 8, 10, 317)
		};
	}
	function computeSidePanelPlacement({ anchorLeft, anchorWidth, panelWidth, gap, visW, current = null }) {
		const pad = 10;
		const right = anchorLeft + anchorWidth + gap;
		const left = anchorLeft - gap - panelWidth;
		const fits = {
			right: right + panelWidth <= visW - pad ? right : null,
			left: left >= pad ? left : null,
			below: Math.max(pad, Math.min(anchorLeft + (anchorWidth - panelWidth) / 2, visW - panelWidth - pad))
		};
		const side = (current ? [
			current,
			"right",
			"left"
		] : ["right", "left"]).find((t) => fits[t] !== null) ?? "below";
		return {
			side,
			left: fits[side] ?? pad
		};
	}
	var CORNERS = [
		0,
		1,
		2,
		3
	];
	var SLIDER_MAX = 100;
	var ROUND_TOLERANCE = .5;
	function lengthPx(l, side, m) {
		switch (l.unit) {
			case "%": return l.value / 100 * side;
			case "em": return l.value * m.fontPx;
			case "px": return l.value;
			default: return 0;
		}
	}
	function cornersPx(radii, m) {
		return CORNERS.map((i) => radii ? [lengthPx(radii.horizontal[i], m.width, m), lengthPx(radii.vertical[i], m.height, m)] : [0, 0]);
	}
	function isRound([h, v]) {
		return Math.abs(h - v) <= ROUND_TOLERANCE;
	}
	function sliderPositions([h, v], linked, m) {
		if (linked) {
			const p = toSlider$2(Math.max(h, v), Math.min(m.width, m.height));
			return {
				h: p,
				v: p
			};
		}
		return {
			h: toSlider$2(h, m.width),
			v: toSlider$2(v, m.height)
		};
	}
	function toSlider$2(px, side) {
		if (!(side > 0)) return 0;
		return Math.min(SLIDER_MAX, Math.round(px / (side / 2) * SLIDER_MAX));
	}
	function cornerFromSliders(s, linked, m) {
		if (linked) {
			const px = s.h / SLIDER_MAX * (Math.min(m.width, m.height) / 2);
			const l = length(Math.round(px / m.fontPx * 100) / 100, "em");
			return {
				horizontal: l,
				vertical: l
			};
		}
		return {
			horizontal: length(s.h / SLIDER_MAX * 50, "%"),
			vertical: length(s.v / SLIDER_MAX * 50, "%")
		};
	}
	function length(value, unit) {
		return value > 0 ? {
			value,
			unit
		} : {
			value: 0,
			unit: null
		};
	}
	var ZERO = {
		value: 0,
		unit: null
	};
	function setCorners(radii, selected, corner) {
		const horizontal = CORNERS.map((i) => selected.has(i) ? corner.horizontal : radii?.horizontal[i] ?? ZERO);
		const vertical = CORNERS.map((i) => selected.has(i) ? corner.vertical : radii?.vertical[i] ?? ZERO);
		if ([...horizontal, ...vertical].every((l) => l.value === 0)) return null;
		return {
			horizontal: [
				horizontal[0],
				horizontal[1],
				horizontal[2],
				horizontal[3]
			],
			vertical: [
				vertical[0],
				vertical[1],
				vertical[2],
				vertical[3]
			]
		};
	}
	function drawingRadius(corners, m, width, height) {
		const px = (v) => `${Math.round(v * 10) / 10}px`;
		const h = corners.map(([x]) => px(x * width / m.width));
		const v = corners.map(([, y]) => px(y * height / m.height));
		return `${h.join(" ")} / ${v.join(" ")}`;
	}
	var WHEEL_LINE_PX = 40;
	var CLICK_GUARD_MS$1 = 500;
	var STRIP_DRAGGING_CLASS = "is-drag-scrolling";
	function listenForStripScroll(strip, onDragStart) {
		let swallowClick = false;
		let guardTimer = null;
		const releaseGuard = () => {
			swallowClick = false;
			if (guardTimer !== null) {
				clearTimeout(guardTimer);
				guardTimer = null;
			}
		};
		const room = () => strip.scrollWidth - strip.clientWidth;
		strip.addEventListener("wheel", (e) => {
			if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
			if (room() <= 0) return;
			const unit = e.deltaMode === 1 ? WHEEL_LINE_PX : e.deltaMode === 2 ? strip.clientWidth : 1;
			e.preventDefault();
			strip.scrollLeft = Math.max(0, Math.min(room(), strip.scrollLeft + e.deltaY * unit));
		}, { passive: false });
		strip.addEventListener("pointerdown", (down) => {
			releaseGuard();
			if (down.pointerType !== "mouse" || down.button !== 0 || room() <= 0) return;
			const startX = down.clientX;
			const startLeft = strip.scrollLeft;
			let dragging = false;
			const move = (e) => {
				if (e.pointerId !== down.pointerId) return;
				const dx = e.clientX - startX;
				if (!dragging) {
					if (Math.abs(dx) <= 5) return;
					dragging = true;
					strip.classList.add(STRIP_DRAGGING_CLASS);
					onDragStart?.();
				}
				strip.scrollLeft = Math.max(0, Math.min(room(), startLeft - dx));
			};
			const end = (e) => {
				if (e.pointerId !== down.pointerId) return;
				window.removeEventListener("pointermove", move, true);
				window.removeEventListener("pointerup", end, true);
				window.removeEventListener("pointercancel", end, true);
				if (dragging) {
					strip.classList.remove(STRIP_DRAGGING_CLASS);
					swallowClick = e.type === "pointerup";
					guardTimer = setTimeout(releaseGuard, CLICK_GUARD_MS$1);
				}
			};
			window.addEventListener("pointermove", move, true);
			window.addEventListener("pointerup", end, true);
			window.addEventListener("pointercancel", end, true);
		});
		strip.addEventListener("click", (e) => {
			if (swallowClick) {
				releaseGuard();
				e.preventDefault();
				e.stopPropagation();
			}
		}, true);
	}
	var TAB_LABEL = {
		box: "Box",
		text: "Text"
	};
	var ROWS = {
		box: [
			{
				row: "color",
				label: "Color"
			},
			{
				row: "corners",
				label: "Corners"
			},
			{
				row: "rotate",
				label: "Rotate"
			},
			{
				row: "order",
				label: "Order"
			},
			{
				row: "presets",
				label: "Presets"
			}
		],
		text: [
			{
				row: "text",
				label: "Edit"
			},
			{
				row: "size",
				label: "Size"
			},
			{
				row: "shape",
				label: "Shape"
			},
			{
				row: "align",
				label: "Align"
			},
			{
				row: "font",
				label: "Font"
			},
			{
				row: "shadow",
				label: "Shadow"
			}
		]
	};
	var SLIDE_PX = 24;
	var SLIDE_IN_MS = 300;
	var SLIDE_OUT_MS$1 = 220;
	var SLIDE_IN_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
	var ROW_FONT_SIZES = [
		12,
		11.5,
		11,
		10.5,
		10,
		9.5,
		9
	];
	var tab = "box";
	var openRow = {
		box: "color",
		text: "text"
	};
	var root = null;
	var header = null;
	var strip = null;
	var tabThumb = null;
	var rowThumb = null;
	var onChange = null;
	var panes = new Map();
	var fitted = new Set();
	function getEmbedTab() {
		return tab;
	}
	function getEmbedRow() {
		return openRow[tab];
	}
	function getEmbedPane(row) {
		return panes.get(row) ?? null;
	}
	function createEmbedTabs(owner, changed) {
		root = owner;
		onChange = changed;
		panes.clear();
		fitted.clear();
		const head = document.createElement("div");
		head.id = "dmna-popover-embed-header";
		const seg = document.createElement("div");
		seg.className = "dmna-tab-seg";
		seg.setAttribute("role", "tablist");
		seg.setAttribute("aria-label", "Box or text");
		tabThumb = thumb("dmna-tab-thumb");
		seg.appendChild(tabThumb);
		for (const name of ["box", "text"]) seg.appendChild(tabButton("dmna-tab-btn", TAB_LABEL[name], "tab", name, () => selectEmbedTab(name)));
		head.appendChild(seg);
		const rowStrip = document.createElement("div");
		rowStrip.className = "dmna-row-strip";
		rowStrip.setAttribute("role", "tablist");
		rowStrip.setAttribute("aria-label", "Settings");
		rowThumb = thumb("dmna-row-thumb");
		rowStrip.appendChild(rowThumb);
		for (const name of ["box", "text"]) for (const { row, label } of ROWS[name]) {
			const b = tabButton("dmna-row-tab", label, "row", row, () => selectEmbedRow(row));
			b.dataset.of = name;
			rowStrip.appendChild(b);
			if (row !== "text") {
				const pane = document.createElement("div");
				pane.className = "dmna-embed-pane";
				pane.dataset.row = row;
				pane.setAttribute("role", "tabpanel");
				pane.setAttribute("aria-label", label);
				panes.set(row, pane);
			}
		}
		head.appendChild(rowStrip);
		header = head;
		strip = rowStrip;
		apply$1();
		return {
			header: head,
			panes: [...panes.values()]
		};
	}
	function selectEmbedTab(next) {
		if (next === tab) return;
		tab = next;
		apply$1(true);
		onChange?.();
	}
	function selectEmbedRow(row) {
		const of = tabOf(row);
		if (of === tab && openRow[of] === row) return;
		const tabChanged = of !== tab;
		tab = of;
		if (of === "box") openRow.box = row;
		else openRow.text = row;
		apply$1(tabChanged);
		onChange?.();
	}
	function setEmbedRowEnabled(row, enabled) {
		const b = strip?.querySelector(`.dmna-row-tab[data-row="${row}"]`);
		if (b) b.disabled = !enabled;
	}
	function fitEmbedTabs() {
		if (!header || !strip) return;
		if (!fitted.has(tab)) {
			for (const size of ROW_FONT_SIZES) {
				strip.style.setProperty(`--dmna-row-font-${tab}`, `${size}px`);
				if (strip.scrollWidth <= strip.clientWidth) break;
			}
			fitted.add(tab);
		}
		placeThumbs(false);
	}
	function tabOf(row) {
		return ROWS.box.some((r) => r.row === row) ? "box" : "text";
	}
	function tabButton(className, label, key, value, select) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = className;
		b.dataset[key] = value;
		b.textContent = label;
		b.setAttribute("role", "tab");
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			const fromTab = tab;
			const fromRow = openRow[tab];
			sliding = true;
			try {
				select();
			} finally {
				sliding = false;
			}
			if (openRow[tab] !== fromRow || tab !== fromTab) slideRows(fromRow, openRow[tab], tab !== fromTab);
		});
		return b;
	}
	function thumb(className) {
		const t = document.createElement("span");
		t.className = className;
		t.setAttribute("aria-hidden", "true");
		return t;
	}
	var sliding = false;
	function motionAllowed() {
		return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
	}
	function placeThumbs(animate, tabChanged = false) {
		if (!header || !tabThumb || !rowThumb) return;
		const tabBtn = header.querySelector(`.dmna-tab-btn[data-tab="${tab}"]`);
		const rowBtn = header.querySelector(`.dmna-row-tab[data-row="${openRow[tab]}"]`);
		placeThumb(tabThumb, tabBtn, animate);
		placeThumb(rowThumb, rowBtn, animate && !tabChanged);
		if (tabBtn) tabThumb.dataset.at = tab;
	}
	function placeThumb(t, target, animate) {
		const w = target?.offsetWidth ?? 0;
		if (!target || !w) {
			t.style.opacity = "0";
			delete t.dataset.place;
			return;
		}
		const place = `${target.offsetLeft},${w}`;
		if (t.dataset.place === place) return;
		const instant = !animate || !t.dataset.place;
		if (instant) t.style.transition = "none";
		t.style.width = `${w}px`;
		t.style.transform = `translateX(${target.offsetLeft}px)`;
		t.style.opacity = "";
		t.dataset.place = place;
		if (instant) {
			t.offsetWidth;
			t.style.transition = "";
		}
	}
	var ALL_ROWS = [...ROWS.box.map((r) => r.row), ...ROWS.text.map((r) => r.row)];
	var running = new WeakMap();
	function rowElement(row) {
		return row === "text" ? root?.querySelector("#dmna-popover-input") ?? null : panes.get(row) ?? null;
	}
	function slideRows(from, to, tabChanged) {
		if (!root || !motionAllowed()) return;
		const dir = ALL_ROWS.indexOf(to) > ALL_ROWS.indexOf(from) ? 1 : -1;
		const out = rowElement(from);
		const inn = rowElement(to);
		if (out && out !== inn) slide$4(out, dir, false);
		if (inn) slide$4(inn, dir, true);
		if (tabChanged && strip) {
			slide$4(strip, dir, true);
			root.querySelector(tab === "box" ? "#dmna-popover-eye" : "#dmna-popover-style-toggle")?.animate?.([{
				opacity: 0,
				offset: 0
			}], {
				duration: SLIDE_IN_MS,
				easing: "ease-out"
			});
		}
	}
	function slide$4(el, dir, entering) {
		if (typeof el.animate !== "function") return;
		stopSlide(el);
		const shift = (entering ? dir : -dir) * SLIDE_PX;
		const clip = shift > 0 ? `inset(0 ${SLIDE_PX}px 0 0)` : `inset(0 0 0 ${SLIDE_PX}px)`;
		const away = {
			transform: `translateX(${shift}px)`,
			clipPath: clip
		};
		const home = {
			transform: "translateX(0)",
			clipPath: "inset(0)"
		};
		if (!entering) el.classList.add("dmna-leaving");
		const a = entering ? el.animate([{
			...away,
			opacity: 0,
			offset: 0
		}, {
			...home,
			offset: 1
		}], {
			duration: SLIDE_IN_MS,
			easing: SLIDE_IN_EASING
		}) : el.animate([
			{
				...home,
				offset: 0
			},
			{
				opacity: 0,
				offset: .6
			},
			{
				...away,
				opacity: 0,
				offset: 1
			}
		], {
			duration: SLIDE_OUT_MS$1,
			easing: "ease-in",
			fill: "forwards"
		});
		running.set(el, a);
		a.finished?.catch(() => {});
		const dim = entering && el.id === "dmna-popover-input" ? root?.querySelector("#dmna-popover-tagdim") : null;
		if (dim && typeof dim.animate === "function") dim.animate([{
			...away,
			opacity: 0,
			offset: 0
		}, {
			...home,
			offset: 1
		}], {
			duration: SLIDE_IN_MS,
			easing: SLIDE_IN_EASING
		}).finished?.catch(() => {});
		a.onfinish = () => {
			if (running.get(el) === a) stopSlide(el);
		};
	}
	function stopSlide(el) {
		const a = running.get(el);
		running.delete(el);
		el.classList.remove("dmna-leaving");
		a?.cancel();
	}
	function apply$1(tabChanged = false) {
		if (!root || !header) return;
		const row = openRow[tab];
		root.dataset.embedTab = tab;
		root.dataset.embedRow = row;
		for (const b of header.querySelectorAll(".dmna-tab-btn")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
		for (const b of header.querySelectorAll(".dmna-row-tab")) b.setAttribute("aria-selected", String(b.dataset.row === row));
		placeThumbs(sliding && motionAllowed(), tabChanged);
	}
	var MSG_PICK = "Tap the note to copy its look from";
	var MSG_NO_COPY = "That note looks the same — nothing to copy";
	var MSG_TOO_LONG$1 = `⚠️ A note would pass ${NOTE_BODY_MAX_LENGTH} characters — nothing changed`;
	var MSG_SAVED_FULL = `⚠️ 10 looks saved — hold one to delete it`;
	var HOLD_MS = 550;
	var HOLD_SLOP = 8;
	var THUMB_W$1 = 44;
	var THUMB_H$1 = 30;
	var NOMINAL = {
		width: 132,
		height: 90,
		fontPx: 14
	};
	var DEFAULT_BACKGROUND = "#ffffee";
	var AA_PX = 11;
	var AA_MIN = 7;
	var AA_MAX = 20;
	var els$9 = null;
	var writeText$11 = null;
	var heldSlot = null;
	var holdTimer = null;
	var closePrompt = null;
	function createPresetsRow(pane, write) {
		writeText$11 = write;
		const slotLine = document.createElement("div");
		slotLine.className = "dmna-preset-slots";
		const slots = new Map();
		const actions = document.createElement("div");
		actions.className = "dmna-preset-actions";
		const save = button$2("dmna-preset-btn", saveLook, "save", "Save");
		save.title = "Save this note’s look as a new slot";
		const clear = button$2("dmna-preset-btn", clearBox, "clear", "Clear");
		clear.title = "Take the box settings out";
		const copy = button$2("dmna-preset-btn", toggleCopy, "copy", "Copy");
		copy.title = "Copy the look of another note";
		const apply = button$2("dmna-preset-btn", askApplyToOthers, "apply", "Apply to others");
		apply.title = "Give this box to every note without one";
		copy.setAttribute("aria-pressed", "false");
		actions.append(save, clear, copy, apply);
		listenForStripScroll(slotLine, cancelHold);
		pane.append(slotLine, actions);
		els$9 = {
			pane,
			slotLine,
			slots,
			save,
			clear,
			copy,
			apply
		};
		drawSlots();
	}
	function slotKeys() {
		return [
			"recent",
			...PRESET_DEFAULTS.map((_, i) => i),
			...getSavedLooks().map((_, i) => `s${i}`)
		];
	}
	function savedIndex(key) {
		return typeof key === "string" && key !== "recent" ? Number(key.slice(1)) : null;
	}
	function slotButton(key) {
		const b = button$2("dmna-preset-slot", () => {
			if (heldSlot === key) {
				heldSlot = null;
				return;
			}
			onSlot(key);
		});
		b.dataset.slot = String(key);
		const thumb = document.createElement("span");
		thumb.className = "dmna-preset-thumb";
		thumb.setAttribute("aria-hidden", "true");
		const aa = document.createElement("span");
		aa.className = "dmna-preset-aa";
		aa.textContent = "Aa";
		thumb.appendChild(aa);
		const name = document.createElement("span");
		name.className = "dmna-preset-name";
		b.append(thumb, name);
		if (savedIndex(key) !== null) listenForHold(b, key);
		return b;
	}
	function cancelHold() {
		if (holdTimer !== null) {
			clearTimeout(holdTimer);
			holdTimer = null;
		}
	}
	function listenForHold(b, key) {
		let from = null;
		const fire = () => {
			cancelHold();
			from = null;
			if (!b.disabled) {
				heldSlot = key;
				askDelete(key);
			}
		};
		b.addEventListener("pointerdown", (e) => {
			cancelHold();
			heldSlot = null;
			from = {
				x: e.clientX,
				y: e.clientY
			};
			holdTimer = setTimeout(fire, HOLD_MS);
		});
		b.addEventListener("pointermove", (e) => {
			if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > HOLD_SLOP) {
				cancelHold();
				from = null;
			}
		});
		for (const type of [
			"pointerup",
			"pointercancel",
			"pointerleave"
		]) b.addEventListener(type, () => {
			cancelHold();
			from = null;
		});
		b.addEventListener("contextmenu", (e) => {
			e.preventDefault();
			if (heldSlot !== key) fire();
		});
	}
	function button$2(className, onClick, action, label) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = className;
		if (action) b.dataset.action = action;
		if (label) b.textContent = label;
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			onClick();
		});
		return b;
	}
	function slotLook(key) {
		if (key === "recent") return getRecentLook();
		if (typeof key === "number") return getDefaultLook(key);
		return getSavedLooks()[Number(key.slice(1))] ?? null;
	}
	function slotName(key) {
		if (key === "recent") return "Recent";
		return typeof key === "number" ? PRESET_DEFAULTS[key].name : `Look ${Number(key.slice(1)) + 1}`;
	}
	function drawSlots() {
		if (!els$9) return;
		const keys = slotKeys();
		for (const [key, b] of els$9.slots) if (!keys.includes(key)) {
			b.remove();
			els$9.slots.delete(key);
		}
		for (const key of keys) if (!els$9.slots.has(key)) {
			const b = slotButton(key);
			els$9.slots.set(key, b);
			els$9.slotLine.appendChild(b);
		}
		for (const [key, b] of els$9.slots) {
			const look = slotLook(key);
			const name = slotName(key);
			b.querySelector(".dmna-preset-name").textContent = name;
			b.setAttribute("aria-label", key === "recent" && !look ? "Recent (none yet)" : `${name} look`);
			drawThumb(b.querySelector(".dmna-preset-thumb"), look);
		}
	}
	function drawThumb(thumb, look) {
		thumb.classList.toggle("is-empty", !look);
		thumb.style.removeProperty("background-color");
		thumb.style.removeProperty("background-image");
		thumb.style.removeProperty("border-radius");
		thumb.style.removeProperty("justify-content");
		thumb.style.removeProperty("align-items");
		const aa = thumb.querySelector(".dmna-preset-aa");
		aa.style.removeProperty("font-size");
		if (!look) return;
		thumb.style.setProperty("background-color", look.backgroundColor ?? DEFAULT_BACKGROUND);
		if (look.gradient && look.backgroundColor) thumb.style.setProperty("background-image", gradientImage({
			from: look.backgroundColor,
			to: look.gradient.to,
			toward: look.gradient.toward
		}));
		const radii = look.borderRadius ? parseBorderRadius(look.borderRadius) : null;
		if (radii) thumb.style.setProperty("border-radius", drawingRadius(cornersPx(radii, NOMINAL), NOMINAL, THUMB_W$1, THUMB_H$1));
		const place = [
			"flex-start",
			"center",
			"flex-end"
		];
		if (look.position) {
			thumb.style.setProperty("justify-content", place[look.position.h]);
			thumb.style.setProperty("align-items", place[look.position.v]);
		}
		if (look.fontSize !== void 0) {
			const px = Math.max(AA_MIN, Math.min(AA_MAX, AA_PX * look.fontSize / 100));
			aa.style.setProperty("font-size", `${Math.round(px * 10) / 10}px`);
		}
	}
	function activeNote() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		return id && note ? {
			id,
			note
		} : null;
	}
	function refreshPresetsRow(noteChanged) {
		if (noteChanged || getEmbedRow() !== "presets") endModes();
		if (noteChanged) drawSlots();
		const active = activeNote();
		if (!els$9 || !active || getEmbedRow() !== "presets") return;
		const text = active.note.current.text;
		const off = !!active.note.isDeleted;
		const own = readBoxLook(text);
		const boxed = hasBoxPart(boxPartOf(own));
		for (const [key, b] of els$9.slots) {
			const look = slotLook(key);
			b.disabled = off || !look;
			b.classList.toggle("is-current", !!look && applyBoxLook(text, look) === text);
		}
		els$9.save.disabled = off || !boxed;
		els$9.copy.disabled = off;
		setPressed$1(els$9.copy, isPickingNote());
		els$9.clear.disabled = off || clearBoxLook(text) === text;
		els$9.apply.disabled = off || !hasBoxPart(othersPartOf(own)) || applyTargets(active.id).length === 0;
	}
	function setPressed$1(b, on) {
		b.classList.toggle("is-on", on);
		b.setAttribute("aria-pressed", String(on));
	}
	function clearPresetModes() {
		endModes();
	}
	function endModes() {
		cancelHold();
		heldSlot = null;
		if (isPickingNote()) setNotePick(null);
		closePrompt?.();
		closePrompt = null;
	}
	function applyTargets(activeId) {
		const out = [];
		for (const [id, note] of notes) if (id !== activeId && !note.isDeleted && findBoxAttrs(note.current.text) === null) out.push(id);
		return out;
	}
	function onSlot(key) {
		const active = activeNote();
		if (!active || active.note.isDeleted) return;
		const look = slotLook(key);
		if (look) writeLook(look);
	}
	function writeLook(look) {
		writeNext((text) => applyBoxLook(text, look));
	}
	function writeNext(edit) {
		const active = activeNote();
		if (!active || !writeText$11) return;
		const text = active.note.current.text;
		const next = edit(text);
		if (next === text || !writeText$11(next, new Map())) refreshPresetsRow(false);
	}
	function saveLook() {
		endModes();
		const active = activeNote();
		if (!active || active.note.isDeleted) return;
		const look = readBoxLook(active.note.current.text);
		if (!hasBoxPart(boxPartOf(look))) return;
		const result = addSavedLook(look);
		if (result.status === "full") {
			showToast(MSG_SAVED_FULL, "warning");
			return;
		}
		const key = `s${result.index}`;
		drawSlots();
		refreshPresetsRow(false);
		els$9?.slots.get(key)?.scrollIntoView?.({
			block: "nearest",
			inline: "nearest"
		});
		if (result.status === "exists") showToast(`Already saved as ${slotName(key)}`, "info");
		else showToast(`✓ Saved as ${slotName(key)} — hold it to delete`, "success");
	}
	function askDelete(key) {
		const index = savedIndex(key);
		const look = slotLook(key);
		if (index === null || !look) return;
		const name = slotName(key);
		closePrompt?.();
		closePrompt = showToastWithActions(`Delete ${name}?`, [{
			label: "Delete",
			primary: true,
			onClick: () => {
				closePrompt = null;
				heldSlot = null;
				if (getSavedLooks()[index] !== look) return;
				removeSavedLook(index);
				drawSlots();
				refreshPresetsRow(false);
				showToast(`✓ ${name} deleted`, "success");
			}
		}, {
			label: "Cancel",
			onClick: () => {
				closePrompt = null;
				heldSlot = null;
			}
		}]);
	}
	function clearBox() {
		endModes();
		writeNext(clearBoxLook);
	}
	function toggleCopy() {
		const on = !isPickingNote();
		endModes();
		const active = activeNote();
		if (on && active) {
			const from = active.id;
			setNotePick((id) => copyFrom(from, id));
			showToast(MSG_PICK, "info");
		}
		refreshPresetsRow(false);
	}
	function copyFrom(into, source) {
		const sourceNote = notes.get(source);
		const active = activeNote();
		if (!sourceNote || !active || active.id !== into) return;
		const text = active.note.current.text;
		if (applyBoxLook(text, readBoxLook(sourceNote.current.text)) === text) {
			showToast(MSG_NO_COPY, "info");
			refreshPresetsRow(false);
			return;
		}
		writeLook(readBoxLook(sourceNote.current.text));
	}
	function askApplyToOthers() {
		endModes();
		const active = activeNote();
		if (!active) return;
		const counted = applyTargets(active.id);
		const count = counted.length;
		if (count === 0) {
			refreshPresetsRow(false);
			return;
		}
		const id = active.id;
		closePrompt = showToastWithActions(`Add this box to ${count} ${count === 1 ? "note" : "notes"} without one?`, [{
			label: "Apply",
			primary: true,
			onClick: () => {
				closePrompt = null;
				applyToOthers(id, counted);
			}
		}, {
			label: "Cancel",
			onClick: () => {
				closePrompt = null;
			}
		}]);
	}
	function applyToOthers(id, counted) {
		const active = activeNote();
		if (!active || active.id !== id || active.note.isDeleted || !writeText$11) return;
		const part = othersPartOf(readBoxLook(active.note.current.text));
		if (!hasBoxPart(part)) return;
		const edit = (t) => findBoxAttrs(t) === null ? applyBoxLook(t, part) : t;
		const asked = new Set(counted);
		const targets = applyTargets(id).filter((target) => asked.has(target));
		const others = new Map();
		for (const target of targets) {
			if (serverNoteBodyLength(edit(notes.get(target).current.text)) > 5e3) {
				showToast(MSG_TOO_LONG$1, "warning");
				return;
			}
			others.set(target, edit);
		}
		if (others.size && writeText$11(active.note.current.text, others)) {
			const n = others.size;
			showToast(`✓ Added to ${n} ${n === 1 ? "note" : "notes"} — ↶ takes it back`, "success");
		}
		refreshPresetsRow(false);
	}
	function rememberRecentLook(text) {
		const look = readBoxLook(text);
		if (!hasBoxPart(boxPartOf(look))) return;
		if (setRecentLook(look)) {
			drawSlots();
			refreshPresetsRow(false);
		}
	}
	function parseRotationMatrix(transform) {
		const m = /matrix\(([-e0-9.]+), ([-e0-9.]+)/.exec(transform);
		if (!m) return null;
		return {
			cos: Math.round(Number(m[1]) * 1e3) / 1e3,
			sin: Math.round(Number(m[2]) * 1e3) / 1e3
		};
	}
	function rotatedBounds(width, height, rotation) {
		if (!rotation) return {
			minX: 0,
			minY: 0,
			maxX: width,
			maxY: height
		};
		const { cos, sin } = rotation;
		const cx = width / 2;
		const cy = height / 2;
		let minX = Infinity;
		let maxX = 0;
		let minY = Infinity;
		let maxY = 0;
		for (const [x, y] of [
			[0, 0],
			[width, 0],
			[0, height],
			[width, height]
		]) {
			const dx = x - cx;
			const dy = y - cy;
			const nx = dx * cos - dy * sin + cx;
			const ny = dx * sin + dy * cos + cy;
			minX = Math.min(minX, nx);
			maxX = Math.max(maxX, nx);
			minY = Math.min(minY, ny);
			maxY = Math.max(maxY, ny);
		}
		return {
			minX,
			minY,
			maxX,
			maxY
		};
	}
	function rotatedBoxPosition(top, left, bounds, imageWidth, imageHeight) {
		const b = bounds;
		if (b.maxX - b.minX > imageWidth || b.maxY - b.minY > imageHeight) return {
			top,
			left,
			tooLarge: true
		};
		return {
			top: Math.min(Math.max(top, -b.minY, 0), imageHeight - b.maxY - 2, imageHeight - b.minY - b.maxY - 2, imageHeight),
			left: Math.min(Math.max(left, -b.minX, 0), imageWidth - b.maxX - 2, imageWidth - b.minX - b.maxX - 2, imageWidth),
			tooLarge: false
		};
	}
	function rotationOf(degrees) {
		const r = degrees * Math.PI / 180;
		return {
			cos: Math.round(Math.cos(r) * 1e3) / 1e3 || 0,
			sin: Math.round(Math.sin(r) * 1e3) / 1e3 || 0
		};
	}
	function boundsPxPerDisplayPx(imageWidth, displayWidth) {
		const width = Math.min(320, displayWidth, imageWidth);
		return width > 0 ? imageWidth / width : 1;
	}
	function rotatedPositionRange(width, height, rotation, imageWidth, imageHeight, pxPerDisplayPx) {
		const b = rotatedBounds(Math.round(width), Math.round(height), rotation);
		const pad = rotation.sin === 0 ? 0 : Math.ceil(pxPerDisplayPx);
		const margin = Math.ceil(2 * pxPerDisplayPx) + pad;
		const range = {
			minX: Math.ceil(Math.max(-b.minX, 0)) + pad,
			maxX: Math.floor(Math.min(imageWidth - b.maxX - margin, imageWidth - b.minX - b.maxX - margin, imageWidth)),
			minY: Math.ceil(Math.max(-b.minY, 0)) + pad,
			maxY: Math.floor(Math.min(imageHeight - b.maxY - margin, imageHeight - b.minY - b.maxY - margin, imageHeight))
		};
		return range.minX <= range.maxX && range.minY <= range.maxY ? range : null;
	}
	function inPositionRange(x, y, range) {
		return x >= range.minX && x <= range.maxX && y >= range.minY && y <= range.maxY;
	}
	function clampToPositionRange(x, y, range) {
		return {
			x: Math.min(range.maxX, Math.max(range.minX, x)),
			y: Math.min(range.maxY, Math.max(range.minY, y))
		};
	}
	function boundsRotation(text) {
		const { declared, degrees } = readRotation(text);
		return declared && degrees !== null ? rotationOf(degrees) : null;
	}
	var EMBED_LAYER_ID = "dmna-embed-layer";
	var EMBED_BOX_CLASS = "dmna-embed-box";
	var UNCONFIRMED_CLASS = "dmna-embed-unconfirmed";
	var NATIVE_MIN_NOTE_SIZE = 10;
	var NORMALIZE_PROPERTIES = [
		"letter-spacing",
		"line-height",
		"margin-left",
		"margin-right",
		"margin-top",
		"margin-bottom",
		"padding-left",
		"padding-right",
		"padding-top",
		"padding-bottom"
	];
	var COPY_PROPERTIES = [
		"background-color",
		"border-radius",
		"transform",
		"justify-content",
		"align-items"
	];
	var LEVEL_CLASSES = Array.from({ length: 5 }, (_, i) => `level-${i + 1}`);
	var OUT_OF_BOUNDS_CLASS = "out-of-bounds";
	var FIRST_ROTATE = /rotate\([^)]+\)/;
	var layerElement = null;
	var boxes = new Map();
	function showEmbedLayer() {
		if (layerElement?.isConnected) return layerElement;
		const container = document.querySelector(".note-container");
		if (!container) return null;
		const layer = document.createElement("div");
		layer.id = EMBED_LAYER_ID;
		container.appendChild(layer);
		layerElement = layer;
		boxes.clear();
		return layer;
	}
	function hideEmbedLayer() {
		layerElement?.remove();
		layerElement = null;
		boxes.clear();
	}
	function isEmbedLayerShown() {
		return !!layerElement?.isConnected;
	}
	function getPreviewBox(id) {
		return boxes.get(id) ?? null;
	}
	function addPreviewBox(id, before = null) {
		const existing = boxes.get(id);
		if (existing) return existing;
		if (!layerElement?.isConnected) return null;
		const box = document.createElement("div");
		box.className = `note-box embedded ${EMBED_BOX_CLASS}`;
		box.dataset.noteId = id;
		const inner = document.createElement("div");
		inner.className = "note-box-inner-border";
		box.appendChild(inner);
		layerElement.insertBefore(box, before?.parentElement === layerElement ? before : null);
		boxes.set(id, box);
		return box;
	}
	function removePreviewBox(id) {
		boxes.get(id)?.remove();
		boxes.delete(id);
	}
	function nativeNoteRect(r, postWidth, postHeight) {
		const w = Math.round(clamp$1(r.w, NATIVE_MIN_NOTE_SIZE, postWidth));
		const h = Math.round(clamp$1(r.h, NATIVE_MIN_NOTE_SIZE, postHeight));
		return {
			x: Math.round(clamp$1(r.x, 0, postWidth - w)),
			y: Math.round(clamp$1(r.y, 0, postHeight - h)),
			w,
			h
		};
	}
	function placePreviewBox(box, r) {
		const postWidth = getOriginalWidth();
		const postHeight = getOriginalHeight();
		if (!postWidth || !postHeight) return;
		const n = nativeNoteRect(r, postWidth, postHeight);
		box.style.top = `${100 * n.y / postHeight}%`;
		box.style.left = `${100 * n.x / postWidth}%`;
		box.style.width = `${100 * n.w / postWidth}%`;
		box.style.height = `${100 * n.h / postHeight}%`;
	}
	function readRadiusMetrics(id) {
		const box = boxes.get(id);
		if (!box) return null;
		const width = box.offsetWidth;
		const height = box.offsetHeight;
		const fontPx = parseFloat(getComputedStyle(box).fontSize);
		if (!(width > 0 && height > 0 && fontPx > 0)) return null;
		return {
			width,
			height,
			fontPx
		};
	}
	function clamp$1(v, lo, hi) {
		return Math.max(lo, Math.min(v, hi));
	}
	function renderPreviewBox(box, r, sanitizedHtml, boxSettings) {
		const result = {
			outOfBounds: false,
			tooLarge: false
		};
		const inner = resetPreviewBox(box, r);
		const container = box.closest(".note-container");
		if (!inner || !container) return result;
		if (typeof sanitizedHtml !== "string") {
			box.classList.add(UNCONFIRMED_CLASS);
			return result;
		}
		inner.innerHTML = sanitizedHtml;
		const parent = container.parentElement;
		const baseFontSize = parent ? parseFloat(getComputedStyle(parent).fontSize) : NaN;
		inner.style.fontSize = `${baseFontSize}px`;
		normalizeSizes(inner.children, baseFontSize);
		inner.style.removeProperty("font-size");
		if (boxSettings) {
			applyBoxSettings(box, container, boxSettings, result);
			return result;
		}
		const attrs = box.querySelector(`.${BOX_ATTRS_CLASS}`);
		copyBoxProperties(box, container, (prop) => permittedStyleValue(prop, attrs), (attrs?.getAttribute("class") ?? "").split(/\s+/).find((c) => LEVEL_CLASSES.includes(c)), result);
		return result;
	}
	function applyBoxSettings(box, container, settings, result) {
		copyBoxProperties(box, container, (prop) => {
			const value = settings.values[prop] ?? "";
			return prop === "transform" ? FIRST_ROTATE.exec(value)?.[0] ?? "" : value;
		}, settings.level ? `level-${settings.level}` : void 0, result);
	}
	function copyBoxProperties(box, container, read, level, result) {
		let rotated = false;
		for (const prop of COPY_PROPERTIES) {
			const value = read(prop);
			setStyle(box, prop, value);
			if (prop === "transform" && value.startsWith("rotate")) rotated = true;
		}
		if (rotated) correctRotatedPosition(box, container, result);
		if (level && LEVEL_CLASSES.includes(level)) box.classList.add(level);
	}
	var WHOLE_TEXT_ALIGN = new Set([
		"left",
		"right",
		"center",
		"justify",
		"start",
		"end"
	]);
	var WHOLE_WHITE_SPACE = new Set([
		"normal",
		"nowrap",
		"wrap",
		"pre",
		"pre-wrap",
		"pre-line",
		"break-spaces"
	]);
	function applyWholeNoteStyle(box, style) {
		const inner = box.querySelector(":scope > .note-box-inner-border");
		if (!inner) return;
		const chain = textHolders(inner);
		const outer = chain[0]?.tagName === "DIV" ? chain[0] : null;
		if (style.fontPercent !== null) setWholeFontSize(inner, chain, style.fontPercent);
		for (const el of chain) {
			el.style.removeProperty("text-align");
			el.removeAttribute("align");
		}
		const align = style.textAlign ?? "";
		setStyle(inner, "text-align", WHOLE_TEXT_ALIGN.has(align) ? align : "");
		outer?.style.removeProperty("white-space");
		const ws = style.whiteSpace ?? "";
		setStyle(inner, "white-space", WHOLE_WHITE_SPACE.has(ws) ? ws : "");
		if (style.flip !== void 0) {
			outer?.style.removeProperty("transform");
			setStyle(inner, "transform", textTransform(style.flip, style.stretch, style.slant) ?? "");
		}
		if (style.letterSpacing !== void 0) {
			clearInheritedSpacing(inner, chain);
			const scale = holderSizes(chain);
			const em = Math.round(style.letterSpacing * scale * 1e4) / 1e4;
			setStyle(inner, "letter-spacing", em ? `${em}em` : "");
		}
		if (style.lineHeight !== void 0) setWholeLineHeight(inner, chain, style.lineHeight);
		if (style.color !== void 0) setWholeColor(inner, outer, style.color);
		if (style.soften !== void 0) setWholeSoften(inner, chain, style.soften);
	}
	function setWholeFontSize(inner, chain, percent) {
		setStyle(inner, "font-size", `${percent / holderSizes(chain)}%`);
	}
	function holderSizes(chain) {
		return chain.reduce((k, el) => k * ((parseFloat(el.style.fontSize) || 100) / 100), 1);
	}
	function clearInheritedSpacing(inner, chain) {
		const holders = new Set(chain);
		const walk = (parent, parentValue, parentScale) => {
			for (const el of Array.from(parent.children)) {
				if (!(el instanceof HTMLElement)) continue;
				const scale = parentScale * ((parseFloat(el.style.fontSize) || 100) / 100);
				const own = parseFloat(el.style.letterSpacing);
				const value = Number.isFinite(own) ? own * scale : null;
				if (holders.has(el) || value !== null && parentValue !== null && Math.abs(value - parentValue) < .002) el.style.removeProperty("letter-spacing");
				walk(el, value, scale);
			}
		};
		walk(inner, null, 1);
	}
	function setWholeLineHeight(inner, chain, factor) {
		const had = [
			125 / 100,
			parseFloat(inner.style.lineHeight),
			parseFloat(chain[0]?.style.lineHeight ?? "")
		];
		const holders = new Set(chain);
		for (const el of Array.from(inner.querySelectorAll("*"))) {
			const own = parseFloat(el.style.lineHeight);
			if (holders.has(el) || had.some((v) => Math.abs(v - own) < .002)) el.style.lineHeight = `${factor ?? 125 / 100}em`;
		}
		setStyle(inner, "line-height", factor === null ? "" : String(factor));
	}
	function setWholeColor(inner, outer, color) {
		const theme = isThemeTextColor(color);
		if (outer && (theme || isThemeTextColor(outer.style.color))) outer.style.removeProperty("color");
		setStyle(inner, "color", theme ? THEME_TEXT_COLOR : "");
	}
	function setWholeSoften(inner, chain, soften) {
		for (const el of chain) el.style.removeProperty("filter");
		const em = soften ? soften / ((parseFloat(inner.style.fontSize) || 100) / 100) : 0;
		setStyle(inner, "filter", em > 0 && Number.isFinite(em) ? `blur(${Math.round(em * 1e4) / 1e4}em)` : "");
	}
	function applyFeatherPreview(box, width, backgroundColor) {
		if (width === void 0) return;
		const inner = box.querySelector(":scope > .note-box-inner-border");
		for (const el of Array.from(inner?.children ?? [])) {
			const s = el.style;
			if (s?.position === "absolute" && s.zIndex === "-1" && s.boxShadow) s.display = "none";
		}
		if (width && backgroundColor) {
			const round = (n) => Math.round(n * 1e4) / 1e4;
			setStyle(box, "box-shadow", `0 0 ${round(width * 2 / 3)}em ${round(width / 3)}em ${backgroundColor}`);
		} else box.style.removeProperty("box-shadow");
	}
	function applyGradientPreview(box, gradient) {
		if (gradient === void 0) return;
		const inner = box.querySelector(":scope > .note-box-inner-border");
		for (const el of Array.from(inner?.children ?? [])) {
			const s = el.style;
			if (s?.position === "absolute" && s.zIndex === "-1" && s.backgroundImage) s.display = "none";
		}
		if (gradient) {
			setStyle(box, "background-image", gradientImage(gradient));
			setStyle(box, "background-origin", "border-box");
		} else {
			box.style.removeProperty("background-image");
			box.style.removeProperty("background-origin");
		}
	}
	function textHolders(inner) {
		const chain = [];
		let node = inner;
		for (;;) {
			let only = null;
			let more = false;
			for (const child of Array.from(node.childNodes)) {
				if (!/\S/.test(child.textContent ?? "")) continue;
				if (child instanceof HTMLElement && !only) only = child;
				else {
					more = true;
					break;
				}
			}
			if (more || !only) return chain;
			chain.push(only);
			node = only;
		}
	}
	function renderUnconfirmedBox(box, r, body, boxSettings) {
		const result = {
			outOfBounds: false,
			tooLarge: false
		};
		const inner = resetPreviewBox(box, r);
		if (!inner) return result;
		box.classList.add(UNCONFIRMED_CLASS);
		plainNoteText(body).split("\n").forEach((line, i) => {
			if (i > 0) inner.appendChild(document.createElement("br"));
			inner.appendChild(document.createTextNode(line));
		});
		const container = box.closest(".note-container");
		if (boxSettings && container) applyBoxSettings(box, container, boxSettings, result);
		return result;
	}
	function resetPreviewBox(box, r) {
		const inner = box.querySelector(":scope > .note-box-inner-border");
		if (!inner) return null;
		box.classList.remove(...LEVEL_CLASSES, OUT_OF_BOUNDS_CLASS, UNCONFIRMED_CLASS);
		for (const prop of COPY_PROPERTIES) box.style.removeProperty(prop);
		box.style.removeProperty("box-shadow");
		box.style.removeProperty("background-image");
		box.style.removeProperty("background-origin");
		placePreviewBox(box, r);
		inner.replaceChildren();
		inner.removeAttribute("style");
		return inner;
	}
	function normalizeSizes(elements, parentFontSize) {
		for (const el of Array.from(elements)) {
			if (!(el instanceof HTMLElement)) continue;
			const cs = getComputedStyle(el);
			const fontSize = parseFloat(cs.fontSize);
			for (const prop of NORMALIZE_PROPERTIES) setStyle(el, prop, `${(parseFloat(cs.getPropertyValue(prop)) || 0) / fontSize}em`);
			setStyle(el, "font-size", `${100 * fontSize / parentFontSize}%`);
			el.setAttribute("size", "");
			normalizeSizes(el.children, fontSize);
		}
	}
	function permittedStyleValue(prop, attrs) {
		const style = attrs?.getAttribute("style");
		if (!attrs || style === null || style === void 0) return "";
		const re = new RegExp(`(^| )${prop}:`);
		const found = style.split(";").find((v) => re.test(v));
		if (found === void 0) return "";
		const value = (found.trim().split(":")[1] ?? "").trim();
		if (prop === "background-color") return getComputedStyle(attrs).backgroundColor.startsWith("rgba") ? "" : value;
		if (prop === "transform") return FIRST_ROTATE.exec(value)?.[0] ?? "";
		return value;
	}
	function correctRotatedPosition(box, container, result) {
		const cs = getComputedStyle(box);
		const top = parseFloat(cs.top);
		const left = parseFloat(cs.left);
		const width = parseFloat(cs.width);
		const height = parseFloat(cs.height);
		const imageWidth = parseInt(getComputedStyle(container).width, 10);
		const imageHeight = parseInt(getComputedStyle(container).height, 10);
		if (![
			top,
			left,
			width,
			height,
			imageWidth,
			imageHeight
		].every(Number.isFinite)) return;
		const p = rotatedBoxPosition(top, left, rotatedBounds(width, height, parseRotationMatrix(cs.transform)), imageWidth, imageHeight);
		if (p.tooLarge) {
			box.style.transform = "none";
			result.tooLarge = true;
		}
		if (Math.round(left) !== Math.round(p.left) || Math.round(top) !== Math.round(p.top)) {
			box.style.top = `${100 * p.top / imageHeight}%`;
			box.style.left = `${100 * p.left / imageWidth}%`;
			box.classList.add(OUT_OF_BOUNDS_CLASS);
			result.outOfBounds = true;
		}
	}
	function setStyle(el, prop, value) {
		if (value === "") el.style.removeProperty(prop);
		else el.style.setProperty(prop, value);
	}
	function readPaintOrder() {
		const place = new Map();
		Array.from(layerElement?.children ?? [], (el, i) => place.set(el, i));
		const out = new Map();
		for (const [id, box] of boxes) {
			const i = place.get(box);
			if (i !== void 0) out.set(id, i);
		}
		return out;
	}
	function readArticleOrder() {
		return Array.from(document.querySelectorAll("#notes article[data-id]"), (a) => a.dataset.id ?? "");
	}
	function previewOrder(ids, articleOrder) {
		const index = new Map(articleOrder.map((id, i) => [id, i]));
		const listed = ids.filter((id) => index.has(id));
		listed.sort((a, b) => index.get(a) - index.get(b));
		return [...listed, ...ids.filter((id) => !index.has(id))];
	}
	var PREVIEW_ACTIVE_CLASS = "dmna-embed-active";
	var PREVIEW_DIRTY_CLASS = "dmna-embed-dirty";
	var PREVIEW_DELETED_CLASS = "dmna-embed-deleted";
	var PREVIEW_ORIGINAL_CLASS = "dmna-embed-original";
	var PREVIEW_WAITING_CLASS = "dmna-embed-waiting";
	var IDLE_BUDGET_MS = 8;
	var drawn = new Map();
	var pending = new Set();
	var articleIndex = new Map();
	var idle = null;
	var debounced = new Map();
	var originalId = null;
	var override = null;
	function showEmbedPreview() {
		if (isEmbedLayerShown() || !showEmbedLayer()) return;
		readArticles();
		const order = readArticleOrder();
		articleIndex = new Map(order.map((id, i) => [id, i]));
		drawn.clear();
		pending.clear();
		updateEmbedFontScale();
		for (const id of previewOrder([...notes.keys()], order)) {
			const box = addPreviewBox(id);
			if (box) {
				waitForFirstDraw(id, box);
				syncPreviewBox(id);
			}
		}
		scheduleIdleDraw();
	}
	function rebuildEmbedPreview() {
		if (isEmbedLayerShown()) {
			hideEmbedPreview();
			showEmbedPreview();
		}
	}
	function hideEmbedPreview() {
		override = null;
		cancelIdleDraw();
		for (const timer of debounced.values()) clearTimeout(timer);
		debounced.clear();
		cancelSanitizedRequests();
		hideEmbedLayer();
		drawn.clear();
		pending.clear();
		articleIndex = new Map();
	}
	function syncPreviewBox(id) {
		if (!isEmbedLayerShown()) return;
		const note = notes.get(id);
		if (!note) return;
		let box = getPreviewBox(id);
		if (!box) {
			box = addPreviewBox(id, nextBox(id));
			if (!box) return;
			waitForFirstDraw(id, box);
			scheduleIdleDraw();
		}
		setStateClasses(box, id, note);
		const last = drawn.get(id);
		if (pending.has(id) || last && note.domElement?.classList.contains("is-interacting")) {
			placePreviewBox(box, stateFor(id, note.current));
			if (last) last.moved = true;
			return;
		}
		const state = stateFor(id, note.current);
		if (last && !last.moved && sameState(last.state, state)) return;
		draw(id, box, state, last, "after-pause");
	}
	function flushPreviewRequest(id) {
		const timer = debounced.get(id);
		if (timer === void 0) return;
		clearTimeout(timer);
		debounced.delete(id);
		const note = notes.get(id);
		if (note && isEmbedLayerShown()) requestSanitizedHtml(id, note.current);
	}
	function setPreviewOriginal(id) {
		const prev = originalId;
		originalId = id;
		for (const each of [prev, id]) if (each !== null) getPreviewBox(each)?.classList.toggle(PREVIEW_ORIGINAL_CLASS, each === id);
	}
	function setPreviewPatch(id, patch, at = null) {
		setOverride(id, {
			box: patch,
			at: patch ? at : null
		});
	}
	function setPreviewWholePatch(id, patch) {
		setOverride(id, { whole: patch });
	}
	function setPreviewFeather(id, width) {
		setOverride(id, { feather: width });
	}
	function setOverride(id, part) {
		const prev = override;
		if (prev?.id !== id && !part.box && !part.whole && (part.feather ?? null) === null) return;
		const next = {
			...prev?.id === id ? prev : {
				id,
				box: null,
				whole: null,
				at: null,
				feather: null
			},
			...part
		};
		override = next.box || next.whole || next.feather !== null ? next : null;
		for (const target of new Set([prev?.id, override?.id])) if (target) {
			const last = drawn.get(target);
			if (last) last.moved = true;
			syncPreviewBox(target);
		}
	}
	function stateFor(id, state) {
		return override?.id === id && override.at ? {
			...state,
			...override.at
		} : state;
	}
	function textFor(id, text) {
		if (override?.id !== id) return text;
		let out = override.box ? patchBoxAttrs(text, override.box) : text;
		out = override.whole ? patchWholeNoteStyle(out, override.whole) : out;
		if (override.feather !== null) out = patchFeather(out, override.feather || null);
		return out;
	}
	function settingsFor(id, text) {
		return readBoxSettings(textFor(id, text));
	}
	function wholeFor(id, text) {
		return readWholeNoteStyle(textFor(id, text));
	}
	function featherFor(id, text) {
		return readFeather(textFor(id, text));
	}
	function gradientFor(id, text) {
		return readGradient(textFor(id, text));
	}
	function removePreview(id) {
		if (originalId === id) originalId = null;
		if (override?.id === id) override = null;
		removePreviewBox(id);
		drawn.delete(id);
		pending.delete(id);
		clearTimeout(debounced.get(id));
		debounced.delete(id);
	}
	function applySanitizedResult(id, outcome) {
		const note = notes.get(id);
		const box = getPreviewBox(id);
		if (!isEmbedLayerShown() || !note || !box) return;
		if (outcome.body !== note.current.text) return;
		paint(id, box, stateFor(id, note.current), outcome.kind === "html" ? outcome.html : null, outcome.body);
	}
	function updateEmbedFontScale() {
		const layer = isEmbedLayerShown() ? document.getElementById(EMBED_LAYER_ID) : null;
		const container = layer?.parentElement;
		if (!layer || !container) return;
		const largeWidth = parseFloat(container.dataset.largeWidth ?? "");
		const width = parseFloat(getComputedStyle(container).width);
		if (!(largeWidth > 0) || !Number.isFinite(width)) return;
		layer.style.setProperty("--note-font-size", `${width / largeWidth * 100}%`);
	}
	var NOTE_BASE_FONT_PX = 14;
	function imagePxPerNoteEm() {
		const container = document.querySelector(".note-container");
		const largeWidth = parseFloat(container?.dataset.largeWidth ?? "");
		const width = getOriginalWidth();
		return largeWidth > 0 && width > 0 ? NOTE_BASE_FONT_PX * width / largeWidth : NOTE_BASE_FONT_PX;
	}
	function draw(id, box, state, last, ask) {
		const html = knownSanitizedHtml(state.text);
		if (html !== null) {
			clearTimeout(debounced.get(id));
			debounced.delete(id);
			paint(id, box, state, html, state.text);
			return;
		}
		if (!last || last.state.text !== state.text) {
			if (ask === "now") requestSanitizedHtml(id, state);
			else {
				clearTimeout(debounced.get(id));
				debounced.set(id, setTimeout(() => flushPreviewRequest(id), 500));
			}
		}
		const settings = settingsFor(id, state.text);
		const whole = wholeFor(id, state.text);
		const feather = featherFor(id, state.text);
		const gradient = gradientFor(id, state.text);
		if (last && last.html !== null && sameRect$1(last.state, state) && last.box === lookKey(settings, whole, feather, gradient)) {
			last.state = { ...state };
			last.moved = false;
			return;
		}
		paint(id, box, state, last?.html ?? null, last?.htmlBody ?? null, settings, whole, feather, gradient);
	}
	function paint(id, box, state, html, htmlBody, settings = settingsFor(id, state.text), whole = wholeFor(id, state.text), feather = featherFor(id, state.text), gradient = gradientFor(id, state.text)) {
		if (html === null) {
			renderUnconfirmedBox(box, state, state.text, settings);
			applyWholeNoteStyle(box, whole);
			applyFeatherPreview(box, feather, settings.values["background-color"]);
			applyGradientPreview(box, gradient);
		} else if (htmlBody === state.text && override?.id !== id) renderPreviewBox(box, state, html);
		else {
			renderPreviewBox(box, state, html, settings);
			applyWholeNoteStyle(box, whole);
			applyFeatherPreview(box, feather, settings.values["background-color"]);
			applyGradientPreview(box, gradient);
		}
		drawn.set(id, {
			state: { ...state },
			html,
			htmlBody: html === null ? null : htmlBody,
			box: lookKey(settings, whole, feather, gradient),
			moved: false
		});
		pending.delete(id);
		box.classList.remove(PREVIEW_WAITING_CLASS);
	}
	function waitForFirstDraw(id, box) {
		pending.add(id);
		box.classList.add(PREVIEW_WAITING_CLASS);
	}
	function lookKey(settings, whole, feather, gradient) {
		return JSON.stringify([
			settings,
			whole,
			feather ?? null,
			gradient === void 0 ? "custom" : gradient
		]);
	}
	function setStateClasses(box, id, note) {
		box.classList.toggle(PREVIEW_ACTIVE_CLASS, getActiveNoteId() === id);
		box.classList.toggle(PREVIEW_DELETED_CLASS, note.isDeleted);
		box.classList.toggle(PREVIEW_DIRTY_CLASS, isDirty(note));
		box.classList.toggle(PREVIEW_ORIGINAL_CLASS, originalId === id);
	}
	function nextBox(id) {
		const index = articleIndex.get(id);
		const layer = document.getElementById(EMBED_LAYER_ID);
		if (index === void 0 || !layer) return null;
		for (const box of layer.children) {
			const other = articleIndex.get(box.dataset.noteId ?? "");
			if (other === void 0 || other > index) return box;
		}
		return null;
	}
	function sameRect$1(a, b) {
		return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
	}
	function sameState(a, b) {
		return sameRect$1(a, b) && a.text === b.text;
	}
	function scheduleIdleDraw() {
		if (idle !== null || pending.size === 0) return;
		const run = (deadline) => {
			idle = null;
			const start = performance.now();
			const timeLeft = () => Math.min(deadline ? deadline.timeRemaining() : Infinity, IDLE_BUDGET_MS - (performance.now() - start));
			do {
				const id = pending.values().next().value;
				pending.delete(id);
				const note = notes.get(id);
				const box = getPreviewBox(id);
				if (note && box) draw(id, box, stateFor(id, note.current), drawn.get(id), "now");
			} while (pending.size > 0 && timeLeft() > 0);
			scheduleIdleDraw();
		};
		idle = typeof window.requestIdleCallback === "function" ? {
			handle: window.requestIdleCallback(run, { timeout: 200 }),
			viaIdleCallback: true
		} : {
			handle: window.setTimeout(run, 0),
			viaIdleCallback: false
		};
	}
	function cancelIdleDraw() {
		if (idle === null) return;
		if (idle.viaIdleCallback) window.cancelIdleCallback(idle.handle);
		else clearTimeout(idle.handle);
		idle = null;
	}
	var hooks$1 = null;
	function initNoteBox(h) {
		hooks$1 = h;
	}
	function renderNoteBox(noteId, cachedRect) {
		const note = notes.get(noteId);
		if (!note) return;
		let el = note.domElement;
		if (!el) {
			el = createNoteBoxDOM(noteId);
			note.domElement = el;
		}
		let rect;
		if (cachedRect === void 0) {
			const img = getImageElement();
			rect = img ? getImageDisplayRect(img) : null;
		} else rect = cachedRect;
		if (rect) {
			const screen = imageToScreenRect(note.current, rect, getOriginalWidth());
			el.style.display = "";
			el.style.left = `${screen.left}px`;
			el.style.top = `${screen.top}px`;
			el.style.width = `${screen.width}px`;
			el.style.height = `${screen.height}px`;
			const triSize = Math.min(Math.min(screen.width, screen.height) / 6, 8);
			el.style.setProperty("--dmna-triangle-size", `${triSize}px`);
			const sizeRatio = Math.sqrt(Math.min(1, screen.width * screen.height / (rect.width * rect.height)));
			el.style.setProperty("--dmna-box-z", String(100 + Math.round(98 * (1 - sizeRatio))));
		} else el.style.display = "none";
		updateNoteVisuals(noteId);
	}
	function updateAllNoteBoxPositions() {
		const img = getImageElement();
		const rect = img ? getImageDisplayRect(img) : null;
		lastBatchRect = rect;
		for (const id of notes.keys()) renderNoteBox(id, rect);
	}
	var lastBatchRect = null;
	var RECT_EPSILON = .5;
	function sameRect(a, b) {
		if (!a || !b) return a === b;
		return Math.abs(a.left - b.left) < RECT_EPSILON && Math.abs(a.top - b.top) < RECT_EPSILON && Math.abs(a.width - b.width) < RECT_EPSILON && Math.abs(a.height - b.height) < RECT_EPSILON;
	}
	function syncNoteBoxesToImage() {
		if (notes.size === 0) return false;
		const img = getImageElement();
		const rect = img ? getImageDisplayRect(img) : null;
		if (sameRect(rect, lastBatchRect)) return false;
		lastBatchRect = rect;
		for (const id of notes.keys()) renderNoteBox(id, rect);
		return true;
	}
	function removeNoteBoxDOM(noteId) {
		const note = notes.get(noteId);
		if (note && note.domElement) {
			note.domElement.remove();
			note.domElement = null;
		}
	}
	function updateNoteVisuals(noteId) {
		const note = notes.get(noteId);
		if (!note || !note.domElement) return;
		const el = note.domElement;
		el.classList.toggle("is-active", getActiveNoteId() === noteId);
		el.classList.toggle("is-deleted", note.isDeleted);
		el.classList.toggle("is-dirty", isDirty(note));
		hooks$1.onVisualsUpdated(noteId);
	}
	function updateActiveHandleScales() {
		const activeId = getActiveNoteId();
		if (activeId === null) return;
		const note = notes.get(activeId);
		if (!note || !note.domElement) return;
		note.domElement.style.setProperty("--dmna-handle-scale", String(getInvScale()));
	}
	function createNoteBoxDOM(noteId) {
		const el = document.createElement("div");
		el.className = "dmna-note-box";
		el.dataset.noteId = noteId;
		el.addEventListener("click", (e) => {
			if (getMode() !== "active") return;
			e.stopPropagation();
			if (hooks$1.consumeBoxClickSuppression()) return;
			setActiveNote(noteId);
		});
		hooks$1.attachBodyDrag(el, noteId);
		const handleIcons = {
			nw: ["↖", "↖"],
			ne: ["✥", "↗"],
			sw: ["✥", "↙"],
			se: ["↘", "↘"],
			n: ["", "↑"],
			e: ["", "→"],
			s: ["", "↓"],
			w: ["", "←"]
		};
		[
			"nw",
			"ne",
			"sw",
			"se",
			"n",
			"e",
			"s",
			"w"
		].forEach((position) => {
			const h = document.createElement("div");
			h.className = `dmna-handle dmna-handle-${position}`;
			if (position.length === 1) h.classList.add("dmna-handle-edge");
			h.dataset.corner = position;
			[h.dataset.icon, h.dataset.fineIcon] = handleIcons[position];
			hooks$1.attachHandle(h, position, noteId);
			el.appendChild(h);
		});
		document.body.appendChild(el);
		return el;
	}
	function peelWholeElements(text, start, end) {
		const tags = scanTags(text);
		const pairs = matchTagPairs(tags);
		const openAt = new Map();
		tags.forEach((tag, i) => {
			if (tag.kind === "open") openAt.set(tag.start, i);
		});
		for (;;) {
			const o = openAt.get(start);
			const c = o === void 0 ? void 0 : pairs.get(o);
			if (o === void 0 || c === void 0 || tags[c].end !== end) return {
				start,
				end
			};
			if (tags[o].end >= tags[c].start) return {
				start,
				end
			};
			start = tags[o].end;
			end = tags[c].start;
		}
	}
	function readTagStyle(text, tag) {
		const attr = readTagAttributes(text, tag).find((a) => a.name === "style");
		return attr ? new StyleMap(parseStyleAttr(attr.value)) : null;
	}
	function hasOnlyStyle(text, tag) {
		return readTagAttributes(text, tag).every((a) => a.name === "style");
	}
	function rebuildOpenTag(text, tag, style) {
		const attr = readTagAttributes(text, tag).find((a) => a.name === "style");
		let run = text.slice(tag.nameEnd, tag.end - 1);
		if (attr) {
			const from = attr.start - tag.nameEnd;
			run = run.slice(0, from).trimEnd() + run.slice(attr.end - tag.nameEnd);
		}
		run = run.trimEnd();
		const declared = serializeStyleAttr(style);
		return `<${tag.name}${run}${declared ? ` style=${quoteAttr(declared)}` : ""}>`;
	}
	function spanOpenTag(prop, value) {
		return `<span style=${quoteAttr(`${prop}: ${value}`)}>`;
	}
	function applyInside(text, start, end, edits) {
		edits.sort((a, b) => b.from - a.from);
		let next = text;
		let shift = 0;
		for (const e of edits) {
			next = next.slice(0, e.from) + e.insert + next.slice(e.to);
			shift += e.insert.length - (e.to - e.from);
		}
		return {
			text: next,
			start,
			end: end + shift
		};
	}
	function pairsInside(tags, start, end) {
		const inside = [];
		for (const [o, c] of matchTagPairs(tags)) if (tags[o].start >= start && tags[c].end <= end) inside.push([o, c]);
		return inside;
	}
	function clearInnerSpanStyle(text, start, end, prop) {
		const tags = scanTags(text);
		const edits = [];
		for (const [o, c] of pairsInside(tags, start, end)) {
			const open = tags[o];
			const style = open.name === "span" ? readTagStyle(text, open) : null;
			if (!style?.has(prop)) continue;
			const kept = new StyleMap(style);
			kept.delete(prop);
			if (kept.size === 0 && hasOnlyStyle(text, open)) {
				edits.push({
					from: open.start,
					to: open.end,
					insert: ""
				});
				edits.push({
					from: tags[c].start,
					to: tags[c].end,
					insert: ""
				});
			} else edits.push({
				from: open.start,
				to: open.end,
				insert: rebuildOpenTag(text, open, kept)
			});
		}
		return applyInside(text, start, end, edits);
	}
	function unwrapInnerTags(text, start, end, name) {
		const tags = scanTags(text);
		const edits = [];
		for (const [o, c] of pairsInside(tags, start, end)) if (tags[o].name === name) {
			edits.push({
				from: tags[o].start,
				to: tags[o].end,
				insert: ""
			});
			edits.push({
				from: tags[c].start,
				to: tags[c].end,
				insert: ""
			});
		}
		return applyInside(text, start, end, edits);
	}
	function detectOuterLayers(before, after) {
		const layers = [];
		const tags = scanTags(before);
		let bLen = before.length;
		let consumedAfter = 0;
		for (let i = tags.length - 1; i >= 0; i--) {
			const open = tags[i];
			if (open.end !== bLen || open.kind !== "open" || !open.name) break;
			const tag = open.name;
			const expectedClose = `</${tag}>`;
			if (!after.startsWith(expectedClose, consumedAfter)) break;
			const layer = {
				tag,
				attrs: before.slice(open.nameEnd, open.end - 1),
				openStart: open.start,
				openLen: open.end - open.start,
				closeStart: consumedAfter,
				closeLen: expectedClose.length,
				open
			};
			const style = readTagStyle(before, open);
			if (style) layer.styleProps = style;
			layers.push(layer);
			bLen = open.start;
			consumedAfter += expectedClose.length;
		}
		return layers;
	}
	function withoutLayer(edit, layer) {
		const t = edit.text;
		const closeStart = edit.end + layer.closeStart;
		return {
			text: t.slice(0, layer.openStart) + t.slice(layer.openStart + layer.openLen, closeStart) + t.slice(closeStart + layer.closeLen),
			start: edit.start - layer.openLen,
			end: edit.end - layer.openLen
		};
	}
	function withOpenTag(edit, layer, open) {
		const t = edit.text;
		const delta = open.length - layer.openLen;
		return {
			text: t.slice(0, layer.openStart) + open + t.slice(layer.openStart + layer.openLen),
			start: edit.start + delta,
			end: edit.end + delta
		};
	}
	function wrapped(edit, open, close) {
		const t = edit.text;
		return {
			text: t.slice(0, edit.start) + open + t.slice(edit.start, edit.end) + close + t.slice(edit.end),
			start: edit.start + open.length,
			end: edit.end + open.length
		};
	}
	function layersAround(edit) {
		return detectOuterLayers(edit.text.slice(0, edit.start), edit.text.slice(edit.end));
	}
	var loaded = null;
	var failedSrc = null;
	function loadCorsImage(src) {
		if (loaded?.src === src) return loaded.image;
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.decoding = "async";
		const image = new Promise((resolve) => {
			const timer = setTimeout(() => {
				img.removeAttribute("src");
				resolve(null);
			}, REQUEST_TIMEOUT_MS);
			img.src = src;
			img.decode().then(() => {
				clearTimeout(timer);
				resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
			}, () => {
				clearTimeout(timer);
				resolve(null);
			});
		}).then((result) => {
			if (!result) failedSrc = src;
			return result;
		});
		loaded = {
			src,
			image
		};
		return image;
	}
	function corsImageFailed(src) {
		return failedSrc === src;
	}
	function readCoverPixels(image, area, postWidth, postHeight) {
		const sx = image.naturalWidth / postWidth;
		const sy = image.naturalHeight / postHeight;
		const rw = area.w * sx;
		const rh = area.h * sy;
		if (!(rw > 0 && rh > 0)) return null;
		const width = sampleCount(rw);
		const height = sampleCount(rh);
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) return null;
		ctx.imageSmoothingEnabled = false;
		ctx.translate(width / 2, height / 2);
		ctx.scale(width / rw, height / rh);
		ctx.rotate(-area.angle);
		ctx.translate(-(area.x + area.w / 2) * sx, -(area.y + area.h / 2) * sy);
		try {
			ctx.drawImage(image, 0, 0);
			return ctx.getImageData(0, 0, width, height);
		} catch {
			if (loaded) failedSrc = loaded.src;
			return null;
		}
	}
	function sampleCount(px) {
		return Math.max(1, Math.min(96, Math.round(px)));
	}
	var CLEAR_SPOT = "clear";
	var OPAQUE_ENOUGH = 128;
	function readPointColor(area) {
		const { data, width, height } = area;
		const reds = [];
		const greens = [];
		const blues = [];
		let clear = 0;
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
			const k = (y * width + x) * 4;
			const u = (x + .5) / width * 2 - 1;
			const v = (y + .5) / height * 2 - 1;
			if (u * u + v * v > 1) continue;
			if (data[k + 3] < OPAQUE_ENOUGH) {
				clear++;
				continue;
			}
			reds.push(data[k]);
			greens.push(data[k + 1]);
			blues.push(data[k + 2]);
		}
		if (clear > reds.length) return CLEAR_SPOT;
		if (reds.length === 0) return null;
		return "#" + (median(reds) << 16 | median(greens) << 8 | median(blues)).toString(16).padStart(6, "0");
	}
	function median(values) {
		values.sort((a, b) => a - b);
		return values[values.length >> 1];
	}
	var MSG_EYEDROP_NO_IMAGE = "⚠️ Couldn't read the image — use HEX or a swatch";
	var LAYER_ID = "dmna-eyedrop-layer";
	var SVG_NS$6 = "http://www.w3.org/2000/svg";
	var waiting = null;
	var busy = false;
	function imageSource() {
		const img = getImageElement();
		return img instanceof HTMLImageElement ? img.currentSrc || img.src || null : null;
	}
	function canEyedropImage() {
		const src = imageSource();
		return src !== null && !corsImageFailed(src);
	}
	function isImageEyedropWaiting() {
		return waiting !== null;
	}
	function isImageEyedropBusy() {
		return busy;
	}
	function isEyedropTarget(target) {
		return target instanceof Element && target.id === LAYER_ID;
	}
	function startImageEyedrop(request) {
		const src = imageSource();
		const container = document.querySelector(".note-container");
		if (busy || !src) return false;
		endImageEyedrop();
		if (!container || corsImageFailed(src)) {
			showToast(MSG_EYEDROP_NO_IMAGE, "warning");
			return false;
		}
		const layer = document.createElement("div");
		layer.id = LAYER_ID;
		layer.addEventListener("pointerdown", (e) => e.stopPropagation());
		layer.addEventListener("mousedown", (e) => e.preventDefault());
		layer.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			pickAt(e.clientX, e.clientY);
		});
		container.appendChild(layer);
		const view = request.originalView ?? null;
		waiting = {
			request,
			src,
			layer,
			originalWas: view?.isOn() ?? false
		};
		view?.set(true);
		setButton(request.button, "is-on", true);
		showToast(request.message, "info");
		loadCorsImage(src).then((image) => {
			if (!image && waiting?.src === src) {
				endImageEyedrop();
				showToast(MSG_EYEDROP_NO_IMAGE, "warning");
			}
		});
		return true;
	}
	function endImageEyedrop() {
		const w = waiting;
		if (!w) return;
		waiting = null;
		w.layer.remove();
		setButton(w.request.button, "is-on", false);
		if (!w.originalWas) w.request.originalView?.set(false);
		w.request.onEnd?.();
	}
	async function pickAt(clientX, clientY) {
		const w = waiting;
		const img = getImageElement();
		const postWidth = getOriginalWidth();
		const postHeight = getOriginalHeight();
		if (!w || !img || !postWidth || !postHeight) return;
		const rect = img.getBoundingClientRect();
		const fx = (clientX - rect.left) / rect.width;
		const fy = (clientY - rect.top) / rect.height;
		if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return;
		const { request } = w;
		waiting = null;
		w.layer.remove();
		setButton(request.button, "is-on", false);
		if (!w.originalWas) request.originalView?.set(false);
		const scale = window.visualViewport?.scale || 1;
		const radius = Math.max(3 / scale * (postWidth / rect.width), .5);
		busy = true;
		setButton(request.button, "is-busy", true);
		const image = await loadCorsImage(w.src);
		busy = false;
		setButton(request.button, "is-busy", false);
		if (request.stillWanted && !request.stillWanted()) {
			request.onEnd?.();
			return;
		}
		const sw = Math.min(radius * 2, postWidth);
		const sh = Math.min(radius * 2, postHeight);
		const clamp = (v, max) => Math.max(0, Math.min(v, max));
		const pixels = image ? readCoverPixels(image, {
			x: clamp(fx * postWidth - sw / 2, postWidth - sw),
			y: clamp(fy * postHeight - sh / 2, postHeight - sh),
			w: sw,
			h: sh,
			angle: 0
		}, postWidth, postHeight) : null;
		const color = pixels ? readPointColor(pixels) : null;
		if (!color) showToast(MSG_EYEDROP_NO_IMAGE, "warning");
		else request.onColor(color);
		request.onEnd?.();
	}
	function setButton(button, state, on) {
		if (!button) return;
		button.classList.toggle(state, on);
		button.setAttribute(state === "is-on" ? "aria-pressed" : "aria-busy", String(on));
	}
	function createEyedropIcon() {
		const svg = svgEl$1("svg", {
			class: "dmna-eyedrop-icon",
			viewBox: "0 0 24 24",
			width: 22,
			height: 22,
			"aria-hidden": "true",
			focusable: "false",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": 1.8,
			"stroke-linecap": "round",
			"stroke-linejoin": "round"
		});
		const g = svgEl$1("g", { transform: "rotate(45 12 12)" });
		g.appendChild(svgEl$1("path", { d: "M9.5 7 V4.5 A2.5 2.5 0 0 1 14.5 4.5 V7" }));
		g.appendChild(svgEl$1("path", { d: "M7.5 7 H16.5" }));
		g.appendChild(svgEl$1("path", { d: "M10.25 7 V16.5 L12 20.5 L13.75 16.5 V7" }));
		svg.appendChild(g);
		return svg;
	}
	function svgEl$1(tag, attrs) {
		const el = document.createElementNS(SVG_NS$6, tag);
		for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
		return el;
	}
	function listenDocumentTap(onTap) {
		let startX = 0;
		let startY = 0;
		let tracking = false;
		let dragged = false;
		const onPointerDown = (e) => {
			startX = e.clientX;
			startY = e.clientY;
			tracking = true;
			dragged = false;
		};
		const onPointerMove = (e) => {
			if (!tracking || dragged) return;
			const vv = window.visualViewport;
			const visScale = vv ? vv.scale : 1;
			const dx = e.clientX - startX;
			const dy = e.clientY - startY;
			if (Math.hypot(dx, dy) * visScale > 5) dragged = true;
		};
		const onPointerUp = (e) => {
			if (tracking && !dragged) onTap(e);
			tracking = false;
			dragged = false;
		};
		const onPointerCancel = () => {
			tracking = false;
			dragged = false;
		};
		document.addEventListener("pointerdown", onPointerDown, true);
		document.addEventListener("pointermove", onPointerMove, true);
		document.addEventListener("pointerup", onPointerUp, true);
		document.addEventListener("pointercancel", onPointerCancel, true);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown, true);
			document.removeEventListener("pointermove", onPointerMove, true);
			document.removeEventListener("pointerup", onPointerUp, true);
			document.removeEventListener("pointercancel", onPointerCancel, true);
		};
	}
	var SWATCHES$2 = [
		"#000000",
		"#FFFFFF",
		"#E53935",
		"#EC407A",
		"#AB47BC",
		"#5C6BC0",
		"#1E88E5",
		"#00ACC1",
		"#43A047",
		"#9CCC65",
		"#FDD835",
		"#FB8C00",
		"#8D6E63",
		"#757575"
	];
	var THICKNESS_OPTIONS = [
		1,
		2,
		3
	];
	var SIDES = [
		"top",
		"right",
		"bottom",
		"left"
	];
	var modalElement$3 = null;
	var overlayElement$3 = null;
	var hexInput$2 = null;
	var applyButton$1 = null;
	var eyedropButton$2 = null;
	var eyedropWaiting$1 = false;
	var advancedSection = null;
	var advancedToggle = null;
	var customNote = null;
	var thicknessButtons = new Map();
	var sideCheckboxes = new Map();
	var onConfirmCallback$3 = null;
	var onPreviewCallback = null;
	var shapeChanged = false;
	var writtenColor = null;
	var shapePending = false;
	var isShown$4 = false;
	var isAdvancedOpen = false;
	var selectedThickness = 1;
	var suppressNextClick$3 = false;
	function buildTextShadow(color) {
		const t = selectedThickness;
		const activeSides = [];
		for (const s of SIDES) if (sideCheckboxes.get(s)?.checked) activeSides.push(s);
		if (activeSides.length === 0) return "";
		return activeSides.map((side) => {
			switch (side) {
				case "top": return `0 -${t}px 0 ${color}`;
				case "right": return `${t}px 0 0 ${color}`;
				case "bottom": return `0 ${t}px 0 ${color}`;
				case "left": return `-${t}px 0 0 ${color}`;
			}
		}).join(", ");
	}
	function refreshApplyState$1() {
		if (!applyButton$1 || !hexInput$2) return;
		const valid = normalizeHex(hexInput$2.value) !== null;
		applyButton$1.disabled = !valid;
		hexInput$2.classList.toggle("is-invalid", !valid && hexInput$2.value !== "");
	}
	function setAdvancedOpen(open) {
		isAdvancedOpen = open;
		if (advancedSection) advancedSection.classList.toggle("is-open", open);
		if (advancedToggle) advancedToggle.textContent = open ? "Advanced ▴" : "Advanced ▾";
	}
	function setThickness(t, shown = true) {
		selectedThickness = t;
		for (const [thickness, btn] of thicknessButtons) btn.classList.toggle("is-active", shown && thickness === t);
		if (shown && customNote) customNote.hidden = true;
	}
	function resetState() {
		if (!hexInput$2 || !applyButton$1) return;
		hexInput$2.value = "";
		hexInput$2.classList.remove("is-invalid");
		applyButton$1.disabled = true;
		setAdvancedOpen(false);
		setThickness(1);
		for (const cb of sideCheckboxes.values()) cb.checked = true;
		shapeChanged = false;
		writtenColor = null;
		shapePending = false;
	}
	function onShapeChanged() {
		shapeChanged = true;
		const color = hexInput$2 ? normalizeHex(hexInput$2.value) : null;
		if (!onPreviewCallback || !color) {
			shapePending = true;
			return;
		}
		const shadow = buildTextShadow(color);
		onPreviewCallback(shadow ? {
			color,
			textShadow: shadow,
			shapeChanged: true
		} : null);
		writtenColor = color;
		shapePending = false;
	}
	function fillFrom(current) {
		if (!hexInput$2) return;
		if (current.color) {
			hexInput$2.value = current.color.toUpperCase();
			writtenColor = normalizeHex(hexInput$2.value);
			refreshApplyState$1();
		}
		if (!current.shape) {
			setThickness(1, false);
			if (customNote) customNote.hidden = false;
			setAdvancedOpen(true);
			return;
		}
		const { thickness, sides } = current.shape;
		setThickness(thickness);
		for (const [side, cb] of sideCheckboxes) cb.checked = sides.includes(side);
		setAdvancedOpen(thickness !== 1 || sides.length !== SIDES.length);
	}
	function hideStrokePicker() {
		if (!modalElement$3 || !overlayElement$3) return;
		if (eyedropWaiting$1) endImageEyedrop();
		modalElement$3.classList.remove("show");
		overlayElement$3.classList.remove("show");
		isShown$4 = false;
		onConfirmCallback$3 = null;
		onPreviewCallback = null;
	}
	function closeStrokePicker() {
		if (!isShown$4) return;
		const color = hexInput$2 ? normalizeHex(hexInput$2.value) : null;
		if (color && (shapePending || color.toLowerCase() !== writtenColor?.toLowerCase())) {
			commitStroke(color);
			return;
		}
		hideStrokePicker();
		restoreTextareaSelection$3();
	}
	function commitStroke(color) {
		const shadow = buildTextShadow(color);
		const callback = onConfirmCallback$3;
		hideStrokePicker();
		if (callback && shadow) callback({
			color,
			textShadow: shadow,
			shapeChanged
		});
		else restoreTextareaSelection$3();
	}
	function commitRemove() {
		const callback = onConfirmCallback$3;
		hideStrokePicker();
		if (callback) callback(null);
		else restoreTextareaSelection$3();
	}
	function restoreTextareaSelection$3() {
		const ta = getPopoverInputElement();
		if (!ta) return;
		ta.focus();
		ta.setSelectionRange(ta.selectionStart, ta.selectionEnd);
	}
	function onOutsideTap$3(e) {
		if (!isShown$4 || !modalElement$3) return;
		const target = e.target;
		if (!target) return;
		if (modalElement$3.contains(target)) return;
		if (isEyedropTarget(target)) return;
		if (target.closest(".dmna-style-color-text, .dmna-style-color-stroke, .dmna-style-color-bg")) return;
		closeStrokePicker();
		const notePop = document.getElementById("dmna-popover");
		const stylePop = document.getElementById("dmna-style-popover");
		const inNote = !!notePop?.contains(target);
		const inStyle = !!stylePop?.contains(target);
		if (!inNote && !inStyle) {
			e.preventDefault();
			e.stopPropagation();
			suppressNextClick$3 = true;
			window.setTimeout(() => {
				suppressNextClick$3 = false;
			}, 500);
		}
	}
	function onOutsideClick$3(e) {
		if (!suppressNextClick$3) return;
		suppressNextClick$3 = false;
		e.preventDefault();
		e.stopPropagation();
	}
	function handleHexApply$1() {
		if (!hexInput$2) return;
		const color = normalizeHex(hexInput$2.value);
		if (!color) return;
		commitStroke(color);
	}
	function createStrokePicker() {
		if (modalElement$3 && overlayElement$3) return;
		const host = document.getElementById("dmna-popover");
		if (!host) return;
		const overlay = buildOverlay();
		const modal = document.createElement("div");
		modal.id = "dmna-stroke-modal";
		modal.appendChild(buildSwatchGrid());
		const { row: inputRow, input, apply } = buildInputRow();
		modal.appendChild(inputRow);
		const toggle = pressButton(() => setAdvancedOpen(!isAdvancedOpen));
		toggle.id = "dmna-stroke-advanced-toggle";
		modal.appendChild(toggle);
		const advanced = document.createElement("div");
		advanced.id = "dmna-stroke-advanced";
		advanced.appendChild(buildThicknessRow());
		advanced.appendChild(buildSidesRow());
		const custom = document.createElement("div");
		custom.className = "dmna-stroke-custom";
		custom.textContent = "Custom stroke — kept unless you change it here";
		custom.hidden = true;
		advanced.appendChild(custom);
		customNote = custom;
		modal.appendChild(advanced);
		host.appendChild(overlay);
		host.appendChild(modal);
		overlayElement$3 = overlay;
		modalElement$3 = modal;
		hexInput$2 = input;
		applyButton$1 = apply;
		advancedSection = advanced;
		advancedToggle = toggle;
		setThickness(1);
		setAdvancedOpen(false);
		listenDocumentTap(onOutsideTap$3);
		document.addEventListener("click", onOutsideClick$3, true);
	}
	function pressButton(onPress) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.addEventListener("mousedown", (e) => e.preventDefault());
		btn.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			onPress();
		});
		return btn;
	}
	function buildOverlay() {
		const overlay = document.createElement("div");
		overlay.id = "dmna-stroke-overlay";
		overlay.addEventListener("mousedown", (e) => {
			e.preventDefault();
			e.stopPropagation();
		});
		overlay.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			closeStrokePicker();
		});
		return overlay;
	}
	function buildSwatchGrid() {
		const grid = document.createElement("div");
		grid.id = "dmna-stroke-swatches";
		for (const hex of SWATCHES$2) {
			const sw = pressButton(() => commitStroke(hex));
			sw.className = "dmna-color-swatch";
			sw.style.background = hex;
			sw.dataset.color = hex;
			sw.setAttribute("aria-label", `Pick ${hex} stroke`);
			grid.appendChild(sw);
		}
		return grid;
	}
	function buildInputRow() {
		const row = document.createElement("div");
		row.id = "dmna-stroke-input-row";
		const transparent = pressButton(commitRemove);
		transparent.className = "dmna-color-swatch dmna-color-swatch-transparent";
		transparent.dataset.color = "transparent";
		transparent.setAttribute("aria-label", "Remove stroke");
		row.appendChild(transparent);
		const eye = createPickerEyedrop("dmna-stroke-eyedrop", toggleEyedrop$1);
		row.appendChild(eye);
		eyedropButton$2 = eye;
		const input = document.createElement("input");
		input.type = "text";
		input.id = "dmna-stroke-hex";
		input.placeholder = "#RRGGBB";
		input.autocomplete = "off";
		input.spellcheck = false;
		input.maxLength = 7;
		input.addEventListener("input", refreshApplyState$1);
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
				e.preventDefault();
				e.stopPropagation();
				handleHexApply$1();
			}
		});
		row.appendChild(input);
		const apply = pressButton(handleHexApply$1);
		apply.id = "dmna-stroke-apply";
		apply.textContent = "✔";
		apply.setAttribute("aria-label", "Apply HEX stroke color");
		apply.disabled = true;
		row.appendChild(apply);
		return {
			row,
			input,
			apply
		};
	}
	function advancedRow(label, group) {
		const row = document.createElement("div");
		row.className = "dmna-stroke-advanced-row";
		const span = document.createElement("span");
		span.className = "dmna-stroke-advanced-label";
		span.textContent = label;
		row.appendChild(span);
		row.appendChild(group);
		return row;
	}
	function buildThicknessRow() {
		const group = document.createElement("div");
		group.className = "dmna-stroke-thickness-group";
		for (const t of THICKNESS_OPTIONS) {
			const btn = pressButton(() => {
				setThickness(t);
				onShapeChanged();
			});
			btn.className = "dmna-stroke-thickness-btn";
			btn.textContent = `${t}px`;
			btn.dataset.thickness = String(t);
			thicknessButtons.set(t, btn);
			group.appendChild(btn);
		}
		return advancedRow("Thickness", group);
	}
	function buildSidesRow() {
		const group = document.createElement("div");
		group.className = "dmna-stroke-sides-group";
		for (const side of SIDES) {
			const lbl = document.createElement("label");
			lbl.className = "dmna-stroke-side-label";
			const cb = document.createElement("input");
			cb.type = "checkbox";
			cb.checked = true;
			cb.dataset.side = side;
			cb.addEventListener("mousedown", (e) => e.preventDefault());
			cb.addEventListener("change", () => {
				setThickness(selectedThickness);
				onShapeChanged();
			});
			sideCheckboxes.set(side, cb);
			lbl.appendChild(cb);
			const txt = document.createElement("span");
			txt.textContent = side;
			lbl.appendChild(txt);
			group.appendChild(lbl);
		}
		return advancedRow("Sides", group);
	}
	function showStrokePicker(onConfirm, current = null, onPreview = null) {
		hideColorPicker();
		hideLinkPopover();
		hideRubyPopover();
		createStrokePicker();
		if (!modalElement$3 || !overlayElement$3 || !hexInput$2) return;
		resetState();
		if (customNote) customNote.hidden = true;
		if (current) fillFrom(current);
		if (eyedropButton$2) eyedropButton$2.disabled = !canEyedropImage();
		onConfirmCallback$3 = onConfirm;
		onPreviewCallback = onPreview;
		overlayElement$3.classList.add("show");
		modalElement$3.classList.add("show");
		isShown$4 = true;
		modalElement$3.scrollTop = isAdvancedOpen ? modalElement$3.scrollHeight : 0;
		hexInput$2.focus({ preventScroll: true });
		hexInput$2.select();
	}
	function isStrokePickerShown() {
		return isShown$4;
	}
	function toggleEyedrop$1() {
		if (eyedropWaiting$1) {
			endImageEyedrop();
			return;
		}
		if (!eyedropButton$2 || !hexInput$2) return;
		eyedropWaiting$1 = startPickerEyedrop({
			button: eyedropButton$2,
			hex: hexInput$2,
			isOpen: () => isShown$4,
			onFilled: refreshApplyState$1,
			onEnd: () => {
				eyedropWaiting$1 = false;
			}
		});
	}
	var modalElement$2 = null;
	var overlayElement$2 = null;
	var readingInput = null;
	var onConfirmCallback$2 = null;
	var isShown$3 = false;
	var suppressNextClick$2 = false;
	function hideRubyPopover() {
		if (!modalElement$2 || !overlayElement$2) return;
		modalElement$2.classList.remove("show");
		overlayElement$2.classList.remove("show");
		isShown$3 = false;
		onConfirmCallback$2 = null;
	}
	function restoreTextareaSelection$2() {
		const ta = getPopoverInputElement();
		if (!ta) return;
		ta.focus();
		ta.setSelectionRange(ta.selectionStart, ta.selectionEnd);
	}
	function handleConfirm$1() {
		if (!readingInput) return;
		const reading = readingInput.value.trim();
		const callback = onConfirmCallback$2;
		hideRubyPopover();
		if (reading && callback) callback(reading);
		else restoreTextareaSelection$2();
	}
	function handleCancel$2() {
		hideRubyPopover();
		restoreTextareaSelection$2();
	}
	function onOutsideTap$2(e) {
		if (!isShown$3 || !modalElement$2) return;
		const target = e.target;
		if (!target) return;
		if (modalElement$2.contains(target)) return;
		if (target.closest(".dmna-style-btn-ruby")) return;
		hideRubyPopover();
		restoreTextareaSelection$2();
		const notePop = document.getElementById("dmna-popover");
		const stylePop = document.getElementById("dmna-style-popover");
		const inNote = !!notePop?.contains(target);
		const inStyle = !!stylePop?.contains(target);
		if (!inNote && !inStyle) {
			e.preventDefault();
			e.stopPropagation();
			suppressNextClick$2 = true;
			window.setTimeout(() => {
				suppressNextClick$2 = false;
			}, 500);
		}
	}
	function onOutsideClick$2(e) {
		if (!suppressNextClick$2) return;
		suppressNextClick$2 = false;
		e.preventDefault();
		e.stopPropagation();
	}
	function createRubyPopover() {
		if (modalElement$2 && overlayElement$2) return;
		const host = document.getElementById("dmna-popover");
		if (!host) return;
		const overlay = document.createElement("div");
		overlay.id = "dmna-ruby-overlay";
		overlay.addEventListener("mousedown", (e) => {
			e.preventDefault();
			e.stopPropagation();
		});
		overlay.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			handleCancel$2();
		});
		const modal = document.createElement("div");
		modal.id = "dmna-ruby-modal";
		const input = document.createElement("input");
		input.type = "text";
		input.id = "dmna-ruby-modal-input";
		input.placeholder = "Reading (furigana)";
		input.autocomplete = "off";
		input.spellcheck = false;
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
				e.preventDefault();
				e.stopPropagation();
				handleConfirm$1();
			}
		});
		modal.appendChild(input);
		const confirmBtn = document.createElement("button");
		confirmBtn.type = "button";
		confirmBtn.id = "dmna-ruby-modal-confirm";
		confirmBtn.textContent = "✔";
		confirmBtn.setAttribute("aria-label", "Confirm reading");
		confirmBtn.addEventListener("mousedown", (e) => e.preventDefault());
		confirmBtn.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			handleConfirm$1();
		});
		modal.appendChild(confirmBtn);
		host.appendChild(overlay);
		host.appendChild(modal);
		overlayElement$2 = overlay;
		modalElement$2 = modal;
		readingInput = input;
		listenDocumentTap(onOutsideTap$2);
		document.addEventListener("click", onOutsideClick$2, true);
	}
	function showRubyPopover(onConfirm) {
		hideColorPicker();
		hideLinkPopover();
		hideStrokePicker();
		createRubyPopover();
		if (!modalElement$2 || !overlayElement$2 || !readingInput) return;
		readingInput.value = "";
		onConfirmCallback$2 = onConfirm;
		overlayElement$2.classList.add("show");
		modalElement$2.classList.add("show");
		isShown$3 = true;
		readingInput.focus();
	}
	function isRubyPopoverShown() {
		return isShown$3;
	}
	var modalElement$1 = null;
	var overlayElement$1 = null;
	var urlInput = null;
	var onConfirmCallback$1 = null;
	var isShown$2 = false;
	var suppressNextClick$1 = false;
	var DANBOORU_HOST_RE = /^https?:\/\/danbooru\.donmai\.us/i;
	var SCHEME_PART_RE = /^[^/?#]*/;
	var ALLOWED_SCHEME_RE = /^https?:/i;
	function dropUrlControls(input) {
		let out = "";
		for (const ch of input) {
			const code = ch.charCodeAt(0);
			if (code > 31 && code !== 127) out += ch;
		}
		return out;
	}
	function normalizeUrl(input) {
		const url = dropUrlControls(input).trim().replace(DANBOORU_HOST_RE, "").replace(/[<>"]/g, "");
		const schemePart = SCHEME_PART_RE.exec(url)?.[0] ?? "";
		if (schemePart.includes("&")) return "";
		if (schemePart.includes(":") && !ALLOWED_SCHEME_RE.test(url)) return "";
		return url;
	}
	function hideLinkPopover() {
		if (!modalElement$1 || !overlayElement$1) return;
		modalElement$1.classList.remove("show");
		overlayElement$1.classList.remove("show");
		isShown$2 = false;
		onConfirmCallback$1 = null;
	}
	function restoreTextareaSelection$1() {
		const ta = getPopoverInputElement();
		if (!ta) return;
		ta.focus();
		ta.setSelectionRange(ta.selectionStart, ta.selectionEnd);
	}
	function handleConfirm() {
		if (!urlInput) return;
		const url = normalizeUrl(urlInput.value);
		const callback = onConfirmCallback$1;
		hideLinkPopover();
		if (url && callback) callback(url);
		else restoreTextareaSelection$1();
	}
	function handleCancel$1() {
		hideLinkPopover();
		restoreTextareaSelection$1();
	}
	function onOutsideTap$1(e) {
		if (!isShown$2 || !modalElement$1) return;
		const target = e.target;
		if (!target) return;
		if (modalElement$1.contains(target)) return;
		if (target.closest(".dmna-style-btn-link")) return;
		hideLinkPopover();
		restoreTextareaSelection$1();
		const notePop = document.getElementById("dmna-popover");
		const stylePop = document.getElementById("dmna-style-popover");
		const inNote = !!notePop?.contains(target);
		const inStyle = !!stylePop?.contains(target);
		if (!inNote && !inStyle) {
			e.preventDefault();
			e.stopPropagation();
			suppressNextClick$1 = true;
			window.setTimeout(() => {
				suppressNextClick$1 = false;
			}, 500);
		}
	}
	function onOutsideClick$1(e) {
		if (!suppressNextClick$1) return;
		suppressNextClick$1 = false;
		e.preventDefault();
		e.stopPropagation();
	}
	function createLinkPopover() {
		if (modalElement$1 && overlayElement$1) return;
		const host = document.getElementById("dmna-popover");
		if (!host) return;
		const overlay = document.createElement("div");
		overlay.id = "dmna-link-overlay";
		overlay.addEventListener("mousedown", (e) => {
			e.preventDefault();
			e.stopPropagation();
		});
		overlay.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			handleCancel$1();
		});
		const modal = document.createElement("div");
		modal.id = "dmna-link-modal";
		const input = document.createElement("input");
		input.type = "url";
		input.id = "dmna-link-modal-input";
		input.placeholder = "Paste link URL";
		input.autocomplete = "off";
		input.spellcheck = false;
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
				e.preventDefault();
				e.stopPropagation();
				handleConfirm();
			}
		});
		modal.appendChild(input);
		const confirmBtn = document.createElement("button");
		confirmBtn.type = "button";
		confirmBtn.id = "dmna-link-modal-confirm";
		confirmBtn.textContent = "✔";
		confirmBtn.setAttribute("aria-label", "Confirm link");
		confirmBtn.addEventListener("mousedown", (e) => e.preventDefault());
		confirmBtn.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			handleConfirm();
		});
		modal.appendChild(confirmBtn);
		host.appendChild(overlay);
		host.appendChild(modal);
		overlayElement$1 = overlay;
		modalElement$1 = modal;
		urlInput = input;
		listenDocumentTap(onOutsideTap$1);
		document.addEventListener("click", onOutsideClick$1, true);
	}
	function showLinkPopover(onConfirm) {
		hideColorPicker();
		hideStrokePicker();
		hideRubyPopover();
		createLinkPopover();
		if (!modalElement$1 || !overlayElement$1 || !urlInput) return;
		urlInput.value = "";
		onConfirmCallback$1 = onConfirm;
		overlayElement$1.classList.add("show");
		modalElement$1.classList.add("show");
		isShown$2 = true;
		urlInput.focus();
	}
	function isLinkPopoverShown() {
		return isShown$2;
	}
	function mapSelectionThroughEdit(before, after, start, end) {
		if (before === after) return [start, end];
		const limit = Math.min(before.length, after.length);
		let head = 0;
		while (head < limit && before[head] === after[head]) head++;
		let tail = 0;
		while (tail < limit - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
		const oldMid = before.slice(head, before.length - tail);
		const newMid = after.slice(head, after.length - tail);
		let shift = null;
		if (oldMid && newMid.includes(oldMid)) shift = newMid.indexOf(oldMid);
		else if (newMid && oldMid.includes(newMid)) shift = -oldMid.indexOf(newMid);
		const midEnd = before.length - tail;
		const grown = after.length - before.length;
		const map = (offset, preferTail) => {
			if (offset < head) return offset;
			if (offset > midEnd) return offset + grown;
			if (shift !== null) {
				const at = offset - head + shift;
				return head + Math.max(0, Math.min(newMid.length, at));
			}
			if (offset === head && offset === midEnd) return preferTail ? offset + grown : offset;
			if (offset === head) return head;
			if (offset === midEnd) return offset + grown;
			return (offset - head) * 2 < oldMid.length ? head : head + newMid.length;
		};
		const a = map(start, start !== end);
		const b = map(end, false);
		return [Math.min(a, b), Math.max(a, b)];
	}
	var DEFAULT_FROM = "#ffffff";
	var SECOND_COLOR_MIX = .35;
	var PAD = [
		{
			h: -1,
			v: -1,
			glyph: "↖"
		},
		{
			h: 0,
			v: -1,
			glyph: "↑"
		},
		{
			h: 1,
			v: -1,
			glyph: "↗"
		},
		{
			h: -1,
			v: 0,
			glyph: "←"
		},
		{
			h: 0,
			v: 0,
			glyph: "◎"
		},
		{
			h: 1,
			v: 0,
			glyph: "→"
		},
		{
			h: -1,
			v: 1,
			glyph: "↙"
		},
		{
			h: 0,
			v: 1,
			glyph: "↓"
		},
		{
			h: 1,
			v: 1,
			glyph: "↘"
		}
	];
	var NOTE_CUSTOM$5 = "custom gradient";
	var TOGGLE_TITLE = "Gradient: two colors across the box";
	var TOGGLE_TITLE_PAGE = "Not with the page background: pick a box color first";
	var els$8 = null;
	var writeText$10 = null;
	var onStopChanged = null;
	var stop = "from";
	function createBoxGradientRow(pane, line, write, stopChanged) {
		writeText$10 = write;
		onStopChanged = stopChanged;
		const toggle = button$1("dmna-gradient-toggle", "Gradient");
		toggle.title = TOGGLE_TITLE;
		toggle.setAttribute("aria-pressed", "false");
		const icon = document.createElement("span");
		icon.className = "dmna-gradient-icon";
		toggle.appendChild(icon);
		toggle.addEventListener("click", onToggle);
		line.prepend(toggle);
		const group = document.createElement("div");
		group.className = "dmna-gradient-stops";
		const from = button$1("dmna-gradient-stop", "First color");
		from.dataset.stop = "from";
		from.title = "First color: the swatches and HEX change it";
		const to = button$1("dmna-gradient-stop", "Second color");
		to.dataset.stop = "to";
		to.title = "Second color: the swatches and HEX change it";
		for (const b of [from, to]) b.addEventListener("click", () => pickStop(b.dataset.stop));
		const direction = button$1("dmna-gradient-dir", "Direction");
		direction.title = "Which way the second color goes";
		direction.setAttribute("aria-expanded", "false");
		direction.addEventListener("click", () => setPadOpen(!isPadOpen()));
		const swap = button$1("dmna-gradient-swap", "Swap the colors");
		swap.title = "Swap the two colors";
		swap.textContent = "⇄";
		swap.addEventListener("click", onSwap);
		group.append(from, to, direction, swap);
		const note = document.createElement("span");
		note.className = "dmna-gradient-note";
		note.textContent = NOTE_CUSTOM$5;
		note.title = "A gradient written another way — edit it in the text";
		line.append(group, note);
		const pad = document.createElement("div");
		pad.className = "dmna-gradient-pad";
		pad.hidden = true;
		pad.setAttribute("role", "group");
		pad.setAttribute("aria-label", "Gradient direction");
		for (const cell of PAD) {
			const b = button$1("dmna-gradient-cell", cellLabel(cell));
			b.dataset.h = String(cell.h);
			b.dataset.v = String(cell.v);
			b.textContent = cell.glyph;
			b.title = cellLabel(cell);
			b.addEventListener("click", () => onDirection({
				h: cell.h,
				v: cell.v
			}));
			pad.appendChild(b);
		}
		pane.appendChild(pad);
		els$8 = {
			pane,
			toggle,
			from,
			to,
			direction,
			swap,
			note,
			pad
		};
	}
	function button$1(className, label) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = className;
		b.setAttribute("aria-label", label);
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
		});
		return b;
	}
	function cellLabel({ h, v }) {
		if (h === 0 && v === 0) return "From the middle out";
		return `Toward the ${[...v ? [v < 0 ? "top" : "bottom"] : [], ...h ? [h < 0 ? "left" : "right"] : []].join(" ")}`;
	}
	function active() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!note) return null;
		const text = note.current.text;
		return {
			text,
			deleted: note.isDeleted,
			gradient: readGradient(text)
		};
	}
	function gradientStopColor(text) {
		const gradient = readGradient(text);
		return gradient ? gradient[stop] : null;
	}
	function withStopColor(text, color) {
		const gradient = readGradient(text);
		if (!gradient) return null;
		return patchBoxAttrs(text, { gradient: {
			...gradient,
			[stop]: color
		} });
	}
	function refreshBoxGradientRow(noteChanged = false) {
		if (noteChanged) {
			stop = "from";
			setPadOpen(false);
		}
		const now = active();
		if (!els$8 || !now || getEmbedRow() !== "color") {
			setPadOpen(false);
			return;
		}
		const { gradient, deleted } = now;
		const on = !!gradient;
		const custom = gradient === void 0;
		els$8.pane.classList.toggle("is-gradient", on);
		els$8.pane.classList.toggle("is-custom-gradient", custom);
		els$8.toggle.classList.toggle("is-on", on);
		els$8.toggle.setAttribute("aria-pressed", String(on));
		const block = on ? null : gradientBlock(now.text);
		els$8.toggle.disabled = deleted || custom || block === "custom" || block === "page";
		els$8.toggle.title = block === "page" ? TOGGLE_TITLE_PAGE : TOGGLE_TITLE;
		for (const b of [
			els$8.from,
			els$8.to,
			els$8.direction,
			els$8.swap
		]) b.disabled = deleted || !on;
		if (!gradient) {
			setPadOpen(false);
			return;
		}
		for (const b of [els$8.from, els$8.to]) {
			const which = b.dataset.stop;
			b.style.setProperty("background-color", gradient[which]);
			b.classList.toggle("is-current", which === stop);
			b.setAttribute("aria-pressed", String(which === stop));
		}
		els$8.direction.style.setProperty("background-image", gradientImage(gradient));
		els$8.direction.textContent = glyphOf(gradient.toward);
		els$8.direction.setAttribute("aria-label", `Direction: ${cellLabel(gradient.toward)}`);
		for (const cell of els$8.pad.querySelectorAll(".dmna-gradient-cell")) {
			const current = Number(cell.dataset.h) === gradient.toward.h && Number(cell.dataset.v) === gradient.toward.v;
			cell.classList.toggle("is-on", current);
			cell.setAttribute("aria-pressed", String(current));
			cell.disabled = deleted;
		}
	}
	function glyphOf(toward) {
		return PAD.find((c) => c.h === toward.h && c.v === toward.v)?.glyph ?? PAD[7].glyph;
	}
	function write$1(next, text) {
		return next !== text && !!writeText$10?.(next);
	}
	function onToggle() {
		const now = active();
		if (!now || now.deleted || now.gradient === void 0) return;
		setPadOpen(false);
		if (now.gradient) {
			stop = "from";
			write$1(patchBoxAttrs(now.text, { gradient: null }), now.text);
		} else {
			const declared = readBoxSettings(now.text).values["background-color"];
			const from = declared && cssColorToHex(declared) || DEFAULT_FROM;
			stop = "to";
			write$1(patchBoxAttrs(now.text, { gradient: {
				from,
				to: secondColor(from),
				toward: {
					h: 0,
					v: 1
				}
			} }), now.text);
		}
		refreshBoxGradientRow();
		onStopChanged?.();
	}
	function pickStop(which) {
		if (stop === which) return;
		stop = which;
		refreshBoxGradientRow();
		onStopChanged?.();
	}
	function onDirection(toward) {
		const now = active();
		setPadOpen(false);
		if (!now?.gradient || now.deleted) return;
		write$1(patchBoxAttrs(now.text, { gradient: {
			...now.gradient,
			toward
		} }), now.text);
	}
	function onSwap() {
		const now = active();
		if (!now?.gradient || now.deleted) return;
		const { from, to } = now.gradient;
		write$1(patchBoxAttrs(now.text, { gradient: {
			...now.gradient,
			from: to,
			to: from
		} }), now.text);
		onStopChanged?.();
	}
	function secondColor(from) {
		const n = parseInt(from.slice(1), 16);
		const rgb = [
			n >> 16 & 255,
			n >> 8 & 255,
			n & 255
		];
		const target = .299 * rgb[0] + .587 * rgb[1] + .114 * rgb[2] > 127.5 ? 0 : 255;
		return "#" + rgb.map((c) => Math.round(c + (target - c) * SECOND_COLOR_MIX).toString(16).padStart(2, "0")).join("");
	}
	function isPadOpen() {
		return !!els$8 && !els$8.pad.hidden;
	}
	function setPadOpen(open) {
		if (!els$8 || isPadOpen() === open) return;
		els$8.pad.hidden = !open;
		els$8.direction.setAttribute("aria-expanded", String(open));
		if (open) document.addEventListener("pointerdown", onOutsidePress, true);
		else document.removeEventListener("pointerdown", onOutsidePress, true);
	}
	function onOutsidePress(e) {
		const target = e.target;
		if (!els$8 || !target || els$8.pad.contains(target) || els$8.direction.contains(target)) return;
		setPadOpen(false);
	}
	function closeGradientPad() {
		setPadOpen(false);
	}
	var DEFAULT_SWATCH_AT = 6;
	var WHITE = "#ffffff";
	var BLACK = "#000000";
	var MSG_EYEDROP_TAP = "Tap a spot to pick its color — note hidden";
	var MSG_EYEDROP_CLEAR = "Clear spot — page background, Edge & Gradient off";
	var MSG_EYEDROP_CLEAR_CUSTOM = "⚠️ Clear spot — take the custom gradient out first";
	var PAGE_HEX_LABEL = "page";
	var HEX_TITLE = "Box color: six hex digits, #RRGGBB";
	var chip = null;
	var hexInput$1 = null;
	var eyedropButton$1 = null;
	var swatchRow = null;
	var defaultSwatch = null;
	var writeText$9 = null;
	var originalView$1 = null;
	var pickingFor = null;
	function createColorRow(pane, write, original) {
		writeText$9 = write;
		originalView$1 = original;
		const line = document.createElement("div");
		line.className = "dmna-box-color-line";
		const c = document.createElement("span");
		c.className = "dmna-box-color-chip";
		c.setAttribute("aria-hidden", "true");
		line.appendChild(c);
		const input = document.createElement("input");
		input.type = "text";
		input.className = "dmna-box-color-hex";
		input.placeholder = "Default";
		input.maxLength = 7;
		input.autocomplete = "off";
		input.spellcheck = false;
		input.setAttribute("autocapitalize", "none");
		input.setAttribute("enterkeyhint", "done");
		input.setAttribute("aria-label", "Box color (hex)");
		input.title = HEX_TITLE;
		input.addEventListener("input", onHexTyped);
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
				e.preventDefault();
				e.stopPropagation();
				commitHex();
				input.blur();
			}
		});
		input.addEventListener("blur", commitHex);
		line.appendChild(input);
		const eye = document.createElement("button");
		eye.type = "button";
		eye.className = "dmna-box-eyedrop";
		eye.setAttribute("aria-label", "Eyedropper");
		eye.title = "Eyedropper: tap a spot on the image to take its color";
		eye.setAttribute("aria-pressed", "false");
		eye.appendChild(createEyedropIcon());
		eye.addEventListener("mousedown", (e) => e.preventDefault());
		eye.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			if (pickingFor !== null) endColorPick();
			else startColorPick();
		});
		line.appendChild(eye);
		pane.appendChild(line);
		const row = document.createElement("div");
		row.className = "dmna-box-swatch-row";
		const def = swatchButton(null);
		def.classList.add("dmna-box-swatch-default");
		def.setAttribute("aria-label", "Default color");
		def.title = "Danbooru's default note color (no box color)";
		row.appendChild(def);
		pane.appendChild(row);
		listenForStripScroll(row);
		chip = c;
		hexInput$1 = input;
		eyedropButton$1 = eye;
		swatchRow = row;
		defaultSwatch = def;
	}
	function refreshColorRow(noteChanged) {
		endStalePick(noteChanged);
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!note || !hexInput$1 || !eyedropButton$1) return;
		if (noteChanged) buildSwatches(note);
		const stopColor = gradientStopColor(note.current.text);
		const declared = stopColor ?? boxColor(note.current.text);
		const hex = declared === null ? null : cssColorToHex(declared);
		const page = stopColor === null && isPageBackground(declared ?? void 0);
		syncHexField(hexInput$1, declared, hex, page);
		const disabled = note.isDeleted;
		hexInput$1.disabled = disabled;
		eyedropButton$1.disabled = disabled || !canEyedropImage();
		syncSwatches(declared, hex, stopColor !== null, disabled);
	}
	function endStalePick(noteChanged) {
		if (pickingFor !== null && (noteChanged || getEmbedRow() !== "color" || getActiveNoteId() !== pickingFor)) endColorPick();
	}
	function syncHexField(input, declared, hex, page) {
		showChip(page ? PAGE_BACKGROUND : declared);
		input.value = page ? PAGE_HEX_LABEL : hex ?? declared ?? "";
		input.title = page ? "The page's background, in each viewer's theme — a color leaves it" : HEX_TITLE;
		chip?.classList.toggle("is-page", page);
		input.classList.remove("is-invalid");
	}
	function syncSwatches(declared, hex, gradient, disabled) {
		if (!swatchRow || !defaultSwatch) return;
		defaultSwatch.title = gradient ? "Not with a gradient: switch it off for the default color" : "Danbooru's default note color (no box color)";
		for (const b of swatchRow.querySelectorAll(".dmna-box-swatch")) {
			const current = b === defaultSwatch ? declared === null : b.dataset.color === hex;
			b.classList.toggle("is-current", current);
			b.setAttribute("aria-pressed", String(current));
			b.disabled = disabled || b === defaultSwatch && gradient;
		}
	}
	function boxColor(text) {
		return readBoxSettings(text).values["background-color"] ?? null;
	}
	function showChip(color) {
		if (!chip) return;
		chip.classList.toggle("is-default", color === null);
		chip.style.setProperty("background-color", color ?? "#ffffee");
	}
	function onHexTyped() {
		if (!hexInput$1) return;
		const typed = normalizeHex(hexInput$1.value);
		hexInput$1.classList.toggle("is-invalid", typed === null && hexInput$1.value.trim() !== "");
		if (typed !== null) showChip(typed);
	}
	function commitHex() {
		if (!hexInput$1) return;
		const typed = normalizeHex(hexInput$1.value);
		if (typed === null || !apply(typed.toLowerCase())) refreshColorRow(false);
	}
	function apply(color) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!note || note.isDeleted || !writeText$9) return false;
		const text = note.current.text;
		if (gradientStopColor(text) !== null) {
			const next = color === null ? null : withStopColor(text, color);
			return next !== null && next !== text && writeText$9(next);
		}
		const declared = boxColor(text);
		if (color === null ? declared === null : declared !== null && cssColorToHex(declared) === color) return false;
		const next = patchBoxAttrs(text, { backgroundColor: color });
		return next !== text && writeText$9(next);
	}
	function startColorPick() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!id || !note || note.isDeleted || isImageEyedropBusy()) return;
		if (hexInput$1 && document.activeElement === hexInput$1) {
			refreshColorRow(false);
			hexInput$1.blur();
		}
		pickingFor = id;
		if (!startImageEyedrop({
			message: MSG_EYEDROP_TAP,
			button: eyedropButton$1,
			originalView: originalView$1,
			stillWanted: () => getActiveNoteId() === id,
			onColor: (color) => color === "clear" ? applyPageBackground() : apply(color),
			onEnd: () => {
				if (pickingFor === id) pickingFor = null;
				refreshColorRow(false);
			}
		})) {
			pickingFor = null;
			refreshColorRow(false);
		}
	}
	function endColorPick() {
		if (pickingFor !== null) endImageEyedrop();
	}
	function applyPageBackground() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!note || note.isDeleted || !writeText$9) return;
		const text = note.current.text;
		if (readGradient(text) === void 0) {
			showToast(MSG_EYEDROP_CLEAR_CUSTOM, "warning");
			refreshColorRow(false);
			return;
		}
		const next = patchBoxAttrs(text, { backgroundColor: PAGE_BACKGROUND });
		if (next !== text) writeText$9(next);
		showToast(MSG_EYEDROP_CLEAR, "info");
	}
	function buildSwatches(note) {
		if (!swatchRow || !defaultSwatch) return;
		for (const b of [...swatchRow.querySelectorAll(".dmna-box-swatch")]) if (b !== defaultSwatch) b.remove();
		const under = coverColorUnder(note);
		const colors = [...new Set([
			...under ? [under] : [],
			WHITE,
			BLACK,
			...postColors(note)
		])].slice(0, 13);
		colors.forEach((color, i) => {
			const b = swatchButton(color);
			if (color === under) {
				b.classList.add("is-under");
				b.title = `${color} — the cover under this note`;
			}
			if (i < DEFAULT_SWATCH_AT) swatchRow.insertBefore(b, defaultSwatch);
			else swatchRow.appendChild(b);
		});
		swatchRow.classList.toggle("has-more", colors.length > DEFAULT_SWATCH_AT);
		swatchRow.scrollLeft = 0;
	}
	function swatchButton(color) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "dmna-box-swatch";
		if (color !== null) {
			b.dataset.color = color;
			b.style.setProperty("background-color", color);
			b.setAttribute("aria-label", `Color ${color}`);
			b.title = color;
		}
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			apply(color);
			if (hexInput$1 && document.activeElement === hexInput$1) hexInput$1.blur();
		});
		return b;
	}
	function postColors(active) {
		const counts = new Map();
		for (const note of notes.values()) {
			if (note === active || note.isDeleted) continue;
			const declared = boxColor(note.current.text);
			const second = readGradient(note.current.text)?.to ?? null;
			for (const hex of [declared === null ? null : cssColorToHex(declared), second]) if (hex !== null && hex !== WHITE && hex !== BLACK) counts.set(hex, (counts.get(hex) ?? 0) + 1);
		}
		return [...counts].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
	}
	function coverColorUnder(active) {
		const { x, y, w, h } = active.current;
		const cx = x + w / 2;
		const cy = y + h / 2;
		let best = null;
		for (const note of notes.values()) {
			if (note === active || note.isDeleted) continue;
			const r = note.current;
			if (cx < r.x || cx > r.x + r.w || cy < r.y || cy > r.y + r.h) continue;
			const declared = boxColor(r.text);
			const hex = declared === null ? null : cssColorToHex(declared);
			const area = r.w * r.h;
			if (hex !== null && (best === null || area < best.area)) best = {
				area,
				color: hex
			};
		}
		return best?.color ?? null;
	}
	function snapValue(value, points, reach) {
		let best = value;
		let bestGap = reach;
		for (const p of points) {
			const gap = Math.abs(value - p);
			if (gap <= bestGap && (gap < bestGap || best === value)) {
				best = p;
				bestGap = gap;
			}
		}
		return best;
	}
	function listenForSliderRelease(input, onRelease) {
		let pressed = false;
		const end = (e) => {
			if (!pressed) return;
			pressed = false;
			window.removeEventListener("pointerup", end, true);
			window.removeEventListener("pointercancel", end, true);
			if (e.type === "pointercancel") onRelease(true);
			else setTimeout(() => onRelease(false), 0);
		};
		input.addEventListener("pointerdown", () => {
			if (!pressed) {
				pressed = true;
				window.addEventListener("pointerup", end, true);
				window.addEventListener("pointercancel", end, true);
			}
		});
	}
	function listenForSliderSnap(input, snap, onRelease) {
		let byPointer = false;
		listenForSliderRelease(input, onRelease);
		input.addEventListener("pointerdown", () => {
			byPointer = true;
		});
		input.addEventListener("keydown", () => {
			byPointer = false;
		});
		return () => {
			if (!byPointer) return;
			const value = Number(input.value);
			const { points, reach } = snap();
			const snapped = snapValue(value, points, reach);
			if (snapped !== value) input.value = String(snapped);
		};
	}
	var SlideTracker = class {
		clearPreview;
		slidFor = null;
		previewFor = null;
		constructor(clearPreview) {
			this.clearPreview = clearPreview;
		}
		moved(id, preview = true) {
			this.slidFor = id;
			if (preview) this.previewFor = id;
		}
		end() {
			const slid = this.slidFor;
			this.slidFor = null;
			this.dropPreview();
			return slid === null ? null : slid === getActiveNoteId();
		}
		cancel() {
			this.slidFor = null;
			this.dropPreview();
		}
		dropPreview() {
			if (this.previewFor !== null) {
				const id = this.previewFor;
				this.previewFor = null;
				this.clearPreview?.(id);
			}
		}
	};
	function listenForSlide(slider, { snap, onSlide, onRelease }) {
		let snapNow = null;
		if (snap) snapNow = listenForSliderSnap(slider, snap, onRelease);
		else listenForSliderRelease(slider, onRelease);
		slider.addEventListener("input", () => {
			snapNow?.();
			onSlide();
		});
		slider.addEventListener("change", () => onRelease(false));
	}
	function listenForFieldCommit(field, commit) {
		field.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
				e.preventDefault();
				e.stopPropagation();
				field.blur();
			}
		});
		field.addEventListener("blur", commit);
	}
	var EDGE_MAX_PX = 3;
	var EDGE_STEP_PX = .25;
	var NOTE_OFF$1 = "off";
	var NOTE_NO_COLOR = "no box color";
	var NOTE_PAGE = "page background";
	var NOTE_CUSTOM$4 = "custom edge";
	var els$7 = null;
	var writeText$8 = null;
	var slide$3 = new SlideTracker((id) => setPreviewFeather(id, null));
	function createBoxEdgeRow(pane, write) {
		writeText$8 = write;
		const line = document.createElement("div");
		line.className = "dmna-edge-line";
		const title = document.createElement("div");
		title.className = "dmna-edge-title";
		const name = document.createElement("span");
		name.textContent = "Edge";
		const note = document.createElement("span");
		note.className = "dmna-edge-note";
		title.append(name, note);
		const slider = document.createElement("input");
		slider.type = "range";
		slider.className = "dmna-edge-slider";
		slider.min = "0";
		slider.max = String(EDGE_MAX_PX);
		slider.step = String(EDGE_STEP_PX);
		slider.value = "0";
		slider.title = "Soften the box's edge, in pixels of the image";
		slider.setAttribute("aria-label", "Soften the box's edge");
		listenForSlide(slider, {
			onSlide: onSlide$3,
			onRelease: onRelease$3
		});
		line.append(title, slider);
		pane.appendChild(line);
		els$7 = {
			slider,
			note
		};
	}
	function currentPx$1(text) {
		const width = readFeather(text);
		return width ? width * imagePxPerNoteEm() : width;
	}
	function toSlider$1(px) {
		return Math.round(Math.min(EDGE_MAX_PX, px ?? 0) / EDGE_STEP_PX) * EDGE_STEP_PX;
	}
	function formatPx$1(px) {
		return `${Math.round(px * 100) / 100} px`;
	}
	function refreshBoxEdgeRow(noteChanged = false) {
		if (noteChanged) slide$3.cancel();
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$7 || !note || getEmbedRow() !== "color") return;
		const text = note.current.text;
		const block = featherBlock(text);
		const px = currentPx$1(text);
		els$7.slider.disabled = note.isDeleted || block !== null;
		els$7.slider.value = String(toSlider$1(px ?? null));
		els$7.note.textContent = block === "custom" ? NOTE_CUSTOM$4 : block === "page" ? NOTE_PAGE : block ? NOTE_NO_COLOR : px ? formatPx$1(px) : NOTE_OFF$1;
		els$7.note.classList.toggle("is-warn", block === "custom");
		els$7.note.title = block === "custom" ? "An edge written another way — edit it in the text" : block === "page" ? "Not with the page background: pick a box color first" : block ? "Pick a box color first: the edge takes it" : "";
	}
	function sliderWidth() {
		const px = Number(els$7?.slider.value ?? 0);
		return px > 0 ? px / imagePxPerNoteEm() : null;
	}
	function onSlide$3() {
		const id = getActiveNoteId();
		if (!els$7 || !id) return;
		slide$3.moved(id);
		const px = Number(els$7.slider.value);
		els$7.note.textContent = px ? formatPx$1(px) : NOTE_OFF$1;
		setPreviewFeather(id, sliderWidth() ?? 0);
	}
	function onRelease$3(cancelled = false) {
		const slid = slide$3.end() === true;
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$7 || !note || note.isDeleted) return;
		const text = note.current.text;
		const px = currentPx$1(text);
		if (!slid || cancelled || featherBlock(text) !== null || toSlider$1(px ?? null) === Number(els$7.slider.value)) {
			refreshBoxEdgeRow();
			return;
		}
		const next = patchFeather(text, sliderWidth());
		if (next === text || !writeText$8?.(next)) refreshBoxEdgeRow();
	}
	function cancelBoxEdgeMove() {
		slide$3.cancel();
	}
	var PICKS = [
		{
			pick: "tl",
			corners: [0],
			label: "Top left corner"
		},
		{
			pick: "t",
			corners: [0, 1],
			label: "Top corners"
		},
		{
			pick: "tr",
			corners: [1],
			label: "Top right corner"
		},
		{
			pick: "l",
			corners: [3, 0],
			label: "Left corners"
		},
		{
			pick: "all",
			corners: [
				0,
				1,
				2,
				3
			],
			label: "All corners"
		},
		{
			pick: "r",
			corners: [1, 2],
			label: "Right corners"
		},
		{
			pick: "bl",
			corners: [3],
			label: "Bottom left corner"
		},
		{
			pick: "b",
			corners: [2, 3],
			label: "Bottom corners"
		},
		{
			pick: "br",
			corners: [2],
			label: "Bottom right corner"
		}
	];
	var DRAW_MAX_W = 76;
	var DRAW_MAX_H = 96;
	var DRAW_MIN = 52;
	var ALL_REACH_MAX = 12;
	var ALL_REACH_MIN = 4;
	var ALL_REACH_CLEAR = 20;
	var SVG_NS$5 = "http://www.w3.org/2000/svg";
	var els$6 = null;
	var writeText$7 = null;
	var selected = new Set(CORNERS);
	var linked = true;
	var linkFromNote = true;
	var slide$2 = new SlideTracker((id) => setPreviewPatch(id, null));
	function createCornersRow(pane, write) {
		writeText$7 = write;
		const frame = document.createElement("div");
		frame.className = "dmna-corner-frame";
		const shape = document.createElement("div");
		shape.className = "dmna-corner-shape";
		shape.setAttribute("aria-hidden", "true");
		frame.appendChild(shape);
		const picks = new Map();
		for (const { pick, label } of PICKS) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "dmna-corner-pick";
			b.dataset.pick = pick;
			b.setAttribute("aria-label", label);
			b.title = label;
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				onPick(pick);
			});
			frame.appendChild(b);
			picks.set(pick, b);
		}
		pane.appendChild(frame);
		const controls = document.createElement("div");
		controls.className = "dmna-corner-controls";
		const h = slider$1("h", "Horizontal");
		const v = slider$1("v", "Vertical");
		const link = document.createElement("button");
		link.type = "button";
		link.className = "dmna-corner-link";
		link.setAttribute("aria-label", "Link horizontal and vertical");
		link.title = "Linked: round corners. Unlinked: oval corners";
		link.appendChild(createLinkIcon());
		link.addEventListener("mousedown", (e) => e.preventDefault());
		link.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			linked = !linked;
			linkFromNote = false;
			render$1();
		});
		const custom = document.createElement("div");
		custom.className = "dmna-corner-custom";
		custom.textContent = "Custom corners — edit them in the text";
		custom.hidden = true;
		controls.append(h.label, h.input, v.label, v.input, link, custom);
		pane.appendChild(controls);
		els$6 = {
			pane,
			shape,
			picks,
			h: h.input,
			v: v.input,
			link,
			custom
		};
	}
	function slider$1(axis, name) {
		const input = document.createElement("input");
		input.type = "range";
		input.className = "dmna-corner-slider";
		input.dataset.axis = axis;
		input.min = "0";
		input.max = "100";
		input.step = "1";
		input.setAttribute("aria-label", `${name} radius`);
		listenForSlide(input, {
			onSlide: () => onSlide$2(axis),
			onRelease: onRelease$2
		});
		const label = document.createElement("span");
		label.className = "dmna-corner-label";
		label.dataset.axis = axis;
		label.textContent = name;
		return {
			label,
			input
		};
	}
	function refreshCornersRow(noteChanged) {
		if (noteChanged) {
			slide$2.cancel();
			selected = new Set(CORNERS);
			linkFromNote = true;
		}
		render$1();
	}
	function render$1() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$6 || !note || !id || getEmbedRow() !== "corners") return;
		const { declared, radii } = readRadii(note);
		const custom = declared !== null && radii === null;
		const m = readRadiusMetrics(id);
		const off = note.isDeleted || custom || !m;
		for (const { pick, corners } of PICKS) {
			const b = els$6.picks.get(pick);
			const on = corners.every((c) => selected.has(c));
			b.classList.toggle("is-on", on);
			b.setAttribute("aria-pressed", String(on));
			b.disabled = off;
		}
		els$6.link.disabled = off;
		els$6.h.disabled = els$6.v.disabled = off;
		els$6.custom.hidden = !custom;
		if (!m) return;
		const px = cornersPx(radii, m);
		const picked = CORNERS.filter((c) => selected.has(c));
		if (linkFromNote) {
			linked = CORNERS.every((c) => isRound(px[c]));
			linkFromNote = false;
		}
		els$6.link.classList.toggle("is-on", linked);
		els$6.link.setAttribute("aria-pressed", String(linked));
		const positions = picked.map((c) => sliderPositions(px[c], linked, m));
		const first = positions[0] ?? {
			h: 0,
			v: 0
		};
		const mixed = positions.some((p) => p.h !== first.h || p.v !== first.v);
		els$6.h.value = String(first.h);
		els$6.v.value = String(first.v);
		els$6.h.classList.toggle("is-mixed", mixed);
		els$6.v.classList.toggle("is-mixed", mixed);
		drawShape(px, m);
	}
	function readRadii(note) {
		const declared = readBoxSettings(note.current.text).values["border-radius"] ?? null;
		return {
			declared,
			radii: declared ? parseBorderRadius(declared) : null
		};
	}
	function drawShape(px, m) {
		if (!els$6) return;
		const aspect = m.width / m.height;
		const w = aspect >= DRAW_MAX_W / DRAW_MAX_H ? DRAW_MAX_W : Math.max(DRAW_MIN, DRAW_MAX_H * aspect);
		const h = aspect >= DRAW_MAX_W / DRAW_MAX_H ? Math.max(DRAW_MIN, DRAW_MAX_W / aspect) : DRAW_MAX_H;
		els$6.shape.style.width = `${w}px`;
		els$6.shape.style.height = `${h}px`;
		const frame = els$6.shape.parentElement.style;
		frame.setProperty("--dmna-corner-hw", `${w / 2}px`);
		frame.setProperty("--dmna-corner-hh", `${h / 2}px`);
		const reach = Math.min(w, h) / 2 - ALL_REACH_CLEAR;
		frame.setProperty("--dmna-corner-reach", `${Math.max(ALL_REACH_MIN, Math.min(ALL_REACH_MAX, reach))}px`);
		els$6.shape.style.setProperty("border-radius", drawingRadius(px, m, w, h));
	}
	function onPick(pick) {
		const corners = PICKS.find((p) => p.pick === pick).corners;
		let next;
		if (pick === "all") next = new Set(CORNERS);
		else if (selected.size === CORNERS.length) next = new Set(corners);
		else if (corners.every((c) => selected.has(c))) next = new Set([...selected].filter((c) => !corners.includes(c)));
		else next = new Set([...selected, ...corners]);
		selected = next.size === 0 ? new Set(CORNERS) : next;
		render$1();
	}
	function slidRadius(note, m) {
		const pair = {
			h: Number(els$6.h.value),
			v: Number(els$6.v.value)
		};
		const radii = readRadii(note).radii;
		const px = cornersPx(radii, m);
		return setCorners(radii, new Set([...selected].filter((c) => {
			const at = sliderPositions(px[c], linked, m);
			return at.h !== pair.h || at.v !== pair.v;
		})), cornerFromSliders(pair, linked, m));
	}
	function onSlide$2(axis) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		const m = id ? readRadiusMetrics(id) : null;
		if (!els$6 || !id || !note || !m) return;
		if (linked) (axis === "h" ? els$6.v : els$6.h).value = (axis === "h" ? els$6.h : els$6.v).value;
		els$6.h.classList.remove("is-mixed");
		els$6.v.classList.remove("is-mixed");
		const radii = slidRadius(note, m);
		slide$2.moved(id);
		setPreviewPatch(id, { borderRadius: radii ? formatBorderRadius(radii) : null });
		drawShape(cornersPx(radii, m), m);
	}
	function onRelease$2(cancelled = false) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		const m = id ? readRadiusMetrics(id) : null;
		if (!(slide$2.end() === true && !cancelled) || !els$6 || !id || !note || note.isDeleted || !m || !writeText$7) {
			render$1();
			return;
		}
		const radii = slidRadius(note, m);
		const text = note.current.text;
		const next = patchBoxAttrs(text, { borderRadius: radii ? formatBorderRadius(radii) : null });
		if (next === text || !writeText$7(next)) render$1();
	}
	function cancelCornersMove() {
		slide$2.cancel();
	}
	function createLinkIcon() {
		const svg = document.createElementNS(SVG_NS$5, "svg");
		for (const [k, v] of Object.entries({
			class: "dmna-corner-link-icon",
			viewBox: "0 0 24 24",
			width: "20",
			height: "20",
			"aria-hidden": "true",
			focusable: "false",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2",
			"stroke-linecap": "round"
		})) svg.setAttribute(k, v);
		for (const d of [
			"M10 14 L14 10",
			"M8.5 11.5 L6.4 13.6 A3 3 0 0 0 10.4 17.6 L12.5 15.5",
			"M15.5 12.5 L17.6 10.4 A3 3 0 0 0 13.6 6.4 L11.5 8.5"
		]) {
			const path = document.createElementNS(SVG_NS$5, "path");
			path.setAttribute("d", d);
			svg.appendChild(path);
		}
		return svg;
	}
	var HOLD_SLOP_PX = 10;
	var MOUSE_SLOP_PX = 4;
	var EDGE_PX = 24;
	var SCROLL_PX = 6;
	var SETTLE_MS$1 = 170;
	var CLICK_GUARD_MS = 500;
	var list = null;
	var hooks = null;
	var hold = null;
	var drag = null;
	var swallowClickUntil = 0;
	function listenForRowDrag(listElement, rowHooks) {
		list = listElement;
		hooks = rowHooks;
		listElement.addEventListener("pointerdown", onPointerDown$1);
		listElement.addEventListener("touchmove", (e) => {
			if (drag) e.preventDefault();
		}, { passive: false });
		listElement.addEventListener("contextmenu", (e) => {
			if (hold || drag) e.preventDefault();
		});
		listElement.addEventListener("click", (e) => {
			if (performance.now() < swallowClickUntil) {
				swallowClickUntil = 0;
				e.preventDefault();
				e.stopPropagation();
			}
		}, true);
	}
	function isRowDragging() {
		return drag !== null;
	}
	function cancelRowDrag() {
		endHold();
		if (drag) finish(false);
	}
	function onPointerDown$1(e) {
		if (hold || drag || !hooks || e.button !== 0) return;
		const target = e.target;
		const row = target?.closest(".dmna-order-row");
		if (!row || target?.closest("button") || !hooks.canDrag(row)) return;
		const mouse = e.pointerType === "mouse";
		hold = {
			row,
			pointerId: e.pointerId,
			mouse,
			x: e.clientX,
			y: e.clientY,
			timer: mouse ? null : setTimeout(() => {
				const h = hold;
				endHold();
				if (lift(h.row, h.pointerId, h.y)) navigator.vibrate?.(30);
			}, 300)
		};
		document.addEventListener("pointermove", onHoldMove);
		document.addEventListener("pointerup", endHold);
		document.addEventListener("pointercancel", endHold);
	}
	function onHoldMove(e) {
		if (!hold || e.pointerId !== hold.pointerId) return;
		const moved = Math.hypot(e.clientX - hold.x, e.clientY - hold.y);
		if (hold.mouse) {
			if (moved > MOUSE_SLOP_PX) {
				const { row, pointerId, y } = hold;
				endHold();
				if (lift(row, pointerId, y)) track(e.clientY);
			}
			return;
		}
		if (moved > HOLD_SLOP_PX) endHold();
		else hold.y = e.clientY;
	}
	function endHold() {
		if (!hold) return;
		if (hold.timer !== null) clearTimeout(hold.timer);
		hold = null;
		document.removeEventListener("pointermove", onHoldMove);
		document.removeEventListener("pointerup", endHold);
		document.removeEventListener("pointercancel", endHold);
	}
	function lift(row, pointerId, clientY) {
		if (!list || !hooks || !row.isConnected || !hooks.canDrag(row)) return false;
		const rows = hooks.rows();
		const from = rows.indexOf(row);
		if (from < 0 || rows.length < 2) return false;
		try {
			list.setPointerCapture(pointerId);
		} catch {}
		drag = {
			row,
			rows,
			tops: rows.map((r) => r.offsetTop),
			heights: rows.map((r) => r.offsetHeight),
			pointerId,
			startY: contentY(clientY),
			clientY,
			from,
			to: from,
			frame: 0
		};
		list.classList.add("is-sorting");
		row.classList.add("is-lifted");
		document.addEventListener("pointermove", onDragMove);
		document.addEventListener("pointerup", onDragEnd);
		document.addEventListener("pointercancel", onDragCancel);
		drag.frame = requestAnimationFrame(autoScroll);
		return true;
	}
	function contentY(clientY) {
		return clientY - list.getBoundingClientRect().top + list.scrollTop;
	}
	function onDragMove(e) {
		if (drag && e.pointerId === drag.pointerId) track(e.clientY);
	}
	function track(clientY) {
		const d = drag;
		d.clientY = clientY;
		const offset = contentY(clientY) - d.startY;
		const center = d.tops[d.from] + d.heights[d.from] / 2 + offset;
		let to = d.from;
		d.tops.forEach((top, i) => {
			const middle = top + d.heights[i] / 2;
			if (i > d.from && middle < center) to = Math.max(to, i);
			if (i < d.from && middle > center) to = Math.min(to, i);
		});
		d.to = to;
		const h = d.heights[d.from];
		d.rows.forEach((row, i) => {
			if (i === d.from) return;
			const shift = d.from < i && i <= to ? -h : to <= i && i < d.from ? h : 0;
			row.style.transform = shift ? `translateY(${shift}px)` : "";
		});
		d.row.style.transform = `translateY(${offset}px)`;
	}
	function autoScroll() {
		const d = drag;
		if (!d || !list) return;
		const r = list.getBoundingClientRect();
		const before = list.scrollTop;
		if (d.clientY < r.top + EDGE_PX) list.scrollTop -= SCROLL_PX;
		else if (d.clientY > r.bottom - EDGE_PX) list.scrollTop += SCROLL_PX;
		if (list.scrollTop !== before) track(d.clientY);
		d.frame = requestAnimationFrame(autoScroll);
	}
	function onDragEnd(e) {
		if (drag && e.pointerId === drag.pointerId) finish(true);
	}
	function onDragCancel(e) {
		if (drag && e.pointerId === drag.pointerId) finish(false);
	}
	function finish(dropped) {
		const d = drag;
		drag = null;
		cancelAnimationFrame(d.frame);
		document.removeEventListener("pointermove", onDragMove);
		document.removeEventListener("pointerup", onDragEnd);
		document.removeEventListener("pointercancel", onDragCancel);
		swallowClickUntil = performance.now() + CLICK_GUARD_MS;
		const moved = dropped && d.to !== d.from;
		if (moved) list?.classList.remove("is-sorting");
		d.row.classList.remove("is-lifted");
		for (const row of d.rows) row.style.transform = "";
		if (moved) {
			hooks?.drop(d.row, d.from, d.to);
			hooks?.settled();
			return;
		}
		const sorted = list;
		setTimeout(() => {
			if (!drag) {
				sorted?.classList.remove("is-sorting");
				hooks?.settled();
			}
		}, SETTLE_MS$1);
	}
	var MSG_NO_LEVELS = "⚠️ Too many layers here — Danbooru has only 6 levels";
	var MSG_TOO_LONG = `⚠️ A note would pass ${NOTE_BODY_MAX_LENGTH} characters — order not changed`;
	var THUMB_W = 34;
	var THUMB_H = 26;
	var THUMB_MIN = 10;
	var ORDER_PICK_CLASS = "is-order-pick";
	var listElement$1 = null;
	var emptyElement = null;
	var writeEdits = null;
	var pickedId$1 = null;
	var refreshAfterDrag = false;
	function createOrderRow(pane, write) {
		writeEdits = write;
		const list = document.createElement("div");
		list.className = "dmna-order-list";
		list.setAttribute("role", "list");
		list.setAttribute("aria-label", "Overlapping notes, top first");
		const empty = document.createElement("div");
		empty.className = "dmna-order-empty";
		empty.textContent = "No other note overlaps this one";
		empty.hidden = true;
		pane.append(list, empty);
		listElement$1 = list;
		emptyElement = empty;
		listenForRowDrag(list, {
			rows: () => [...list.querySelectorAll(".dmna-order-row")],
			canDrag: () => {
				const id = getActiveNoteId();
				return !!id && !notes.get(id)?.isDeleted;
			},
			drop: (row, _from, to) => move(row.dataset.noteId, { to }),
			settled: () => {
				if (refreshAfterDrag) refreshOrderRow(false);
			}
		});
	}
	function refreshOrderRow(noteChanged) {
		if (noteChanged) clearOrderPick();
		if (isRowDragging()) {
			if (!noteChanged && getEmbedRow() === "order") {
				refreshAfterDrag = true;
				return;
			}
			cancelRowDrag();
		}
		refreshAfterDrag = false;
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!listElement$1 || !emptyElement || !id || !note) return;
		if (getEmbedRow() !== "order") {
			setEmbedRowEnabled("order", !note.isDeleted && overlapsAnother(id));
			clearOrderPick();
			return;
		}
		const layers = layerNotes();
		const list = note.isDeleted ? [] : layerList(layers, id);
		setEmbedRowEnabled("order", list.length > 1);
		emptyElement.hidden = list.length > 1;
		listElement$1.hidden = list.length <= 1;
		listElement$1.replaceChildren();
		if (list.length <= 1) return;
		const unfixed = unfixedIds(layers, list);
		list.forEach((rowId, i) => {
			listElement$1.appendChild(buildRow$1(rowId, rowId === id, unfixed.has(rowId), i, list.length));
		});
		if (pickedId$1 !== null && !list.includes(pickedId$1)) clearOrderPick();
	}
	function clearOrderPick() {
		if (pickedId$1 !== null) {
			notes.get(pickedId$1)?.domElement?.classList.remove(ORDER_PICK_CLASS);
			pickedId$1 = null;
		}
		listElement$1?.querySelectorAll(".is-picked").forEach((el) => el.classList.remove("is-picked"));
	}
	function overlapsAnother(id) {
		const self = notes.get(id).current;
		for (const [otherId, other] of notes) if (otherId !== id && !other.isDeleted && overlaps(other.current, self)) return true;
		return false;
	}
	function layerNotes() {
		const paint = readPaintOrder();
		const out = [];
		let unplaced = paint.size;
		for (const [id, note] of notes) {
			if (note.isDeleted) continue;
			const { x, y, w, h, text } = note.current;
			out.push({
				id,
				x,
				y,
				w,
				h,
				level: readBoxSettings(text).level,
				paint: paint.get(id) ?? unplaced++
			});
		}
		return out;
	}
	function buildRow$1(id, self, unfixed, index, count) {
		const text = notes.get(id).current.text;
		const row = document.createElement("div");
		row.className = "dmna-order-row";
		row.dataset.noteId = id;
		row.setAttribute("role", "listitem");
		row.classList.toggle("is-self", self);
		row.classList.toggle("is-picked", id === pickedId$1);
		row.addEventListener("mousedown", (e) => e.preventDefault());
		row.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			togglePick(id, row);
		});
		row.appendChild(buildThumb(id, text));
		const label = document.createElement("span");
		label.className = "dmna-order-text";
		if (unfixed) {
			const warn = document.createElement("span");
			warn.className = "dmna-order-warn";
			warn.textContent = "⚠";
			warn.title = "Same level as an overlapping note: Danbooru may draw either on top";
			warn.setAttribute("aria-label", "Order not fixed");
			label.appendChild(warn);
		}
		label.appendChild(document.createTextNode(noteSnippet(text, "Cover")));
		row.appendChild(label);
		row.appendChild(moveButton(id, -1, index === 0));
		row.appendChild(moveButton(id, 1, index === count - 1));
		return row;
	}
	function buildThumb(id, text) {
		const note = notes.get(id);
		const slot = document.createElement("span");
		slot.className = "dmna-order-slot";
		slot.setAttribute("aria-hidden", "true");
		const thumb = document.createElement("span");
		thumb.className = "dmna-order-thumb";
		slot.appendChild(thumb);
		const aspect = note.current.w / note.current.h;
		const w = aspect >= THUMB_W / THUMB_H ? THUMB_W : Math.max(THUMB_MIN, THUMB_H * aspect);
		const h = aspect >= THUMB_W / THUMB_H ? Math.max(THUMB_MIN, THUMB_W / aspect) : THUMB_H;
		thumb.style.width = `${w}px`;
		thumb.style.height = `${h}px`;
		const settings = readBoxSettings(text);
		thumb.style.setProperty("background-color", settings.values["background-color"] ?? "#ffffee");
		const declared = settings.values["border-radius"];
		const radii = declared ? parseBorderRadius(declared) : null;
		const m = radii ? readRadiusMetrics(id) : null;
		if (radii && m) thumb.style.setProperty("border-radius", drawingRadius(cornersPx(radii, m), m, w, h));
		if (noteSnippet(text, "")) {
			const aa = document.createElement("span");
			aa.className = "dmna-order-aa";
			aa.textContent = "Aa";
			thumb.appendChild(aa);
		}
		return slot;
	}
	function moveButton(id, step, disabled) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "dmna-order-move";
		b.dataset.step = String(step);
		b.textContent = step < 0 ? "▲" : "▼";
		b.setAttribute("aria-label", step < 0 ? "Move up" : "Move down");
		b.disabled = disabled;
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			move(id, { step });
		});
		return b;
	}
	function move(id, where) {
		const activeId = getActiveNoteId();
		const active = activeId ? notes.get(activeId) : void 0;
		if (!activeId || !active || active.isDeleted || !writeEdits) return;
		const layers = layerNotes();
		const levels = moveLayerTo(layers, activeId, id, "to" in where ? where.to : layerList(layers, activeId).indexOf(id) + where.step);
		if (!levels) {
			showToast(MSG_NO_LEVELS, "warning");
			return;
		}
		const others = new Map();
		for (const [other, level] of levels) {
			if (other === activeId) continue;
			const edit = (text) => patchBoxAttrs(text, { level });
			if (serverNoteBodyLength(edit(notes.get(other).current.text)) > 5e3) {
				showToast(MSG_TOO_LONG, "warning");
				return;
			}
			others.set(other, edit);
		}
		const own = levels.get(activeId);
		const text = active.current.text;
		writeEdits(own === void 0 ? text : patchBoxAttrs(text, { level: own }), others);
		keepRowInView(id);
	}
	function keepRowInView(id) {
		const row = listElement$1?.querySelector(`.dmna-order-row[data-note-id="${id}"]`);
		if (!listElement$1 || !row) return;
		const top = row.offsetTop;
		if (top < listElement$1.scrollTop) listElement$1.scrollTop = top;
		else if (top + row.offsetHeight > listElement$1.scrollTop + listElement$1.clientHeight) listElement$1.scrollTop = top + row.offsetHeight - listElement$1.clientHeight;
	}
	function togglePick(id, row) {
		const again = pickedId$1 === id;
		clearOrderPick();
		if (!again) {
			pickedId$1 = id;
			notes.get(id)?.domElement?.classList.add(ORDER_PICK_CLASS);
			row.classList.add("is-picked");
		}
	}
	var MSG_ANGLE_RANGE = `⚠️ Angle must be from −360 to 360`;
	var SVG_NS$4 = "http://www.w3.org/2000/svg";
	var FLIPS = [
		{
			axis: "h",
			label: "Flip left to right",
			filled: "8,4 8,16 2,16",
			outlined: "12,4 12,16 18,16",
			axisLine: "M10 2V18"
		},
		{
			axis: "v",
			label: "Flip top to bottom",
			filled: "4,8 16,8 16,2",
			outlined: "4,12 16,12 16,18",
			axisLine: "M2 10H18"
		},
		{
			axis: "both",
			label: "Flip both ways",
			filled: "2,2 9,2 2,9",
			outlined: "18,18 11,18 18,11",
			axisLine: null
		}
	];
	var els$5 = null;
	var writeText$6 = null;
	var slide$1 = new SlideTracker((id) => setPreviewPatch(id, null));
	var homes = new Map();
	var placeKey = (p) => `${p.x},${p.y}`;
	function createRotateRow(pane, write) {
		writeText$6 = write;
		const line = document.createElement("div");
		line.className = "dmna-rotate-line";
		const minus = stepButton(-1);
		const slider = document.createElement("input");
		slider.type = "range";
		slider.className = "dmna-rotate-slider";
		slider.min = String(-180);
		slider.max = String(180);
		slider.step = "1";
		slider.setAttribute("aria-label", "Rotation");
		listenForSlide(slider, {
			snap: () => ({
				points: ROTATE_SNAP_POINTS,
				reach: 5
			}),
			onSlide: onSlide$1,
			onRelease: onRelease$1
		});
		const plus = stepButton(1);
		const label = document.createElement("label");
		label.className = "dmna-rotate-label";
		const field = document.createElement("input");
		field.type = "number";
		field.className = "dmna-rotate-field";
		field.step = "any";
		field.min = String(-360);
		field.max = String(360);
		field.autocomplete = "off";
		field.setAttribute("enterkeyhint", "done");
		field.setAttribute("aria-label", "Rotation in degrees");
		listenForFieldCommit(field, commitField);
		label.appendChild(field);
		const unit = document.createElement("span");
		unit.className = "dmna-rotate-unit";
		unit.textContent = "°";
		label.appendChild(unit);
		const flips = FLIPS.map(flipButton);
		const flipGroup = document.createElement("div");
		flipGroup.className = "dmna-rotate-flips";
		flipGroup.append(...flips);
		const stepper = document.createElement("div");
		stepper.className = "dmna-rotate-stepper";
		stepper.append(minus, label, plus);
		line.append(stepper, flipGroup);
		pane.append(line, slider);
		const custom = document.createElement("div");
		custom.className = "dmna-rotate-custom";
		custom.textContent = "Custom rotation — edit it in the text";
		custom.hidden = true;
		pane.appendChild(custom);
		els$5 = {
			minus,
			plus,
			slider,
			field,
			flips,
			custom
		};
	}
	function flipButton(flip) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "dmna-rotate-flip";
		b.dataset.axis = flip.axis;
		b.title = flip.label;
		b.setAttribute("aria-label", flip.label);
		const svg = document.createElementNS(SVG_NS$4, "svg");
		svg.setAttribute("viewBox", "0 0 20 20");
		svg.setAttribute("aria-hidden", "true");
		const filled = document.createElementNS(SVG_NS$4, "polygon");
		filled.setAttribute("points", flip.filled);
		filled.setAttribute("fill", "currentColor");
		const outlined = document.createElementNS(SVG_NS$4, "polygon");
		outlined.setAttribute("points", flip.outlined);
		outlined.setAttribute("fill", "none");
		outlined.setAttribute("stroke", "currentColor");
		outlined.setAttribute("stroke-width", "1.5");
		outlined.setAttribute("stroke-linejoin", "round");
		svg.append(filled, outlined);
		const axis = document.createElementNS(SVG_NS$4, flip.axisLine ? "path" : "circle");
		if (flip.axisLine) {
			axis.setAttribute("d", flip.axisLine);
			axis.setAttribute("stroke", "currentColor");
			axis.setAttribute("stroke-width", "1.2");
			axis.setAttribute("stroke-dasharray", "2 2");
		} else {
			axis.setAttribute("cx", "10");
			axis.setAttribute("cy", "10");
			axis.setAttribute("r", "1.6");
			axis.setAttribute("fill", "currentColor");
		}
		svg.appendChild(axis);
		b.appendChild(svg);
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			writeFlip(flip.axis);
		});
		return b;
	}
	function stepButton(step) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "dmna-rotate-step";
		b.dataset.step = String(step);
		b.textContent = step < 0 ? "−1°" : "+1°";
		b.setAttribute("aria-label", step < 0 ? "Rotate 1° left" : "Rotate 1° right");
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			const degrees = currentDegrees();
			if (degrees !== null) writeAngle(degrees + step);
		});
		return b;
	}
	function refreshRotateRow(noteChanged) {
		if (noteChanged) slide$1.cancel();
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$5 || !note || getEmbedRow() !== "rotate") return;
		const { degrees } = readRotation(note.current.text);
		const off = note.isDeleted || degrees === null;
		els$5.custom.hidden = degrees !== null;
		for (const b of els$5.flips) {
			b.disabled = note.isDeleted;
			const patch = mirrorBoxPatch(note.current.text, b.dataset.axis);
			const same = !note.isDeleted && patch !== null && patchBoxAttrs(note.current.text, patch) === note.current.text;
			b.classList.toggle("is-same", same);
			b.setAttribute("aria-disabled", String(same));
		}
		els$5.slider.disabled = els$5.field.disabled = off;
		const shown = degrees ?? 0;
		els$5.minus.disabled = off || shown - 1 < -360;
		els$5.plus.disabled = off || shown + 1 > 360;
		els$5.slider.value = String(clampToSlider(shown));
		els$5.slider.classList.toggle("is-beyond", Math.abs(shown) > 180);
		if (noteChanged || document.activeElement !== els$5.field) els$5.field.value = degrees === null ? "" : String(degrees);
	}
	function clampToSlider(degrees) {
		return Math.max(-180, Math.min(180, Math.round(degrees)));
	}
	function currentDegrees() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		return note ? readRotation(note.current.text).degrees : null;
	}
	function hasZeroRotate() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		const r = note ? readRotation(note.current.text) : null;
		return r !== null && r.declared && r.degrees === 0;
	}
	function onSlide$1() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$5 || !id || !note) return;
		const value = Number(els$5.slider.value);
		els$5.slider.classList.remove("is-beyond");
		els$5.field.value = String(value);
		slide$1.moved(id);
		const next = patchBoxAttrs(note.current.text, { rotate: value });
		const to = targetFor(id, note.current, next);
		setPreviewPatch(id, { rotate: value }, to === "too-large" ? null : to);
	}
	function onRelease$1(cancelled = false) {
		const slid = slide$1.end() === true;
		if (!els$5) return;
		if (!slid || cancelled) {
			refreshRotateRow(false);
			return;
		}
		const value = Number(els$5.slider.value);
		const degrees = currentDegrees();
		if (degrees !== null && clampToSlider(degrees) === value) {
			refreshRotateRow(false);
			return;
		}
		writeAngle(value);
	}
	function commitField() {
		if (!els$5 || els$5.field.disabled) return;
		const typed = els$5.field.value.trim();
		const value = Number(typed);
		if (typed === "" || !Number.isFinite(value)) {
			refreshRotateRow(false);
			return;
		}
		if (Math.abs(value) > 360) {
			showToast(MSG_ANGLE_RANGE, "warning");
			refreshRotateRow(false);
			return;
		}
		if (value !== currentDegrees() || value === 0 && hasZeroRotate()) writeAngle(value);
		refreshRotateRow(false);
	}
	function writeAngle(degrees) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!id || !note || note.isDeleted || !writeText$6) return;
		const text = note.current.text;
		const next = patchBoxAttrs(text, { rotate: degrees });
		if (next === text) {
			refreshRotateRow(false);
			return;
		}
		if (fitFor(note.current, next) === "too-large") {
			showToast(MSG_ROTATE_TOO_LARGE, "warning");
			refreshRotateRow(false);
			return;
		}
		if (!writeMoved(id, note.current, next)) refreshRotateRow(false);
	}
	function writeMoved(id, state, next) {
		const home = homeOf(id, state);
		const to = targetFor(id, state, next);
		const moveTo = to && to !== "too-large" && (to.x !== state.x || to.y !== state.y) ? to : void 0;
		if (!writeText$6?.(next, moveTo)) return false;
		if (moveTo) {
			for (const known of homes.keys()) if (!notes.has(known)) homes.delete(known);
			const entry = homes.get(id) ?? {
				home,
				placed: new Set([placeKey(home)])
			};
			entry.placed.add(placeKey(moveTo));
			homes.set(id, entry);
		}
		return true;
	}
	function writeFlip(axis) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!id || !note || note.isDeleted || !writeText$6) return;
		const text = note.current.text;
		const patch = mirrorBoxPatch(text, axis);
		if (!patch) {
			showToast(MSG_FLIP_UNREADABLE, "warning");
			return;
		}
		const next = patchBoxAttrs(text, patch);
		if (next === text) {
			showToast(MSG_FLIP_SAME, "info");
			return;
		}
		if (!writeMoved(id, note.current, next)) refreshRotateRow(false);
	}
	function fitFor(state, next) {
		const rotation = boundsRotation(next);
		if (!rotation) return "free";
		const imageWidth = getOriginalWidth();
		const imageHeight = getOriginalHeight();
		const img = getImageElement();
		const rect = img ? getImageDisplayRect(img) : null;
		if (!imageWidth || !imageHeight || !rect) return null;
		return rotatedPositionRange(state.w, state.h, rotation, imageWidth, imageHeight, boundsPxPerDisplayPx(imageWidth, rect.width)) ?? "too-large";
	}
	function homeOf(id, state) {
		const entry = homes.get(id);
		if (entry?.placed.has(placeKey(state))) return entry.home;
		homes.delete(id);
		return {
			x: state.x,
			y: state.y
		};
	}
	function targetFor(id, state, next) {
		const fit = fitFor(state, next);
		if (fit === null || fit === "too-large") return fit;
		const home = homeOf(id, state);
		return fit === "free" ? home : clampToPositionRange(home.x, home.y, fit);
	}
	function cancelRotateMove() {
		slide$1.cancel();
	}
	var ALIGNS = [
		"left",
		"center",
		"right"
	];
	var SVG_NS$3 = "http://www.w3.org/2000/svg";
	var els$4 = null;
	var writeText$5 = null;
	function createTextAlignRow(pane, write) {
		writeText$5 = write;
		const left = div("dmna-align-left");
		const linesTitle = div("dmna-align-title");
		linesTitle.append("Lines");
		const note = document.createElement("span");
		note.className = "dmna-align-note";
		linesTitle.append(note);
		const alignLine = div("dmna-align-line");
		const aligns = new Map();
		for (const align of ALIGNS) {
			const b = button("dmna-align-btn", "", `Align lines: ${align[0].toUpperCase() + align.slice(1)}`);
			b.dataset.align = align;
			b.appendChild(alignIcon(align));
			onTap(b, () => writeAlign(align));
			aligns.set(align, b);
			alignLine.appendChild(b);
		}
		const nowrap = button("dmna-nowrap-btn", "", "No wrap — keep each line on one line");
		nowrap.append(nowrapIcon(), "No wrap");
		onTap(nowrap, toggleNowrap);
		left.append(linesTitle, alignLine, nowrap);
		const right = div("dmna-align-right");
		const placeTitle = div("dmna-align-title");
		placeTitle.textContent = "Position in the box";
		const grid = div("dmna-pos-grid");
		grid.setAttribute("role", "group");
		grid.setAttribute("aria-label", "Position in the box");
		const cells = [];
		const names = [[
			"top",
			"middle",
			"bottom"
		], [
			"left",
			"center",
			"right"
		]];
		for (let v = 0; v < 3; v++) for (let h = 0; h < 3; h++) {
			const b = button("dmna-pos-cell", "", `Position: ${h === 1 && v === 1 ? "center" : `${names[0][v]} ${names[1][h]}`}`);
			b.dataset.h = String(h);
			b.dataset.v = String(v);
			b.appendChild(document.createElement("span")).className = "dmna-pos-dot";
			onTap(b, () => writePosition(h, v));
			cells.push(b);
			grid.appendChild(b);
		}
		right.append(placeTitle, grid);
		pane.append(left, right);
		els$4 = {
			note,
			aligns,
			nowrap,
			cells
		};
	}
	function div(className) {
		const el = document.createElement("div");
		el.className = className;
		return el;
	}
	function button(className, text, label) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = className;
		b.textContent = text;
		b.title = label;
		b.setAttribute("aria-label", label);
		return b;
	}
	function onTap(b, action) {
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			action();
		});
	}
	function svg() {
		const icon = document.createElementNS(SVG_NS$3, "svg");
		icon.setAttribute("viewBox", "0 0 18 14");
		icon.setAttribute("width", "18");
		icon.setAttribute("height", "14");
		icon.setAttribute("aria-hidden", "true");
		return icon;
	}
	function line(icon, x1, y, x2) {
		const l = document.createElementNS(SVG_NS$3, "line");
		l.setAttribute("x1", String(x1));
		l.setAttribute("y1", String(y));
		l.setAttribute("x2", String(x2));
		l.setAttribute("y2", String(y));
		icon.appendChild(l);
	}
	function alignIcon(align) {
		const icon = svg();
		[
			18,
			11,
			18,
			11
		].forEach((w, i) => {
			const x = align === "left" ? 0 : align === "right" ? 18 - w : (18 - w) / 2;
			line(icon, x, 1 + i * 4, x + w);
		});
		return icon;
	}
	function nowrapIcon() {
		const icon = svg();
		for (const x of [5, 13]) {
			const side = document.createElementNS(SVG_NS$3, "line");
			side.setAttribute("x1", String(x));
			side.setAttribute("y1", "2");
			side.setAttribute("x2", String(x));
			side.setAttribute("y2", "12");
			side.setAttribute("class", "dmna-nowrap-side");
			icon.appendChild(side);
		}
		line(icon, 1, 7, 17);
		for (const points of ["3.5,4 1,7 3.5,10", "14.5,4 17,7 14.5,10"]) {
			const head = document.createElementNS(SVG_NS$3, "polyline");
			head.setAttribute("points", points);
			icon.appendChild(head);
		}
		return icon;
	}
	function refreshTextAlignRow() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$4 || !note || getEmbedRow() !== "align") return;
		const text = note.current.text;
		const noText = !hasNoteText(text);
		els$4.note.textContent = noText && !note.isDeleted ? "no text" : "";
		syncAlignControls(els$4, text, note.isDeleted || noText);
		syncPositionPad(els$4, text, note.isDeleted);
	}
	function syncAlignControls(row, text, off) {
		const whole = readWholeNoteStyle(text);
		const align = whole.textAlign ?? "center";
		for (const [a, b] of row.aligns) {
			setPressed(b, a === align);
			b.disabled = off;
		}
		setPressed(row.nowrap, whole.whiteSpace === "nowrap");
		row.nowrap.disabled = off;
	}
	function syncPositionPad(row, text, off) {
		const { h, v } = readBoxPosition(text);
		for (const cell of row.cells) {
			setPressed(cell, Number(cell.dataset.h) === h && Number(cell.dataset.v) === v);
			cell.disabled = off;
		}
	}
	function setPressed(b, on) {
		b.classList.toggle("is-on", on);
		b.setAttribute("aria-pressed", String(on));
	}
	function activeText$1() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		return note && !note.isDeleted ? note.current.text : null;
	}
	function writeAlign(align) {
		const text = activeText$1();
		if (text !== null) writeWhole(patchWholeNoteStyle(text, { textAlign: align === "center" ? null : align }));
	}
	function toggleNowrap() {
		const text = activeText$1();
		if (text !== null) writeWhole(patchWholeNoteStyle(text, { whiteSpace: readWholeNoteStyle(text).whiteSpace === "nowrap" ? null : "nowrap" }));
	}
	function writePosition(h, v) {
		const text = activeText$1();
		if (text !== null) writeWhole(patchBoxAttrs(text, boxPositionPatch(h, v)));
	}
	function writeWhole(next) {
		const text = activeText$1();
		if (text === null || next === text || !hasNoteText(text) || !writeText$5?.(next)) refreshTextAlignRow();
	}
	var NOTE_FONTS = [
		{
			label: "Default",
			value: ""
		},
		{
			label: "comic",
			value: "comic"
		},
		{
			label: "narrow",
			value: "narrow"
		},
		{
			label: "mono",
			value: "mono"
		},
		{
			label: "slab sans",
			value: "'slab sans'"
		},
		{
			label: "slab serif",
			value: "'slab serif'"
		},
		{
			label: "formal serif",
			value: "'formal serif'"
		},
		{
			label: "formal cursive",
			value: "'formal cursive'"
		},
		{
			label: "print",
			value: "print"
		},
		{
			label: "hand",
			value: "hand"
		},
		{
			label: "childlike",
			value: "childlike"
		},
		{
			label: "blackletter",
			value: "blackletter"
		},
		{
			label: "scary",
			value: "scary"
		}
	];
	var ALIASES = {
		"comic sans ms": "comic",
		"arial narrow": "narrow",
		rockwell: "slab serif",
		impact: "slab sans"
	};
	var nameKey = (name) => name.replace(/["']/g, "").trim().replace(/\s+/g, " ").toLowerCase();
	function noteFontOf(value) {
		if (!value?.trim()) return NOTE_FONTS[0];
		const first = nameKey(value.split(",")[0]);
		const key = ALIASES[first] ?? first;
		return NOTE_FONTS.find((f) => f.value && nameKey(f.value) === key) ?? null;
	}
	var CELLS = [
		{
			dir: [-1, -1],
			label: "Shadow up and left"
		},
		{
			dir: [0, -1],
			label: "Shadow up"
		},
		{
			dir: [1, -1],
			label: "Shadow up and right"
		},
		{
			dir: [-1, 0],
			label: "Shadow left"
		},
		{
			dir: [0, 0],
			label: "Glow around the text"
		},
		{
			dir: [1, 0],
			label: "Shadow right"
		},
		{
			dir: [-1, 1],
			label: "Shadow down and left"
		},
		{
			dir: [0, 1],
			label: "Shadow down"
		},
		{
			dir: [1, 1],
			label: "Shadow down and right"
		}
	];
	var SVG_NS$2 = "http://www.w3.org/2000/svg";
	var SWATCHES$1 = ["#000000", "#ffffff"];
	var SHADOW_DISTANCE_MIN = .02;
	var SHADOW_DISTANCE_MAX = .2;
	var SHADOW_DISTANCE_DEFAULT = .07;
	var SHADOW_BLUR_MAX = .4;
	var STEP = .01;
	var GLOW_BLUR = .15;
	var NOTE_NO_TEXT$3 = "no text";
	var NOTE_CUSTOM$3 = "Custom — edit in the text";
	var NOTE_HIDDEN = "Hidden by the stroke";
	var MSG_UNDER_STROKE = "⚠️ Stroke would hide it — move it or recolor it";
	var els$3 = null;
	var writeText$4 = null;
	var look = {
		distance: SHADOW_DISTANCE_DEFAULT,
		blur: 0,
		color: "#000000"
	};
	var shown$1 = null;
	var written = null;
	function createTextShadowRow(pane, write) {
		writeText$4 = write;
		const left = document.createElement("div");
		left.className = "dmna-shadow-left";
		const padTitle = document.createElement("div");
		padTitle.className = "dmna-shadow-title";
		padTitle.textContent = "Shadow falls";
		const grid = document.createElement("div");
		grid.className = "dmna-shadow-grid";
		const cells = CELLS.map((cell) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "dmna-shadow-cell";
			b.dataset.dir = cell.dir.join(",");
			b.title = cell.label;
			b.setAttribute("aria-label", cell.label);
			b.setAttribute("aria-pressed", "false");
			b.appendChild(cellIcon(cell.dir));
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				pickDirection(cell.dir);
			});
			grid.appendChild(b);
			return b;
		});
		left.append(padTitle, grid);
		const right = document.createElement("div");
		right.className = "dmna-shadow-right";
		const note = document.createElement("div");
		note.className = "dmna-shadow-note";
		const distance = slider("Distance", SHADOW_DISTANCE_MIN, SHADOW_DISTANCE_MAX, right, (value) => {
			look = {
				...look,
				distance: value
			};
			writeShown();
		});
		const blur = slider("Blur", 0, SHADOW_BLUR_MAX, right, (value) => {
			look = {
				...look,
				blur: value
			};
			writeShown("blur");
		});
		const colorLine = document.createElement("div");
		colorLine.className = "dmna-shadow-colors";
		const swatches = SWATCHES$1.map((color) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "dmna-shadow-swatch";
			b.dataset.color = color;
			b.style.setProperty("--dmna-swatch", color);
			b.title = `Shadow color ${color}`;
			b.setAttribute("aria-label", `Shadow color ${color}`);
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				pickColor(color);
			});
			colorLine.appendChild(b);
			return b;
		});
		const hex = document.createElement("input");
		hex.type = "text";
		hex.className = "dmna-shadow-hex";
		hex.maxLength = 7;
		hex.spellcheck = false;
		hex.autocomplete = "off";
		hex.setAttribute("aria-label", "Shadow color HEX");
		listenForFieldCommit(hex, () => {
			const color = normalizeHex(hex.value);
			if (color) pickColor(color.toLowerCase());
			else refreshTextShadowRow();
		});
		colorLine.appendChild(hex);
		right.insertBefore(note, right.firstChild);
		right.appendChild(colorLine);
		pane.append(left, right);
		els$3 = {
			cells,
			distance,
			blur,
			swatches,
			hex,
			note
		};
	}
	function cellIcon(dir) {
		const svg = document.createElementNS(SVG_NS$2, "svg");
		svg.setAttribute("viewBox", "0 0 20 20");
		svg.setAttribute("width", "20");
		svg.setAttribute("height", "20");
		svg.setAttribute("aria-hidden", "true");
		svg.setAttribute("fill", "none");
		svg.setAttribute("stroke", "currentColor");
		svg.setAttribute("stroke-width", "1.8");
		svg.setAttribute("stroke-linecap", "round");
		svg.setAttribute("stroke-linejoin", "round");
		if (dir[0] === 0 && dir[1] === 0) {
			for (const radius of ["7", "3"]) {
				const ring = document.createElementNS(SVG_NS$2, "circle");
				ring.setAttribute("cx", "10");
				ring.setAttribute("cy", "10");
				ring.setAttribute("r", radius);
				svg.appendChild(ring);
			}
			return svg;
		}
		const path = document.createElementNS(SVG_NS$2, "path");
		path.setAttribute("d", "M3 10H17M12 5L17 10L12 15");
		const angle = Math.atan2(dir[1], dir[0]) * 180 / Math.PI;
		path.setAttribute("transform", `rotate(${angle} 10 10)`);
		svg.appendChild(path);
		return svg;
	}
	function slider(name, min, max, parent, onChange) {
		const line = document.createElement("label");
		line.className = "dmna-shadow-line";
		const label = document.createElement("span");
		label.className = "dmna-shadow-label";
		label.textContent = name;
		const input = document.createElement("input");
		input.type = "range";
		input.className = "dmna-shadow-slider";
		input.dataset.slider = name.toLowerCase();
		input.min = String(min);
		input.max = String(max);
		input.step = String(STEP);
		input.setAttribute("aria-label", `Shadow ${name.toLowerCase()}`);
		const slide = new SlideTracker();
		input.addEventListener("input", () => {
			const id = getActiveNoteId();
			if (id) slide.moved(id, false);
		});
		input.addEventListener("change", () => {
			if (slide.end() !== false) onChange(Number(input.value));
			else refreshTextShadowRow();
		});
		line.append(label, input);
		parent.appendChild(line);
		return input;
	}
	function mirrorOf(text) {
		const flip = readWholeNoteStyle(text).flip;
		return [flip === "h" || flip === "both" ? -1 : 1, flip === "v" || flip === "both" ? -1 : 1];
	}
	var sign = (n) => n > 0 ? 1 : n < 0 ? -1 : 0;
	var clamp = (n, min, max) => Math.min(max, Math.max(min, n));
	function refreshTextShadowRow() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$3 || !note || getEmbedRow() !== "shadow") return;
		const text = note.current.text;
		const noText = !hasNoteText(text);
		const { shadow, custom } = readTextShadow(text);
		takeShadow(text, custom ? null : shadow);
		written = custom ? null : shadow;
		syncShadowControls(els$3, note.isDeleted || noText || custom);
		const hidden = !noText && !custom && id !== null && shadowHiddenNow(id, text);
		els$3.note.textContent = noText ? NOTE_NO_TEXT$3 : custom ? NOTE_CUSTOM$3 : hidden ? NOTE_HIDDEN : "";
		els$3.note.classList.toggle("is-warn", !noText && (custom || hidden));
	}
	function takeShadow(text, shadow) {
		shown$1 = null;
		if (!shadow) return;
		const e = entryEffect(shadow);
		const [mx, my] = mirrorOf(text);
		shown$1 = [sign(e.x) * mx, sign(e.y) * my];
		look = {
			distance: shown$1[0] || shown$1[1] ? clamp(Math.max(Math.abs(e.x), Math.abs(e.y)), SHADOW_DISTANCE_MIN, SHADOW_DISTANCE_MAX) : look.distance,
			blur: clamp(e.blur, 0, SHADOW_BLUR_MAX),
			color: e.color ?? look.color
		};
	}
	function syncShadowControls(row, off) {
		row.cells.forEach((b, i) => {
			const dir = CELLS[i].dir;
			const on = shown$1 !== null && dir[0] === shown$1[0] && dir[1] === shown$1[1];
			b.classList.toggle("is-on", on);
			b.setAttribute("aria-pressed", String(on));
			b.disabled = off;
		});
		const glow = shown$1 !== null && shown$1[0] === 0 && shown$1[1] === 0;
		row.distance.value = String(look.distance);
		row.distance.disabled = off || glow;
		row.blur.value = String(look.blur);
		row.blur.disabled = off;
		for (const b of row.swatches) {
			b.classList.toggle("is-on", b.dataset.color === look.color);
			b.disabled = off;
		}
		if (document.activeElement !== row.hex) row.hex.value = look.color;
		row.hex.disabled = off;
	}
	function pickDirection(dir) {
		if (shown$1 && shown$1[0] === dir[0] && shown$1[1] === dir[1]) write(null);
		else write(dir);
	}
	function pickColor(color) {
		look = {
			...look,
			color
		};
		writeShown("color");
	}
	function writeShown(only) {
		if (shown$1) write(shown$1, only);
		else refreshTextShadowRow();
	}
	function write(dir, only) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!id || !note || note.isDeleted || !writeText$4) return;
		const text = note.current.text;
		if (!hasNoteText(text) || readTextShadow(text).custom) {
			refreshTextShadowRow();
			return;
		}
		let entry = null;
		if (dir) {
			const [mx, my] = mirrorOf(text);
			const blur = dir[0] === 0 && dir[1] === 0 && look.blur === 0 ? GLOW_BLUR : look.blur;
			entry = effectEntry({
				x: dir[0] * mx * look.distance,
				y: dir[1] * my * look.distance,
				blur,
				color: look.color
			});
			if (only && written) entry = only === "blur" ? {
				...written,
				blur: entry.blur
			} : {
				...written,
				color: entry.color
			};
		}
		if (entry && !textShadowFitsNote(text, entry)) {
			showToast(MSG_UNDER_STROKE, "warning");
			refreshTextShadowRow();
			return;
		}
		const next = patchTextShadow(text, entry);
		if (next === text || !writeText$4(next)) {
			refreshTextShadowRow();
			return;
		}
		warnIfShadowHidden(id, text, next);
	}
	function shadowHiddenNow(id, text) {
		const metrics = readRadiusMetrics(id);
		if (!metrics) return false;
		const percent = readWholeNoteStyle(text).fontPercent ?? 100;
		return textShadowHidden(text, metrics.fontPx * percent / 100);
	}
	function warnIfShadowHidden(id, before, after) {
		if (!shadowHiddenNow(id, before) && shadowHiddenNow(id, after)) showToast(MSG_SHADOW_UNDER_STROKE, "warning");
	}
	var editListeners = [];
	function onStyleEdit(listener) {
		editListeners.push(listener);
	}
	function getActiveStyleSnapshot() {
		const spanProps = new Map();
		const divProps = new Map();
		const ta = getPopoverInputElement();
		if (!ta || ta.selectionStart === ta.selectionEnd) return {
			spanProps,
			divProps
		};
		const sel = panelSelection(ta) ?? {
			start: ta.selectionStart,
			end: ta.selectionEnd
		};
		const layers = detectOuterLayers(ta.value.slice(0, sel.start), ta.value.slice(sel.end));
		for (let i = layers.length - 1; i >= 0; i--) {
			const layer = layers[i];
			if (!layer.styleProps) continue;
			let target;
			if (layer.tag === "span") target = spanProps;
			else if (layer.tag === "div") target = divProps;
			else target = null;
			if (!target) continue;
			for (const [k, v] of layer.styleProps) target.set(k, v);
		}
		return {
			spanProps,
			divProps
		};
	}
	function panelSelection(ta) {
		const range = stylableRange(ta.value, ta.selectionStart, ta.selectionEnd);
		return range ? peelWholeElements(ta.value, range.start, range.end) : null;
	}
	var strokeWrite = {
		merge: false,
		live: false
	};
	function writePanelEdit(ta, edit) {
		const changed = edit.text !== ta.value;
		if (changed) {
			if (!strokeWrite.merge) captureUndoSnapshot(ta);
			ta.value = edit.text;
		}
		ta.setSelectionRange(edit.start, edit.end);
		if (!strokeWrite.live) ta.focus();
		if (changed) ta.dispatchEvent(new Event("input", { bubbles: true }));
		for (const listener of editListeners) listener();
	}
	function captureUndoSnapshot(ta) {
		const noteId = getActiveNoteId();
		if (!noteId) return;
		pushTextAction(noteId, {
			text: ta.value,
			selectionStart: ta.selectionStart,
			selectionEnd: ta.selectionEnd
		});
	}
	function applySpanStyle(prop, value) {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return;
		let edit = clearInnerSpanStyle(ta.value, sel.start, sel.end, prop);
		const span = layersAround(edit).find((l) => l.tag === "span");
		if (span) {
			const props = new StyleMap(span.styleProps ?? []);
			props.set(prop, value);
			edit = withOpenTag(edit, span, rebuildOpenTag(edit.text, span.open, props));
		} else edit = wrapped(edit, spanOpenTag(prop, value), "</span>");
		writePanelEdit(ta, edit);
	}
	function removeSpanStyle(prop) {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return;
		let edit = clearInnerSpanStyle(ta.value, sel.start, sel.end, prop);
		const target = layersAround(edit).find((l) => l.tag === "span" && l.styleProps?.has(prop));
		if (target) {
			const props = new StyleMap(target.styleProps);
			props.delete(prop);
			edit = props.size === 0 && hasOnlyStyle(edit.text, target.open) ? withoutLayer(edit, target) : withOpenTag(edit, target, rebuildOpenTag(edit.text, target.open, props));
		}
		writePanelEdit(ta, edit);
	}
	function selectionStroke() {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return null;
		const current = textShadowAt(ta.value, sel.start, sel.end);
		const split = current === null ? null : splitTextShadow(current);
		return split && split.stroke.length > 0 ? readStrokeShape(split.stroke) : null;
	}
	var strokeWritten = null;
	function resetStrokeWrites() {
		strokeWritten = null;
	}
	function writeStrokePick(pick, live) {
		const ta = getPopoverInputElement();
		if (!ta) return;
		strokeWrite.merge = strokeWritten !== null && strokeWritten === ta.value;
		strokeWrite.live = live;
		const before = ta.value;
		try {
			applyStrokePick(pick);
		} finally {
			strokeWrite.merge = false;
			strokeWrite.live = false;
		}
		if (ta.value !== before) strokeWritten = ta.value;
	}
	function applyStrokePick(pick) {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return;
		const current = textShadowAt(ta.value, sel.start, sel.end);
		const split = current === null ? {
			stroke: [],
			shadow: null
		} : splitTextShadow(current);
		if (!split) {
			writeTextShadow(pick && pick.textShadow);
			return;
		}
		const had = split.stroke;
		if (!pick && had.length === 0) return;
		if (pick && isSameStroke(had, pick)) {
			if (!strokeWrite.live) ta.focus();
			return;
		}
		const value = joinTextShadow(pick ? pickedStroke(had, pick) : [], split.shadow);
		const before = ta.value;
		const needed = pick !== null || !inheritsTextShadow(before, sel, value);
		writeTextShadow(value && needed ? value : null);
		const id = getActiveNoteId();
		if (pick && id) warnIfShadowHidden(id, before, ta.value);
	}
	function writeTextShadow(value) {
		if (value === null) removeSpanStyle("text-shadow");
		else applySpanStyle("text-shadow", value);
	}
	function pickedStroke(had, pick) {
		return had.length && !pick.shapeChanged ? recolorShadows(had, pick.color) : parseTextShadow(pick.textShadow) ?? [];
	}
	function isSameStroke(had, pick) {
		return !pick.shapeChanged && had.length > 0 && had.every((e) => e.color !== null && cssColorToHex(e.color) === cssColorToHex(pick.color));
	}
	function inheritsTextShadow(text, sel, value) {
		const own = detectOuterLayers(text.slice(0, sel.start), text.slice(sel.end)).find((l) => l.tag === "span" && l.styleProps?.has("text-shadow"));
		if (!own) return false;
		const outside = textShadowAt(text, own.openStart, sel.end + own.closeStart + own.closeLen);
		const split = outside === null ? null : splitTextShadow(outside);
		return split !== null && split.stroke.length === 0 && joinTextShadow([], split.shadow) === value;
	}
	function applyWrap(tag) {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return;
		writePanelEdit(ta, wrapped(unwrapInnerTags(ta.value, sel.start, sel.end, tag), `<${tag}>`, `</${tag}>`));
	}
	function applyUnwrap(tag) {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return;
		const edit = {
			text: ta.value,
			...sel
		};
		const found = layersAround(edit).find((l) => l.tag === tag);
		if (!found) return;
		const out = withoutLayer(edit, found);
		writePanelEdit(ta, unwrapInnerTags(out.text, out.start, out.end, tag));
	}
	function toggleTagWrap(tag) {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return;
		if (layersAround({
			text: ta.value,
			...sel
		}).some((l) => l.tag === tag)) applyUnwrap(tag);
		else applyWrap(tag);
	}
	function applyRubyWrap(start, end, reading) {
		const ta = getPopoverInputElement();
		if (!ta) return;
		const rt = `<rt>${reading.replace(/[<>"]/g, "")}</rt>`;
		const edit = wrapped({
			text: ta.value,
			start,
			end
		}, "<ruby>", rt + "</ruby>");
		writePanelEdit(ta, {
			...edit,
			end: edit.end + rt.length
		});
	}
	function applyRubyUnwrap() {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!ta || !sel) return;
		const found = layersAround({
			text: ta.value,
			...sel
		}).find((l) => l.tag === "ruby");
		if (!found) return;
		const out = withoutLayer({
			text: ta.value,
			...sel
		}, found);
		const base = out.text.slice(out.start, out.end).replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, "");
		writePanelEdit(ta, {
			text: out.text.slice(0, out.start) + base + out.text.slice(out.end),
			start: out.start,
			end: out.start + base.length
		});
	}
	function applyLinkWrap(start, end, url) {
		const ta = getPopoverInputElement();
		if (!ta) return;
		writePanelEdit(ta, wrapped(unwrapInnerTags(ta.value, start, end, "a"), `<a href="${url}">`, "</a>"));
	}
	var TARGET_WHOLE = "whole note";
	var TARGET_SELECTION = "selection";
	var TARGET_NO_TEXT = "no text";
	var TARGET_CUSTOM = "custom font — edit in the text";
	var els$2 = null;
	var writeText$3 = null;
	var readInput$1 = null;
	var scrolledFor = null;
	function createTextFontRow(pane, write, input) {
		writeText$3 = write;
		readInput$1 = input;
		const head = document.createElement("div");
		head.className = "dmna-font-row-title";
		const title = document.createElement("span");
		title.textContent = "Font";
		const target = document.createElement("span");
		target.className = "dmna-font-row-target";
		head.append(title, target);
		const strip = document.createElement("div");
		strip.className = "dmna-font-strip";
		strip.setAttribute("role", "group");
		strip.setAttribute("aria-label", "Font");
		const buttons = new Map();
		for (const font of NOTE_FONTS) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "dmna-font-pick";
			b.dataset.value = font.value;
			b.textContent = font.label;
			b.title = font.value ? `Font: ${font.label}` : "Default font";
			b.setAttribute("aria-pressed", "false");
			if (font.value) b.style.fontFamily = font.value;
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				writeFont(font);
			});
			strip.appendChild(b);
			buttons.set(font.value, b);
		}
		listenForStripScroll(strip);
		pane.append(head, strip);
		els$2 = {
			strip,
			buttons,
			target
		};
	}
	function selectionIsTarget() {
		const ta = readInput$1?.();
		return !!ta && ta.selectionStart !== ta.selectionEnd && stylableRange(ta.value, ta.selectionStart, ta.selectionEnd) !== null;
	}
	function currentFont(text, selection) {
		const whole = readWholeNoteStyle(text).fontFamily;
		return selection ? getActiveStyleSnapshot().spanProps.get("font-family") ?? whole : whole;
	}
	function refreshTextFontRow() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$2 || !id || !note || getEmbedRow() !== "font") return;
		const text = note.current.text;
		const selection = !note.isDeleted && selectionIsTarget();
		const noText = !selection && !hasNoteText(text);
		const font = noteFontOf(currentFont(text, selection));
		const lit = syncFontButtons(els$2, font, note.isDeleted || noText || font === null);
		els$2.target.textContent = noText ? TARGET_NO_TEXT : font === null ? TARGET_CUSTOM : selection ? TARGET_SELECTION : TARGET_WHOLE;
		els$2.target.classList.toggle("is-warn", font === null && !noText);
		if (scrolledFor !== id && lit) {
			scrolledFor = id;
			scrollIntoStrip(els$2.strip, lit);
		}
	}
	function syncFontButtons(row, font, off) {
		let lit;
		for (const [value, b] of row.buttons) {
			const on = font !== null && value === font.value;
			b.classList.toggle("is-on", on);
			b.setAttribute("aria-pressed", String(on));
			b.disabled = off;
			if (on) lit = b;
		}
		return lit;
	}
	function scrollIntoStrip(strip, b) {
		const left = b.offsetLeft - strip.offsetLeft;
		if (left < strip.scrollLeft || left + b.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = Math.max(0, left - 8);
	}
	function writeFont(font) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!note || note.isDeleted || !writeText$3) return;
		const text = note.current.text;
		const selection = selectionIsTarget();
		if (noteFontOf(currentFont(text, selection))?.value === font.value) {
			refreshTextFontRow();
			return;
		}
		if (selection) {
			snapToStylableSelection();
			if (font.value) applySpanStyle("font-family", font.value);
			else removeSpanStyle("font-family");
			refreshTextFontRow();
			return;
		}
		const next = hasNoteText(text) ? patchWholeNoteStyle(text, { fontFamily: font.value || null }) : text;
		if (next === text || !writeText$3(next)) refreshTextFontRow();
	}
	var SVG_NS$1 = "http://www.w3.org/2000/svg";
	var LETTER = "M8 19 V5 H13 A3.5 3.5 0 0 1 13 12 H8 M12.5 12 L16.5 19";
	var MIRRORS = [
		{
			flip: "h",
			label: "Mirror the text left to right",
			turn: "translate(24 0) scale(-1 1)"
		},
		{
			flip: "v",
			label: "Mirror the text top to bottom",
			turn: "translate(0 24) scale(1 -1)"
		},
		{
			flip: "both",
			label: "Mirror the text both ways",
			turn: "translate(24 24) scale(-1 -1)"
		}
	];
	var BOX_HINT = " (the box: Box › Rotate)";
	var NOTE_NO_TEXT$2 = "no text";
	var NOTE_CUSTOM$2 = "custom";
	var NOTE_CUSTOM_LONG$1 = "custom transform — edit in the text";
	var els$1 = null;
	var writeText$2 = null;
	function createTextMirrorRow(pane, write) {
		writeText$2 = write;
		const line = document.createElement("div");
		line.className = "dmna-measure-line";
		const title = document.createElement("div");
		title.className = "dmna-measure-name";
		const name = document.createElement("span");
		name.textContent = "Mirror";
		const note = document.createElement("span");
		note.className = "dmna-measure-note dmna-mirror-note";
		title.append(name, note);
		const group = document.createElement("div");
		group.className = "dmna-mirror-group";
		const buttons = new Map();
		for (const mirror of MIRRORS) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "dmna-mirror-btn";
			b.dataset.flip = mirror.flip;
			b.title = mirror.label + BOX_HINT;
			b.setAttribute("aria-label", mirror.label);
			b.setAttribute("aria-pressed", "false");
			const icon = document.createElementNS(SVG_NS$1, "svg");
			icon.setAttribute("viewBox", "0 0 24 24");
			icon.setAttribute("aria-hidden", "true");
			const g = document.createElementNS(SVG_NS$1, "g");
			g.setAttribute("transform", mirror.turn);
			const letter = document.createElementNS(SVG_NS$1, "path");
			letter.setAttribute("d", LETTER);
			g.appendChild(letter);
			icon.appendChild(g);
			b.appendChild(icon);
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				writeMirror(mirror.flip);
			});
			group.appendChild(b);
			buttons.set(mirror.flip, b);
		}
		line.append(title, group);
		pane.append(line);
		els$1 = {
			buttons,
			note
		};
	}
	function refreshTextMirrorRow() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els$1 || !note || getEmbedRow() !== "shape") return;
		const text = note.current.text;
		const flip = readWholeNoteStyle(text).flip;
		const noText = !hasNoteText(text);
		const custom = flip === void 0;
		for (const [each, b] of els$1.buttons) {
			const on = each === flip;
			b.classList.toggle("is-on", on);
			b.setAttribute("aria-pressed", String(on));
			b.disabled = note.isDeleted || noText || custom;
		}
		els$1.note.textContent = noText ? NOTE_NO_TEXT$2 : custom ? NOTE_CUSTOM$2 : "";
		els$1.note.title = !noText && custom ? NOTE_CUSTOM_LONG$1 : "";
		els$1.note.classList.toggle("is-warn", !noText && custom);
	}
	function writeMirror(flip) {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!note || note.isDeleted || !writeText$2) return;
		const text = note.current.text;
		const now = readWholeNoteStyle(text).flip;
		if (now === void 0 || !hasNoteText(text)) {
			refreshTextMirrorRow();
			return;
		}
		const to = now === flip ? null : flip;
		let next = patchWholeNoteStyle(text, { flip: to });
		const { shadow, custom } = readTextShadow(text);
		if (shadow && !custom) next = patchTextShadow(next, turnShadow(shadow, now, to));
		if (next === text || !writeText$2(next)) refreshTextMirrorRow();
	}
	var flipsX = (f) => f === "h" || f === "both";
	var flipsY = (f) => f === "v" || f === "both";
	function turnShadow(shadow, from, to) {
		const sx = flipsX(from) === flipsX(to) ? 1 : -1;
		const sy = flipsY(from) === flipsY(to) ? 1 : -1;
		return {
			...shadow,
			x: {
				...shadow.x,
				value: shadow.x.value * sx || 0
			},
			y: {
				...shadow.y,
				value: shadow.y.value * sy || 0
			}
		};
	}
	var SOFTEN_MAX_PX = 2;
	var SOFTEN_STEP_PX = .25;
	var NOTE_OFF = "off";
	var NOTE_NO_TEXT$1 = "no text";
	var NOTE_CUSTOM$1 = "custom filter";
	var els = null;
	var writeText$1 = null;
	var slide = new SlideTracker((id) => setPreviewWholePatch(id, null));
	function createTextSoftenRow(parent, write) {
		writeText$1 = write;
		const title = document.createElement("div");
		title.className = "dmna-soften-title";
		const name = document.createElement("span");
		name.textContent = "Soften";
		const note = document.createElement("span");
		note.className = "dmna-soften-note";
		title.append(name, note);
		const slider = document.createElement("input");
		slider.type = "range";
		slider.className = "dmna-soften-slider";
		slider.min = "0";
		slider.max = String(SOFTEN_MAX_PX);
		slider.step = String(SOFTEN_STEP_PX);
		slider.value = "0";
		slider.title = "Soften the letters, in pixels of the image";
		slider.setAttribute("aria-label", "Soften the letters");
		listenForSlide(slider, {
			onSlide,
			onRelease
		});
		parent.append(title, slider);
		els = {
			slider,
			note
		};
	}
	function currentPx(text) {
		const soften = readWholeNoteStyle(text).soften;
		return soften ? soften * imagePxPerNoteEm() : soften;
	}
	function toSlider(px) {
		return Math.round(Math.min(SOFTEN_MAX_PX, px ?? 0) / SOFTEN_STEP_PX) * SOFTEN_STEP_PX;
	}
	function formatPx(px) {
		return `${Math.round(px * 100) / 100} px`;
	}
	function refreshTextSoftenRow(noteChanged = false) {
		if (noteChanged) slide.cancel();
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els || !note || getEmbedRow() !== "font") return;
		const text = note.current.text;
		const noText = !hasNoteText(text);
		const px = currentPx(text);
		const custom = px === void 0;
		els.slider.disabled = note.isDeleted || noText || custom;
		els.slider.value = String(toSlider(px ?? null));
		els.note.textContent = noText ? NOTE_NO_TEXT$1 : custom ? NOTE_CUSTOM$1 : px ? formatPx(px) : NOTE_OFF;
		els.note.classList.toggle("is-warn", !noText && custom);
	}
	function sliderSoften() {
		const px = Number(els?.slider.value ?? 0);
		return px > 0 ? px / imagePxPerNoteEm() : null;
	}
	function onSlide() {
		const id = getActiveNoteId();
		if (!els || !id) return;
		slide.moved(id);
		const px = Number(els.slider.value);
		els.note.textContent = px ? formatPx(px) : NOTE_OFF;
		setPreviewWholePatch(id, { soften: sliderSoften() });
	}
	function onRelease(cancelled = false) {
		const slid = slide.end() === true;
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		if (!els || !note || note.isDeleted) return;
		const text = note.current.text;
		const px = currentPx(text);
		if (!slid || cancelled || px === void 0 || !hasNoteText(text) || toSlider(px) === Number(els.slider.value)) {
			refreshTextSoftenRow();
			return;
		}
		const next = patchWholeNoteStyle(text, { soften: sliderSoften() });
		if (next === text || !writeText$1?.(next)) refreshTextSoftenRow();
	}
	function cancelTextSoftenMove() {
		slide.cancel();
	}
	var PERCENT = {
		sign: "%",
		name: "percent"
	};
	var inPercent = (factor) => Math.round(factor * 1e3) / 10;
	var MEASURES = [
		{
			id: "size",
			row: "size",
			label: "Size",
			name: "Font size",
			slider: {
				min: 50,
				max: 300,
				step: 5
			},
			field: {
				min: 10,
				max: 999
			},
			snap: {
				points: FONT_SNAP_POINTS,
				reach: 5
			},
			unit: PERCENT,
			normal: 100,
			read: (whole) => whole.fontPercent,
			patch: (percent) => ({ fontSize: percent === 100 ? null : `${percent}%` })
		},
		{
			id: "height",
			row: "shape",
			label: "Height",
			name: "Letter height",
			slider: {
				min: 50,
				max: 300,
				step: 5
			},
			field: {
				min: 10,
				max: 999
			},
			snap: {
				points: FONT_SNAP_POINTS,
				reach: 5
			},
			unit: PERCENT,
			normal: 100,
			read: (whole) => whole.flip === void 0 || whole.innerTransform ? null : inPercent(whole.stretch.y),
			patch: (percent) => ({ stretchY: percent / 100 })
		},
		{
			id: "spacing",
			row: "size",
			label: "Spacing",
			name: "Letter spacing",
			slider: {
				min: -20,
				max: 50,
				step: 1
			},
			field: {
				min: -50,
				max: 200
			},
			snap: {
				points: SPACING_SNAP_POINTS,
				reach: 2
			},
			unit: PERCENT,
			normal: 0,
			read: (whole) => whole.letterSpacing === void 0 ? null : inPercent(whole.letterSpacing),
			patch: (percent) => ({ letterSpacing: percent / 100 })
		},
		{
			id: "line",
			row: "size",
			label: "Line",
			name: "Line height",
			slider: {
				min: 60,
				max: 250,
				step: 5
			},
			field: {
				min: 10,
				max: 500
			},
			snap: {
				points: LINE_HEIGHT_SNAP_POINTS,
				reach: 5
			},
			unit: PERCENT,
			normal: 125,
			read: (whole) => whole.lineHeight === void 0 ? null : whole.lineHeight === null ? 125 : inPercent(whole.lineHeight),
			patch: (percent) => ({ lineHeight: percent === 125 ? null : percent / 100 })
		},
		{
			id: "slant",
			row: "shape",
			label: "Slant",
			name: "Slant",
			slider: {
				min: -45,
				max: 45,
				step: 1
			},
			field: {
				min: -80,
				max: 80
			},
			snap: {
				points: SLANT_SNAP_POINTS,
				reach: 2
			},
			unit: {
				sign: "°",
				name: "degrees"
			},
			normal: 0,
			read: (whole) => whole.flip === void 0 || whole.innerTransform ? null : whole.slant,
			patch: (degrees) => ({ slant: degrees })
		}
	];
	var NOTE_NO_TEXT = "no text";
	var NOTE_CUSTOM = "custom";
	var NOTE_SELECTION = "Selection";
	var NOTE_WHOLE = "whole note";
	var NOTE_CUSTOM_LONG = "Set in the text in a way this can’t change";
	var lines = [];
	var writeText = null;
	var readInput = null;
	function createMeasureLines(pane, row, write, input) {
		writeText = write;
		readInput = input;
		const built = MEASURES.filter((m) => m.row === row).map((m) => new MeasureLine(m));
		lines = [...lines.filter((l) => l.measure.row !== row), ...built];
		pane.append(...built.map((l) => l.element));
	}
	function refreshMeasureLines(row, noteChanged) {
		for (const line of lines) if (line.measure.row === row) line.refresh(noteChanged);
	}
	function cancelMeasureMoves() {
		for (const line of lines) line.cancelMove();
	}
	var MeasureLine = class {
		measure;
		element = document.createElement("div");
		note = document.createElement("span");
		slider = document.createElement("input");
		field = document.createElement("input");
		slide = new SlideTracker((id) => setPreviewWholePatch(id, null));
		constructor(measure) {
			this.measure = measure;
			const { id, label, name, unit } = measure;
			this.element.className = "dmna-measure-line";
			this.element.dataset.measure = id;
			const title = document.createElement("div");
			title.className = "dmna-measure-name";
			title.title = name;
			const text = document.createElement("span");
			text.textContent = label;
			this.note.className = "dmna-measure-note";
			title.append(text, this.note);
			const { slider, field } = this;
			slider.type = "range";
			slider.className = "dmna-measure-slider";
			slider.min = String(measure.slider.min);
			slider.max = String(measure.slider.max);
			slider.step = String(measure.slider.step);
			slider.setAttribute("aria-label", name);
			listenForSlide(slider, {
				snap: () => measure.snap,
				onSlide: () => this.onSlide(),
				onRelease: (cancelled) => this.onRelease(cancelled)
			});
			const value = document.createElement("label");
			value.className = "dmna-measure-value";
			field.type = "number";
			field.className = "dmna-measure-field";
			field.min = String(measure.field.min);
			field.max = String(measure.field.max);
			field.step = "1";
			field.autocomplete = "off";
			field.setAttribute("enterkeyhint", "done");
			field.setAttribute("aria-label", `${name} in ${unit.name}`);
			listenForFieldCommit(field, () => this.commitField());
			const sign = document.createElement("span");
			sign.className = "dmna-measure-unit";
			sign.textContent = unit.sign;
			value.append(field, sign);
			this.element.append(title, slider, value);
		}
		refresh(noteChanged) {
			if (noteChanged) this.slide.cancel();
			const { measure } = this;
			const id = getActiveNoteId();
			const note = id ? notes.get(id) : void 0;
			if (!note || getEmbedRow() !== measure.row) return;
			const text = note.current.text;
			const off = note.isDeleted;
			const selection = !off && this.selectionIsTarget();
			const wholeOff = off || !hasNoteText(text);
			const value = this.currentValue(text, selection);
			const custom = value === null && measure.id !== "size";
			this.showNote(off ? "" : selection ? NOTE_SELECTION : wholeOff ? NOTE_NO_TEXT : custom ? NOTE_CUSTOM : hasStylableSelection() ? NOTE_WHOLE : "");
			this.showValue(value, selection ? off : wholeOff || custom, noteChanged);
		}
		cancelMove() {
			this.slide.cancel();
		}
		showNote(text) {
			this.note.textContent = text;
			this.note.classList.toggle("is-target", text === NOTE_SELECTION);
			this.note.classList.toggle("is-warn", text === NOTE_CUSTOM);
			this.note.title = text === NOTE_CUSTOM ? NOTE_CUSTOM_LONG : "";
		}
		showValue(value, off, noteChanged) {
			const { slider, field, measure } = this;
			slider.disabled = field.disabled = off;
			slider.value = String(this.toSlider(value ?? measure.normal));
			slider.classList.toggle("is-beyond", value !== null && (value < measure.slider.min || value > measure.slider.max));
			if (noteChanged || document.activeElement !== field) field.value = value === null ? "" : String(Math.round(value));
		}
		selectionIsTarget() {
			return this.measure.id === "size" && hasStylableSelection();
		}
		currentValue(text, selection) {
			if (!selection) return this.measure.read(readWholeNoteStyle(text));
			const declared = getActiveStyleSnapshot().spanProps.get("font-size");
			return declared === void 0 ? 100 : fontSizePercent(declared);
		}
		toSlider(value) {
			const { min, max, step } = this.measure.slider;
			const stepped = Math.round(value / step) * step;
			return Math.max(min, Math.min(max, stepped));
		}
		onSlide() {
			const id = getActiveNoteId();
			if (!id) return;
			const value = Number(this.slider.value);
			this.slider.classList.remove("is-beyond");
			this.field.value = String(value);
			const preview = !this.selectionIsTarget();
			this.slide.moved(id, preview);
			if (preview) setPreviewWholePatch(id, this.measure.patch(value));
		}
		onRelease(cancelled = false) {
			const slid = this.slide.end() === true;
			const text = activeText();
			if (text === null) return;
			if (!slid || cancelled) {
				this.refresh(false);
				return;
			}
			const value = Number(this.slider.value);
			const now = this.currentValue(text, this.selectionIsTarget());
			if (now !== null && this.toSlider(now) === value) {
				this.refresh(false);
				return;
			}
			this.write(value);
		}
		commitField() {
			const { field, measure } = this;
			if (field.disabled) return;
			const typed = field.value.trim();
			const value = Number(typed);
			if (typed === "" || !Number.isFinite(value)) {
				this.refresh(false);
				return;
			}
			const { min, max } = measure.field;
			const wanted = Math.max(min, Math.min(max, Math.round(value)));
			const text = activeText();
			const current = text === null ? null : this.currentValue(text, this.selectionIsTarget());
			if (current === null || wanted !== Math.round(current)) this.write(wanted);
			this.refresh(false);
		}
		write(value) {
			const text = activeText();
			if (text === null) return;
			if (this.selectionIsTarget()) {
				snapToStylableSelection();
				if (value === 100) removeSpanStyle("font-size");
				else applySpanStyle("font-size", `${value}%`);
				this.refresh(false);
				return;
			}
			const next = patchWholeNoteStyle(text, this.measure.patch(value));
			if (next === text || !hasNoteText(text) || !writeText?.(next)) this.refresh(false);
		}
	};
	function hasStylableSelection() {
		const ta = readInput?.();
		return !!ta && ta.selectionStart !== ta.selectionEnd && stylableRange(ta.value, ta.selectionStart, ta.selectionEnd) !== null;
	}
	function activeText() {
		const id = getActiveNoteId();
		const note = id ? notes.get(id) : void 0;
		return note && !note.isDeleted ? note.current.text : null;
	}
	var SVG_NS = "http://www.w3.org/2000/svg";
	function svgEl(tag, attrs) {
		const el = document.createElementNS(SVG_NS, tag);
		for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
		return el;
	}
	function createUndoIcon() {
		const svg = svgEl("svg", {
			class: "dmna-undo-icon",
			viewBox: "0 0 24 24",
			width: 22,
			height: 22,
			"aria-hidden": "true",
			focusable: "false",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": 2,
			"stroke-linecap": "round",
			"stroke-linejoin": "round"
		});
		svg.appendChild(svgEl("path", { d: "M4.5 8 H11 A8 8 0 0 1 19 16 V19.5" }));
		svg.appendChild(svgEl("path", { d: "M8.5 4 L4.5 8 L8.5 12" }));
		return svg;
	}
	function createOriginalIcon() {
		const svg = svgEl("svg", {
			class: "dmna-orig-icon",
			viewBox: "0 0 24 24",
			width: 22,
			height: 22,
			"aria-hidden": "true",
			focusable: "false",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": 1.6,
			"stroke-linecap": "round",
			"stroke-linejoin": "round"
		});
		const sun = {
			cx: 8.5,
			cy: 10,
			r: 1.5
		};
		const hills = "M4 17 L9.5 12.5 L13 15.5 L16 13 L20 16.5";
		const covered = svgEl("g", { class: "dmna-orig-covered" });
		covered.appendChild(svgEl("path", { d: "M5.8 5 H5 A2 2 0 0 0 3 7 V17 A2 2 0 0 0 5 19 H19 A2 2 0 0 0 20.8 17.9" }));
		covered.appendChild(svgEl("path", { d: "M4 17 L5.8 15.5" }));
		covered.appendChild(svgEl("rect", {
			x: 8,
			y: 1,
			width: 15,
			height: 15,
			rx: 2,
			ry: 2,
			fill: "currentColor",
			stroke: "none"
		}));
		svg.appendChild(covered);
		const plain = svgEl("g", { class: "dmna-orig-plain" });
		plain.appendChild(svgEl("rect", {
			x: 3,
			y: 5,
			width: 18,
			height: 14,
			rx: 2,
			ry: 2
		}));
		plain.appendChild(svgEl("circle", sun));
		plain.appendChild(svgEl("path", { d: hills }));
		svg.appendChild(plain);
		return svg;
	}
	function createZoneIcon() {
		const svg = svgEl("svg", {
			class: "dmna-zone-icon",
			viewBox: "0 0 24 24",
			width: 22,
			height: 22,
			"aria-hidden": "true",
			focusable: "false"
		});
		svg.appendChild(svgEl("path", {
			d: "M9.5 7.5 H2.5 V21.5 H16.5 V14",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": 1.6,
			"stroke-dasharray": "2.6 2"
		}));
		svg.appendChild(svgEl("path", {
			d: "M10.5 6.5 Q16.5 0.8 22.5 6.5 Q16.5 12.2 10.5 6.5 Z",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": 1.5,
			"stroke-linejoin": "round"
		}));
		svg.appendChild(svgEl("circle", {
			cx: 16.5,
			cy: 6.5,
			r: 2.1,
			fill: "currentColor"
		}));
		return svg;
	}
	var MSG_BOX_EDIT_TOO_LONG = `⚠️ The note would pass ${NOTE_BODY_MAX_LENGTH} characters — not changed`;
	var rootElement = null;
	var inputElement$3 = null;
	var originalToggleElement = null;
	var onMoved = () => {};
	var writingBoxEdit = false;
	function createEmbedRows(root, input, moved) {
		rootElement = root;
		inputElement$3 = input;
		onMoved = moved;
		buildEmbedRows();
	}
	function isEmbedLook() {
		return !!rootElement?.classList.contains("is-embed");
	}
	function isWritingBoxEdit() {
		return writingBoxEdit;
	}
	function dispatchTextInput(boxEdit) {
		writingBoxEdit = boxEdit;
		try {
			inputElement$3?.dispatchEvent(new Event("input", { bubbles: true }));
		} finally {
			writingBoxEdit = false;
		}
	}
	function closeEmbedRows() {
		endColorPick();
		closeGradientPad();
		setOriginalShown(false);
		clearOrderPick();
		clearPresetModes();
		cancelCornersMove();
		cancelRotateMove();
		cancelMeasureMoves();
		cancelTextSoftenMove();
		cancelBoxEdgeMove();
	}
	function getEyedropOriginalView() {
		return getView() === "embed" ? originalView : null;
	}
	var originalView = {
		isOn: () => originalToggleElement?.getAttribute("aria-pressed") === "true",
		set: (on) => setOriginalShown(on)
	};
	var EMBED_ROW_PARTS = {
		color: {
			create: (pane) => {
				createColorRow(pane, writeBoxEdit, originalView);
				const bottom = document.createElement("div");
				bottom.className = "dmna-color-bottom";
				pane.appendChild(bottom);
				createBoxEdgeRow(bottom, writeBoxEdit);
				createBoxGradientRow(pane, bottom, writeBoxEdit, () => refreshColorRow(false));
			},
			refresh: (noteChanged) => {
				refreshBoxGradientRow(noteChanged);
				refreshColorRow(noteChanged);
				refreshBoxEdgeRow(noteChanged);
			}
		},
		corners: {
			create: (pane) => createCornersRow(pane, writeBoxEdit),
			refresh: refreshCornersRow
		},
		rotate: {
			create: (pane) => createRotateRow(pane, (next, moveTo) => writeBoxEdits(next, new Map(), moveTo)),
			refresh: refreshRotateRow
		},
		order: {
			create: (pane) => createOrderRow(pane, writeBoxEdits),
			refresh: refreshOrderRow
		},
		presets: {
			create: (pane) => createPresetsRow(pane, writeBoxEdits),
			refresh: refreshPresetsRow
		},
		size: {
			create: (pane) => createMeasureLines(pane, "size", writeBoxEdit, () => inputElement$3),
			refresh: (noteChanged) => refreshMeasureLines("size", noteChanged)
		},
		shape: {
			create: (pane) => {
				createMeasureLines(pane, "shape", writeBoxEdit, () => inputElement$3);
				createTextMirrorRow(pane, writeBoxEdit);
			},
			refresh: (noteChanged) => {
				refreshMeasureLines("shape", noteChanged);
				refreshTextMirrorRow();
			}
		},
		align: {
			create: (pane) => createTextAlignRow(pane, writeBoxEdit),
			refresh: refreshTextAlignRow
		},
		font: {
			create: (pane) => {
				createTextFontRow(pane, writeAndAsk, () => inputElement$3);
				const soften = document.createElement("div");
				soften.className = "dmna-soften-col";
				pane.appendChild(soften);
				createTextSoftenRow(soften, writeBoxEdit);
			},
			refresh: (noteChanged) => {
				refreshTextFontRow();
				refreshTextSoftenRow(noteChanged);
			}
		},
		shadow: {
			create: (pane) => createTextShadowRow(pane, writeAndAsk),
			refresh: () => refreshTextShadowRow()
		}
	};
	function writeAndAsk(next) {
		const id = getActiveNoteId();
		if (!id || !writeBoxEdit(next)) return false;
		flushPreviewRequest(id);
		return true;
	}
	function buildEmbedRows() {
		for (const [row, { create }] of Object.entries(EMBED_ROW_PARTS)) {
			const pane = getEmbedPane(row);
			if (pane) create(pane);
		}
	}
	function createOriginalButton() {
		const origBtn = document.createElement("button");
		origBtn.type = "button";
		origBtn.id = "dmna-popover-orig";
		origBtn.className = "dmna-popover-side-btn";
		origBtn.appendChild(createOriginalIcon());
		origBtn.setAttribute("aria-label", "Show original");
		origBtn.setAttribute("aria-pressed", "false");
		origBtn.title = "Show the image under this note";
		origBtn.addEventListener("mousedown", (e) => e.preventDefault());
		origBtn.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			setOriginalShown(origBtn.getAttribute("aria-pressed") !== "true");
		});
		originalToggleElement = origBtn;
		return origBtn;
	}
	function refreshEmbedRowsAfterGesture() {
		if (inputElement$3 && inputElement$3.dataset.boundNoteId === getActiveNoteId()) refreshEmbedRows(false);
	}
	function refreshEmbedRows(noteChanged) {
		if (isEmbedLook()) for (const { refresh } of Object.values(EMBED_ROW_PARTS)) refresh(noteChanged);
	}
	function writeBoxEdit(next) {
		return writeBoxEdits(next, new Map());
	}
	function writeBoxEdits(next, others, moveTo) {
		const input = inputElement$3;
		const id = getActiveNoteId();
		if (!input || !id || input.dataset.boundNoteId !== id || input.disabled || next === input.value && others.size === 0) return false;
		const nextLength = serverNoteBodyLength(next);
		if (nextLength > 5e3 && nextLength > serverNoteBodyLength(input.value)) {
			showToast(MSG_BOX_EDIT_TOO_LONG, "warning");
			return false;
		}
		const changed = rewriteNoteTexts(others);
		if (next === input.value && changed.length === 0) return false;
		const { selectionStart, selectionEnd } = input;
		const note = notes.get(id);
		const moving = moveTo && note && (moveTo.x !== note.current.x || moveTo.y !== note.current.y) ? note : null;
		pushTextAction(id, {
			text: input.value,
			selectionStart,
			selectionEnd
		}, changed, moving ? {
			x: moving.current.x,
			y: moving.current.y
		} : void 0);
		if (moving && moveTo) {
			moving.current.x = moveTo.x;
			moving.current.y = moveTo.y;
			renderNoteBox(id);
			onMoved();
		}
		rememberCoverRadius(input.value, next);
		const textChanged = next !== input.value;
		const before = input.value;
		input.value = next;
		input.setSelectionRange(...mapSelectionThroughEdit(before, next, selectionStart, selectionEnd));
		dispatchTextInput(true);
		if (textChanged) rememberRecentLook(next);
		return true;
	}
	function caretBeforeBoxSettings(input) {
		if (!isEmbedLook() || input.selectionStart !== input.selectionEnd || hasNoteText(input.value)) return;
		const at = blankNoteCaret(input.value) ?? 0;
		if (input.selectionStart !== at) input.setSelectionRange(at, at);
	}
	function rememberCoverRadius(before, after) {
		const was = readBoxLook(before).borderRadius;
		const now = readBoxLook(after).borderRadius;
		if (now !== void 0 && now !== was) setCoverRadius(now);
	}
	function setOriginalShown(on) {
		const btn = originalToggleElement;
		if (!btn) return;
		if (on === (btn.getAttribute("aria-pressed") === "true")) return;
		btn.setAttribute("aria-pressed", String(on));
		btn.classList.toggle("is-on", on);
		btn.setAttribute("aria-label", on ? "Show the note" : "Show original");
		btn.title = on ? "Show the note again" : "Show the image under this note";
		setPreviewOriginal(on ? getActiveNoteId() : null);
	}
	var SWATCHES = [
		"#000000",
		"#FFFFFF",
		"#E53935",
		"#EC407A",
		"#AB47BC",
		"#5C6BC0",
		"#1E88E5",
		"#00ACC1",
		"#43A047",
		"#9CCC65",
		"#FDD835",
		"#FB8C00",
		"#8D6E63",
		"#757575"
	];
	var modalElement = null;
	var overlayElement = null;
	var hexInput = null;
	var applyButton = null;
	var transparentSwatch = null;
	var eyedropButton = null;
	var eyedropWaiting = false;
	var onConfirmCallback = null;
	var isShown$1 = false;
	var currentTarget = null;
	var suppressNextClick = false;
	function refreshApplyState() {
		if (!applyButton || !hexInput) return;
		const valid = normalizeHex(hexInput.value) !== null;
		applyButton.disabled = !valid;
		hexInput.classList.toggle("is-invalid", !valid && hexInput.value !== "");
	}
	function hideColorPicker() {
		if (!modalElement || !overlayElement) return;
		if (eyedropWaiting) endImageEyedrop();
		modalElement.classList.remove("show");
		overlayElement.classList.remove("show");
		isShown$1 = false;
		currentTarget = null;
		onConfirmCallback = null;
	}
	function commitColor(color) {
		const callback = onConfirmCallback;
		hideColorPicker();
		if (callback) callback(color);
		else restoreTextareaSelection();
	}
	function restoreTextareaSelection() {
		const ta = getPopoverInputElement();
		if (!ta) return;
		ta.focus();
		ta.setSelectionRange(ta.selectionStart, ta.selectionEnd);
	}
	function handleCancel() {
		hideColorPicker();
		restoreTextareaSelection();
	}
	function handleHexApply() {
		if (!hexInput) return;
		const color = normalizeHex(hexInput.value);
		if (!color) return;
		if (currentTarget === "text" && color.toLowerCase() === "#000000") commitColor("");
		else commitColor(color);
	}
	function onOutsideTap(e) {
		if (!isShown$1 || !modalElement) return;
		const target = e.target;
		if (!target) return;
		if (modalElement.contains(target)) return;
		if (isEyedropTarget(target)) return;
		if (target.closest(".dmna-style-color-text, .dmna-style-color-stroke, .dmna-style-color-bg")) return;
		hideColorPicker();
		restoreTextareaSelection();
		const notePop = document.getElementById("dmna-popover");
		const stylePop = document.getElementById("dmna-style-popover");
		const inNote = !!notePop?.contains(target);
		const inStyle = !!stylePop?.contains(target);
		if (!inNote && !inStyle) {
			e.preventDefault();
			e.stopPropagation();
			suppressNextClick = true;
			window.setTimeout(() => {
				suppressNextClick = false;
			}, 500);
		}
	}
	function onOutsideClick(e) {
		if (!suppressNextClick) return;
		suppressNextClick = false;
		e.preventDefault();
		e.stopPropagation();
	}
	function createColorPicker() {
		if (modalElement && overlayElement) return;
		const host = document.getElementById("dmna-popover");
		if (!host) return;
		const overlay = document.createElement("div");
		overlay.id = "dmna-color-overlay";
		overlay.addEventListener("mousedown", (e) => {
			e.preventDefault();
			e.stopPropagation();
		});
		overlay.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			handleCancel();
		});
		const modal = document.createElement("div");
		modal.id = "dmna-color-modal";
		const grid = document.createElement("div");
		grid.id = "dmna-color-swatches";
		const transparent = document.createElement("button");
		transparent.type = "button";
		transparent.className = "dmna-color-swatch dmna-color-swatch-transparent";
		transparent.dataset.color = "transparent";
		transparent.setAttribute("aria-label", "Remove color");
		transparent.addEventListener("mousedown", (e) => e.preventDefault());
		transparent.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			commitColor("");
		});
		transparentSwatch = transparent;
		for (const hex of SWATCHES) {
			const sw = document.createElement("button");
			sw.type = "button";
			sw.className = "dmna-color-swatch";
			sw.style.background = hex;
			sw.dataset.color = hex;
			sw.setAttribute("aria-label", `Pick ${hex}`);
			sw.addEventListener("mousedown", (e) => e.preventDefault());
			sw.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				if (currentTarget === "text" && hex === "#000000") commitColor("");
				else commitColor(hex);
			});
			grid.appendChild(sw);
		}
		modal.appendChild(grid);
		const inputRow = document.createElement("div");
		inputRow.id = "dmna-color-input-row";
		inputRow.appendChild(transparent);
		const eye = createPickerEyedrop("dmna-color-eyedrop", () => toggleEyedrop());
		inputRow.appendChild(eye);
		eyedropButton = eye;
		const input = document.createElement("input");
		input.type = "text";
		input.id = "dmna-color-hex";
		input.placeholder = "#RRGGBB";
		input.autocomplete = "off";
		input.spellcheck = false;
		input.maxLength = 7;
		input.addEventListener("input", refreshApplyState);
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
				e.preventDefault();
				e.stopPropagation();
				handleHexApply();
			}
		});
		inputRow.appendChild(input);
		const apply = document.createElement("button");
		apply.type = "button";
		apply.id = "dmna-color-apply";
		apply.textContent = "✔";
		apply.setAttribute("aria-label", "Apply HEX color");
		apply.disabled = true;
		apply.addEventListener("mousedown", (e) => e.preventDefault());
		apply.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			handleHexApply();
		});
		inputRow.appendChild(apply);
		modal.appendChild(inputRow);
		host.appendChild(overlay);
		host.appendChild(modal);
		overlayElement = overlay;
		modalElement = modal;
		hexInput = input;
		applyButton = apply;
		listenDocumentTap(onOutsideTap);
		document.addEventListener("click", onOutsideClick, true);
	}
	function showColorPicker(target, onConfirm) {
		hideLinkPopover();
		hideStrokePicker();
		hideRubyPopover();
		createColorPicker();
		if (!modalElement || !overlayElement || !hexInput || !applyButton) return;
		currentTarget = target;
		modalElement.dataset.target = target;
		if (transparentSwatch) transparentSwatch.style.display = target === "bg" ? "" : "none";
		hexInput.value = "";
		hexInput.classList.remove("is-invalid");
		applyButton.disabled = true;
		if (eyedropButton) eyedropButton.disabled = !canEyedropImage();
		onConfirmCallback = onConfirm;
		overlayElement.classList.add("show");
		modalElement.classList.add("show");
		isShown$1 = true;
		hexInput.focus();
	}
	function isColorPickerShown() {
		return isShown$1;
	}
	function getColorPickerTarget() {
		return isShown$1 ? currentTarget : null;
	}
	var MSG_PICK_TAP = "Tap a spot to pick its color";
	var MSG_PICK_TAP_HIDDEN = "Tap a spot to pick its color — note hidden";
	var MSG_PICK_CLEAR = "Clear spot — no color there, try another";
	function createPickerEyedrop(id, onPress) {
		const eye = document.createElement("button");
		eye.type = "button";
		eye.id = id;
		eye.className = "dmna-picker-eyedrop";
		eye.setAttribute("aria-label", "Eyedropper");
		eye.title = "Eyedropper: tap a spot on the image to take its color";
		eye.setAttribute("aria-pressed", "false");
		eye.appendChild(createEyedropIcon());
		eye.addEventListener("mousedown", (e) => e.preventDefault());
		eye.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			onPress();
		});
		return eye;
	}
	function startPickerEyedrop(opts) {
		const originalView = getEyedropOriginalView();
		const started = startImageEyedrop({
			message: originalView ? MSG_PICK_TAP_HIDDEN : MSG_PICK_TAP,
			button: opts.button,
			originalView,
			stillWanted: opts.isOpen,
			onColor: (color) => {
				if (color === "clear") {
					showClearSpotToast();
					return;
				}
				opts.hex.value = color.toUpperCase();
				opts.onFilled();
			},
			onEnd: opts.onEnd
		});
		if (!started) opts.button.disabled = !canEyedropImage();
		return started;
	}
	function showClearSpotToast() {
		showToast(MSG_PICK_CLEAR, "info");
	}
	function toggleEyedrop() {
		if (eyedropWaiting) {
			endImageEyedrop();
			return;
		}
		if (!eyedropButton || !hexInput) return;
		const target = currentTarget;
		eyedropWaiting = startPickerEyedrop({
			button: eyedropButton,
			hex: hexInput,
			isOpen: () => isShown$1 && currentTarget === target,
			onFilled: refreshApplyState,
			onEnd: () => {
				eyedropWaiting = false;
			}
		});
	}
	var MIN_VISIBLE_MS = 700;
	var MIRRORED_PROPERTIES = [
		"font-family",
		"font-size",
		"font-weight",
		"font-style",
		"font-stretch",
		"line-height",
		"letter-spacing",
		"word-spacing",
		"text-indent",
		"text-transform",
		"text-align",
		"tab-size",
		"white-space",
		"overflow-wrap",
		"word-break",
		"direction",
		"padding-top",
		"padding-bottom",
		"padding-left",
		"border-top-width",
		"border-right-width",
		"border-bottom-width",
		"border-left-width"
	];
	var overlay = null;
	var dim = null;
	var source = null;
	var shownAt = 0;
	var hideTimer$1 = null;
	function cancelPendingHide() {
		if (hideTimer$1 !== null) {
			clearTimeout(hideTimer$1);
			hideTimer$1 = null;
		}
	}
	function syncScroll() {
		if (!source) return;
		for (const el of [overlay, dim]) if (el) {
			el.scrollTop = source.scrollTop;
			el.scrollLeft = source.scrollLeft;
		}
	}
	function render(el, ta, wrap = "text") {
		const text = ta.value;
		const nodes = [];
		const push = (start, end, isText) => {
			if (end <= start) return;
			const run = text.slice(start, end);
			if (isText === (wrap === "text")) {
				const span = document.createElement("span");
				span.className = wrap === "text" ? "dmna-text-mark" : "dmna-tag-dim";
				span.textContent = run;
				nodes.push(span);
			} else nodes.push(document.createTextNode(run));
		};
		let from = 0;
		for (const range of renderedTextRanges(text)) {
			if (!/\S/.test(text.slice(range.start, range.end))) continue;
			push(from, range.start, false);
			push(range.start, range.end, true);
			from = range.end;
		}
		push(from, text.length, false);
		nodes.push(document.createTextNode("​"));
		el.replaceChildren(...nodes);
		const cs = getComputedStyle(ta);
		for (const prop of MIRRORED_PROPERTIES) el.style.setProperty(prop, cs.getPropertyValue(prop));
		const px = (value) => parseFloat(value) || 0;
		const scrollbar = Math.max(0, ta.offsetWidth - ta.clientWidth - px(cs.borderLeftWidth) - px(cs.borderRightWidth));
		el.style.paddingRight = `${px(cs.paddingRight) + scrollbar}px`;
	}
	function createTextHighlight(textarea) {
		const el = document.createElement("div");
		el.id = "dmna-popover-highlight";
		el.setAttribute("aria-hidden", "true");
		overlay = el;
		source = textarea;
		textarea.addEventListener("scroll", syncScroll, { passive: true });
		return el;
	}
	function createTagDim() {
		const el = document.createElement("div");
		el.id = "dmna-popover-tagdim";
		el.setAttribute("aria-hidden", "true");
		dim = el;
		return el;
	}
	function showTagDim() {
		if (!dim || !source) return;
		render(dim, source, "tags");
		dim.classList.add("is-on");
		syncScroll();
	}
	function hideTagDim() {
		if (dim?.classList.contains("is-on")) {
			dim.classList.remove("is-on");
			dim.replaceChildren();
		}
	}
	function firstTextLineTop() {
		if (!overlay || !source) return null;
		const shown = overlay.classList.contains("is-shown");
		render(overlay, source);
		const mark = overlay.querySelector(".dmna-text-mark");
		let top = null;
		if (mark && overlay.offsetParent !== null) {
			const cs = getComputedStyle(overlay);
			const offset = mark.offsetTop - (parseFloat(cs.paddingTop) || 0);
			const line = parseFloat(cs.lineHeight);
			top = Math.max(0, line > 0 ? Math.floor(offset / line) * line : offset);
		}
		if (!shown) {
			overlay.replaceChildren();
			for (const prop of [...MIRRORED_PROPERTIES, "padding-right"]) overlay.style.removeProperty(prop);
		}
		return top;
	}
	function showTextHighlight() {
		if (!overlay || !source) return;
		cancelPendingHide();
		render(overlay, source);
		syncScroll();
		shownAt = performance.now();
		overlay.classList.add("is-shown");
	}
	function hideTextHighlight() {
		if (!overlay || !overlay.classList.contains("is-shown")) return;
		cancelPendingHide();
		const remaining = MIN_VISIBLE_MS - (performance.now() - shownAt);
		if (remaining <= 0) {
			overlay.classList.remove("is-shown");
			return;
		}
		hideTimer$1 = setTimeout(() => {
			hideTimer$1 = null;
			overlay?.classList.remove("is-shown");
		}, remaining);
	}
	function clearTextHighlight() {
		cancelPendingHide();
		overlay?.classList.remove("is-shown");
	}
	var PREVIEW_LABEL = "👁 Preview";
	var EDIT_LABEL = "✎ Edit";
	var inputElement$2 = null;
	var previewElement = null;
	var toggleElement = null;
	var onModeChanged = () => {};
	var isPreviewMode = false;
	var previewRequestId = 0;
	function createPreviewParts(input, modeChanged) {
		inputElement$2 = input;
		onModeChanged = modeChanged;
		const toggle = document.createElement("button");
		toggle.type = "button";
		toggle.id = "dmna-popover-mode-toggle";
		toggle.className = "dmna-popover-mode-toggle";
		toggle.textContent = PREVIEW_LABEL;
		toggle.setAttribute("aria-label", "Toggle Preview / Edit");
		toggle.title = "Toggle preview / edit";
		toggle.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			handleModeToggle();
		});
		toggleElement = toggle;
		const preview = document.createElement("div");
		preview.id = "dmna-popover-preview";
		preview.style.display = "none";
		previewElement = preview;
		return {
			toggle,
			preview
		};
	}
	function getIsPreviewMode() {
		return isPreviewMode;
	}
	function resetPreviewMode() {
		previewRequestId++;
		enterEditMode();
	}
	async function handleModeToggle() {
		const preview = previewElement;
		const input = inputElement$2;
		const toggle = toggleElement;
		if (!preview || !input || !toggle) return;
		if (isPreviewMode) {
			enterEditMode();
			return;
		}
		const myReq = ++previewRequestId;
		toggle.disabled = true;
		toggle.textContent = "…";
		try {
			const activeId = getActiveNoteId();
			const note = activeId ? notes.get(activeId) : void 0;
			if (!note) throw new Error("No active note to preview");
			const res = await apiPreviewNote({
				...note.current,
				text: input.value
			});
			if (myReq !== previewRequestId) return;
			if (typeof res.sanitized_body !== "string") throw new Error("Malformed preview response");
			preview.innerHTML = res.sanitized_body;
			clearTextHighlight();
			input.style.display = "none";
			preview.style.display = "block";
			isPreviewMode = true;
			toggle.textContent = EDIT_LABEL;
			onModeChanged();
		} catch (err) {
			if (myReq === previewRequestId) {
				const reason = err instanceof ApiError ? err.detail : "";
				showToast(reason ? `⚠️ Preview failed — ${reason}` : "⚠️ Preview failed", "error", err);
				toggle.textContent = PREVIEW_LABEL;
			}
		} finally {
			if (myReq === previewRequestId) toggle.disabled = false;
		}
	}
	function enterEditMode() {
		const preview = previewElement;
		const input = inputElement$2;
		const toggle = toggleElement;
		if (!preview || !input || !toggle) return;
		preview.style.display = "none";
		input.style.display = "";
		preview.innerHTML = "";
		toggle.textContent = PREVIEW_LABEL;
		toggle.disabled = false;
		isPreviewMode = false;
		onModeChanged();
	}
	var FONT_LIST_GAP = 4;
	var parts = null;
	var fontListOpen = false;
	function buildFontControl(onPick) {
		const trigger = document.createElement("button");
		trigger.type = "button";
		trigger.className = "dmna-font-trigger";
		trigger.dataset.control = "font";
		trigger.setAttribute("aria-haspopup", "listbox");
		trigger.setAttribute("aria-expanded", "false");
		trigger.addEventListener("mousedown", (e) => e.preventDefault());
		trigger.addEventListener("click", (e) => {
			e.preventDefault();
			if (fontListOpen) closeFontList();
			else openFontList();
		});
		const list = document.createElement("div");
		list.className = "dmna-font-list";
		list.setAttribute("role", "listbox");
		list.setAttribute("aria-label", "Font");
		list.hidden = true;
		for (const opt of NOTE_FONTS) {
			const row = document.createElement("button");
			row.type = "button";
			row.className = "dmna-font-option";
			row.setAttribute("role", "option");
			row.dataset.value = opt.value;
			row.textContent = opt.label;
			if (opt.value) row.style.fontFamily = opt.value;
			row.addEventListener("mousedown", (e) => e.preventDefault());
			row.addEventListener("click", (e) => {
				e.preventDefault();
				closeFontList();
				onPick(opt.value);
			});
			list.appendChild(row);
		}
		parts = {
			trigger,
			list
		};
		return {
			trigger,
			list
		};
	}
	function openFontList() {
		const inner = parts?.list.parentElement;
		if (!parts || !inner || parts.trigger.disabled) return;
		const { trigger, list } = parts;
		const top = trigger.offsetTop;
		list.style.bottom = `${inner.clientHeight - top + FONT_LIST_GAP}px`;
		list.style.maxHeight = `${Math.max(0, top - FONT_LIST_GAP)}px`;
		list.hidden = false;
		fontListOpen = true;
		trigger.setAttribute("aria-expanded", "true");
		const picked = list.querySelector("[aria-selected=\"true\"]");
		if (picked) list.scrollTop = picked.offsetTop - (list.clientHeight - picked.offsetHeight) / 2;
		document.addEventListener("pointerdown", onPointerDownOutsideFontList, true);
		document.addEventListener("keydown", onFontListKeydown, true);
	}
	function closeFontList() {
		document.removeEventListener("pointerdown", onPointerDownOutsideFontList, true);
		document.removeEventListener("keydown", onFontListKeydown, true);
		if (!fontListOpen) return;
		fontListOpen = false;
		if (parts) {
			parts.list.hidden = true;
			parts.trigger.setAttribute("aria-expanded", "false");
		}
	}
	function onPointerDownOutsideFontList(e) {
		const target = e.target;
		if (parts && target && (parts.list.contains(target) || parts.trigger.contains(target))) return;
		closeFontList();
	}
	function onFontListKeydown(e) {
		if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
		e.preventDefault();
		e.stopPropagation();
		closeFontList();
	}
	function syncFontList(fontFamily) {
		if (!parts) return;
		const match = noteFontOf(fontFamily) ?? NOTE_FONTS[0];
		parts.trigger.textContent = match.label;
		parts.trigger.style.fontFamily = match.value;
		parts.list.querySelectorAll(".dmna-font-option").forEach((row) => row.setAttribute("aria-selected", String(row.dataset.value === match.value)));
	}
	var STYLE_POPOVER_WIDTH = 260;
	var STYLE_POPOVER_GAP = 8;
	var side = null;
	var ROW_1_BUTTONS = [
		{
			tag: "b",
			label: "B",
			className: "dmna-style-btn-bold",
			tooltip: "Bold",
			shortcut: "B"
		},
		{
			tag: "i",
			label: "I",
			className: "dmna-style-btn-italic",
			tooltip: "Italic",
			shortcut: "I"
		},
		{
			tag: "u",
			label: "U",
			className: "dmna-style-btn-underline",
			tooltip: "Underline",
			shortcut: "U"
		}
	];
	var ROW_2_BUTTONS = [
		{
			tag: "s",
			label: "S",
			className: "dmna-style-btn-strike",
			tooltip: "Strikethrough",
			shortcut: "Shift+X"
		},
		{
			tag: "sub",
			label: "sub",
			className: "dmna-style-btn-sub",
			tooltip: "Subscript",
			shortcut: ","
		},
		{
			tag: "sup",
			label: "sup",
			className: "dmna-style-btn-sup",
			tooltip: "Superscript",
			shortcut: "."
		}
	];
	var ROW_3_BUTTONS = [{
		tag: "tn",
		label: "TL note",
		className: "dmna-style-btn-tn",
		tooltip: "Translator note"
	}, {
		tag: "code",
		label: "code",
		className: "dmna-style-btn-code",
		tooltip: "Code"
	}];
	var ROW_4_BUTTONS = [{
		tag: "a",
		label: "link",
		className: "dmna-style-btn-link",
		tooltip: "Link"
	}, {
		tag: "ruby",
		label: "ruby",
		className: "dmna-style-btn-ruby",
		tooltip: "Ruby (furigana)"
	}];
	var SIZE_OPTIONS = [
		{
			label: "−2",
			value: "70%"
		},
		{
			label: "−1",
			value: "85%"
		},
		{
			label: "Default",
			value: "normal"
		},
		{
			label: "+1",
			value: "125%"
		},
		{
			label: "+2",
			value: "150%"
		},
		{
			label: "+3",
			value: "200%"
		}
	];
	var stylePopoverElement = null;
	var isShown = false;
	function handleLinkClick() {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!sel) return;
		showLinkPopover((url) => applyLinkWrap(sel.start, sel.end, url));
	}
	function handleRubyClick() {
		const ta = getPopoverInputElement();
		const sel = ta && panelSelection(ta);
		if (!sel) return;
		showRubyPopover((reading) => applyRubyWrap(sel.start, sel.end, reading));
	}
	function shortcutModifier() {
		return /Mac|iPhone|iPad|iPod/.test(navigator.userAgent) ? "Cmd" : "Ctrl";
	}
	function buildTagRow(buttons) {
		const row = document.createElement("div");
		row.className = `dmna-style-row dmna-style-row-${buttons.length}`;
		for (const btn of buttons) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = `dmna-style-btn ${btn.className}`;
			b.textContent = btn.label;
			b.dataset.tag = btn.tag;
			b.setAttribute("aria-label", `Wrap selection with <${btn.tag}>`);
			b.title = btn.shortcut ? `${btn.tooltip} (${shortcutModifier()}+${btn.shortcut})` : btn.tooltip;
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				if (b.classList.contains("is-active")) {
					if (btn.tag === "ruby") applyRubyUnwrap();
					else applyUnwrap(btn.tag);
				} else if (btn.tag === "a") {
					if (isLinkPopoverShown()) hideLinkPopover();
					else handleLinkClick();
				} else if (btn.tag === "ruby") {
					if (isRubyPopoverShown()) hideRubyPopover();
					else handleRubyClick();
				} else applyWrap(btn.tag);
			});
			row.appendChild(b);
		}
		return row;
	}
	function buildColorRow() {
		const row = document.createElement("div");
		row.className = "dmna-style-row dmna-style-row-3";
		const text = document.createElement("button");
		text.type = "button";
		text.className = "dmna-style-btn dmna-style-color-text";
		text.dataset.control = "color-text";
		text.setAttribute("aria-label", "Pick text color");
		text.title = "Text color";
		const textLabel = document.createElement("span");
		textLabel.className = "dmna-style-color-label";
		textLabel.textContent = "Text";
		const textSwatch = document.createElement("span");
		textSwatch.className = "dmna-style-color-swatch";
		textSwatch.style.background = "#000";
		text.appendChild(textLabel);
		text.appendChild(textSwatch);
		text.addEventListener("mousedown", (e) => e.preventDefault());
		text.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			if (isColorPickerShown() && getColorPickerTarget() === "text") {
				hideColorPicker();
				return;
			}
			showColorPicker("text", (color) => {
				if (color) applySpanStyle("color", color);
				else removeSpanStyle("color");
			});
		});
		const stroke = document.createElement("button");
		stroke.type = "button";
		stroke.className = "dmna-style-btn dmna-style-color-stroke";
		stroke.dataset.control = "color-stroke";
		stroke.setAttribute("aria-label", "Pick stroke (outline) color");
		stroke.title = "Stroke color";
		const strokeLabel = document.createElement("span");
		strokeLabel.className = "dmna-style-color-label";
		strokeLabel.textContent = "Strk";
		const strokeSwatch = document.createElement("span");
		strokeSwatch.className = "dmna-style-color-swatch dmna-style-color-transparent";
		stroke.appendChild(strokeLabel);
		stroke.appendChild(strokeSwatch);
		stroke.addEventListener("mousedown", (e) => e.preventDefault());
		stroke.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			if (isStrokePickerShown()) {
				closeStrokePicker();
				return;
			}
			resetStrokeWrites();
			showStrokePicker((pick) => writeStrokePick(pick, false), selectionStroke(), (pick) => writeStrokePick(pick, true));
		});
		const bg = document.createElement("button");
		bg.type = "button";
		bg.className = "dmna-style-btn dmna-style-color-bg";
		bg.dataset.control = "color-bg";
		bg.setAttribute("aria-label", "Pick background color");
		bg.title = "Background color";
		const bgLabel = document.createElement("span");
		bgLabel.className = "dmna-style-color-label";
		bgLabel.textContent = "BG";
		const bgSwatch = document.createElement("span");
		bgSwatch.className = "dmna-style-color-swatch dmna-style-color-transparent";
		bg.appendChild(bgLabel);
		bg.appendChild(bgSwatch);
		bg.addEventListener("mousedown", (e) => e.preventDefault());
		bg.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			if (isColorPickerShown() && getColorPickerTarget() === "bg") {
				hideColorPicker();
				return;
			}
			showColorPicker("bg", (color) => {
				if (color) applySpanStyle("background-color", color);
				else removeSpanStyle("background-color");
			});
		});
		row.appendChild(text);
		row.appendChild(stroke);
		row.appendChild(bg);
		return row;
	}
	function buildSelectControl(control, options) {
		const select = document.createElement("select");
		select.className = "dmna-style-select";
		select.dataset.control = control;
		for (const opt of options) {
			const o = document.createElement("option");
			o.textContent = opt.label;
			o.value = opt.value;
			select.appendChild(o);
		}
		select.addEventListener("change", () => {
			handleSelectChange(control, select.value);
			refreshStylePopoverState();
		});
		select.addEventListener("blur", () => {
			const ta = getPopoverInputElement();
			if (ta) {
				ta.focus();
				ta.setSelectionRange(ta.selectionStart, ta.selectionEnd);
			}
		});
		return select;
	}
	function handleSelectChange(control, value) {
		if (control === "size") {
			if (value === "normal") removeSpanStyle("font-size");
			else if (value) applySpanStyle("font-size", value);
		} else if (control === "font") {
			if (value) applySpanStyle("font-family", value);
			else removeSpanStyle("font-family");
		}
	}
	function buildLabeledSelectRow(label, control) {
		const row = document.createElement("div");
		row.className = "dmna-style-labeled-select-row";
		row.dataset.control = control.dataset.control ?? "";
		const lab = document.createElement("span");
		lab.className = "dmna-style-select-label";
		lab.textContent = label;
		row.appendChild(lab);
		row.appendChild(control);
		return row;
	}
	function createStylePopover() {
		if (stylePopoverElement) return;
		const root = document.createElement("div");
		root.id = "dmna-style-popover";
		const inner = document.createElement("div");
		inner.id = "dmna-style-popover-inner";
		inner.appendChild(buildTagRow(ROW_1_BUTTONS));
		inner.appendChild(buildTagRow(ROW_2_BUTTONS));
		inner.appendChild(buildTagRow(ROW_3_BUTTONS));
		inner.appendChild(buildTagRow(ROW_4_BUTTONS));
		inner.appendChild(buildColorRow());
		inner.appendChild(buildLabeledSelectRow("Size", buildSelectControl("size", SIZE_OPTIONS)));
		const font = buildFontControl((value) => {
			handleSelectChange("font", value);
			refreshStylePopoverState();
		});
		inner.appendChild(buildLabeledSelectRow("Font", font.trigger));
		inner.appendChild(font.list);
		root.appendChild(inner);
		onStyleEdit(refreshStylePopoverState);
		root.addEventListener("pointerdown", () => snapToStylableSelection(), true);
		document.body.appendChild(root);
		stylePopoverElement = root;
		refreshStylePopoverState();
	}
	function snapToStylableSelection() {
		const ta = getPopoverInputElement();
		if (!ta || ta.disabled) return false;
		const range = stylableRange(ta.value, ta.selectionStart, ta.selectionEnd);
		if (!range) return false;
		if (range.start !== ta.selectionStart || range.end !== ta.selectionEnd) {
			ta.setSelectionRange(range.start, range.end);
			refreshStylePopoverState();
		}
		return true;
	}
	function refreshStylePopoverState() {
		const root = stylePopoverElement;
		if (!root) return;
		if (getIsPreviewMode()) {
			closeFontList();
			setControlsDisabled(root, true);
			clearActiveMarks(root);
			return;
		}
		const ta = getPopoverInputElement();
		const hasSelection = !!ta && !ta.disabled && stylableRange(ta.value, ta.selectionStart, ta.selectionEnd) !== null;
		setControlsDisabled(root, !hasSelection);
		if (!hasSelection || !ta) {
			closeFontList();
			clearActiveMarks(root);
			if (!isColorPickerShown() && !isStrokePickerShown() && !isLinkPopoverShown() && !isRubyPopoverShown()) hideStylePopover();
			return;
		}
		syncTagButtons(root, ta);
		const { spanProps } = getActiveStyleSnapshot();
		syncColorControls(root, spanProps, ta);
		syncSizeSelect(root, spanProps.get("font-size"));
		syncFontList(spanProps.get("font-family"));
	}
	function setControlsDisabled(root, disabled) {
		root.querySelectorAll(".dmna-style-btn, .dmna-style-select, .dmna-font-trigger").forEach((el) => {
			el.disabled = disabled;
		});
	}
	function clearActiveMarks(root) {
		root.querySelectorAll(".is-active").forEach((el) => el.classList.remove("is-active"));
	}
	function syncTagButtons(root, ta) {
		const sel = panelSelection(ta);
		const activeTags = new Set(sel ? layersAround({
			text: ta.value,
			...sel
		}).map((l) => l.tag) : []);
		root.querySelectorAll(".dmna-style-btn[data-tag]").forEach((el) => {
			const tag = el.dataset.tag;
			el.classList.toggle("is-active", !!tag && activeTags.has(tag));
		});
	}
	function setSwatch(swatch, color) {
		if (!swatch) return;
		swatch.style.background = color ?? "";
		swatch.classList.toggle("dmna-style-color-transparent", !color);
	}
	function syncColorControls(root, spanProps, ta) {
		const textSwatch = root.querySelector(".dmna-style-color-text .dmna-style-color-swatch");
		if (textSwatch) textSwatch.style.background = spanProps.get("color") ?? "#000";
		setSwatch(root.querySelector(".dmna-style-color-bg .dmna-style-color-swatch"), spanProps.get("background-color") || null);
		const stroke = selectionStrokeColor(spanProps, ta);
		setSwatch(root.querySelector(".dmna-style-color-stroke .dmna-style-color-swatch"), stroke.color);
		root.querySelector(".dmna-style-color-text")?.classList.toggle("is-active", spanProps.has("color"));
		root.querySelector(".dmna-style-color-stroke")?.classList.toggle("is-active", stroke.has);
		root.querySelector(".dmna-style-color-bg")?.classList.toggle("is-active", spanProps.has("background-color"));
	}
	function selectionStrokeColor(spanProps, ta) {
		const ts = spanProps.get("text-shadow") ?? (ta.selectionStart !== ta.selectionEnd ? textShadowAt(ta.value, ta.selectionStart, ta.selectionEnd) ?? void 0 : void 0);
		const tsSplit = ts === void 0 ? null : splitTextShadow(ts);
		const has = tsSplit ? tsSplit.stroke.length > 0 : ts !== void 0;
		const strokeColor = tsSplit ? tsSplit.stroke.find((e) => e.color)?.color : ts?.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/)?.[0];
		return {
			has,
			color: strokeColor ? cssColorToHex(strokeColor) : null
		};
	}
	function syncSizeSelect(root, fontSize) {
		const sizeSelect = root.querySelector(".dmna-style-select[data-control=\"size\"]");
		if (sizeSelect) {
			const match = fontSize ? SIZE_OPTIONS.find((o) => o.value === fontSize) : void 0;
			sizeSelect.value = match ? match.value : "normal";
		}
	}
	function showStylePopover() {
		createStylePopover();
		if (!stylePopoverElement) return;
		isShown = true;
		side = null;
		updateStylePopoverPosition();
		refreshStylePopoverState();
		if (!isShown) return;
		stylePopoverElement.classList.add("show");
	}
	function hideStylePopover() {
		if (!stylePopoverElement) return;
		closeFontList();
		stylePopoverElement.classList.remove("show");
		isShown = false;
	}
	function toggleStylePopover() {
		if (isShown) hideStylePopover();
		else showStylePopover();
	}
	function updateStylePopoverPosition() {
		if (!stylePopoverElement || !isShown) return;
		const activeId = getActiveNoteId();
		if (!activeId) return;
		const note = notes.get(activeId);
		if (!note) return;
		const img = document.getElementById("image");
		if (!img) return;
		const displayRect = getImageDisplayRect(img);
		if (!displayRect) return;
		const boxRectPage = imageToScreenRect(note.current, displayRect, getOriginalWidth());
		const vv = window.visualViewport;
		const scale = vv ? vv.scale : 1;
		const vvPageLeft = vv ? vv.pageLeft : window.pageXOffset;
		const vvPageTop = vv ? vv.pageTop : window.pageYOffset;
		const visW = (vv ? vv.width : window.innerWidth) * scale;
		const boxVisualLeft = (boxRectPage.left - vvPageLeft) * scale;
		const boxVisualTop = (boxRectPage.top - vvPageTop) * scale;
		const boxVisualWidth = boxRectPage.width * scale;
		const boxVisualHeight = boxRectPage.height * scale;
		const boxCenterVisualX = boxVisualLeft + boxVisualWidth / 2;
		const boxBottomVisualY = boxVisualTop + boxVisualHeight;
		const { left: notePopVisualLeft, fit } = computePopoverPlacement({
			boxCenterX: boxCenterVisualX,
			visW
		});
		const notePopVisualWidth = 343 * fit;
		const notePopVisualTop = boxBottomVisualY + 12;
		const placed = computeSidePanelPlacement({
			anchorLeft: notePopVisualLeft,
			anchorWidth: notePopVisualWidth,
			panelWidth: STYLE_POPOVER_WIDTH,
			gap: STYLE_POPOVER_GAP,
			visW,
			current: side
		});
		side = placed.side;
		stylePopoverElement.classList.toggle("is-below", side === "below");
		stylePopoverElement.classList.toggle("is-left", side === "left");
		const styleVisualLeft = placed.left;
		let styleVisualTop = notePopVisualTop;
		if (side === "below") {
			const notePopEl = document.getElementById("dmna-popover");
			styleVisualTop = notePopVisualTop + (notePopEl ? notePopEl.offsetHeight * fit : 0) + STYLE_POPOVER_GAP;
		}
		const tx = vvPageLeft + styleVisualLeft / scale;
		const ty = vvPageTop + styleVisualTop / scale;
		stylePopoverElement.style.transform = `translate(${tx}px, ${ty}px) scale(${1 / scale})`;
	}
	var inputElement$1 = null;
	var buttonElements = [];
	var commitButtonElement = null;
	var COMMIT_TITLE = "Commit this note locally (sent on ✓ Confirm)";
	var COMMIT_OVER_TITLE = `Over Danbooru's ${NOTE_BODY_MAX_LENGTH}-character limit — shorten the note to commit`;
	function isBodyOverLimit() {
		return !!inputElement$1 && serverNoteBodyLength(inputElement$1.value) > 5e3;
	}
	function refreshCommitButton() {
		const btn = commitButtonElement;
		if (!btn) return;
		const activeId = getActiveNoteId();
		const over = isBodyOverLimit();
		btn.disabled = over || !!(activeId && notes.get(activeId)?.isDeleted);
		btn.title = over ? COMMIT_OVER_TITLE : COMMIT_TITLE;
	}
	function createActionButtons(input) {
		inputElement$1 = input;
		const buttons = document.createElement("div");
		buttons.id = "dmna-popover-buttons";
		[
			{
				action: "confirm",
				label: "Commit",
				title: COMMIT_TITLE
			},
			{
				action: "cancel",
				label: "Cancel",
				title: "Discard uncommitted edits"
			},
			{
				action: "delete",
				label: "Delete",
				title: "Delete this note"
			},
			{
				action: "history",
				label: "History",
				title: "Open the version history"
			}
		].forEach(({ action, label, title }) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "dmna-popover-btn";
			b.dataset.action = action;
			b.setAttribute("aria-label", label);
			b.title = title;
			b.textContent = label;
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				handlePopoverAction(action);
			});
			if (action === "confirm") commitButtonElement = b;
			buttonElements.push(b);
			buttons.appendChild(b);
		});
		return buttons;
	}
	function handlePopoverAction(action) {
		const activeId = getActiveNoteId();
		if (!activeId) return;
		if (action === "confirm") {
			if (isBodyOverLimit()) return;
			const note = notes.get(activeId);
			if (isEmbedLook() && note && !note.isDeleted) rememberRecentLook(note.current.text);
			popoverConfirm(activeId);
		} else if (action === "cancel") popoverCancel(activeId);
		else if (action === "delete") popoverDelete(activeId);
		else if (action === "history") {
			if (isServerNoteId(activeId)) window.open(`https://danbooru.donmai.us/note_versions?search[note_id]=${activeId}`, "_blank");
		}
	}
	function refreshActionButtons(isDeleted, isServerNote) {
		for (const b of buttonElements) b.disabled = b.dataset.action === "history" ? !isServerNote : isDeleted;
	}
	var inputElement = null;
	var styleToggleElement = null;
	var zoneButtonElement = null;
	var undoButtonElement = null;
	var STYLE_TITLE = "Markup styles";
	var STYLE_EMPTY_TOAST = "Select the text to style first";
	var STYLE_BLOCKED_TOAST = "Select only the note text, not part of a tag";
	var STYLE_BLOCKED_TITLE = `${STYLE_BLOCKED_TOAST}. Hold to see the text.`;
	function refreshStyleToggle() {
		const input = inputElement;
		const toggle = styleToggleElement;
		if (!input || !toggle) return;
		const collapsed = input.selectionStart === input.selectionEnd;
		const blocked = !collapsed && stylableRange(input.value, input.selectionStart, input.selectionEnd) === null;
		toggle.disabled = input.disabled;
		toggle.classList.toggle("is-empty", collapsed);
		toggle.classList.toggle("is-blocked", blocked);
		if (collapsed || blocked) toggle.setAttribute("aria-disabled", "true");
		else toggle.removeAttribute("aria-disabled");
		toggle.title = blocked ? STYLE_BLOCKED_TITLE : collapsed ? STYLE_EMPTY_TOAST : STYLE_TITLE;
	}
	function onTextareaSelectionChanged() {
		refreshStyleToggle();
		refreshStylePopoverState();
	}
	function selectionChangeHandler() {
		if (document.activeElement === inputElement) onTextareaSelectionChanged();
	}
	function createSideStack(input) {
		inputElement = input;
		const sideStack = document.createElement("div");
		sideStack.id = "dmna-popover-side-stack";
		sideStack.appendChild(createOriginalButton());
		sideStack.appendChild(createZoneButton());
		sideStack.appendChild(createUndoButton());
		sideStack.appendChild(createStyleToggle());
		return sideStack;
	}
	function createZoneButton() {
		const eyeBtn = document.createElement("button");
		eyeBtn.type = "button";
		eyeBtn.id = "dmna-popover-eye";
		eyeBtn.className = "dmna-popover-side-btn";
		eyeBtn.appendChild(createZoneIcon());
		eyeBtn.setAttribute("aria-label", "Show touch zones (press and hold)");
		eyeBtn.title = "Show touch zones (hold)";
		eyeBtn.addEventListener("pointerdown", (e) => {
			if (eyeBtn.disabled) return;
			e.preventDefault();
			e.stopPropagation();
			try {
				eyeBtn.setPointerCapture(e.pointerId);
			} catch (_err) {}
			document.body.classList.add("dmna-show-debug-zones");
			eyeBtn.classList.add("is-pressed");
		});
		const releaseEye = (e) => {
			document.body.classList.remove("dmna-show-debug-zones");
			eyeBtn.classList.remove("is-pressed");
			try {
				eyeBtn.releasePointerCapture(e.pointerId);
			} catch (_err) {}
		};
		eyeBtn.addEventListener("pointerup", releaseEye);
		eyeBtn.addEventListener("pointercancel", releaseEye);
		zoneButtonElement = eyeBtn;
		return eyeBtn;
	}
	function createUndoButton() {
		const undoBtn = document.createElement("button");
		undoBtn.type = "button";
		undoBtn.id = "dmna-popover-undo";
		undoBtn.className = "dmna-popover-side-btn";
		undoBtn.appendChild(createUndoIcon());
		undoBtn.setAttribute("aria-label", "Undo last change to this note");
		undoBtn.title = "Undo last change";
		undoBtn.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			const activeId = getActiveNoteId();
			if (activeId) popoverUndo(activeId);
		});
		undoButtonElement = undoBtn;
		return undoBtn;
	}
	function createStyleToggle() {
		const styleBtn = document.createElement("button");
		styleBtn.type = "button";
		styleBtn.id = "dmna-popover-style-toggle";
		styleBtn.className = "dmna-popover-side-btn";
		styleBtn.textContent = "Aa";
		styleBtn.disabled = true;
		styleBtn.setAttribute("aria-label", "Toggle style markup popover");
		styleBtn.title = STYLE_TITLE;
		styleBtn.addEventListener("mousedown", (e) => e.preventDefault());
		const isBlocked = () => styleBtn.classList.contains("is-blocked");
		const isEmpty = () => styleBtn.classList.contains("is-empty");
		let saidOnPress = false;
		styleBtn.addEventListener("pointerdown", (e) => {
			saidOnPress = false;
			refreshStyleToggle();
			if (!isBlocked() || getIsPreviewMode() || e.button !== 0) return;
			try {
				styleBtn.setPointerCapture(e.pointerId);
			} catch (_err) {}
			showTextHighlight();
			showToast(STYLE_BLOCKED_TOAST, "info");
			saidOnPress = true;
		});
		styleBtn.addEventListener("pointerup", hideTextHighlight);
		styleBtn.addEventListener("pointercancel", hideTextHighlight);
		styleBtn.addEventListener("lostpointercapture", hideTextHighlight);
		styleBtn.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			const saidAlready = saidOnPress;
			saidOnPress = false;
			refreshStyleToggle();
			if (isEmpty() || isBlocked()) {
				if (getIsPreviewMode()) return;
				if (isEmpty()) showToast(STYLE_EMPTY_TOAST, "info");
				else if (!saidAlready) {
					showTextHighlight();
					hideTextHighlight();
					showToast(STYLE_BLOCKED_TOAST, "info");
				}
				return;
			}
			snapToStylableSelection();
			toggleStylePopover();
		});
		styleToggleElement = styleBtn;
		return styleBtn;
	}
	function pressStyleShortcut(tag) {
		const input = inputElement;
		if (!input || input.disabled || getIsPreviewMode()) return;
		if (input.selectionStart === input.selectionEnd) {
			showToast(STYLE_EMPTY_TOAST, "info");
			return;
		}
		if (!snapToStylableSelection()) {
			showTextHighlight();
			hideTextHighlight();
			showToast(STYLE_BLOCKED_TOAST, "info");
			return;
		}
		toggleTagWrap(tag);
	}
	function watchTextareaSelection(on) {
		if (on) document.addEventListener("selectionchange", selectionChangeHandler);
		else document.removeEventListener("selectionchange", selectionChangeHandler);
	}
	function refreshSideButtons(isDeleted) {
		if (zoneButtonElement) zoneButtonElement.disabled = isDeleted;
		undoButtonElement?.classList.toggle("is-highlighted", isDeleted);
	}
	var popoverElement = null;
	var popoverInputElement = null;
	var popoverArrowElement = null;
	var popoverCountElement = null;
	var popoverHeaderElement = null;
	var popoverEmbedHeaderElement = null;
	var popoverHelpLinkElement = null;
	var popoverCreditElement = null;
	var refocusOnTextRow = false;
	function getPopoverInputElement() {
		return popoverInputElement;
	}
	function createPopover() {
		if (popoverElement) return;
		const root = document.createElement("div");
		root.id = "dmna-popover";
		const arrow = document.createElement("div");
		arrow.id = "dmna-popover-arrow";
		root.appendChild(arrow);
		popoverArrowElement = arrow;
		const input = createTextarea();
		const preview = createPreviewParts(input, onPreviewModeChanged);
		root.appendChild(createHeader(preview.toggle));
		const embedTabs = createEmbedTabs(root, onEmbedTabChanged);
		root.appendChild(embedTabs.header);
		popoverEmbedHeaderElement = embedTabs.header;
		const inputRow = document.createElement("div");
		inputRow.id = "dmna-popover-input-row";
		inputRow.appendChild(input);
		inputRow.appendChild(createTextHighlight(input));
		inputRow.appendChild(createTagDim());
		inputRow.appendChild(preview.preview);
		for (const pane of embedTabs.panes) inputRow.appendChild(pane);
		createEmbedRows(root, input, () => updatePopoverPosition());
		inputRow.appendChild(createSideStack(input));
		root.appendChild(inputRow);
		root.appendChild(createActionButtons(input));
		root.appendChild(createCredit());
		document.body.appendChild(root);
		popoverElement = root;
		popoverInputElement = input;
	}
	function onPreviewModeChanged() {
		refreshStylePopoverState();
		refreshTagDim();
	}
	function createHeader(modeToggle) {
		const header = document.createElement("div");
		header.id = "dmna-popover-header";
		header.appendChild(modeToggle);
		const count = document.createElement("span");
		count.className = "dmna-popover-count";
		count.setAttribute("aria-live", "polite");
		header.appendChild(count);
		popoverCountElement = count;
		const helpLink = document.createElement("a");
		helpLink.id = "dmna-popover-help-link";
		helpLink.className = "dmna-popover-help-link";
		helpLink.href = "https://danbooru.donmai.us/wiki_pages/help:notes";
		helpLink.target = "_blank";
		helpLink.rel = "noopener noreferrer";
		helpLink.textContent = "view help";
		header.appendChild(helpLink);
		popoverHeaderElement = header;
		popoverHelpLinkElement = helpLink;
		return header;
	}
	function createTextarea() {
		const input = document.createElement("textarea");
		input.id = "dmna-popover-input";
		input.rows = 4;
		input.placeholder = "Note...";
		input.autocomplete = "off";
		input.spellcheck = false;
		input.addEventListener("input", (e) => {
			const activeId = getActiveNoteId();
			if (!activeId) return;
			const note = notes.get(activeId);
			if (note) {
				note.current.text = input.value;
				updateNoteVisuals(activeId);
				if (!e.isTrusted && !isWritingBoxEdit()) flushPreviewRequest(activeId);
			}
			updateCharCount();
			clearTextHighlight();
			refreshTagDim();
			refreshEmbedRows(false);
		});
		input.addEventListener("click", () => caretBeforeBoxSettings(input));
		input.addEventListener("keydown", (e) => {
			if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
				if (e.isComposing || e.keyCode === 229) return;
				e.preventDefault();
				handlePopoverAction("confirm");
			}
		});
		return input;
	}
	function createCredit() {
		const credit = document.createElement("div");
		credit.className = "dmna-popover-credit";
		credit.textContent = `${SCRIPT_NAME} v${SCRIPT_VERSION}`;
		popoverCreditElement = credit;
		return credit;
	}
	function showPopover(noteId) {
		createPopover();
		const note = notes.get(noteId);
		if (!note || !popoverElement || !popoverInputElement) return;
		applyPopoverView();
		const newNote = popoverInputElement.dataset.boundNoteId !== noteId;
		if (newNote) {
			setOriginalShown(false);
			refocusOnTextRow = false;
			popoverInputElement.value = note.current.text || "";
			popoverInputElement.dataset.boundNoteId = noteId;
			updateCharCount();
			resetPreviewMode();
			hideStylePopover();
			clearTextHighlight();
			refreshStyleToggle();
			if (isEmbedLook() && isUntouchedCover(note)) selectEmbedTab("box");
			refreshEmbedRows(true);
		}
		updatePopoverForActiveNote();
		updatePopoverPosition();
		updateActiveHandleScales();
		popoverElement.classList.add("show");
		document.body.classList.add("dmna-note-popover-open");
		watchTextareaSelection(true);
		refreshTagDim();
		if (isEmbedLook()) fitEmbedTabs();
		if (newNote && isTextareaShown()) {
			scrollToNoteText();
			const id = getActiveNoteId();
			requestAnimationFrame(() => {
				if (id !== null && getActiveNoteId() === id) caretToNoteTextWithMouse();
			});
		}
	}
	function hidePopover() {
		if (popoverElement) popoverElement.classList.remove("show");
		hideTagDim();
		if (popoverInputElement) delete popoverInputElement.dataset.boundNoteId;
		document.body.classList.remove("dmna-note-popover-open");
		watchTextareaSelection(false);
		clearTextHighlight();
		closeEmbedRows();
		refocusOnTextRow = false;
		resetPreviewMode();
		hideStylePopover();
	}
	function updatePopoverForActiveNote() {
		if (!popoverElement || !popoverInputElement) return;
		const activeId = getActiveNoteId();
		if (!activeId) return;
		const note = notes.get(activeId);
		if (!note) return;
		const isDeleted = !!note.isDeleted;
		popoverInputElement.disabled = isDeleted;
		refreshActionButtons(isDeleted, note.isServerNote);
		refreshSideButtons(isDeleted);
		refreshStyleToggle();
		refreshCommitButton();
		refreshEmbedRows(false);
	}
	function updatePopoverPosition(cachedRect) {
		if (!popoverElement) return;
		const activeId = getActiveNoteId();
		if (!activeId) return;
		const note = notes.get(activeId);
		if (!note) return;
		let displayRect = cachedRect ?? null;
		if (!displayRect) {
			const img = document.getElementById("image");
			displayRect = img ? getImageDisplayRect(img) : null;
		}
		if (!displayRect) return;
		const boxRectPage = imageToScreenRect(note.current, displayRect, getOriginalWidth());
		const vv = window.visualViewport;
		const scale = vv ? vv.scale : 1;
		const vvPageLeft = vv ? vv.pageLeft : window.pageXOffset;
		const vvPageTop = vv ? vv.pageTop : window.pageYOffset;
		const visW = (vv ? vv.width : window.innerWidth) * scale;
		const boxVisualLeft = (boxRectPage.left - vvPageLeft) * scale;
		const boxVisualTop = (boxRectPage.top - vvPageTop) * scale;
		const boxCenterVisualX = boxVisualLeft + boxRectPage.width * scale / 2;
		const boxBottomVisualY = boxVisualTop + boxRectPage.height * scale;
		const { left, fit, arrowLeft } = computePopoverPlacement({
			boxCenterX: boxCenterVisualX,
			visW
		});
		const popVisualTop = boxBottomVisualY + 12;
		const tx = vvPageLeft + left / scale;
		const ty = vvPageTop + popVisualTop / scale;
		popoverElement.style.transform = `translate(${tx}px, ${ty}px) scale(${fit / scale})`;
		if (popoverArrowElement) popoverArrowElement.style.left = `${arrowLeft}px`;
	}
	function refreshActivePopover() {
		if (!popoverElement || !popoverInputElement) return;
		const activeId = getActiveNoteId();
		if (!activeId) return;
		const note = notes.get(activeId);
		if (!note) return;
		if (popoverInputElement.dataset.boundNoteId === activeId) {
			popoverInputElement.value = note.current.text || "";
			updateCharCount();
			clearTextHighlight();
			refreshTagDim();
			onTextareaSelectionChanged();
		}
		updatePopoverForActiveNote();
		updatePopoverPosition();
	}
	function isPopoverInput(el) {
		return el !== null && el === popoverInputElement;
	}
	function applyTextUndoSnapshot(noteId, snapshot) {
		if (!popoverInputElement) return;
		if (popoverInputElement.dataset.boundNoteId !== noteId) return;
		popoverInputElement.value = snapshot.text;
		popoverInputElement.focus();
		popoverInputElement.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
		dispatchTextInput(isEmbedLook() && getEmbedTab() === "box");
	}
	function updateCharCount() {
		if (!popoverCountElement || !popoverInputElement) return;
		const length = serverNoteBodyLength(popoverInputElement.value);
		popoverCountElement.textContent = `${length} / ${NOTE_BODY_MAX_LENGTH}`;
		popoverCountElement.classList.toggle("is-over", length > NOTE_BODY_MAX_LENGTH);
		refreshCommitButton();
	}
	function setPopoverInteracting(interacting) {
		if (popoverElement) popoverElement.style.opacity = interacting ? "0.25" : "";
	}
	function focusActiveNoteInput(expectedId) {
		if (popoverInputElement && getActiveNoteId() === expectedId && isTextareaShown()) popoverInputElement.focus();
	}
	function isTextareaShown() {
		return !isEmbedLook() || getEmbedRow() === "text";
	}
	function applyPopoverView() {
		const root = popoverElement;
		const count = popoverCountElement;
		const help = popoverHelpLinkElement;
		if (!root || !count || !help || !popoverHeaderElement || !popoverEmbedHeaderElement || !popoverCreditElement) return;
		const embed = getView() === "embed";
		if (root.classList.contains("is-embed") === embed) return;
		root.classList.toggle("is-embed", embed);
		if (embed) popoverCreditElement.prepend(help, count);
		else popoverHeaderElement.append(count, help);
		refreshTagDim();
	}
	function scrollToNoteText() {
		const input = popoverInputElement;
		if (!input || !isTextareaShown()) return;
		const top = firstTextLineTop();
		if (top !== null) input.scrollTop = top;
	}
	function refreshTagDim() {
		if (popoverElement?.classList.contains("show") && !getIsPreviewMode()) showTagDim();
		else hideTagDim();
	}
	function caretToNoteTextWithMouse() {
		const input = popoverInputElement;
		if (!input || input.disabled || getIsPreviewMode() || !isTextareaShown() || !popoverElement?.classList.contains("show") || !window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
		const at = firstTextOffset(input.value);
		if (at === null) return;
		input.focus({ preventScroll: true });
		input.setSelectionRange(at, at);
		scrollToNoteText();
	}
	function onEmbedTabChanged() {
		const input = popoverInputElement;
		if (!input) return;
		const focused = document.activeElement;
		if (focused instanceof HTMLInputElement && popoverElement?.contains(focused)) focused.blur();
		if (getEmbedRow() === "text") {
			const write = isEmbedLook() && !input.disabled && !hasNoteText(input.value);
			const refocus = refocusOnTextRow && isEmbedLook();
			if (refocus || write) input.focus();
			if (write) {
				const at = blankNoteCaret(input.value) ?? 0;
				input.setSelectionRange(at, at);
			}
			refocusOnTextRow = false;
			refreshTagDim();
			scrollToNoteText();
			if (!refocus && !write) caretToNoteTextWithMouse();
		} else {
			if (document.activeElement === input) {
				refocusOnTextRow = true;
				input.blur();
			}
			clearTextHighlight();
		}
		if (getEmbedTab() === "box") hideStylePopover();
		if (isEmbedLook()) {
			fitEmbedTabs();
			refreshEmbedRows(false);
		}
	}
	function keepActivePopover() {
		const activeId = getActiveNoteId();
		const text = (activeId === null ? void 0 : notes.get(activeId))?.current.text;
		const embed = isEmbedLook();
		if (keepActiveNoteEdits() && embed && text !== void 0) rememberRecentLook(text);
	}
	function dismissActivePopover() {
		const activeId = getActiveNoteId();
		if (activeId === null) return;
		const note = notes.get(activeId);
		if (!note) {
			setActiveNote(null);
			return;
		}
		const isFreshNew = !note.isServerNote && !note.everConfirmed;
		if (isFreshNew && isCover(note)) settleFreshCover(activeId);
		else if (isFreshNew) discardFreshNote(activeId);
		else {
			note.current = { ...note.confirmedState };
			clearTextActionsForNote(activeId);
			renderNoteBox(activeId);
			setActiveNote(null);
		}
	}
	var hintElement = null;
	var hintRect = null;
	function showCreateHint(rect) {
		hintRect = rect;
		if (!hintElement) {
			const el = document.createElement("div");
			el.id = "dmna-create-hint";
			const target = document.createElement("div");
			target.className = "dmna-create-hint-target";
			target.setAttribute("role", "button");
			target.setAttribute("aria-label", "Create a new note here");
			target.title = "Create a new note here";
			target.textContent = "+";
			target.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				createFromHint();
			});
			el.appendChild(target);
			document.body.appendChild(el);
			hintElement = el;
		}
		hintElement.hidden = false;
		updateCreateHintPosition();
	}
	function hideCreateHint() {
		hintRect = null;
		if (hintElement) hintElement.hidden = true;
	}
	function updateCreateHintPosition() {
		if (!hintElement || !hintRect) return;
		const img = getImageElement();
		const imageRect = img ? getImageDisplayRect(img) : null;
		if (!imageRect) {
			hideCreateHint();
			return;
		}
		const r = imageToScreenRect({
			...hintRect,
			text: ""
		}, imageRect, getOriginalWidth());
		hintElement.style.left = `${r.left}px`;
		hintElement.style.top = `${r.top}px`;
		hintElement.style.width = `${r.width}px`;
		hintElement.style.height = `${r.height}px`;
		hintElement.style.setProperty("--dmna-hint-scale", String(getInvScale()));
	}
	function createFromHint() {
		if (hintRect) createNoteAt(hintRect);
	}
	function createNoteAt(rect) {
		const id = createNewNote(rect);
		if (id) requestAnimationFrame(() => focusActiveNoteInput(id));
	}
	var MARGIN = 16;
	var SLIDE_OUT_MS = 260;
	var panel = null;
	var hideTimer = null;
	var listElement = null;
	var shown = false;
	var dockTop = false;
	var pickedId = null;
	var createRect = null;
	function isNoteChooserShown() {
		return shown;
	}
	function showNoteChooser(candidates, rect, tapClientY) {
		ensurePanel();
		setPicked(null);
		createRect = rect;
		const vv = window.visualViewport;
		dockTop = vv ? tapClientY - vv.offsetTop > vv.height / 2 : tapClientY > window.innerHeight / 2;
		const rows = candidates.map(buildNoteRow);
		listElement.replaceChildren(...rows, buildNewRow());
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
		const wasOnScreen = !panel.hidden;
		panel.hidden = false;
		panel.classList.toggle("is-dock-top", dockTop);
		shown = true;
		updateNoteChooserPosition();
		if (!wasOnScreen) panel.offsetWidth;
		panel.classList.add("is-open");
		showCreateHint(rect);
	}
	function hideNoteChooser() {
		if (!shown) return;
		setPicked(null);
		createRect = null;
		shown = false;
		panel.classList.remove("is-open");
		hideCreateHint();
		hideTimer = setTimeout(() => {
			hideTimer = null;
			panel.hidden = true;
		}, SLIDE_OUT_MS);
	}
	function updateNoteChooserPosition() {
		if (!panel || !shown) return;
		const vv = window.visualViewport;
		const inv = vv ? 1 / vv.scale : 1;
		const left = vv ? vv.pageLeft : window.pageXOffset;
		const top = vv ? vv.pageTop : window.pageYOffset;
		const width = vv ? vv.width : window.innerWidth;
		const height = vv ? vv.height : window.innerHeight;
		const x = left + width / 2;
		const y = dockTop ? top + MARGIN * inv : top + height - MARGIN * inv;
		panel.style.transform = `translate(${x}px, ${y}px) scale(${inv}) translate(-50%, ${dockTop ? "0" : "-100%"})`;
	}
	function ensurePanel() {
		if (panel) return;
		panel = document.createElement("div");
		panel.id = "dmna-note-chooser";
		panel.hidden = true;
		const card = document.createElement("div");
		card.className = "dmna-chooser-card";
		const title = document.createElement("div");
		title.className = "dmna-chooser-title";
		title.textContent = "Which note? Tap one to see it, again to edit";
		listElement = document.createElement("div");
		card.append(title, listElement);
		panel.appendChild(card);
		document.body.appendChild(panel);
		document.addEventListener("click", onDocumentClick, true);
	}
	function onDocumentClick(e) {
		if (!shown || !(e.target instanceof Node) || panel.contains(e.target)) return;
		if (e.target instanceof Element && e.target.closest("#dmna-create-hint")) return;
		const onBox = e.target instanceof Element && e.target.closest(".dmna-note-box");
		hideNoteChooser();
		if (!onBox) {
			e.preventDefault();
			e.stopPropagation();
		}
	}
	function buildRow(className) {
		const row = document.createElement("div");
		row.className = className;
		row.setAttribute("role", "button");
		return row;
	}
	function buildNoteRow(id) {
		const note = notes.get(id);
		const row = buildRow("dmna-chooser-item");
		const dot = document.createElement("span");
		dot.className = "dmna-chooser-dot";
		if (note?.isDeleted) dot.classList.add("is-deleted");
		else if (!note?.isServerNote) dot.classList.add("is-new");
		const text = document.createElement("span");
		text.className = "dmna-chooser-text";
		text.textContent = noteSnippet(note?.current.text ?? "");
		const again = document.createElement("span");
		again.className = "dmna-chooser-again";
		again.textContent = "Tap again to edit";
		row.append(dot, text, again);
		row.addEventListener("click", () => {
			if (pickedId !== id) {
				setPicked(id, row);
				return;
			}
			hideNoteChooser();
			setActiveNote(id);
		});
		return row;
	}
	function buildNewRow() {
		const row = buildRow("dmna-chooser-item dmna-chooser-new");
		row.textContent = "+ New note here";
		row.addEventListener("click", () => {
			const rect = createRect;
			hideNoteChooser();
			if (rect) createNoteAt(rect);
		});
		return row;
	}
	function setPicked(id, row) {
		if (pickedId !== null) notes.get(pickedId)?.domElement?.classList.remove("is-chooser-pick");
		listElement?.querySelectorAll(".is-picked").forEach((el) => el.classList.remove("is-picked"));
		pickedId = id;
		if (id !== null) {
			notes.get(id)?.domElement?.classList.add("is-chooser-pick");
			row?.classList.add("is-picked");
		}
	}
	var MSG_NOTHING_TO_SUBMIT = "Nothing to send — switch Embed notes first";
	var tagPopoverElement = null;
	var tagPopoverSummaryElement = null;
	var tagPopoverTagsSection = [];
	var tagPopoverInitialTags = null;
	var tagPopoverBaseTagString = "";
	var tagPopoverState = null;
	var pendingTagPopoverResolver = null;
	var embedSection = null;
	var embedRow = null;
	var embedNotice = null;
	var lastSummary = null;
	var submitButton = null;
	var embed = null;
	async function showTagPopover(summary, withTags) {
		let tagString = "";
		let serverEmbedded = getServerEmbedded();
		const flagOnly = !hasNoteChanges(summary);
		if (withTags || embedSwitchWanted(summary) && (serverEmbedded === null || flagOnly)) try {
			const base = await fetchPostEditBase();
			tagString = withTags ? base.tagString : "";
			serverEmbedded = base.hasEmbeddedNotes ?? serverEmbedded;
		} catch (err) {
			showToast(withTags ? "⚠️ Couldn't load tags — try again" : "⚠️ Couldn't load the post — try again", "error", err);
			return null;
		}
		embed = embedSwitchState(summary, serverEmbedded ?? false);
		const initialTags = new Set(tagString.split(/\s+/).filter((t) => TAG_OPTIONS.includes(t)));
		return new Promise((resolve) => {
			if (pendingTagPopoverResolver) {
				const stale = pendingTagPopoverResolver;
				pendingTagPopoverResolver = null;
				stale(null);
			}
			pendingTagPopoverResolver = resolve;
			tagPopoverBaseTagString = tagString;
			openTagPopover(initialTags, summary, withTags);
		});
	}
	function updateTagPopoverPosition() {
		if (!tagPopoverElement) return;
		const vv = window.visualViewport;
		const invScale = 1 / (vv ? vv.scale : 1);
		const vvWidth = vv ? vv.width : window.innerWidth;
		const vvHeight = vv ? vv.height : window.innerHeight;
		const vvPageLeft = vv ? vv.pageLeft : window.pageXOffset;
		const vvPageTop = vv ? vv.pageTop : window.pageYOffset;
		const { marginX, marginY } = getButtonMargins();
		const btnCenterX = vvWidth - (marginX + 20) * invScale;
		const btnCenterY = vvHeight - (marginY + 20) * invScale;
		const btnVisualHalf = 20 * invScale;
		const arrowW = 8;
		const popW = 240;
		const popH = tagPopoverElement.offsetHeight;
		const popoverLeftX = btnCenterX - btnVisualHalf - 6 * invScale - arrowW * invScale - popW * invScale;
		const popoverTopY = btnCenterY + btnVisualHalf - popH * invScale;
		const tx = vvPageLeft + popoverLeftX;
		const ty = vvPageTop + popoverTopY;
		tagPopoverElement.style.transform = `translate(${tx}px, ${ty}px) scale(${invScale})`;
	}
	function embedSwitchWanted(summary) {
		return summary.embedWork || getEmbedSwitch() !== null || getView() === "embed";
	}
	function embedSwitchState(summary, serverEmbedded) {
		return {
			base: serverEmbedded,
			on: getEmbedSwitch() ?? (serverEmbedded || summary.embedWork),
			shown: serverEmbedded || embedSwitchWanted(summary)
		};
	}
	function hasNoteChanges(summary) {
		return summary.created + summary.textEdited + summary.boxAdded + summary.movedOnly + summary.deleted > 0;
	}
	function keptServerNotes() {
		let n = 0;
		for (const note of notes.values()) if (note.isServerNote && !note.isDeleted) n++;
		return n;
	}
	function renderEmbedSwitch() {
		if (!embedSection || !embedRow || !embedNotice) return;
		embedSection.style.display = embed?.shown ? "" : "none";
		if (!embed) return;
		embedRow.classList.toggle("is-on", embed.on);
		embedRow.querySelector(".dmna-tag-switch-btn")?.setAttribute("aria-checked", String(embed.on));
		const kept = keptServerNotes();
		const turningOn = embed.on && !embed.base;
		embedNotice.hidden = !turningOn || kept === 0;
		if (turningOn && kept > 0) {
			const total = kept + (lastSummary?.created ?? 0);
			embedNotice.textContent = total === 1 ? "The note on this post will be drawn on the image" : `All ${total} notes on this post will be drawn on the image`;
		}
	}
	function toggleEmbedSwitch() {
		if (!embed) return;
		embed.on = !embed.on;
		setEmbedSwitch(embed.on);
		renderEmbedSwitch();
		if (lastSummary) renderSummary(lastSummary);
	}
	function applyTagConstraints(state, changedTag, newValue) {
		const next = { ...state };
		next[changedTag] = newValue;
		if (newValue) {
			if (changedTag === "translated") {
				next.translation_request = false;
				next.check_translation = false;
				next.partially_translated = false;
			} else {
				next.translated = false;
				if (changedTag === "check_translation" || changedTag === "partially_translated") next.translation_request = true;
			}
		} else if (changedTag === "translation_request" && (next.check_translation || next.partially_translated)) next.translation_request = true;
		return next;
	}
	function isTagToggleDisabled(state, tag) {
		if (tag === "translation_request") return state.check_translation || state.partially_translated;
		return false;
	}
	function renderTagToggles() {
		if (!tagPopoverElement || !tagPopoverState) return;
		const state = tagPopoverState;
		TAG_OPTIONS.forEach((tag) => {
			const row = tagPopoverElement.querySelector(`.dmna-tag-row[data-tag="${tag}"]`);
			if (!(row instanceof HTMLElement)) return;
			const switchBtn = row.querySelector(".dmna-tag-switch-btn");
			const disabled = isTagToggleDisabled(state, tag);
			row.classList.toggle("is-on", !!state[tag]);
			row.classList.toggle("is-disabled", disabled);
			if (switchBtn instanceof HTMLButtonElement) switchBtn.disabled = disabled;
		});
	}
	function createTagPopover() {
		if (tagPopoverElement) return;
		const root = document.createElement("div");
		root.id = "dmna-tag-popover";
		root.addEventListener("click", (e) => {
			e.stopPropagation();
		});
		const arrow = document.createElement("div");
		arrow.id = "dmna-tag-popover-arrow";
		root.appendChild(arrow);
		const summary = document.createElement("div");
		summary.className = "dmna-tag-popover-summary";
		root.appendChild(summary);
		tagPopoverSummaryElement = summary;
		const embedBox = document.createElement("div");
		embedBox.className = "dmna-tag-popover-embed";
		const row = document.createElement("div");
		row.className = "dmna-tag-row dmna-embed-switch-row";
		const rowLabel = document.createElement("span");
		rowLabel.className = "dmna-tag-label";
		rowLabel.textContent = "Embed notes";
		row.appendChild(rowLabel);
		const embedBtn = document.createElement("button");
		embedBtn.type = "button";
		embedBtn.className = "dmna-tag-switch-btn";
		embedBtn.setAttribute("role", "switch");
		embedBtn.setAttribute("aria-label", "Embed notes");
		const track = document.createElement("span");
		track.className = "dmna-tag-switch";
		const knob = document.createElement("span");
		knob.className = "dmna-tag-switch-thumb";
		track.appendChild(knob);
		embedBtn.appendChild(track);
		embedBtn.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			toggleEmbedSwitch();
		});
		row.appendChild(embedBtn);
		embedBox.appendChild(row);
		const notice = document.createElement("div");
		notice.className = "dmna-tag-popover-embed-notice";
		notice.hidden = true;
		embedBox.appendChild(notice);
		root.appendChild(embedBox);
		embedSection = embedBox;
		embedRow = row;
		embedNotice = notice;
		const header = document.createElement("div");
		header.className = "dmna-tag-popover-header";
		header.textContent = "Translation tags";
		root.appendChild(header);
		const list = document.createElement("div");
		list.id = "dmna-tag-popover-toggles";
		TAG_OPTIONS.forEach((tag) => {
			const row = document.createElement("div");
			row.className = "dmna-tag-row";
			row.dataset.tag = tag;
			const label = document.createElement("span");
			label.className = "dmna-tag-label";
			label.textContent = TAG_LABELS[tag];
			row.appendChild(label);
			const switchBtn = document.createElement("button");
			switchBtn.type = "button";
			switchBtn.className = "dmna-tag-switch-btn";
			switchBtn.dataset.tag = tag;
			const sw = document.createElement("span");
			sw.className = "dmna-tag-switch";
			const thumb = document.createElement("span");
			thumb.className = "dmna-tag-switch-thumb";
			sw.appendChild(thumb);
			switchBtn.appendChild(sw);
			row.appendChild(switchBtn);
			switchBtn.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				if (switchBtn.disabled || !tagPopoverState) return;
				const currentlyOn = !!tagPopoverState[tag];
				tagPopoverState = applyTagConstraints(tagPopoverState, tag, !currentlyOn);
				renderTagToggles();
			});
			list.appendChild(row);
		});
		root.appendChild(list);
		tagPopoverTagsSection = [header, list];
		const buttons = document.createElement("div");
		buttons.id = "dmna-tag-popover-buttons";
		const submitBtn = document.createElement("button");
		submitBtn.type = "button";
		submitBtn.className = "dmna-tag-popover-btn";
		submitBtn.dataset.action = "submit";
		submitBtn.textContent = "Submit";
		submitBtn.addEventListener("click", () => submitTagPopover(false));
		submitButton = submitBtn;
		const cancelBtn = document.createElement("button");
		cancelBtn.type = "button";
		cancelBtn.className = "dmna-tag-popover-btn";
		cancelBtn.dataset.action = "cancel";
		cancelBtn.textContent = "Cancel";
		cancelBtn.addEventListener("click", () => submitTagPopover(true));
		buttons.appendChild(submitBtn);
		buttons.appendChild(cancelBtn);
		root.appendChild(buttons);
		document.body.appendChild(root);
		tagPopoverElement = root;
	}
	function openTagPopover(initialTags, summary, withTags) {
		createTagPopover();
		if (!tagPopoverElement) return;
		lastSummary = summary;
		renderSummary(summary);
		renderEmbedSwitch();
		for (const el of tagPopoverTagsSection) el.style.display = withTags ? "" : "none";
		tagPopoverInitialTags = initialTags;
		const initState = {};
		TAG_OPTIONS.forEach((t) => {
			initState[t] = initialTags.has(t);
		});
		if (initState.check_translation || initState.partially_translated) initState.translation_request = true;
		tagPopoverState = initState;
		renderTagToggles();
		document.body.classList.add("dmna-tag-popover-open");
		tagPopoverElement.style.visibility = "hidden";
		tagPopoverElement.classList.add("show");
		updateTagPopoverPosition();
		tagPopoverElement.style.visibility = "";
		document.addEventListener("keydown", tagPopoverKeyHandler, true);
	}
	function summaryNotesLine(text, kind, n) {
		const line = document.createElement("div");
		line.className = "dmna-tag-popover-summary-flag";
		const label = document.createElement("span");
		label.className = `dmna-tag-popover-summary-${kind}`;
		label.textContent = text;
		const count = document.createElement("span");
		count.className = "dmna-tag-popover-summary-count";
		count.textContent = `${n} ${n === 1 ? "note" : "notes"}`;
		line.append(label, ": ", count);
		return line;
	}
	function renderSummary(summary) {
		const el = tagPopoverSummaryElement;
		if (!el) return;
		const parts = [
			["New", summary.created],
			["Edited", summary.textEdited],
			["Moved", summary.movedOnly],
			["Deleted", summary.deleted]
		];
		el.textContent = "";
		parts.filter(([, n]) => n > 0).forEach(([label, n], i) => {
			if (i > 0) el.append(" · ");
			const count = document.createElement("span");
			count.className = "dmna-tag-popover-summary-count";
			count.textContent = String(n);
			const span = document.createElement("span");
			span.className = `dmna-tag-popover-summary-${label.toLowerCase()}`;
			span.append(`${label} `, count);
			el.append(span);
		});
		if (summary.boxAdded > 0) el.append(summaryNotesLine("Box added", "box", summary.boxAdded));
		if (summary.tagsClosed > 0) el.append(summaryNotesLine("Tags closed", "edited", summary.tagsClosed));
		if (!hasNoteChanges(summary)) {
			const none = document.createElement("span");
			none.className = "dmna-tag-popover-summary-none";
			none.textContent = "No note changes";
			el.append(none);
		}
		refreshSubmit();
		if (embed && embed.on !== embed.base) {
			const line = document.createElement("div");
			line.className = "dmna-tag-popover-summary-flag";
			const label = document.createElement("span");
			label.className = "dmna-tag-popover-summary-embed";
			label.textContent = "Embed notes";
			const change = document.createElement("span");
			change.className = "dmna-tag-popover-summary-count";
			change.textContent = embed.on ? "Off → On" : "On → Off";
			line.append(label, ": ", change);
			el.append(line);
		}
	}
	function nothingToSubmit() {
		return lastSummary !== null && !hasNoteChanges(lastSummary) && !(embed && embed.on !== embed.base);
	}
	function refreshSubmit() {
		if (!submitButton) return;
		const off = nothingToSubmit();
		submitButton.classList.toggle("is-disabled", off);
		if (off) submitButton.setAttribute("aria-disabled", "true");
		else submitButton.removeAttribute("aria-disabled");
	}
	function closeTagPopover() {
		document.body.classList.remove("dmna-tag-popover-open");
		if (tagPopoverElement) tagPopoverElement.classList.remove("show");
		document.removeEventListener("keydown", tagPopoverKeyHandler, true);
		tagPopoverInitialTags = null;
		tagPopoverState = null;
		embed = null;
		lastSummary = null;
	}
	function submitTagPopover(canceled) {
		const resolver = pendingTagPopoverResolver;
		if (!resolver) return;
		if (canceled) {
			pendingTagPopoverResolver = null;
			closeTagPopover();
			resolver(null);
			return;
		}
		if (nothingToSubmit()) {
			showToast(MSG_NOTHING_TO_SUBMIT, "info");
			return;
		}
		const flag = embed && embed.on !== embed.base ? embed.on : void 0;
		const initial = tagPopoverInitialTags || new Set();
		const state = tagPopoverState || {};
		const tagsToAdd = [];
		const tagsToRemove = [];
		TAG_OPTIONS.forEach((tag) => {
			const wasOn = initial.has(tag);
			const isOn = !!state[tag];
			if (isOn && !wasOn) tagsToAdd.push(tag);
			else if (!isOn && wasOn) tagsToRemove.push(tag);
		});
		pendingTagPopoverResolver = null;
		closeTagPopover();
		resolver({
			tagsToAdd,
			tagsToRemove,
			baseTagString: tagPopoverBaseTagString,
			...flag !== void 0 && { hasEmbeddedNotes: flag }
		});
	}
	function tagPopoverKeyHandler(e) {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			submitTagPopover(true);
		} else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
			e.preventDefault();
			e.stopPropagation();
			submitTagPopover(false);
		}
	}
	var NO_KEYS = {
		shift: false,
		alt: false
	};
	var dragState = null;
	var suppressNextBoxClick = false;
	var suppressionTimer = null;
	function releaseBoxClickSuppression() {
		suppressNextBoxClick = false;
		if (suppressionTimer !== null) {
			clearTimeout(suppressionTimer);
			suppressionTimer = null;
		}
		document.removeEventListener("pointerdown", releaseBoxClickSuppression, true);
	}
	function armBoxClickSuppression(untilNextPress = false) {
		releaseBoxClickSuppression();
		suppressNextBoxClick = true;
		document.addEventListener("pointerdown", releaseBoxClickSuppression, true);
		if (!untilNextPress) suppressionTimer = setTimeout(releaseBoxClickSuppression, 500);
	}
	function selectOnPress(noteId) {
		const picking = isPickingNote();
		setActiveNote(noteId);
		if (getActiveNoteId() === noteId) return true;
		if (picking && !isPickingNote()) armBoxClickSuppression(true);
		return false;
	}
	function attachHandleListeners(handle, position, noteId) {
		handle.addEventListener("pointerdown", (e) => {
			if (getMode() !== "active") return;
			const note = notes.get(noteId);
			if (note && note.isDeleted) return;
			e.preventDefault();
			e.stopPropagation();
			if (getActiveNoteId() !== noteId) {
				setActiveNote(noteId);
				if (getActiveNoteId() !== noteId) return;
			}
			startInteraction(noteId, handleKind(position), e, handle);
		});
	}
	function handleKind(position) {
		if ((position === "ne" || position === "sw") && !window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return "drag";
		return `resize-${position}`;
	}
	function attachBodyDragListener(bodyEl, noteId) {
		bodyEl.addEventListener("pointerdown", (e) => {
			if (getMode() !== "active") return;
			if (e.pointerType !== "mouse" && getActiveNoteId() !== noteId) return;
			const note = notes.get(noteId);
			if (note && note.isDeleted) {
				if (getActiveNoteId() !== noteId) selectOnPress(noteId);
				return;
			}
			if (getActiveNoteId() !== noteId && !selectOnPress(noteId)) return;
			e.preventDefault();
			startInteraction(noteId, "drag", e, bodyEl);
		});
	}
	function consumeBoxClickSuppression() {
		if (suppressNextBoxClick) {
			releaseBoxClickSuppression();
			return true;
		}
		return false;
	}
	function startInteraction(noteId, kind, e, captureTarget) {
		const note = notes.get(noteId);
		if (!note) return;
		const img = getImageElement();
		const imageRect = img ? getImageDisplayRect(img) : null;
		if (!imageRect) return;
		const rotation = boundsRotation(note.current.text);
		const keysOn = e.pointerType !== "touch";
		dragState = {
			kind,
			noteId,
			pointerId: e.pointerId,
			startScreenX: e.clientX,
			startScreenY: e.clientY,
			startState: { ...note.current },
			captureTarget,
			moved: false,
			imageRect,
			rotated: rotation && {
				rotation,
				pxPerDisplayPx: boundsPxPerDisplayPx(getOriginalWidth(), imageRect.width)
			},
			keysOn,
			keys: keysOn ? {
				shift: e.shiftKey,
				alt: e.altKey
			} : NO_KEYS,
			lastX: e.clientX,
			lastY: e.clientY
		};
		try {
			captureTarget.setPointerCapture(e.pointerId);
		} catch (_err) {}
		captureTarget.addEventListener("pointermove", onInteractionMove);
		captureTarget.addEventListener("pointerup", onInteractionEnd);
		captureTarget.addEventListener("pointercancel", onInteractionEnd);
		window.addEventListener("keydown", onInteractionKey, true);
		window.addEventListener("keyup", onInteractionKey, true);
	}
	function onInteractionMove(e) {
		if (!dragState || e.pointerId !== dragState.pointerId) return;
		dragState.lastX = e.clientX;
		dragState.lastY = e.clientY;
		if (dragState.keysOn) dragState.keys = {
			shift: e.shiftKey,
			alt: e.altKey
		};
		applyInteraction(dragState);
	}
	function onInteractionKey(e) {
		if (!dragState || !dragState.keysOn) return;
		if (e.key !== "Shift" && e.key !== "Alt") return;
		if (e.key === "Alt") e.preventDefault();
		const keys = {
			shift: e.shiftKey,
			alt: e.altKey
		};
		if (keys.shift === dragState.keys.shift && keys.alt === dragState.keys.alt) return;
		dragState.keys = keys;
		if (dragState.moved) applyInteraction(dragState);
	}
	function applyInteraction(state) {
		const note = notes.get(state.noteId);
		if (!note) return;
		const dx = state.lastX - state.startScreenX;
		const dy = state.lastY - state.startScreenY;
		if (!state.moved && Math.hypot(dx, dy) > 5) {
			state.moved = true;
			setPopoverInteracting(true);
			if (note.domElement) note.domElement.classList.add("is-interacting");
		}
		const rect = state.imageRect;
		const originalWidth = getOriginalWidth();
		const originalHeight = getOriginalHeight();
		if (!originalWidth) return;
		const scale = rect.width / originalWidth;
		const dxImg = dx / scale;
		const dyImg = dy / scale;
		const vv = window.visualViewport;
		const vvScale = vv ? vv.scale : 1;
		const minImg = Math.max(8, 48 / vvScale / scale);
		const start = state.startState;
		let next;
		if (state.kind === "drag") {
			const across = !state.keys.shift || Math.abs(dx) >= Math.abs(dy);
			const down = !state.keys.shift || Math.abs(dy) > Math.abs(dx);
			next = {
				x: start.x + (across ? dxImg : 0),
				y: start.y + (down ? dyImg : 0),
				w: start.w,
				h: start.h
			};
		} else next = resizedRect(state.kind, start, dxImg, dyImg, state.keys, {
			minImg,
			imageW: originalWidth,
			imageH: originalHeight
		});
		next.x = Math.max(0, Math.min(originalWidth - next.w, next.x));
		next.y = Math.max(0, Math.min(originalHeight - next.h, next.y));
		const rotated = state.rotated;
		if (rotated) next = keepRotatedInBounds(state.kind, start, next, (w, h) => rotatedPositionRange(w, h, rotated.rotation, originalWidth, originalHeight, rotated.pxPerDisplayPx), state.keys);
		note.current = {
			...next,
			text: note.current.text
		};
		renderNoteBox(state.noteId, rect);
		updatePopoverPosition(rect);
	}
	function reachOf(kind) {
		const at = kind.slice(7);
		return {
			x: at.includes("w") ? -1 : at.includes("e") ? 1 : 0,
			y: at.includes("n") ? -1 : at.includes("s") ? 1 : 0
		};
	}
	function pivotOf(reach, keys) {
		if (keys.alt || reach === 0) return .5;
		return reach === 1 ? 0 : 1;
	}
	function sizeCap(pos, size, imageSize, pivot) {
		if (pivot === 0) return imageSize - pos;
		if (pivot === 1) return pos + size;
		const center = pos + size / 2;
		return 2 * Math.min(center, imageSize - center);
	}
	function resizedRect(kind, start, dxImg, dyImg, keys, limits) {
		const reach = reachOf(kind);
		const px = pivotOf(reach.x, keys);
		const py = pivotOf(reach.y, keys);
		const speed = keys.alt ? 2 : 1;
		const capW = Math.max(start.w, sizeCap(start.x, start.w, limits.imageW, px));
		const capH = Math.max(start.h, sizeCap(start.y, start.h, limits.imageH, py));
		let w = start.w + reach.x * speed * dxImg;
		let h = start.h + reach.y * speed * dyImg;
		if (keys.shift && start.w > 0 && start.h > 0) {
			const kw = w / start.w;
			const kh = h / start.h;
			const lead = reach.y === 0 || reach.x !== 0 && Math.abs(kw - 1) >= Math.abs(kh - 1) ? kw : kh;
			const k = Math.min(Math.max(lead, limits.minImg / start.w, limits.minImg / start.h), capW / start.w, capH / start.h);
			w = start.w * k;
			h = start.h * k;
		} else {
			if (reach.x !== 0) w = Math.min(Math.max(limits.minImg, w), capW);
			if (reach.y !== 0) h = Math.min(Math.max(limits.minImg, h), capH);
		}
		return {
			x: start.x + (start.w - w) * px,
			y: start.y + (start.h - h) * py,
			w,
			h
		};
	}
	function keepRotatedInBounds(kind, start, next, rangeFor, keys = NO_KEYS) {
		const fits = (g) => {
			const range = rangeFor(g.w, g.h);
			return range !== null && inPositionRange(g.x, g.y, range);
		};
		const clamped = (g) => {
			const range = rangeFor(g.w, g.h);
			return range ? {
				...g,
				...clampToPositionRange(g.x, g.y, range)
			} : g;
		};
		if (kind === "drag" || fits(next) || !fits(start)) return clamped(next);
		const reach = reachOf(kind);
		const px = pivotOf(reach.x, keys);
		const py = pivotOf(reach.y, keys);
		const at = (w, h) => ({
			x: start.x + (start.w - w) * px,
			y: start.y + (start.h - h) * py,
			w,
			h
		});
		const lerp = (a, b, f) => a + (b - a) * f;
		if (keys.shift) {
			const f = furthest((f) => fits(at(lerp(start.w, next.w, f), lerp(start.h, next.h, f))));
			return at(lerp(start.w, next.w, f), lerp(start.h, next.h, f));
		}
		const w = lerp(start.w, next.w, furthest((f) => fits(at(lerp(start.w, next.w, f), start.h))));
		return at(w, lerp(start.h, next.h, furthest((f) => fits(at(w, lerp(start.h, next.h, f))))));
	}
	function furthest(ok) {
		if (ok(1)) return 1;
		let lo = 0;
		let hi = 1;
		for (let i = 0; i < 24; i++) {
			const mid = (lo + hi) / 2;
			if (ok(mid)) lo = mid;
			else hi = mid;
		}
		return lo;
	}
	function onInteractionEnd(e) {
		if (!dragState || e.pointerId !== dragState.pointerId) return;
		const target = dragState.captureTarget;
		try {
			target.releasePointerCapture(e.pointerId);
		} catch (_err) {}
		target.removeEventListener("pointermove", onInteractionMove);
		target.removeEventListener("pointerup", onInteractionEnd);
		target.removeEventListener("pointercancel", onInteractionEnd);
		window.removeEventListener("keydown", onInteractionKey, true);
		window.removeEventListener("keyup", onInteractionKey, true);
		if (dragState.moved) {
			const moved = notes.get(dragState.noteId);
			if (e.type === "pointercancel") {
				if (moved) {
					const { x, y, w, h } = dragState.startState;
					moved.current = {
						...moved.current,
						x,
						y,
						w,
						h
					};
					renderNoteBox(dragState.noteId, dragState.imageRect);
					updatePopoverPosition(dragState.imageRect);
				}
			} else pushAction(dragState.noteId, "transform", { ...dragState.startState });
			setPopoverInteracting(false);
			if (moved && moved.domElement) {
				moved.domElement.classList.remove("is-interacting");
				renderNoteBox(dragState.noteId, dragState.imageRect);
			}
			refreshEmbedRowsAfterGesture();
			armBoxClickSuppression();
		}
		dragState = null;
	}
	var imageHandlersBound = false;
	var dragCreate = null;
	var suppressNextImageClick = false;
	function bindImageHandlers() {
		if (imageHandlersBound) return;
		const img = getImageElement();
		if (!img) {
			setTimeout(bindImageHandlers, 1e3);
			return;
		}
		img.addEventListener("click", handleImageClick);
		img.addEventListener("load", updateAllNoteBoxPositions);
		img.addEventListener("pointerdown", onImageDragPointerDown);
		const blockNativeIfActive = (e) => {
			if (getMode() !== "active") return;
			e.stopPropagation();
		};
		img.addEventListener("mousedown", blockNativeIfActive, true);
		img.addEventListener("touchstart", blockNativeIfActive, {
			capture: true,
			passive: true
		});
		imageHandlersBound = true;
	}
	function handleImageClick(e) {
		if (getMode() !== "active") return;
		if (suppressNextImageClick) {
			suppressNextImageClick = false;
			return;
		}
		if (isSelectionLocked()) return;
		if (areNotesLoading()) {
			showToast(MSG_NOTES_LOADING, "info");
			return;
		}
		if (getActiveNoteId() !== null) {
			if (isPickingNote()) {
				pickBoxNearTap(e.clientX, e.clientY);
				return;
			}
			keepActivePopover();
			return;
		}
		if (selectBoxNearTap(e.clientX, e.clientY)) return;
		spawnDefaultBoxAtClient(e.clientX, e.clientY);
	}
	function boxesNearTap(clientX, clientY, except = null) {
		const img = getImageElement();
		const rect = img ? getImageDisplayRect(img) : null;
		const originalWidth = getOriginalWidth();
		if (!rect || !originalWidth) return null;
		const x = clientX + window.pageXOffset;
		const y = clientY + window.pageYOffset;
		const inv = getInvScale();
		const inRange = [...notes].filter(([id]) => id !== except).map(([id, note]) => ({
			id,
			distance: distanceToRect(x, y, visibleBoxRect(imageToScreenRect(note.current, rect, originalWidth)))
		})).filter((c) => c.distance <= 24 * inv).sort((a, b) => a.distance - b.distance);
		return {
			inRange,
			rect,
			originalWidth,
			ambiguous: inRange.length > 1 && inRange[1].distance - inRange[0].distance <= 8 * inv
		};
	}
	function pickBoxNearTap(clientX, clientY) {
		const near = boxesNearTap(clientX, clientY, getActiveNoteId());
		if (near && near.inRange.length > 0 && !near.ambiguous) setActiveNote(near.inRange[0].id);
	}
	function selectBoxNearTap(clientX, clientY) {
		const near = boxesNearTap(clientX, clientY);
		if (!near || near.inRange.length === 0) return false;
		const { inRange, rect, originalWidth, ambiguous } = near;
		const newBoxRect = screenToImageRect(defaultBoxRectAt(clientX, clientY, rect), rect, originalWidth);
		if (!newBoxRect) return false;
		if (ambiguous) showNoteChooser(inRange.slice(0, 6).map((c) => c.id), newBoxRect, clientY);
		else {
			setActiveNote(inRange[0].id);
			showCreateHint(newBoxRect);
		}
		return true;
	}
	function visibleBoxRect(r) {
		return {
			...r,
			width: r.width + 2,
			height: r.height + 2
		};
	}
	function defaultBoxRectAt(clientX, clientY, rect) {
		const unzoomed = clamp$2(Math.min(rect.width, rect.height) * INITIAL_SIZE_RATIO, 48, 150);
		const originalWidth = getOriginalWidth();
		const floor = originalWidth ? 8 * (rect.width / originalWidth) : 0;
		const size = Math.max(unzoomed * getInvScale(), floor);
		return {
			left: clamp$2(clientX + window.pageXOffset - size / 2, rect.left, rect.left + rect.width - size),
			top: clamp$2(clientY + window.pageYOffset - size / 2, rect.top, rect.top + rect.height - size),
			width: size,
			height: size
		};
	}
	async function spawnDefaultBoxAtClient(clientX, clientY) {
		if (!getOriginalWidth() || !getOriginalHeight()) {
			const promise = getPostMetaPromise();
			if (promise) {
				try {
					await promise;
				} catch (err) {
					showToast(MSG_IMAGE_INFO_FAILED, "error", err);
					return null;
				}
				if (getMode() !== "active" || getActiveNoteId() !== null) return null;
			}
			if (!getOriginalWidth() || !getOriginalHeight()) {
				showToast("⚠️ Image info unavailable — refresh the page", "error");
				return null;
			}
		}
		const img = getImageElement();
		const rect = img ? getImageDisplayRect(img) : null;
		if (!rect) {
			showToast("⚠️ Image not on screen", "warning");
			return null;
		}
		const imgState = screenToImageRect(defaultBoxRectAt(clientX, clientY, rect), rect, getOriginalWidth());
		if (!imgState) {
			showToast("⚠️ Image not on screen", "warning");
			return null;
		}
		const id = createNewNote(imgState);
		if (id) requestAnimationFrame(() => focusActiveNoteInput(id));
		return id;
	}
	function computeDragRect(curX, curY) {
		if (!dragCreate) return null;
		const r = dragCreate.imageRect;
		const x1 = clamp$2(dragCreate.startX, r.left, r.left + r.width);
		const y1 = clamp$2(dragCreate.startY, r.top, r.top + r.height);
		const x2 = clamp$2(curX, r.left, r.left + r.width);
		const y2 = clamp$2(curY, r.top, r.top + r.height);
		return {
			left: Math.min(x1, x2),
			top: Math.min(y1, y2),
			width: Math.abs(x2 - x1),
			height: Math.abs(y2 - y1)
		};
	}
	function onImageDragPointerDown(e) {
		suppressNextImageClick = false;
		if (e.pointerType !== "mouse" || e.button !== 0) return;
		if (getMode() !== "active" || getActiveNoteId() !== null) return;
		if (isSelectionLocked() || areNotesLoading()) return;
		if (isNoteChooserShown()) return;
		if (!getOriginalWidth() || !getOriginalHeight()) return;
		const img = getImageElement();
		if (!img) return;
		const rect = getImageDisplayRect(img);
		if (!rect) return;
		e.preventDefault();
		dragCreate = {
			startX: e.clientX + window.pageXOffset,
			startY: e.clientY + window.pageYOffset,
			imageRect: rect,
			ghostEl: null,
			moved: false
		};
		document.addEventListener("pointermove", onImageDragPointerMove);
		document.addEventListener("pointerup", onImageDragPointerUp);
		document.addEventListener("pointercancel", onImageDragPointerCancel);
	}
	function onImageDragPointerMove(e) {
		if (!dragCreate) return;
		const x = e.clientX + window.pageXOffset;
		const y = e.clientY + window.pageYOffset;
		if (!dragCreate.moved) {
			if (Math.hypot(x - dragCreate.startX, y - dragCreate.startY) < 5) return;
			dragCreate.moved = true;
			const ghost = document.createElement("div");
			ghost.id = "dmna-drag-ghost";
			document.body.appendChild(ghost);
			dragCreate.ghostEl = ghost;
		}
		const rect = computeDragRect(x, y);
		if (rect && dragCreate.ghostEl) {
			dragCreate.ghostEl.style.left = `${rect.left}px`;
			dragCreate.ghostEl.style.top = `${rect.top}px`;
			dragCreate.ghostEl.style.width = `${rect.width}px`;
			dragCreate.ghostEl.style.height = `${rect.height}px`;
		}
	}
	function onImageDragPointerUp(e) {
		if (!dragCreate) return;
		const moved = dragCreate.moved;
		let finalRect = null;
		if (moved) finalRect = computeDragRect(e.clientX + window.pageXOffset, e.clientY + window.pageYOffset);
		const imageRect = dragCreate.imageRect;
		cleanupDragCreate();
		suppressNextImageClick = true;
		if (moved && finalRect && finalRect.width >= 24 && finalRect.height >= 24 && finalRect) {
			const imgState = screenToImageRect(finalRect, imageRect, getOriginalWidth());
			if (!imgState) return;
			const id = createNewNote(imgState);
			if (id) requestAnimationFrame(() => focusActiveNoteInput(id));
			return;
		}
		spawnDefaultBoxAtClient(e.clientX, e.clientY);
	}
	function onImageDragPointerCancel() {
		cleanupDragCreate();
	}
	function cleanupDragCreate() {
		if (dragCreate && dragCreate.ghostEl) dragCreate.ghostEl.remove();
		dragCreate = null;
		document.removeEventListener("pointermove", onImageDragPointerMove);
		document.removeEventListener("pointerup", onImageDragPointerUp);
		document.removeEventListener("pointercancel", onImageDragPointerCancel);
	}
	var bound$3 = false;
	var isOwnElement = (el) => el.id.startsWith("dmna-") || Array.from(el.classList).some((c) => c.startsWith("dmna-"));
	function bindLayoutWatch(onLayoutChange) {
		if (bound$3 || typeof ResizeObserver === "undefined") return;
		const img = getImageElement();
		if (!img) {
			setTimeout(() => bindLayoutWatch(onLayoutChange), 1e3);
			return;
		}
		bound$3 = true;
		const observer = new ResizeObserver(() => onLayoutChange());
		for (let parent = img.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) for (const child of Array.from(parent.children)) if (!isOwnElement(child)) observer.observe(child);
	}
	var bound$2 = false;
	var promptedDiscardOnLeave = false;
	var discardedOnLeave = false;
	function saveDraftIfNeeded() {
		if (getIsSending() || getIsDraftSaveBlocked()) return;
		if (!hasContentToSave()) return;
		saveDraft(serializeForDraft());
	}
	function disarmPrompt() {
		promptedDiscardOnLeave = false;
	}
	function onBeforeUnload(e) {
		promptedDiscardOnLeave = false;
		if (getMode() === "active" && hasPendingChanges()) {
			promptedDiscardOnLeave = true;
			document.addEventListener("pointerdown", disarmPrompt, {
				capture: true,
				once: true
			});
			document.addEventListener("keydown", disarmPrompt, {
				capture: true,
				once: true
			});
			e.preventDefault();
			e.returnValue = "";
			return;
		}
		saveDraftIfNeeded();
	}
	function onPageHide() {
		if (promptedDiscardOnLeave) {
			promptedDiscardOnLeave = false;
			discardedOnLeave = true;
			clearDraft();
			return;
		}
		saveDraftIfNeeded();
	}
	function onVisibilityChange() {
		if (document.visibilityState !== "hidden" || discardedOnLeave) return;
		saveDraftIfNeeded();
	}
	function onPageShow(e) {
		if (e.persisted) {
			promptedDiscardOnLeave = false;
			discardedOnLeave = false;
		}
	}
	function bindLifecycleSave() {
		if (bound$2) return;
		window.addEventListener("beforeunload", onBeforeUnload);
		window.addEventListener("pagehide", onPageHide);
		window.addEventListener("pageshow", onPageShow);
		document.addEventListener("visibilitychange", onVisibilityChange);
		bound$2 = true;
	}
	var scheduled = false;
	function refreshPendingIndicator() {
		let count = 0;
		if (getMode() === "active") {
			const c = classifyChanges();
			count = c.posts.length + c.puts.length + c.deletes.length;
			if (pendingEmbedFlag() !== null) count++;
		}
		document.body.classList.toggle("dmna-has-pending", count > 0);
		setFloatingButtonPendingCount(count);
	}
	function schedulePendingRefresh() {
		if (scheduled) return;
		scheduled = true;
		queueMicrotask(() => {
			scheduled = false;
			refreshPendingIndicator();
		});
	}
	var hotkeysBound = false;
	var typedNote = null;
	function noteTyping(e) {
		if (e instanceof InputEvent && isPopoverInput(e.target)) typedNote = getActiveNoteId();
	}
	function notePress(e) {
		if (!isPopoverInput(e.target)) typedNote = null;
	}
	function bindGlobalHotkeys() {
		if (hotkeysBound) return;
		document.addEventListener("keydown", handleGlobalHotkeys);
		document.addEventListener("input", noteTyping, true);
		document.addEventListener("pointerdown", notePress, true);
		hotkeysBound = true;
	}
	function handleGlobalHotkeys(e) {
		if (getIsSending()) return;
		if (document.body.classList.contains("dmna-tag-popover-open") || document.body.classList.contains("dmna-error-modal-open")) return;
		const styleTag = styleKeyTag(e);
		if (e.key === "Escape") handleEscape(e);
		else if (isUndoKey(e)) handleUndo(e);
		else if (styleTag !== null) handleStyleKey(e, styleTag);
		else if (isPlainShift(e) && e.code === "KeyN") handleToggleKey(e);
		else if (isPlainShift(e) && e.key === "Enter") handleConfirmKey(e);
	}
	function isComposing(e) {
		return e.isComposing || e.keyCode === 229;
	}
	function isPlainShift(e) {
		return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
	}
	function isOtherTextField(el) {
		return isTextInputElement(el) && !isPopoverInput(el);
	}
	function handleEscape(e) {
		if (isNoteChooserShown()) {
			e.preventDefault();
			hideNoteChooser();
			return;
		}
		if (isImageEyedropWaiting() && !e.isComposing) {
			e.preventDefault();
			endImageEyedrop();
			return;
		}
		if (getActiveNoteId() === null) return;
		if (isOtherTextField(document.activeElement) || isComposing(e)) return;
		e.preventDefault();
		e.stopPropagation();
		dismissActivePopover();
	}
	function handleUndo(e) {
		const activeId = getActiveNoteId();
		if (getMode() !== "active" || activeId === null || isComposing(e)) return;
		const ae = document.activeElement;
		if (isOtherTextField(ae) || isPopoverInput(ae) && typedNote === activeId) return;
		e.preventDefault();
		popoverUndo(activeId);
	}
	function handleStyleKey(e, tag) {
		if (getMode() !== "active" || getActiveNoteId() === null || !isPopoverInput(document.activeElement) || isComposing(e)) return;
		e.preventDefault();
		if (e.repeat) return;
		typedNote = null;
		pressStyleShortcut(tag);
	}
	function handleToggleKey(e) {
		if (getActiveNoteId() !== null || isTextInputElement(document.activeElement)) return;
		e.preventDefault();
		if (getIsNativeActive()) showToast(MSG_NATIVE_UI_ACTIVE, "info");
		else toggleEditMode();
	}
	function handleConfirmKey(e) {
		if (getMode() !== "active" || getActiveNoteId() !== null || isTextInputElement(document.activeElement)) return;
		e.preventDefault();
		runConfirmFlow();
	}
	function isUndoKey(e) {
		if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return false;
		if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase() === "z";
		return e.code === "KeyZ";
	}
	var STYLE_LETTERS = {
		b: "b",
		i: "i",
		u: "u"
	};
	function styleKeyTag(e) {
		if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
		const typed = e.key.length === 1 ? e.key.toLowerCase() : "";
		const latin = /^[\x21-\x7e]$/.test(typed);
		const byPlace = (code) => !latin && !e.shiftKey && e.code === code;
		if (typed === "," || byPlace("Comma")) return "sub";
		if (typed === "." || byPlace("Period")) return "sup";
		let letter = "";
		if (/^[a-z]$/.test(typed)) letter = typed;
		else if (!latin && /^Key[A-Z]$/.test(e.code)) letter = e.code.slice(3).toLowerCase();
		if (e.shiftKey) return letter === "x" ? "s" : null;
		return STYLE_LETTERS[letter] ?? null;
	}
	var bound$1 = false;
	var BLOCK_TOAST_COOLDOWN_MS = 2500;
	var BLOCK_TOAST_MESSAGE = "Edit mode is on — turn it off first";
	var lastBlockToastAt = 0;
	function maybeShowBlockToast() {
		const now = Date.now();
		if (now - lastBlockToastAt > BLOCK_TOAST_COOLDOWN_MS) {
			lastBlockToastAt = now;
			showToast(BLOCK_TOAST_MESSAGE, "info");
		}
	}
	function bindNativeBlockers() {
		if (bound$1) return;
		document.addEventListener("keydown", handleKeydown, true);
		document.addEventListener("click", handleClick, true);
		bound$1 = true;
	}
	var NON_TEXT_INPUT_TYPES = [
		"button",
		"checkbox",
		"color",
		"file",
		"image",
		"reset",
		"submit"
	];
	function isEditable(el) {
		return el.isContentEditable === true || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.includes(el.type);
	}
	function isDanbooruN(e) {
		if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || typeof e.key !== "string" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return false;
		const target = e.target;
		if (target instanceof Element && (isEditable(target) || target.closest("dialog") !== null)) return false;
		const isLetter = e.key.length === 1 && /^\p{Letter}$/u.test(e.key);
		const position = /^Key([A-Z])$/.exec(e.code)?.[1];
		return (isLetter && e.key.charCodeAt(0) > 126 && position || e.key).toLowerCase() === "n";
	}
	function handleKeydown(e) {
		if (getMode() !== "active") return;
		if (isDanbooruN(e)) {
			e.preventDefault();
			e.stopPropagation();
			maybeShowBlockToast();
		}
	}
	function handleClick(e) {
		if (getMode() !== "active") return;
		const target = e.target;
		if (target && typeof target.closest === "function") {
			if (target.closest("#translate")) {
				e.preventDefault();
				e.stopPropagation();
				maybeShowBlockToast();
			}
		}
	}
	var FADE_CLASS = "dmna-page-scrolling";
	var PANELS = "#dmna-popover, #dmna-style-popover";
	var SHOWN_PANEL = "#dmna-popover.show";
	var SETTLE_MS = 160;
	var HELD_SETTLE_MS = 600;
	var GESTURE_GRACE_MS = 300;
	var bound = false;
	var touchOutside = false;
	var mouseOutside = false;
	var lastOutsideAt = -Infinity;
	var fading = false;
	var timer = null;
	var isOutside = (target) => !(target instanceof Element && target.closest(PANELS));
	function setFading(on) {
		if (fading !== on) {
			fading = on;
			document.body.classList.toggle(FADE_CLASS, on);
		}
	}
	function settleAfter(ms) {
		if (timer !== null) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			setFading(false);
		}, ms);
	}
	function onScroll() {
		if (!fading) {
			if (!(touchOutside || mouseOutside || performance.now() - lastOutsideAt < GESTURE_GRACE_MS) || !document.querySelector(SHOWN_PANEL)) return;
			setFading(true);
		}
		settleAfter(touchOutside ? HELD_SETTLE_MS : SETTLE_MS);
	}
	function onTouchStart(e) {
		if (e.touches.length === 1) touchOutside = isOutside(e.target);
	}
	function onTouchEnd(e) {
		if (e.touches.length > 0) return;
		if (touchOutside) {
			touchOutside = false;
			lastOutsideAt = performance.now();
		}
		if (fading) settleAfter(SETTLE_MS);
	}
	function onWheel(e) {
		if (isOutside(e.target)) lastOutsideAt = performance.now();
	}
	function onPointerDown(e) {
		if (e.pointerType === "mouse") mouseOutside = isOutside(e.target);
	}
	function onPointerUp(e) {
		if (e.pointerType === "mouse" && mouseOutside) {
			mouseOutside = false;
			lastOutsideAt = performance.now();
		}
	}
	function bindScrollFade() {
		if (bound) return;
		bound = true;
		const opts = {
			capture: true,
			passive: true
		};
		window.addEventListener("touchstart", onTouchStart, opts);
		window.addEventListener("touchend", onTouchEnd, opts);
		window.addEventListener("touchcancel", onTouchEnd, opts);
		window.addEventListener("wheel", onWheel, opts);
		window.addEventListener("pointerdown", onPointerDown, opts);
		window.addEventListener("pointerup", onPointerUp, opts);
		window.addEventListener("pointercancel", onPointerUp, opts);
		window.addEventListener("scroll", onScroll, { passive: true });
		window.visualViewport?.addEventListener("scroll", onScroll, { passive: true });
	}
	var notesStoreHooks = {
		onActiveChanged: (prev, next) => {
			hideCreateHint();
			hideNoteChooser();
			if (prev !== null) {
				updateNoteVisuals(prev);
				flushPreviewRequest(prev);
			}
			if (next !== null) {
				updateNoteVisuals(next);
				showPopover(next);
			} else hidePopover();
		},
		onNoteRenderRequested: (id) => {
			renderNoteBox(id);
			refreshActivePopover();
		},
		onNoteVisualsChanged: (id) => updateNoteVisuals(id),
		onNoteRemoved: (id) => {
			removeNoteBoxDOM(id);
			removePreview(id);
			schedulePendingRefresh();
		},
		onModeChanged: (mode) => {
			hideNoteChooser();
			setFloatingButtonIconForMode();
			applyEmbedView();
			schedulePendingRefresh();
			if (mode === "idle") clearDraft();
		},
		onViewChanged: () => {
			hideNoteChooser();
			setFloatingButtonIconForMode();
			applyEmbedView();
		},
		onToast: (msg, level, err) => showToast(msg, level, err),
		onReopenMenuRequested: () => openMenu(),
		hasPendingChanges: () => hasPendingChanges(),
		onTextUndo: (id, snapshot) => applyTextUndoSnapshot(id, snapshot),
		onNotesAdded: () => {
			rebuildEmbedPreview();
			updateAllNoteBoxPositions();
			refreshActivePopover();
		}
	};
	var confirmFlowHooks = {
		onSendStart: () => {
			closeMenu();
			hideNoteChooser();
			setFloatingButtonIcon("⏳");
		},
		onSendEnd: () => {
			setFloatingButtonIconForMode();
			schedulePendingRefresh();
		},
		onNoteRenderRequested: (id) => renderNoteBox(id),
		onNoteVisualsChanged: (id) => updateNoteVisuals(id),
		onToast: (msg, level, err) => showToast(msg, level, err),
		showTagPopover: (summary, withTags) => showTagPopover(summary, withTags).finally(schedulePendingRefresh)
	};
	var noteBoxHooks = {
		attachBodyDrag: (el, noteId) => attachBodyDragListener(el, noteId),
		attachHandle: (el, position, noteId) => attachHandleListeners(el, position, noteId),
		consumeBoxClickSuppression: () => consumeBoxClickSuppression(),
		onVisualsUpdated: (id) => {
			schedulePendingRefresh();
			syncPreviewBox(id);
		}
	};
	var sanitizedHtmlHooks = {
		onResult: (id, outcome) => applySanitizedResult(id, outcome),
		onPaused: () => showToast("⚠️ Too many previews — paused for a minute", "warning")
	};
	var EMBED_VIEW_CLASS = "dmna-view-embed";
	function applyEmbedView() {
		const embed = getMode() === "active" && getView() === "embed";
		document.body.classList.toggle(EMBED_VIEW_CLASS, embed);
		if (embed) showEmbedPreview();
		else hideEmbedPreview();
	}
	var arcMenuHooks = { onConfirm: () => void runConfirmFlow() };
	function runViewportUpdate() {
		if (syncNoteBoxesToImage()) updateEmbedFontScale();
		updateFloatingButtonPosition();
		updateArcMenuPosition();
		updateToastPosition();
		updatePopoverPosition();
		updateStylePopoverPosition();
		updateActiveHandleScales();
		updateTagPopoverPosition();
		updateCreateHintPosition();
		updateNoteChooserPosition();
	}
	function scheduleViewportUpdate() {
		scheduleVisualViewportUpdate(runViewportUpdate);
	}
	function checkAndPromptRestore() {
		const draft = loadDraft();
		if (!draft) return;
		if (draft.mode !== "active" || draft.notes.length === 0) return;
		const n = draft.notes.length;
		showToastWithActions(`Saved draft found (${n} note${n === 1 ? "" : "s"}).\nRestore your work?`, [{
			label: "Restore",
			primary: true,
			onClick: () => {
				applyDraftSnapshot(draft);
			}
		}, {
			label: "Discard",
			onClick: () => clearDraft()
		}]);
	}
	var initialized = false;
	function init() {
		if (initialized) return;
		initialized = true;
		const styleElement = document.createElement("style");
		styleElement.textContent = STYLES;
		document.head.appendChild(styleElement);
		createFloatingButton();
		createArcMenu();
		createPopover();
		createStylePopover();
		createLinkPopover();
		createColorPicker();
		createStrokePicker();
		createRubyPopover();
		initNotesStore(notesStoreHooks);
		initConfirmFlow(confirmFlowHooks);
		initNoteBox(noteBoxHooks);
		initArcMenu(arcMenuHooks);
		setSanitizedHtmlHooks(sanitizedHtmlHooks);
		bindImageHandlers();
		bindGlobalHotkeys();
		bindNativeBlockers();
		bindScrollFade();
		initNativeConflictWatch();
		onNativeStateChanged(setNativeActiveHide);
		setNativeActiveHide(getIsNativeActive());
		runViewportUpdate();
		if (window.visualViewport) {
			window.visualViewport.addEventListener("resize", scheduleViewportUpdate);
			window.visualViewport.addEventListener("scroll", scheduleViewportUpdate);
			window.addEventListener("scroll", scheduleViewportUpdate);
		}
		bindLayoutWatch(runViewportUpdate);
		window.addEventListener("resize", updateAllNoteBoxPositions);
		window.addEventListener("resize", updateEmbedFontScale);
		window.addEventListener("orientationchange", updateAllNoteBoxPositions);
		window.addEventListener("resize", updateCreateHintPosition);
		window.addEventListener("orientationchange", updateCreateHintPosition);
		bindLifecycleSave();
		checkAndPromptRestore();
		if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => sweepExpiredDrafts());
		else setTimeout(() => sweepExpiredDrafts(), 2e3);
	}
	console.log(`[MobileNoteAssist v${APP_VERSION}] loaded`);
	init();
})();
