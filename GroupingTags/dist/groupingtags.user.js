// ==UserScript==
// @name         Danbooru Grouping Tags
// @namespace    http://tampermonkey.net/
// @version      1.2.1.3
// @author       AkaringoP
// @description  Grouping Tags for Danbooru
// @icon         https://danbooru.donmai.us/favicon.ico
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js
// @match        https://danbooru.donmai.us/posts/*
// @match        https://danbooru.donmai.us/grouping_tags
// @connect      groupingtags-api.akaringop.workers.dev
// @connect      hit-api.akaringop.workers.dev
// @grant        GM_deleteValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// ==/UserScript==

(function () {
  'use strict';

  var _GM_deleteValue = (() => typeof GM_deleteValue != "undefined" ? GM_deleteValue : void 0)();
  var _GM_getValue = (() => typeof GM_getValue != "undefined" ? GM_getValue : void 0)();
  var _GM_registerMenuCommand = (() => typeof GM_registerMenuCommand != "undefined" ? GM_registerMenuCommand : void 0)();
  var _GM_setValue = (() => typeof GM_setValue != "undefined" ? GM_setValue : void 0)();
  var _GM_xmlhttpRequest = (() => typeof GM_xmlhttpRequest != "undefined" ? GM_xmlhttpRequest : void 0)();
  const CATEGORY_COLORS = [
    "--artist-tag-color",
    "--copyright-tag-color",
    "--character-tag-color",
    "--general-tag-color",
    "--meta-tag-color"
  ];
  const CATEGORY_MARGIN = 25;
  const groupHues = new Map();
  function saturationAndLightness(isDark) {
    return isDark ? [70, 70] : [65, 45];
  }
  function perceivedHue(rgb) {
    const [r, g, b] = rgb.map((value) => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const greenRed = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const blueYellow = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return Math.atan2(blueYellow, greenRed) * 180 / Math.PI;
  }
  function hslToRgb(hue, saturation, lightness) {
    const l = lightness / 100;
    const range = saturation / 100 * Math.min(l, 1 - l);
    return [0, 8, 4].map((n) => {
      const k = (n + hue / 30) % 12;
      return 255 * (l - range * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    });
  }
  function huesAwayFrom(categories, isDark) {
    const [saturation, lightness] = saturationAndLightness(isDark);
    const taken = categories.map(perceivedHue);
    const all = Array.from({ length: 360 }, (_, hue) => hue);
    const free = all.filter((hue) => {
      const own = perceivedHue(hslToRgb(hue, saturation, lightness));
      return taken.every((other) => hueDistance(own, other) >= CATEGORY_MARGIN);
    });
    return free.length > 0 ? free : all;
  }
  function readCategoryColors() {
    const probe = document.createElement("span");
    document.body.appendChild(probe);
    const colors = CATEGORY_COLORS.flatMap((name) => {
      probe.style.color = `var(${name}, transparent)`;
      const color = window.getComputedStyle(probe).color;
      const rgb = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
      return rgb ? [rgb.slice(1).map(Number)] : [];
    });
    probe.remove();
    return colors;
  }
  function pageGroupHues(isDark) {
    let hues = groupHues.get(isDark);
    if (!hues) {
      hues = huesAwayFrom(readCategoryColors(), isDark);
      groupHues.set(isDark, hues);
    }
    return hues;
  }
  const GROUP_GAP = 20;
  const MAX_DRAWS = 60;
  function* borlandRand(seed) {
    let state = seed;
    for (; ; ) {
      state = Math.imul(state, 22695477) + 1 & 2147483647;
      yield state >>> 16;
    }
  }
  function hashName(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return Math.abs(hash);
  }
  function hueDistance(one, other) {
    const apart = Math.abs(one - other) % 360;
    return Math.min(apart, 360 - apart);
  }
  function groupColors(names, isDark, hues = pageGroupHues(isDark)) {
    const [saturation, lightness] = saturationAndLightness(isDark);
    const colors = new Map();
    const taken = [];
    for (const name of new Set(names)) {
      const seed = hashName(name);
      const draws = borlandRand(seed);
      for (let i = 0; i < 3; i++) draws.next();
      let hue = 0;
      let seen = 0;
      let gap = -1;
      for (let i = 0; i < MAX_DRAWS && gap < GROUP_GAP; i++) {
        const drawn = hues[draws.next().value * hues.length >> 15];
        const look = perceivedHue(hslToRgb(drawn, saturation, lightness));
        const distance = Math.min(
          360,
          ...taken.map((other) => hueDistance(look, other))
        );
        if (distance > gap) [hue, seen, gap] = [drawn, look, distance];
      }
      taken.push(seen);
      const s = saturation + seed % 20 - 10;
      const l = lightness + seed % 10 - 5;
      colors.set(name, `hsl(${hue}, ${s}%, ${l}%)`);
    }
    return colors;
  }
  const GROUP_NAME = /^[a-zA-Z0-9_-]+$/;
  function emptyGroups() {
    return Object.create(null);
  }
  function isSameName(a, b) {
    return a.toLowerCase() === b.toLowerCase();
  }
  function findName(groups, name) {
    return Object.keys(groups).find((other) => isSameName(other, name));
  }
  function uniteGroups(entries) {
    const united = new Map();
    for (const [name, tags] of entries) {
      const key = name.toLowerCase();
      const group = united.get(key) ?? { name, tags: new Set() };
      united.set(key, group);
      for (const tag of tags) group.tags.add(tag);
    }
    const groups = emptyGroups();
    for (const { name, tags } of united.values()) groups[name] = [...tags];
    return groups;
  }
  function isBracket(text, index, bracket) {
    return text[index] === bracket && text[index - 1] !== "\\";
  }
  function bracketDepth(text, index) {
    let depth = 0;
    for (let i = 0; i < index; i++) {
      if (isBracket(text, i, "[")) depth++;
      else if (isBracket(text, i, "]") && depth > 0) depth--;
    }
    return depth;
  }
  function closingBracket(text, open2) {
    let depth = 0;
    for (let i = open2; i < text.length; i++) {
      if (isBracket(text, i, "[")) depth++;
      else if (isBracket(text, i, "]") && --depth === 0) return i;
    }
    return -1;
  }
  function wordStart(text, index) {
    let start = index;
    while (start > 0 && /\S/.test(text[start - 1])) start--;
    return start;
  }
  function findGroups(text) {
    const found = [];
    let i = 0;
    while ((i = text.indexOf("[", i)) !== -1) {
      const open2 = i++;
      if (!isBracket(text, open2, "[")) continue;
      const start = wordStart(text, open2);
      const name = text.slice(start, open2);
      if (!GROUP_NAME.test(name)) continue;
      const close = closingBracket(text, open2);
      if (close === -1) continue;
      const content2 = text.slice(open2 + 1, close);
      if (content2 === "" || /\s/.test(content2)) {
        found.push({ name, start, open: open2, close });
      }
      i = close + 1;
    }
    return found;
  }
  function opensGroup(text, open2) {
    if (!isBracket(text, open2, "[") || bracketDepth(text, open2) > 0) return false;
    const name = text.slice(wordStart(text, open2), open2);
    const groups = findGroups(text);
    if (!canOpenGroup(name, groups)) return false;
    const close = closingBracket(text, open2);
    return close === -1 || groups.some((group) => group.open === open2);
  }
  function canOpenGroup(word, groups) {
    if (!GROUP_NAME.test(word)) return false;
    return !word.endsWith("_") || groups.some(({ name }) => isSameName(name, word));
  }
  function asBracketTag(text, name) {
    const group = findGroups(text).find((group2) => isSameName(group2.name, name));
    if (!group) return null;
    const word = text.slice(group.open + 1, group.close).trim();
    if (/\s/.test(word)) return null;
    const after = text.slice(group.close + 1);
    return {
      start: group.start,
      end: group.close + 1 + (/^ (?=\s|$)/.test(after) ? 1 : 0),
      tag: `${group.name}[${word}`
    };
  }
  function splitWords(text) {
    return text.split(/\s+/).filter((word) => word.length > 0);
  }
  function unescapeBrackets(text) {
    return text.replace(/\\([[\]])/g, "$1");
  }
  function isUnbalanced(word) {
    let depth = 0;
    for (let i = 0; i < word.length; i++) {
      if (isBracket(word, i, "[")) depth++;
      else if (isBracket(word, i, "]") && --depth < 0) return true;
    }
    return depth !== 0;
  }
  function escapeTag(tag) {
    return isUnbalanced(tag) ? tag.replace(/[[\]]/g, "\\$&") : tag;
  }
  function cutGroups(text) {
    let loose = "";
    let cursor = 0;
    const groups = findGroups(text).map(({ name, start, open: open2, close }) => {
      loose += text.slice(cursor, start) + " ";
      cursor = close + 1;
      return { name, content: text.slice(open2 + 1, close) };
    });
    return { loose: loose + text.slice(cursor), groups };
  }
  function parseGroupedTags(text) {
    const { loose, groups: cut } = cutGroups(text);
    const groups = uniteGroups(
      cut.map(({ name, content: content2 }) => [
        name,
        splitWords(content2).map(unescapeBrackets)
      ])
    );
    return { groups, originalTags: splitWords(loose).map(unescapeBrackets) };
  }
  const GROUPED_PREFIX = /^(?:ch|char|character|gen|general):(?=.)/i;
  const OTHER_PREFIX = /^(?:art|artist|co|copy|copyright|meta):/i;
  const METATAG = /^(?:parent|rating|source|status|newpool|newfavgroup|pool|favgroup|fav|child|upvote|downvote|disapproved):/i;
  function groupMember(word) {
    const tag = word.toLowerCase();
    if (tag.startsWith("-") || METATAG.test(tag) || OTHER_PREFIX.test(tag)) {
      return null;
    }
    return tag.replace(GROUPED_PREFIX, "");
  }
  function wordsBetween(text, from, to) {
    return [...text.slice(from, to).matchAll(/\S+/g)].map(({ 0: word, index }) => ({
      word,
      start: from + index,
      end: from + index + word.length
    }));
  }
  function tagOf(word) {
    return unescapeBrackets(word).toLowerCase();
  }
  function groupAt(text, index) {
    return findGroups(text).find(({ open: open2, close }) => open2 < index && index <= close) ?? null;
  }
  function finishedGroupTags(text, caret) {
    const finished = new Map();
    for (const { name, open: open2, close } of findGroups(text)) {
      const tags = finished.get(name) ?? new Set();
      finished.set(name, tags);
      for (const { word, start, end } of wordsBetween(text, open2 + 1, close)) {
        const tag = groupMember(unescapeBrackets(word));
        if (tag !== null && (caret < start || caret > end)) tags.add(tag);
      }
    }
    return finished;
  }
  function findLooseCopies(text, tags) {
    const copies = [];
    let startsLine = false;
    let from = 0;
    const end = { start: text.length, close: text.length };
    for (const { start: to, close } of [...findGroups(text), end]) {
      for (const { word, start, end: end2 } of wordsBetween(text, from, to)) {
        if (!tags.has(tagOf(word))) continue;
        let after = end2;
        while (after < to && /[ \t]/.test(text[after])) after++;
        startsLine = start === 0 || text[start - 1] === "\n" || startsLine && copies.at(-1)?.end === start;
        if (startsLine && text[after] === "\n") after++;
        copies.push({ start, end: after });
      }
      from = close + 1;
    }
    return copies;
  }
  function tagsInText(text) {
    const { groups, originalTags } = parseGroupedTags(text);
    return new Set(
      [...originalTags, ...Object.values(groups).flat()].map(
        (tag) => tag.toLowerCase()
      )
    );
  }
  function planMoves(text, added, impliedBy) {
    const present = tagsInText(text);
    const words = findGroups(text).flatMap(
      ({ name, open: open2, close }) => wordsBetween(text, open2 + 1, close).map(({ word, end }) => ({
        group: name,
        tag: tagOf(word),
        end
      }))
    );
    const taken = new Set();
    const edits = [];
    for (const { group, tag } of added) {
      taken.add(tag);
      const place2 = words.find((w) => w.group === group && w.tag === tag);
      if (!place2) continue;
      const implied = impliedBy(tag).filter(
        (name) => present.has(name) && !words.some((w) => w.group === group && w.tag === name)
      );
      if (implied.length === 0) continue;
      for (const name of implied) {
        taken.add(name);
        words.push({ group, tag: name, end: place2.end });
      }
      edits.push({
        start: place2.end,
        end: place2.end,
        text: implied.map((name) => " " + escapeTag(name)).join("")
      });
    }
    const copies = findLooseCopies(text, taken);
    return [...edits, ...copies.map((copy) => ({ ...copy, text: "" }))].sort(
      (a, b) => a.start - b.start
    );
  }
  function findBrokenGroup(text, knownTags) {
    const { loose, groups } = cutGroups(text);
    const words = [loose, ...groups.map((group) => group.content)].flatMap(
      splitWords
    );
    const isBroken = (word) => {
      if (knownTags.has(tagOf(word))) return false;
      if (word.includes('"')) return false;
      if (word === "[") return true;
      const open2 = [...word].findIndex((_, i) => isBracket(word, i, "["));
      if (open2 < 1) return false;
      const close = closingBracket(word, open2);
      if (close === -1) return true;
      return close === word.length - 1 && GROUP_NAME.test(word.slice(0, open2)) && knownTags.has(word.slice(open2 + 1, close).toLowerCase());
    };
    return words.find(isBroken) ?? null;
  }
  function looseLines(text) {
    return cutGroups(text).loose.split("\n").map((line) => splitWords(line).map(unescapeBrackets)).filter((line) => line.length > 0);
  }
  function dropRepeated(lines) {
    const seen = new Set();
    return lines.map((line) => line.filter((tag) => !seen.has(tag) && seen.add(tag))).filter((line) => line.length > 0);
  }
  function joinLines(lines) {
    return lines.map((line) => line.join(" ")).join(" \n");
  }
  function putOnLines(lines, tags, original) {
    const lineOf = new Map(
      original.split("\n").flatMap(
        (line, i) => splitWords(line.toLowerCase()).map((tag) => [tag, i])
      )
    );
    const home = (tag) => lineOf.get(tag.toLowerCase()) ?? -1;
    for (const tag of tags.filter((name) => home(name) !== -1)) {
      let line = lines.find((others) => others.some((o) => home(o) === home(tag)));
      if (!line) {
        const next2 = lines.findIndex(
          (others) => others.some((o) => home(o) > home(tag))
        );
        line = [];
        lines.splice(next2 === -1 ? lines.length : next2, 0, line);
      }
      const name = tag.toLowerCase();
      const next = line.findIndex((other) => other.toLowerCase() > name);
      line.splice(next === -1 ? line.length : next, 0, tag);
    }
    const added = tags.filter((name) => home(name) === -1);
    if (lines.length === 0) lines.push([]);
    lines[lines.length - 1].push(...added);
  }
  function flattenTags(text, original = "") {
    const lines = dropRepeated(looseLines(text));
    const loose = new Set(lines.flat());
    const grouped = new Set(Object.values(parseGroupedTags(text).groups).flat());
    const tags = [...grouped].filter((tag) => !loose.has(tag));
    if (tags.length > 0) putOnLines(lines, tags, original);
    return lines.length > 0 ? joinLines(lines) + " " : "";
  }
  function normalizeGroups(groups) {
    return uniteGroups(
      Object.entries(groups).map(([name, tags]) => [
        name,
        tags.map(groupMember).filter((tag) => tag !== null)
      ])
    );
  }
  function reconstructTags(currentText, groupData, original = "") {
    const lines = flattenTags(currentText, original).split("\n").map(splitWords);
    const currentTags = lines.flat();
    const byName2 = new Map(currentTags.map((tag) => [tag.toLowerCase(), tag]));
    const used = new Set();
    const formedGroups = [];
    for (const [name, tags] of Object.entries(groupData)) {
      const present = tags.map((t) => t.toLowerCase()).filter((t) => byName2.has(t));
      if (present.length === 0) continue;
      present.forEach((tag) => used.add(tag));
      const words = present.map((tag) => escapeTag(byName2.get(tag)));
      formedGroups.push(`${name}[ ${words.join(" ")} ] `);
    }
    const loose = joinLines(
      lines.map((line) => line.filter((tag) => !used.has(tag.toLowerCase()))).filter((line) => line.length > 0).map((line) => line.map(escapeTag))
    );
    return [loose, ...formedGroups].filter((part) => part !== "").join("\n\n");
  }
  function removeMissingTagsFromGroups(groups, currentTags) {
    const current = new Set(currentTags.map((tag) => tag.toLowerCase()));
    const updatedGroups = emptyGroups();
    let changed = false;
    for (const [name, tags] of Object.entries(groups)) {
      const kept = tags.filter((tag) => current.has(tag.toLowerCase()));
      if (kept.length !== tags.length || kept.length === 0) changed = true;
      if (kept.length > 0) updatedGroups[name] = kept;
    }
    return { updatedGroups, changed };
  }
  const MIN_MS = 5e3;
  const MAX_MS = 1e4;
  const MS_PER_CHARACTER = 80;
  const REST_MS = 2e3;
  const LEAVE_MS = 300;
  const CARRIED_KEY = "grouping_tags_toast";
  const CARRIED_MS = 3e4;
  function container() {
    const windows = document.querySelectorAll(".grouping-tags-dialog[open]");
    const parent = windows[windows.length - 1] ?? document.body;
    const found = parent.querySelector(
      ":scope > .grouping-tags-toasts"
    );
    if (found) return found;
    const el = document.createElement("div");
    el.className = "grouping-tags-toasts";
    parent.append(el);
    const sight = window.visualViewport;
    const lift = () => {
      const hidden = sight ? window.innerHeight - sight.height - sight.offsetTop : 0;
      el.style.setProperty("--gt-hidden", `${Math.max(0, hidden)}px`);
    };
    lift();
    sight?.addEventListener("resize", lift);
    sight?.addEventListener("scroll", lift);
    return el;
  }
  function actionButtons(actions) {
    const row = document.createElement("div");
    row.className = "grouping-tags-toast-actions";
    for (const { label, run } of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("mousedown", (e) => e.preventDefault());
      button.addEventListener("click", run);
      row.append(button);
    }
    return row;
  }
  function showToast(message, type, {
    isCarried = false,
    actions = []
  } = {}) {
    const parent = container();
    for (const shown of parent.children) {
      if (shown.textContent === message) shown.remove();
    }
    const toast = document.createElement("div");
    toast.className = `grouping-tags-toast gt-${type}`;
    if (parent.parentElement === document.body) {
      toast.setAttribute("role", type === "error" ? "alert" : "status");
    }
    toast.textContent = message;
    if (actions.length > 0) toast.append(actionButtons(actions));
    parent.append(toast);
    requestAnimationFrame(() => toast.classList.add("gt-shown"));
    const carry = () => {
      const carried = { message, type, at: Date.now() };
      sessionStorage.setItem(CARRIED_KEY, JSON.stringify(carried));
    };
    if (isCarried) window.addEventListener("pagehide", carry);
    let timer = 0;
    const closeIn = (ms) => {
      clearTimeout(timer);
      timer = window.setTimeout(close, ms);
    };
    const close = () => {
      clearTimeout(timer);
      if (document.hidden) {
        document.addEventListener("visibilitychange", () => closeIn(REST_MS), {
          once: true
        });
        return;
      }
      window.removeEventListener("pagehide", carry);
      toast.classList.remove("gt-shown");
      setTimeout(() => toast.remove(), LEAVE_MS);
    };
    toast.addEventListener("click", close);
    toast.addEventListener("pointerenter", () => clearTimeout(timer));
    toast.addEventListener("pointerleave", () => closeIn(REST_MS));
    const readingMs = Math.max(MIN_MS, message.length * MS_PER_CHARACTER);
    closeIn(actions.length > 0 ? MAX_MS : Math.min(MAX_MS, readingMs));
    return close;
  }
  function showCarriedToast() {
    const saved = sessionStorage.getItem(CARRIED_KEY);
    if (!saved) return;
    sessionStorage.removeItem(CARRIED_KEY);
    const { message, type, at } = JSON.parse(saved);
    if (Date.now() - at < CARRIED_MS) showToast(message, type);
  }
  const BLOCKS_PAGE = "/important_tags";
  const TIME = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  });
  function formatTime(seconds) {
    return TIME.format(new Date(seconds * 1e3));
  }
  function element(name, className, ...children) {
    const el = document.createElement(name);
    el.className = className;
    el.append(...children);
    return el;
  }
  function detectDarkTheme() {
    const bg = window.getComputedStyle(document.body).backgroundColor;
    const rgb = bg.match(/\d+/g);
    if (rgb) {
      const r = parseInt(rgb[0]);
      const g = parseInt(rgb[1]);
      const b = parseInt(rgb[2]);
      return (r * 299 + g * 587 + b * 114) / 1e3 < 128;
    }
    return false;
  }
  function getPostId() {
    const match = window.location.pathname.match(/^\/posts\/(\d+)/);
    return match ? parseInt(match[1], 10) : null;
  }
  function reasonOf$1(error) {
    if (error instanceof Error) return error.message || error.name;
    return String(error);
  }
  let isReadErrorShown = false;
  function reportStoreError(action, error) {
    console.error(`GroupingTags: could not ${action} the groups`, error);
    if (action === "read") {
      if (isReadErrorShown) return;
      isReadErrorShown = true;
    }
    showToast(
      `Grouping Tags could not ${action} this post's groups: ${reasonOf$1(error)}`,
      "error"
    );
  }
  const IDLE_DELAY_MS = 2e3;
  const COPIED_STYLES = [
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "font-stretch",
    "font-kerning",
    "font-variant-ligatures",
    "line-height",
    "letter-spacing",
    "text-transform",
    "text-indent",
    "text-rendering",
    "text-align",
    "tab-size",
    "word-spacing",
    "padding-top",
    "padding-bottom",
    "padding-left",
    "border-width",
    "box-sizing"
  ];
  class SyntaxHighlighter {
    constructor(textarea, checkEnabled) {
      this.checkEnabled = checkEnabled;
      this.textarea = textarea;
      this.init();
    }
    textarea;
    container;
    backdrop;
    debounceTimer = null;
    idleTimer = null;
    boxMargin = null;
redraw() {
      this.update();
      this.showOwnText();
    }
    init() {
      const parent = this.textarea.parentElement;
      if (!parent || parent.classList.contains("gh-container")) return;
      this.container = document.createElement("div");
      this.container.className = "gh-container";
      this.backdrop = document.createElement("div");
      this.backdrop.className = "gh-backdrop";
      parent.insertBefore(this.container, this.textarea);
      this.container.append(this.backdrop, this.textarea);
      const { backgroundColor, borderRadius } = window.getComputedStyle(
        this.textarea
      );
      this.container.style.backgroundColor = backgroundColor;
      this.container.style.borderRadius = borderRadius;
      this.textarea.classList.add("gh-input");
      this.syncStyles();
      const onText = () => {
        this.onInputDebounced();
        this.showOwnText();
      };
      this.textarea.addEventListener("input", onText);
      this.textarea.addEventListener("change", onText);
      this.textarea.addEventListener("keyup", (e) => {
        this.onInputDebounced();
        const isModifier = ["Control", "Alt", "Shift", "Meta"].includes(e.key);
        const isShortcut = e.ctrlKey || e.altKey || e.metaKey;
        const movesCaret = /^(Arrow|Home|End|Page)/.test(e.key);
        if (movesCaret || !isModifier && !isShortcut) this.showOwnText();
      });
      this.textarea.addEventListener("scroll", () => this.syncScroll());
      new ResizeObserver(() => this.syncStyles()).observe(this.textarea);
      this.textarea.addEventListener("focus", () => this.showOwnText());
      this.textarea.addEventListener("mousedown", () => this.showOwnText());
      this.textarea.addEventListener("blur", () => this.showBackdrop());
      this.redraw();
    }
syncStyles() {
      const computed = window.getComputedStyle(this.textarea);
      for (const prop of COPIED_STYLES) {
        this.backdrop.style.setProperty(prop, computed.getPropertyValue(prop));
      }
      this.boxMargin ??= computed.margin;
      this.container.style.margin = this.boxMargin;
      const borders = (parseFloat(computed.borderLeftWidth) || 0) + (parseFloat(computed.borderRightWidth) || 0);
      const scrollbar = Math.max(
        0,
        this.textarea.offsetWidth - this.textarea.clientWidth - borders
      );
      const padRight = parseFloat(computed.paddingRight) || 0;
      this.backdrop.style.paddingRight = `${padRight + scrollbar}px`;
      this.container.classList.toggle("gh-dark", detectDarkTheme());
    }
    syncScroll() {
      this.backdrop.scrollTop = this.textarea.scrollTop;
      this.backdrop.scrollLeft = this.textarea.scrollLeft;
    }
    onInputDebounced() {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = window.setTimeout(() => {
        this.update();
        this.debounceTimer = null;
      }, 30);
    }
showOwnText() {
      if (document.activeElement !== this.textarea) {
        this.showBackdrop();
        return;
      }
      this.textarea.classList.remove("gh-ghost");
      this.backdrop.classList.remove("gh-visible");
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = window.setTimeout(
        () => this.showBackdrop(),
        IDLE_DELAY_MS
      );
    }
showBackdrop() {
      this.update();
      this.textarea.classList.add("gh-ghost");
      this.backdrop.classList.add("gh-visible");
    }
    update() {
      const text = this.textarea.value;
      const html = this.parseText(text);
      this.backdrop.innerHTML = text.endsWith("\n") ? html + " <br>" : html;
      this.syncScroll();
    }
    parseText(text) {
      const escapeHtml = (str) => str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      let html = "";
      let cursor = 0;
      const groups = this.checkEnabled() ? findGroups(text) : [];
      const colors = groupColors(
        groups.map((group) => group.name),
        detectDarkTheme()
      );
      for (const { name, start, open: open2, close } of groups) {
        const style = `style="color: ${colors.get(name)}; font-weight: bold;"`;
        html += escapeHtml(text.slice(cursor, start));
        html += `<span ${style}>${escapeHtml(name)}[</span>`;
        html += escapeHtml(text.slice(open2 + 1, close));
        html += `<span ${style}>]</span>`;
        cursor = close + 1;
      }
      return html + escapeHtml(text.slice(cursor));
    }
  }
  class NativeOverlayMarker {
    constructor(overlay, checkEnabled) {
      this.overlay = overlay;
      this.checkEnabled = checkEnabled;
      this.observer = new MutationObserver(() => this.redraw());
      this.redraw();
    }
    observer;
redraw() {
      this.observer.disconnect();
      this.mark();
      this.observer.observe(this.overlay, { childList: true });
    }
    mark() {
      if (!this.checkEnabled()) return;
      const groups = findGroups(this.overlay.textContent ?? "");
      const colors = groupColors(
        groups.map((group) => group.name),
        detectDarkTheme()
      );
      for (const group of groups) {
        const color = colors.get(group.name);
        this.color(group.start, group.open + 1, color);
        this.color(group.close, group.close + 1, color);
      }
    }
color(from, to, color) {
      const walker = document.createTreeWalker(
        this.overlay,
        NodeFilter.SHOW_TEXT
      );
      const nodes = [];
      let offset = 0;
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (offset < to && offset + node.length > from) {
          nodes.push({ node, start: offset });
        }
        offset += node.length;
      }
      for (const { node, start } of nodes) {
        const range = document.createRange();
        range.setStart(node, Math.max(0, from - start));
        range.setEnd(node, Math.min(node.length, to - start));
        const span = document.createElement("span");
        span.style.color = color;
        range.surroundContents(span);
      }
    }
  }
  const KEY = "grouping_tags_bracket_tags";
  const KEPT_MS = 24 * 60 * 60 * 1e3;
  const PAGE_LIMIT$1 = 1e3;
  const TIMEOUT_MS$2 = 8e3;
  async function fetchNames() {
    const params = new URLSearchParams({
      "search[name_matches]": "*[*",
      "search[hide_empty]": "true",
      "search[order]": "count",
      only: "name",
      limit: String(PAGE_LIMIT$1)
    });
    const response = await fetch(`/tags.json?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS$2)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json();
    return rows.map(({ name }) => name);
  }
  class BracketTags {
    names = null;
    asked = null;
get isLoaded() {
      return this.names !== null;
    }
load() {
      this.asked ??= this.read().catch((error) => {
        console.warn("GroupingTags: no tags with brackets", error);
        this.asked = null;
      });
      return this.asked;
    }
    async read() {
      const kept = _GM_getValue(KEY, null);
      if (kept && Date.now() - kept.at < KEPT_MS) {
        this.names = kept.names;
        return;
      }
      this.names = await fetchNames();
      _GM_setValue(KEY, { at: Date.now(), names: this.names });
    }
startingWith(text) {
      const start = text.toLowerCase();
      return (this.names ?? []).filter((name) => name.startsWith(start));
    }
  }
  const bracketTags = new BracketTags();
  const CHUNK_SIZE = 100;
  const PAGE_LIMIT = 1e3;
  const TIMEOUT_MS$1 = 8e3;
  async function fetchDirect(names) {
    const params = new URLSearchParams({
      "search[status]": "active",
      only: "antecedent_name,consequent_name",
      limit: String(PAGE_LIMIT)
    });
    for (const name of names) {
      params.append("search[antecedent_name_array][]", name);
    }
    const response = await fetch(`/tag_implications.json?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS$1)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json();
    const direct = new Map(names.map((name) => [name, []]));
    for (const row of rows) {
      direct.get(row.antecedent_name)?.push(row.consequent_name);
    }
    return direct;
  }
  class Implications {
    constructor(fetchNames2 = fetchDirect) {
      this.fetchNames = fetchNames2;
    }
    direct = new Map();
    asked = new Map();
async load(tags) {
      const seen = new Set();
      let level = [...new Set(tags)];
      while (level.length > 0) {
        level.forEach((tag) => seen.add(tag));
        this.ask(level.filter((tag) => !this.asked.has(tag)));
        await Promise.all(level.map((tag) => this.asked.get(tag)));
        const next = level.flatMap((tag) => this.direct.get(tag) ?? []);
        level = [...new Set(next)].filter((tag) => !seen.has(tag));
      }
    }
    ask(names) {
      for (let i = 0; i < names.length; i += CHUNK_SIZE) {
        const chunk = names.slice(i, i + CHUNK_SIZE);
        const answer = this.fetchNames(chunk).then(
          (direct) => direct.forEach((to, from) => this.direct.set(from, to)),
          (error) => {
            console.warn("GroupingTags: no implications", error);
            chunk.forEach((name) => this.asked.delete(name));
          }
        );
        chunk.forEach((name) => this.asked.set(name, answer));
      }
    }
knows(tag) {
      return [tag, ...this.impliedBy(tag)].every((name) => this.direct.has(name));
    }
impliedBy(tag) {
      const found = new Set([tag]);
      for (const name of found) {
        this.direct.get(name)?.forEach((implied) => found.add(implied));
      }
      found.delete(tag);
      return [...found];
    }
  }
  function withImplied(group, tag, implied, postTags) {
    const onPost = implied.filter((name) => postTags.has(name));
    return [... new Set([...group, tag, ...onPost])];
  }
  function withoutImplied(group, tag, impliedBy) {
    const rest = group.filter((name) => name !== tag);
    const implied = new Set(impliedBy(tag));
    const needed = new Set(
      rest.filter((name) => !implied.has(name)).flatMap(impliedBy)
    );
    return rest.filter((name) => !implied.has(name) || needed.has(name));
  }
  const implications = new Implications();
  const MAX_OFFERED = 3;
  class SmartInputHandler {
    constructor(input, checkEnabled) {
      this.input = input;
      this.checkEnabled = checkEnabled;
      document.addEventListener("keydown", (e) => this.onKeyDown(e), true);
      input.addEventListener("pointerdown", () => {
        this.lastKey = null;
      });
      input.addEventListener("compositionstart", () => {
        this.isComposing = true;
      });
      input.addEventListener("compositionend", () => {
        this.isComposing = false;
        this.onTyped();
      });
      input.addEventListener("beforeinput", (e) => this.onBeforeInput(e));
      input.addEventListener("input", (e) => this.onInput(e));
      input.addEventListener("input", () => this.checkOffer());
      input.addEventListener("focus", () => {
        if (this.checkEnabled()) void implications.load(tagsInText(input.value));
      });
      document.addEventListener(
        "selectionchange",
        () => this.onSelectionChange()
      );
    }
    isComposing = false;
isEditing = false;
settled = null;
finished = null;
waiting = [];
lastKey = null;
offeredNames = new Set();
offer = null;
emptiedAt = null;
    onKeyDown(e) {
      if (e.target !== this.input) return;
      this.lastKey = e.key;
      if (!this.checkEnabled() || this.isComposing) return;
      if (e.key === "Tab") {
        this.leaveGroup(e);
      } else if (e.key === "[") {
        if (this.openGroup(this.input.selectionStart, this.input.selectionEnd)) {
          e.preventDefault();
        }
      } else if (e.key === "]") {
        if (this.closeGroup()) e.preventDefault();
      }
    }
leaveGroup(e) {
      const { value: text, selectionStart: caret } = this.input;
      if (caret > 0 && /[^\s[]/.test(text[caret - 1])) return;
      const group = this.groupToClose(text, caret);
      if (!group) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.goPast(group.close);
    }
groupToClose(text, caret) {
      if (bracketDepth(text, caret) !== 1) return null;
      const close = caret + /^[ \t]*/.exec(text.slice(caret))[0].length;
      const group = groupAt(text, caret);
      return group?.close === close ? group : null;
    }
goPast(close) {
      const spaces = /^[ \t]*/.exec(this.input.value.slice(close + 1))[0];
      const target = close + 1 + spaces.length;
      this.input.setSelectionRange(target, target);
      if (spaces === "") this.edit(() => this.insert(" "));
    }
closeGroup() {
      const { value: text, selectionStart: caret, selectionEnd } = this.input;
      if (caret !== selectionEnd) return false;
      const group = this.groupToClose(text, caret);
      if (!group) return false;
      const leave = () => this.input.setSelectionRange(group.close + 1, group.close + 1);
      if (bracketTags.isLoaded) {
        if (!this.becomeTag(group.name)) leave();
        return true;
      }
      leave();
      const left = { text: this.input.value, caret: this.input.selectionStart };
      void bracketTags.load().then(() => {
        const { value, selectionStart } = this.input;
        if (value === left.text && selectionStart === left.caret) {
          this.becomeTag(group.name);
        }
      });
      return true;
    }
onBeforeInput(e) {
      this.emptiedAt = null;
      if (this.isEditing || this.isComposing || !this.checkEnabled()) return;
      if (e.inputType !== "deleteContentBackward") return;
      const { value: text, selectionStart: caret, selectionEnd } = this.input;
      if (caret !== selectionEnd) return;
      const group = groupAt(text, caret);
      const isEmpty = group && text.slice(group.open + 1, group.close).trim() === "";
      if (isEmpty) this.emptiedAt = group.open;
    }
removeEmptyGroup(open2) {
      const { value: text, selectionStart: caret } = this.input;
      const from = text[open2] === "[" ? open2 : caret;
      const rest = /^\[?[ \t]*\](?: (?=\s|$))?/.exec(text.slice(from));
      if (rest) this.edit(() => this.remove(from, from + rest[0].length));
    }
openGroup(nameEnd, end) {
      const text = this.input.value;
      if (bracketDepth(text, nameEnd) > 0) return false;
      const nameStart = wordStart(text, nameEnd);
      const name = text.slice(nameStart, nameEnd);
      const groups = findGroups(text);
      if (!canOpenGroup(name, groups)) return false;
      const existing = groups.find((group) => isSameName(group.name, name));
      this.edit(() => {
        if (!existing) {
          this.input.setSelectionRange(nameEnd, end);
          this.insert("[  ] ");
          this.moveCaret(-3);
          return;
        }
        this.remove(nameStart, end);
        const removed = existing.close > nameStart ? end - nameStart : 0;
        this.input.setSelectionRange(
          existing.close - removed,
          existing.close - removed
        );
        this.padBeforeBracket();
        this.input.blur();
        this.input.focus();
      });
      if (!existing) void this.offerTags(name);
      return true;
    }
async offerTags(name) {
      await bracketTags.load();
      const key = name.toLowerCase();
      if (this.offeredNames.has(key) || !this.checkEnabled()) return;
      const tags = bracketTags.startingWith(`${name}[`);
      if (tags.length === 0 || !this.canBeTag(name)) return;
      this.offeredNames.add(key);
      this.offer?.close();
      const close = showToast("Did you mean a tag?", "info", {
        actions: tags.slice(0, MAX_OFFERED).map((tag) => ({
          label: tag,
          run: () => this.takeTag(name, tag)
        }))
      });
      this.offer = { name, close };
    }
canBeTag(name) {
      const typed = asBracketTag(this.input.value, name);
      return !!typed && bracketTags.startingWith(typed.tag).length > 0;
    }
checkOffer() {
      if (!this.offer || this.canBeTag(this.offer.name)) return;
      this.offer.close();
      this.offer = null;
    }
takeTag(name, tag) {
      const typed = asBracketTag(this.input.value, name);
      if (!typed) return;
      this.input.focus();
      this.replace(typed.start, typed.end, tag);
      const { value: text, selectionStart: caret } = this.input;
      this.edit(() => {
        if (text[caret] === " ") this.moveCaret(1);
        else this.insert(" ");
      });
    }
becomeTag(name) {
      const typed = asBracketTag(this.input.value, name);
      if (!typed) return false;
      const tag = `${typed.tag}]`;
      if (bracketTags.startingWith(tag).length === 0) return false;
      this.replace(typed.start, typed.end, tag);
      return true;
    }
replace(start, end, text) {
      this.edit(() => {
        this.input.setSelectionRange(start, end);
        this.insert(text);
      });
      this.finished = finishedGroupTags(
        this.input.value,
        this.input.selectionStart
      );
    }
    onInput(e) {
      if (this.isEditing || this.isComposing || !this.checkEnabled()) return;
      if (/^(delete|history)/.test(e.inputType ?? "")) {
        if (this.emptiedAt !== null) this.removeEmptyGroup(this.emptiedAt);
        this.emptiedAt = null;
        this.settle();
        return;
      }
      if (/^insert(Composition)?Text$/.test(e.inputType ?? "")) this.onTyped();
      else this.tidy();
    }
onTyped() {
      if (!this.checkEnabled()) return;
      const { value: text, selectionStart: caret } = this.input;
      const isNewBracket = text[caret - 1] === "[" && opensGroup(text, caret - 1) && !findGroups(text).some((group) => group.open === caret - 1);
      if (isNewBracket && this.openGroup(caret - 1, caret)) return;
      if (text[caret - 1] === "]" && this.retypeBracket()) return;
      if (/[^\s[]/.test(text[caret - 1] ?? "") && this.closesGroup(text, caret)) {
        this.edit(() => {
          this.insert(" ");
          this.moveCaret(-1);
        });
      }
      this.tidy();
    }
retypeBracket() {
      const { value: text, selectionStart: caret } = this.input;
      const before = text.slice(0, caret - 1) + text.slice(caret);
      if (!this.groupToClose(before, caret - 1)) return false;
      this.edit(() => this.remove(caret - 1, caret));
      return this.closeGroup();
    }
    onSelectionChange() {
      if (!this.checkEnabled() || this.isComposing) return;
      if (document.activeElement !== this.input) return;
      const { value: text, selectionStart: caret, selectionEnd } = this.input;
      if (caret !== selectionEnd) return;
      if (this.settled?.text === text && this.settled.caret === caret) return;
      this.settled = null;
      this.noteFinishedTags();
      this.moveTags();
      this.stepOffBracket();
    }
settle() {
      const { value: text, selectionStart: caret } = this.input;
      this.settled = { text, caret };
      this.waiting = [];
      this.finished = finishedGroupTags(text, caret);
    }
    tidy() {
      this.settled = null;
      this.noteFinishedTags();
      this.moveTags();
      this.keepSpaces();
    }
noteFinishedTags() {
      const { value: text, selectionStart: caret } = this.input;
      const before = this.finished;
      this.finished = finishedGroupTags(text, caret);
      this.waiting = this.waiting.filter(
        ({ group, tag }) => this.finished.get(group)?.has(tag)
      );
      if (!before) return;
      for (const [group, tags] of this.finished) {
        for (const tag of tags) {
          if (!before.get(group)?.has(tag)) this.waiting.push({ group, tag });
        }
      }
    }
moveTags() {
      if (this.waiting.length === 0) return;
      const { value: text, selectionStart: caret, scrollTop } = this.input;
      const edits = planMoves(
        text,
        this.waiting,
        (tag) => implications.knows(tag) ? implications.impliedBy(tag) : []
      );
      this.waiting = this.waiting.filter(({ tag }) => !implications.knows(tag));
      if (this.waiting.length > 0) void this.askImplications();
      if (edits.length === 0) return;
      this.edit(() => {
        let target = caret;
        for (const { start, end, text: text2 } of edits.reverse()) {
          this.input.setSelectionRange(start, end);
          if (text2) this.insert(text2);
          else this.remove(start, end);
          if (start < caret)
            target += text2.length - (Math.min(end, caret) - start);
        }
        this.input.setSelectionRange(target, target);
        this.input.scrollTop = scrollTop;
      });
      this.finished = finishedGroupTags(
        this.input.value,
        this.input.selectionStart
      );
    }
async askImplications() {
      const asked = this.waiting;
      await implications.load(asked.map(({ tag }) => tag));
      this.waiting = this.waiting.filter(
        (entry) => !asked.includes(entry) || implications.knows(entry.tag)
      );
      const { selectionStart, selectionEnd } = this.input;
      if (document.activeElement !== this.input) return;
      if (this.isComposing || selectionStart !== selectionEnd) return;
      if (this.checkEnabled() && !this.settled) this.moveTags();
    }
stepOffBracket() {
      const { value: text, selectionStart: caret } = this.input;
      if (text[caret - 1] !== "[") return;
      if (bracketDepth(text, caret - 1) > 0) return;
      if (!findGroups(text).some((group) => group.open === caret - 1)) return;
      if (this.lastKey === "ArrowLeft") this.edit(() => this.moveCaret(-1));
      else if (text[caret] === " ") this.edit(() => this.moveCaret(1));
    }
keepSpaces() {
      const { value: text, selectionStart: caret } = this.input;
      if (text[caret - 1] === "[" && opensGroup(text, caret - 1)) {
        this.edit(() => {
          if (text[caret] === " ") this.moveCaret(1);
          else this.insert(" ");
        });
      } else if (text[caret] === "]" && this.closesGroup(text, caret)) {
        this.edit(() => this.padBeforeBracket());
      }
    }
padBeforeBracket() {
      const { value: text, selectionStart: caret } = this.input;
      const spaces = / *$/.exec(text.slice(0, caret))[0].length;
      if (spaces < 2) this.insert(" ".repeat(2 - spaces));
      this.moveCaret(-1);
    }
closesGroup(text, index) {
      return findGroups(text).some((group) => group.close === index);
    }
edit(change) {
      this.isEditing = true;
      try {
        change();
      } finally {
        this.isEditing = false;
      }
    }
    moveCaret(by) {
      const target = this.input.selectionStart + by;
      this.input.setSelectionRange(target, target);
    }
    insert(text) {
      if (document.execCommand("insertText", false, text)) return;
      this.replaceSelection(text);
    }
    remove(start, end) {
      this.input.setSelectionRange(start, end);
      if (!document.execCommand("delete")) this.replaceSelection("");
    }
replaceSelection(text) {
      const { selectionStart, selectionEnd } = this.input;
      this.input.setRangeText(text, selectionStart, selectionEnd, "end");
      this.input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  const CHARACTER = 4;
  const RESTRICTED = [1, 3, 5];
  function readTagCategories() {
    const categories = new Map();
    document.querySelectorAll("#tag-list li[data-tag-name]").forEach((li) => {
      const type = /(?:^|\s)tag-type-(\d)/.exec(li.className);
      if (type) categories.set(li.dataset.tagName, Number(type[1]));
    });
    return categories;
  }
  function findRestrictedTags(groups, categories) {
    return Object.values(groups).flat().filter(
      (tag) => RESTRICTED.includes(categories.get(tag.toLowerCase()) ?? -1)
    );
  }
  function sortGroupTags(groups, categories) {
    const rank = (tag) => categories.get(tag.toLowerCase()) === CHARACTER ? 0 : 1;
    for (const tags of Object.values(groups)) {
      tags.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    }
  }
  function canonical(groups) {
    const names = Object.keys(groups).sort();
    return JSON.stringify(names.map((name) => [name, [...groups[name]].sort()]));
  }
  function byName(groups) {
    return new Map(
      Object.entries(uniteGroups(Object.entries(groups))).map(([name, tags]) => [
        name.toLowerCase(),
        { name, tags }
      ])
    );
  }
  function sameGroups(a, b) {
    return canonical(a) === canonical(b);
  }
  function mergeGroups(base, mine, theirs) {
    if (sameGroups(base, theirs)) return mine;
    const merged = emptyGroups();
    const [before, here, saved] = [base, mine, theirs].map(byName);
    for (const key of new Set([...saved.keys(), ...here.keys()])) {
      const was = before.get(key);
      const now = here.get(key);
      const other = saved.get(key);
      const wasIn = (tag) => was?.tags.includes(tag) ?? false;
      const kept = (other?.tags ?? []).filter(
        (tag) => !wasIn(tag) || now?.tags.includes(tag)
      );
      const added = (now?.tags ?? []).filter((tag) => !wasIn(tag));
      const tags = [... new Set([...kept, ...added])];
      const isRespelled = was && now && was.name !== now.name;
      const { name } = isRespelled ? now : other ?? now;
      if (tags.length > 0) merged[name] = tags;
    }
    return merged;
  }
  function isRow(value, numbers, texts) {
    if (typeof value !== "object" || value === null) return false;
    const row = value;
    return numbers.every((name) => Number.isSafeInteger(row[name])) && texts.every((name) => typeof row[name] === "string");
  }
  function totalsFrom(value) {
    const names = ["people", "posts", "changes", "saves", "uploads"];
    return isRow(value, names, []) ? value : null;
  }
  function overviewFrom(body) {
    const row = (name, ...numbers) => isRow(body[name], numbers, []);
    const rows = (name, numbers, texts = []) => {
      const list = body[name];
      return Array.isArray(list) && list.every((x) => isRow(x, numbers, texts));
    };
    const isGood = typeof body["frozen"] === "boolean" && totalsFrom(body["total"]) !== null && row("period", "people", "newcomers", "posts", "changes") && rows("daily", ["saves", "uploads", "reverts", "people"], ["day"]) && rows("top_users", ["user_id", "saves", "uploads"]) && rows("top_posts", ["post_id", "changes", "people"]) && rows("latest", ["post_id", "posts", "user_id", "created_at"], ["cause"]);
    if (!isGood) return null;
    const { top_users: topUsers, top_posts: topPosts, ...rest } = body;
    return { ...rest, topUsers, topPosts };
  }
  const LIMITS = {
    groups: 50,
    name: 64,
tag: 170,
    bytes: 32 * 1024,
uploadPosts: 50,
uploadBytes: 50 * 5 * 1024,
uploadOverhead: 64,
    uploadsPerDay: 5e3,
historyPage: 20
  };
  function isTag(tag) {
    return typeof tag === "string" && tag.length > 0 && tag.length <= LIMITS.tag && !/[\s\p{Cc}]/u.test(tag) && tag === tag.toLowerCase();
  }
  function checkSize(groups) {
    const count = Object.keys(groups).length;
    if (count > LIMITS.groups) return { ok: false, detail: "too_many_groups" };
    const text = JSON.stringify(groups);
    return new TextEncoder().encode(text).byteLength > LIMITS.bytes ? { ok: false, detail: "too_large" } : { ok: true, groups, text };
  }
  function checkGroups(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { ok: false, detail: "not_groups" };
    }
    const groups = [];
    for (const [name, tags] of Object.entries(value)) {
      if (!GROUP_NAME.test(name) || name.length > LIMITS.name) {
        return { ok: false, detail: `name: ${name.slice(0, LIMITS.name)}` };
      }
      if (!Array.isArray(tags)) return { ok: false, detail: `tags: ${name}` };
      const wrong = tags.findIndex((tag) => !isTag(tag));
      if (wrong !== -1) {
        const tag = String(tags[wrong]).slice(0, LIMITS.tag);
        return { ok: false, detail: `tag: ${tag}` };
      }
      if (tags.length > 0) groups.push([name, tags]);
    }
    return checkSize(uniteGroups(groups));
  }
  const OUTCOMES = ["applied", "kept", "same", "done", "invalid"];
  function chooseUploads(old, rows) {
    const found = {
      posts: [],
      imported: 0,
      isPrivate: 0,
      broken: 0
    };
    for (const row of rows.values()) {
      if (row.hold?.why === "private") found.isPrivate++;
    }
    for (const [postId, { groups, isImported }] of old) {
      const row = rows.get(postId);
      if (row?.isOldSent || row?.isOldReplaced) continue;
      if (isImported) {
        found.imported++;
        continue;
      }
      const checked = checkGroups(groups);
      if (checked.ok) found.posts.push({ postId, groups: checked.groups });
      else found.broken++;
    }
    return found;
  }
  function packUploads(posts) {
    const encoder = new TextEncoder();
    const batches = [];
    let bytes = Infinity;
    for (const post of posts) {
      const size = encoder.encode(JSON.stringify(post.groups)).byteLength + LIMITS.uploadOverhead;
      const last = batches.at(-1);
      if (!last || last.length === LIMITS.uploadPosts || bytes + size > LIMITS.uploadBytes) {
        batches.push([post]);
        bytes = LIMITS.uploadOverhead + size;
      } else {
        last.push(post);
        bytes += size;
      }
    }
    return batches;
  }
  function afterUpload(row, groups, outcome) {
    const isKnown = outcome === "applied" && (row.server?.version ?? 0) === 0;
    return {
      ...row,
      server: isKnown ? { version: 1, groups } : row.server,
      isOldSent: true
    };
  }
  const GROUPS_ORIGIN = "https://groupingtags-api.akaringop.workers.dev";
  const SIGN_IN_ORIGIN = "https://hit-api.akaringop.workers.dev";
  const TIMEOUT_MS = 5e3;
  const UPLOAD_TIMEOUT_MS = 2e4;
  const SIGN_IN_TIMEOUT_MS = 2e4;
  function request(method, url, timeout, body, token) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return new Promise((resolve) => {
      const noAnswer = () => resolve({ status: 0, body: {} });
      _GM_xmlhttpRequest({
        method,
        url,
        headers,
        data: body && JSON.stringify(body),
        timeout,
anonymous: true,
        onload: ({ status, responseText }) => {
          let parsed;
          try {
            parsed = JSON.parse(responseText);
          } catch {
          }
          const isObject = typeof parsed === "object" && parsed !== null;
          resolve({
            status,
            body: isObject ? parsed : {},
            list: Array.isArray(parsed) ? parsed : void 0
          });
        },
        onerror: noAnswer,
        ontimeout: noAnswer,
        onabort: noAnswer
      });
    });
  }
  function stateFrom(value) {
    if (typeof value !== "object" || value === null) return null;
    const { version, groups } = value;
    const checked = checkGroups(groups);
    if (!Number.isSafeInteger(version) || !checked.ok) return null;
    return { version, groups: checked.groups };
  }
  async function fetchState(postId) {
    const url = `${GROUPS_ORIGIN}/v1/posts/${postId}`;
    const { status, body } = await request("GET", url, TIMEOUT_MS);
    return status === 200 ? stateFrom(body) : null;
  }
  async function sendGroups(postId, base, groups, token) {
    const url = `${GROUPS_ORIGIN}/v1/posts/${postId}/groups`;
    const answer = await request("POST", url, TIMEOUT_MS, { base, groups }, token);
    const { status, body } = answer;
    return { ...answer, state: stateFrom(status === 200 ? body : body["state"]) };
  }
  function entryFrom(value) {
    const { id, version, user_id: userId, cause, created_at: createdAt } = value;
    const checked = checkGroups(value["groups"]);
    const isGood = checked.ok && [id, userId, createdAt].every(Number.isSafeInteger) && (version === null || Number.isSafeInteger(version)) && ["save", "upload", "revert"].includes(cause);
    return isGood ? {
      id,
      version,
      userId,
      cause,
      createdAt,
      groups: checked.groups
    } : null;
  }
  async function fetchHistory(postId, before) {
    const query = before === null ? "" : `?before=${before}`;
    const url = `${GROUPS_ORIGIN}/v1/posts/${postId}/history${query}`;
    const { status, list } = await request("GET", url, TIMEOUT_MS);
    if (status !== 200 || !list) return null;
    const entries = list.map((value) => entryFrom(value));
    if (entries.includes(null)) return null;
    return {
      entries,
      isLast: list.length < LIMITS.historyPage
    };
  }
  async function fetchTotals() {
    const url = `${GROUPS_ORIGIN}/v1/stats`;
    const { status, body } = await request("GET", url, TIMEOUT_MS);
    return status === 200 ? totalsFrom(body) : null;
  }
  function askAdmin(route, token, body) {
    const url = `${GROUPS_ORIGIN}/v1/admin/${route}`;
    const method = body ? "POST" : "GET";
    return request(method, url, UPLOAD_TIMEOUT_MS, body, token);
  }
  function outcomesFrom(value) {
    if (!Array.isArray(value)) return null;
    const outcomes = new Map();
    for (const { post_id: id, outcome } of value) {
      const known2 = OUTCOMES.find((name) => name === outcome);
      if (!Number.isSafeInteger(id) || !known2) return null;
      outcomes.set(id, known2);
    }
    return outcomes;
  }
  async function sendUploads(uploads, token) {
    const posts = uploads.map(({ postId, groups }) => ({ post_id: postId, groups }));
    const answer = await request(
      "POST",
      `${GROUPS_ORIGIN}/v1/uploads`,
      UPLOAD_TIMEOUT_MS,
      { posts },
      token
    );
    const isTaken = answer.status === 200;
    return {
      ...answer,
      outcomes: isTaken ? outcomesFrom(answer.body["posts"]) : null
    };
  }
  function askSignIn(route, body) {
    const url = `${SIGN_IN_ORIGIN}/v1/auth/${route}`;
    return request("POST", url, SIGN_IN_TIMEOUT_MS, body);
  }
  function makeButton(text, kind) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = kind === "primary" ? "button-primary button-sm" : "button-outline-primary button-sm";
    el.textContent = text;
    return el;
  }
  let made = 0;
  function makeDialog(heading, texts) {
    const dialog = document.createElement("dialog");
    dialog.className = "grouping-tags-dialog";
    const title = document.createElement("h2");
    title.id = `grouping-tags-dialog-title-${++made}`;
    title.textContent = heading;
    dialog.setAttribute("aria-labelledby", title.id);
    const body = document.createElement("div");
    const status = document.createElement("p");
    status.className = "grouping-tags-dialog-status";
    status.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "grouping-tags-dialog-actions";
    dialog.append(title, body, status, actions);
    const setTexts = (paragraphs) => {
      body.replaceChildren(
        ...paragraphs.map((text) => {
          const p = document.createElement("p");
          p.textContent = text;
          return p;
        })
      );
    };
    setTexts(texts);
    return {
      dialog,
      title,
      body,
      setTexts,
      setStatus: (text, isError = false) => {
        status.textContent = text;
        status.classList.toggle("gt-error", isError);
      },
      actions
    };
  }
  const ATTEMPTS = [
    [3, 60 * 60 * 1e3],
    [6, 24 * 60 * 60 * 1e3]
  ];
  const DAY_MS = ATTEMPTS[1][1];
  const ATTEMPTS_KEY = "grouping_tags_verify_attempts";
  const RETRY_MS$1 = [2e3, 5e3, 15e3];
  const PASSING = new Set([
    "dmail_limit",
    "dmail_failed",
    "danbooru_unavailable",
    "no_answer",
    "challenge_expired",
    "invalid_challenge",
    "too_many_attempts"
  ]);
  const CODE = /^[\w.-]{1,200}$/;
  const tokenKey = (userId) => `grouping_tags_token.${userId}`;
  const privateKey = (userId) => `grouping_tags_private.${userId}`;
  function getViewerId() {
    const id = Number(document.body.dataset["currentUserId"]);
    return Number.isInteger(id) && id > 0 ? id : null;
  }
  function savedOf(userId) {
    const saved = _GM_getValue(tokenKey(userId), null);
    if (typeof saved?.verifiedAt !== "number") return null;
    return saved.expiresAt > Date.now() / 1e3 + 60 ? saved : null;
  }
  function storedToken(userId) {
    return savedOf(userId)?.token ?? null;
  }
  function isAdmin(userId) {
    return savedOf(userId)?.isAdmin === true;
  }
  const FRESH_MS = 23.5 * 60 * 60 * 1e3;
  function freshToken(userId) {
    const saved = savedOf(userId);
    return saved && Date.now() - saved.verifiedAt < FRESH_MS ? saved.token : null;
  }
  function noteStale(userId) {
    const saved = savedOf(userId);
    if (saved) _GM_setValue(tokenKey(userId), { ...saved, verifiedAt: 0 });
  }
  function dropToken(userId, token) {
    if (storedToken(userId) === token) _GM_deleteValue(tokenKey(userId));
  }
  function keepsPrivate(userId) {
    return _GM_getValue(privateKey(userId), false);
  }
  function setKeepsPrivate(userId, keeps) {
    if (keeps) _GM_setValue(privateKey(userId), true);
    else _GM_deleteValue(privateKey(userId));
  }
  function recentAttempts() {
    const now = Date.now();
    return _GM_getValue(ATTEMPTS_KEY, []).filter((t) => now - t < DAY_MS);
  }
  function attemptWait() {
    const now = Date.now();
    const times = recentAttempts().sort((a, b) => a - b);
    const waits = ATTEMPTS.map(([max, span]) => {
      const inSpan = times.filter((t) => now - t < span);
      return inSpan.length < max ? 0 : inSpan[inSpan.length - max] + span - now;
    });
    return Math.max(0, ...waits);
  }
  function formatDay(seconds) {
    return new Date(seconds * 1e3).toISOString().slice(0, 10);
  }
  function blockMessage(body) {
    const { reason, expires_at: end } = body;
    const why = typeof reason === "string" ? ` (${reason})` : "";
    const until = Number.isInteger(end) ? `until ${formatDay(end)}` : "until lifted";
    return `your account is blocked from sharing${why}, ${until}`;
  }
  const MESSAGES = {
    not_logged_in: "Danbooru refused to send the DMail. Check that you are logged in and that your account can send DMails.",
    dmail_limit: "Danbooru's DMail limit was reached. Try again in a few minutes.",
    dmail_failed: "The DMail could not be sent. Try again later.",
    danbooru_unavailable: "The server could not reach Danbooru. Try again later.",
    no_answer: "The server did not answer. Try again later.",
    challenge_expired: "The code expired before it was checked. Start again.",
    invalid_challenge: "The code was not valid. Start again.",
    dmail_rejected: "The DMail did not match. Please report this on GitHub.",
    unreadable: "The answer of the server could not be read.",
    too_many_attempts: "Too many attempts. Try again later."
  };
  function messageOf(error, body) {
    if (error === "account_too_new") {
      const from = body["eligible_at"];
      const rule = "Accounts can share groups seven days after sign-up.";
      return Number.isInteger(from) ? `${rule} Yours can from ${formatDay(from)}.` : rule;
    }
    if (error === "blocked") {
      const message = blockMessage(body);
      return `${message[0].toUpperCase()}${message.slice(1)}.`;
    }
    return MESSAGES[error] ?? `The verification failed (${error}).`;
  }
  function failure(error, body = {}) {
    return { error: messageOf(error, body), isPassing: PASSING.has(error) };
  }
  function failureOf({ status, body }) {
    const error = status === 0 ? "no_answer" : String(body["error"] ?? status);
    return failure(error, body);
  }
  function danbooruFetch(path, init) {
    const pageFetch = typeof content !== "undefined" && typeof content?.fetch === "function" ? content.fetch.bind(content) : fetch;
    const csrf = document.querySelector(
      'meta[name="csrf-token"]'
    );
    return pageFetch(`${location.origin}${path}`, {
      credentials: "same-origin",
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-CSRF-Token": csrf?.content ?? ""
      }
    });
  }
  async function sendDmail(userId, code) {
    try {
      const res = await danbooruFetch("/dmails.json", {
        method: "POST",
        body: JSON.stringify({
          dmail: {
            to_id: userId,
            title: "Grouping Tags verification",
            body: `This DMail verifies your account for the Grouping Tags userscript. It is moved to your deleted DMails right after the check.

hit-verify:${code}`
          }
        })
      });
      if (res.status === 429) return failure("dmail_limit");
      if (res.status === 401 || res.status === 403 || res.redirected) {
        return failure("not_logged_in");
      }
      const dmail = res.ok ? await res.json() : null;
      if (Number.isInteger(dmail?.id) && typeof dmail?.key === "string") {
        return dmail;
      }
    } catch (error) {
      console.error("GroupingTags: the DMail could not be sent", error);
    }
    return failure("dmail_failed");
  }
  async function runVerification(userId, progress) {
    progress("Getting a one-time code…");
    const challenge = await askSignIn("challenge", { user_id: userId });
    if (challenge.status !== 200) return failureOf(challenge);
    const code = challenge.body["challenge"];
    if (typeof code !== "string" || !CODE.test(code)) {
      return failure("invalid_challenge");
    }
    progress("Sending the DMail to yourself…");
    _GM_setValue(ATTEMPTS_KEY, [...recentAttempts(), Date.now()]);
    const dmail = await sendDmail(userId, code);
    if ("error" in dmail) return dmail;
    try {
      progress("Checking the DMail…");
      const proof = { challenge: code, dmail_id: dmail.id, dmail_key: dmail.key };
      let answer = await askSignIn("verify", proof);
      for (const wait2 of RETRY_MS$1) {
        if (answer.status !== 0 && answer.status !== 502) break;
        progress("Danbooru is slow to answer, trying again…");
        await new Promise((resolve) => setTimeout(resolve, wait2));
        answer = await askSignIn("verify", proof);
      }
      if (answer.status !== 200) return failureOf(answer);
      const { token, role, expires_at: expiresAt } = answer.body;
      if (typeof token !== "string" || !Number.isInteger(expiresAt)) {
        return failure("unreadable");
      }
      const saved = {
        token,
        expiresAt,
        isAdmin: role === "admin",
        verifiedAt: Date.now()
      };
      _GM_setValue(tokenKey(userId), saved);
      return { token };
    } finally {
      danbooruFetch(`/dmails/${dmail.id}.json`, {
        method: "PUT",
        body: JSON.stringify({ dmail: { is_deleted: true } }),
        keepalive: true
      }).catch(
        (error) => console.error("GroupingTags: the DMail was not deleted", error)
      );
    }
  }
  const WORDS = {
    share: {
      title: "Share your groups?",
      verify: "Verify and share",
      text: "Groups are shared: everyone who uses Grouping Tags sees them and can change them. What you change is kept in a public history with your Danbooru user id.",
      done: "Account verified. Groups you change are shared from now on."
    },
    restore: {
      title: "Verify your account",
      verify: "Verify",
      text: "Everyone who uses Grouping Tags sees the groups you restore. The change is kept in a public history with your Danbooru user id.",
      done: "Account verified. Groups you change are shared from now on."
    },
    admin: {
      title: "Verify your account",
      verify: "Verify",
      text: "The admin tools need a verification from the last 24 hours.",
      done: "Account verified."
    }
  };
  const DMAIL = "To verify your account, the script sends one DMail from you to yourself.";
  const HOW = [
    "The DMail has a one-time code. The server checks it, and the script moves the DMail to your deleted ones. If you get emails for new DMails, Danbooru also emails you a copy.",
    "The server gets the code and nothing else: no password, no API key, no cookie. You stay verified in this browser for 90 days."
  ];
  const KEEP = '"Keep in this browser only" saves your groups for you alone, until you share them. "Cancel" goes back without saving.';
  function paragraph(text) {
    const p = document.createElement("p");
    p.textContent = text;
    return p;
  }
  function howItWorks() {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "How the verification works";
    details.append(summary, ...HOW.map(paragraph));
    return details;
  }
  function formatWait(ms) {
    const minutes = Math.ceil(ms / 6e4);
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
    const hours = Math.ceil(minutes / 60);
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  function tellFailure({ error, isPassing }) {
    if (isPassing) showToast(`Not verified yet. ${error}`, "warn");
    else showToast(`Not verified. ${error}`, "error");
  }
  function openDialog$1(userId, purpose) {
    const { dialog, body, setStatus, actions } = makeDialog(WORDS[purpose].title, [
      WORDS[purpose].text,
      DMAIL
    ]);
    body.append(howItWorks());
    if (purpose === "share") body.append(paragraph(KEEP));
    const verify = makeButton(WORDS[purpose].verify, "primary");
    const keep = makeButton("Keep in this browser only", "outline");
    const cancel = makeButton("Cancel", "outline");
    cancel.autofocus = true;
    actions.append(cancel, ...purpose === "share" ? [keep] : [], verify);
    const checkWait = (before = "") => {
      const wait2 = attemptWait();
      if (wait2 === 0) return;
      verify.remove();
      setStatus(
        `${before} You have tried several times already. Try again in ${formatWait(wait2)}.`.trim(),
        true
      );
    };
    checkWait();
    let choice = "cancel";
    let running = null;
    const closeWith = (chosen) => {
      choice = chosen;
      dialog.close();
    };
    keep.addEventListener("click", (e) => e.isTrusted && closeWith("keep"));
    cancel.addEventListener("click", () => closeWith("cancel"));
    verify.addEventListener("click", async (e) => {
      if (!e.isTrusted) return;
      for (const el of [verify, keep, cancel]) el.disabled = true;
      running = runVerification(userId, (text) => setStatus(text));
      const result = await running;
      running = null;
      if (!dialog.open) return;
      if ("token" in result) {
        closeWith(result);
        return;
      }
      for (const el of [verify, keep, cancel]) el.disabled = false;
      verify.textContent = "Try again";
      setStatus(result.error, true);
      tellFailure(result);
      checkWait(result.error);
    });
    return new Promise((resolve) => {
      dialog.addEventListener("cancel", (e) => {
        if (running) e.preventDefault();
      });
      dialog.addEventListener("close", () => {
        dialog.remove();
        if (!running) {
          resolve(choice);
          return;
        }
        void running.then((result) => {
          if ("token" in result) {
            resolve(result);
            return;
          }
          tellFailure(result);
          resolve("cancel");
        });
      });
      document.body.append(dialog);
      dialog.showModal();
    });
  }
  let asking = null;
  function askToSignIn(userId, purpose = "share") {
    asking ??= openDialog$1(userId, purpose).then((choice) => {
      if (choice !== "cancel") setKeepsPrivate(userId, choice === "keep");
      if (typeof choice === "object") {
        showToast(WORDS[purpose].done, "success", { isCarried: true });
      }
      return choice;
    }).finally(() => {
      asking = null;
    });
    return asking;
  }
  async function tokenFor(userId, purpose) {
    const stored = purpose === "admin" ? freshToken : storedToken;
    if (purpose === "admin" && !storedToken(userId)) return null;
    if (!stored(userId)) await askToSignIn(userId, purpose);
    return stored(userId);
  }
  async function ask(adminId, route, body) {
    const token = await tokenFor(adminId, "admin");
    if (!token) return "your account was not verified";
    const answer = await askAdmin(route, token, body);
    const error = answer.body["error"];
    if (answer.status === 200) return answer;
    if (error === "fresh_token_required") {
      noteStale(adminId);
      return "your verification is older than a day. Try again to verify";
    }
    if (answer.status === 401) {
      dropToken(adminId, token);
      return "your account has to be verified again";
    }
    if (error === "not_admin") return "your account is not an admin";
    return "the server did not answer";
  }
  async function revertUser(adminId, { userId, since }, isDryRun, progress) {
    const done = { posts: 0, tooLarge: 0 };
    let cursor = 0;
    do {
      const answer = await ask(adminId, "reverts", {
        user_id: userId,
        since,
        cursor,
        dry_run: isDryRun
      });
      if (typeof answer === "string") return answer;
      const { posts, too_large: tooLarge, cursor: next } = answer.body;
      const isLater = Number.isSafeInteger(next) && Number(next) > Number(cursor);
      if (!Array.isArray(posts) || !(next === null || isLater)) {
        return "the answer of the server could not be read";
      }
      done.posts += posts.length;
      if (Array.isArray(tooLarge)) done.tooLarge += tooLarge.length;
      cursor = next;
      progress(done.posts);
    } while (cursor !== null);
    return done;
  }
  function openFreezeDialog(adminId, on, onDone) {
    const { dialog, setStatus, actions } = makeDialog(
      on ? "Stop all changes?" : "Allow changes again?",
      [
        on ? "Nobody but an admin can change or share groups until you allow it again. Everyone still sees them, and changes wait in the browsers they were made in." : "Everyone can change and share groups again."
      ]
    );
    const cancel = makeButton("Cancel", "outline");
    const go = makeButton(on ? "Stop all changes" : "Allow changes", "primary");
    actions.append(cancel, go);
    cancel.addEventListener("click", () => dialog.close());
    go.addEventListener("click", async (e) => {
      if (!e.isTrusted) return;
      go.disabled = true;
      const answer = await ask(adminId, "freeze", { on });
      go.disabled = false;
      if (typeof answer === "string") {
        setStatus(`Not done: ${answer}.`, true);
        return;
      }
      dialog.close();
      showToast(
        on ? "All changes are stopped." : "Changes are allowed again.",
        "success"
      );
      onDone?.();
    });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }
  function addAdminCommands(viewerId) {
    if (viewerId === null || !isAdmin(viewerId)) return;
    _GM_registerMenuCommand(
      "Admin: stop all changes…",
      () => openFreezeDialog(viewerId, true)
    );
    _GM_registerMenuCommand(
      "Admin: allow changes…",
      () => openFreezeDialog(viewerId, false)
    );
  }
  function diffGroups(before, after) {
    const changes = [];
    const names = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const name of names) {
      const old = before[name] ?? [];
      const now = after[name] ?? [];
      const added = now.filter((tag) => !old.includes(tag));
      const removed = old.filter((tag) => !now.includes(tag));
      if (added.length + removed.length === 0) continue;
      const kind = old.length === 0 ? "new" : now.length === 0 ? "gone" : "changed";
      changes.push({ name, kind, added, removed });
    }
    return changes;
  }
  function describeEntries(entries, isComplete) {
    const described = [];
    for (const [i, entry] of entries.entries()) {
      let before = emptyGroups();
      if (entry.version !== null && entry.version > 1) {
        const previous = entries.slice(i + 1).find((e) => e.version !== null);
        if (!previous && !isComplete) break;
        before = previous?.groups ?? before;
      }
      described.push({ entry, changes: diffGroups(before, entry.groups) });
    }
    return described;
  }
  const known = new Map();
  let unnamed = new Map();
  function showUser(link, user) {
    link.textContent = user.name;
    const level = user.level_string;
    if (typeof level === "string" && /^[a-z]+$/i.test(level)) {
      link.classList.add(`user-${level.toLowerCase()}`);
    }
  }
  async function nameLinks() {
    const asked = unnamed;
    unnamed = new Map();
    const query = new URLSearchParams({
      "search[id]": [...asked.keys()].join(","),
      only: "id,name,level_string",
      limit: String(asked.size)
    });
    try {
      const res = await fetch(`/users.json?${query}`);
      const users = res.ok ? await res.json() : null;
      if (!Array.isArray(users)) return;
      for (const user of users) {
        if (typeof user?.name !== "string") continue;
        known.set(user.id, user);
        for (const link of asked.get(user.id) ?? []) showUser(link, user);
      }
    } catch (error) {
      console.warn("GroupingTags: no user names", error);
    }
  }
  function userLink(userId) {
    const link = document.createElement("a");
    link.href = `/users/${userId}`;
    link.textContent = `user #${userId}`;
    const user = known.get(userId);
    if (user) {
      showUser(link, user);
    } else {
      if (unnamed.size === 0) setTimeout(nameLinks, 0);
      unnamed.set(userId, [...unnamed.get(userId) ?? [], link]);
    }
    return link;
  }
  const timeOf = ({ createdAt }) => formatTime(createdAt);
  function changeList(changes) {
    const list = element("ul", "grouping-tags-changes");
    for (const { name, kind, added, removed } of changes) {
      const line = element("li", "", element("b", "", name));
      if (kind === "new") line.append(" (new)");
      if (kind === "gone") line.append(" (removed)");
      for (const tag of added) line.append(" ", element("ins", "", `+${tag}`));
      for (const tag of removed) line.append(" ", element("del", "", `−${tag}`));
      list.append(line);
    }
    return list;
  }
  function noteOf({ version, cause }, isNow) {
    const notes = [
      version === null ? "old groups, not shown" : cause === "upload" && "old groups",
      cause === "revert" && "taken back by an admin",
      isNow && "now"
    ].filter(Boolean);
    return notes.map((note) => ` · ${note}`).join("");
  }
  class HistoryWindow {
    constructor(posts) {
      this.posts = posts;
      const { dialog, body, actions } = this.parts;
      dialog.classList.add("grouping-tags-wide");
      const close = makeButton("Close", "outline");
      close.addEventListener("click", () => dialog.close());
      this.older.addEventListener("click", () => void this.readOlder());
      body.append(this.list);
      actions.append(close);
      dialog.addEventListener("close", () => dialog.remove());
      document.body.append(dialog);
      dialog.showModal();
      void this.start("");
    }
    parts = makeDialog("Tag groups history", []);
    list = element("ol", "grouping-tags-history");
    older = makeButton("Older", "outline");
    viewerId = getViewerId();
    entries = [];
    isComplete = false;
    state = null;
async start(done) {
      this.parts.setStatus("Loading…");
      const { postId } = this.posts;
      const [state, page] = await Promise.all([
        fetchState(postId),
        fetchHistory(postId, null)
      ]);
      if (!state || !page) {
        const text = "The history could not be loaded. Try again later.";
        this.parts.setStatus(`${done} ${text}`.trim(), true);
        return;
      }
      this.state = state;
      this.entries = [];
      const isEmpty = page.entries.length === 0;
      const none = "Nobody made groups on this post yet.";
      await this.take(page, isEmpty ? none : done);
    }
    async readOlder() {
      this.older.disabled = true;
      const last = this.entries.at(-1).id;
      const page = await fetchHistory(this.posts.postId, last);
      this.older.disabled = false;
      if (page) await this.take(page, "");
      else this.parts.setStatus("The server did not answer. Try again.", true);
    }
async take(page, status) {
      this.entries.push(...page.entries);
      this.isComplete = page.isLast;
      this.parts.setStatus(status);
      const described = describeEntries(this.entries, this.isComplete);
      if (this.isComplete) this.older.remove();
      else this.parts.actions.prepend(this.older);
      this.list.replaceChildren(...described.map((item) => this.draw(item)));
      if (described.length === 0 && !this.isComplete) await this.readOlder();
    }
    draw({ entry, changes }) {
      const isNow = entry.version === this.state?.version;
      const head = element(
        "div",
        "grouping-tags-history-head",
        userLink(entry.userId),
        ` · ${timeOf(entry)}${noteOf(entry, isNow)}`
      );
      const item = element("li", "", head, changeList(changes));
      const buttons = element("div", "grouping-tags-history-buttons");
      const { viewerId } = this;
      if (viewerId === null) return item;
      if (!sameGroups(entry.groups, this.state?.groups ?? {})) {
        const restore = makeButton("Restore…", "outline");
        restore.addEventListener(
          "click",
          () => this.askToRestore(item, entry, viewerId)
        );
        buttons.append(restore);
      }
      const isOthers = entry.userId !== viewerId && entry.cause !== "revert";
      if (isAdmin(viewerId) && isOthers) {
        const revert = makeButton("Revert since…", "outline");
        revert.addEventListener(
          "click",
          () => void this.askToRevert(item, entry, viewerId)
        );
        const block = element("a", "", `Block user #${entry.userId}…`);
        block.href = BLOCKS_PAGE;
        block.target = "_blank";
        block.title = "The admin page of Highlight Important Tags, for both";
        buttons.append(revert, block);
      }
      if (buttons.children.length > 0) item.append(buttons);
      return item;
    }
question(item) {
      this.list.querySelector(".grouping-tags-question")?.remove();
      const text = element("div", "");
      const cancel = makeButton("Cancel", "outline");
      const buttons = element("div", "grouping-tags-history-buttons", cancel);
      const box = element("div", "grouping-tags-question", text, buttons);
      cancel.addEventListener("click", () => box.remove());
      item.append(box);
      const offer = (label, run) => {
        const go = makeButton(label, "primary");
        go.addEventListener("click", (e) => {
          if (!e.isTrusted) return;
          go.disabled = true;
          cancel.disabled = true;
          run().catch((error) => reportStoreError("save", error)).finally(() => {
            go.disabled = false;
            cancel.disabled = false;
          });
        });
        buttons.append(go);
        box.scrollIntoView({ block: "nearest" });
      };
      return { box, text, offer };
    }
    askToRestore(item, entry, viewerId) {
      const state = this.state;
      const { text, offer } = this.question(item);
      text.append(
        `The groups go back to how they were on ${timeOf(entry)}:`,
        changeList(diffGroups(state.groups, entry.groups))
      );
      offer("Restore", async () => {
        const token = await tokenFor(viewerId, "restore");
        if (!token) return;
        const outcome = await this.posts.restore(state.version, entry, token);
        if (outcome.kind === "not-shared") {
          this.parts.setStatus(`Not restored: ${outcome.message}.`, true);
        } else {
          await this.start("The groups were restored.");
        }
      });
    }
    async askToRevert(item, entry, adminId) {
      const { box, text, offer } = this.question(item);
      const { setStatus } = this.parts;
      const revert = { userId: entry.userId, since: entry.createdAt };
      const since = `since ${timeOf(entry)}`;
      const counted = (posts) => {
        text.textContent = `Counting: ${posts} posts so far…`;
      };
      counted(0);
      const found = await revertUser(adminId, revert, true, counted);
      if (typeof found === "string") {
        box.remove();
        setStatus(`Nothing was taken back: ${found}.`, true);
        return;
      }
      const count = countOf(found.posts);
      const left = leftOut(found.tooLarge);
      if (found.posts === 0) {
        text.textContent = `There is nothing to take back ${since}.${left}`;
        return;
      }
      text.replaceChildren(
        "Takes back what ",
        userLink(entry.userId),
        ` changed ${since}, on ${count}. What others changed later stays.${left}`
      );
      offer(`Revert ${count}`, async () => {
        let soFar = 0;
        const result = await revertUser(adminId, revert, false, (done) => {
          soFar = done;
          setStatus(`${done} of ${count}`);
        });
        await this.posts.reread();
        await this.start(
          typeof result === "string" ? `Stopped after ${soFar} of ${count}: ${result}.` : `Taken back on ${countOf(result.posts)}.${leftOut(result.tooLarge)}`
        );
      });
    }
  }
  const countOf = (posts) => `${posts} ${posts === 1 ? "post" : "posts"}`;
  function leftOut(posts) {
    if (posts === 0) return "";
    return ` ${countOf(posts)} ${posts === 1 ? "stays as it is" : "stay as they are"}: with what others added since, the groups would be too many.`;
  }
  function addHistoryLink(posts) {
    const list = document.querySelector("#post-history ul");
    if (!list) return null;
    const link = document.createElement("a");
    link.href = "#";
    link.textContent = "Tag groups";
    link.addEventListener("click", (e) => {
      e.preventDefault();
      new HistoryWindow(posts);
    });
    const item = document.createElement("li");
    item.id = "post-history-tag-groups";
    item.append(link);
    list.append(item);
    return item;
  }
  function emptyRow() {
    return { server: null, mine: null, hold: null, isOldReplaced: false };
  }
  function copyOf(groups) {
    return uniteGroups(Object.entries(groups));
  }
  function withoutEmpty(groups) {
    const kept = emptyGroups();
    for (const [name, tags] of Object.entries(groups)) {
      if (tags.length > 0) kept[name] = tags;
    }
    return kept;
  }
  function showsOld(row, old) {
    const isNewToServer = (row.server?.version ?? 0) === 0;
    return old !== null && !row.mine && isNewToServer && !row.isOldReplaced;
  }
  function viewOf(row, old) {
    if (row.mine) {
      return { groups: copyOf(row.mine), hold: row.hold, isOld: false };
    }
    if (showsOld(row, old)) {
      return { groups: copyOf(old.groups), hold: null, isOld: !row.isOldSent };
    }
    const groups = copyOf(row.server?.groups ?? emptyGroups());
    return { groups, hold: null, isOld: false };
  }
  function changeRow(row, old, change, hold) {
    const { groups: before } = viewOf(row, old);
    const after = withoutEmpty(change(copyOf(before)));
    if (sameGroups(before, after)) return row;
    const isShared = sameGroups(after, row.server?.groups ?? emptyGroups());
    return {
      server: row.server,
      mine: isShared ? null : after,
      hold: isShared ? null : hold,

isOldReplaced: row.isOldReplaced || showsOld(row, old)
    };
  }
  function takeAnswer(row, state, known2, sent) {
    const version = row.server?.version ?? 0;
    if (state.version < version && version !== known2) return row;
    if (row.isOldSent && state.version === 0) {
      row = { ...row, isOldSent: false };
    }
    const base = sent ?? row.server?.groups ?? emptyGroups();
    const mine = row.mine && mergeGroups(base, row.mine, state.groups);
    if (!mine || sameGroups(mine, state.groups)) {
      return { ...row, server: state, mine: null, hold: null };
    }
    return { ...row, server: state, mine };
  }
  const OLD = { database: "GroupingTagsDB", name: "post_tags" };
  const SHARED = { database: "GroupingTagsShared", name: "posts" };
  const opened = new Map();
  function open(store) {
    const before = opened.get(store);
    if (before) return before;
    const opening = new Promise((resolve, reject) => {
      const request2 = indexedDB.open(store.database, 1);
      request2.onupgradeneeded = () => {
        request2.result.createObjectStore(store.name, { keyPath: "postId" });
      };
      request2.onsuccess = () => {
        request2.result.onclose = () => opened.delete(store);
        resolve(request2.result);
      };
      request2.onerror = () => {
        opened.delete(store);
        reject(request2.error);
      };
    });
    opened.set(store, opening);
    return opening;
  }
  async function read(store, postId) {
    const db = await open(store);
    return new Promise((resolve, reject) => {
      const request2 = db.transaction(store.name, "readonly").objectStore(store.name).get(postId);
      request2.onsuccess = () => resolve(request2.result);
      request2.onerror = () => reject(request2.error);
    });
  }
  async function readAll(store) {
    const db = await open(store);
    return new Promise((resolve, reject) => {
      const request2 = db.transaction(store.name, "readonly").objectStore(store.name).getAll();
      request2.onsuccess = () => resolve(request2.result);
      request2.onerror = () => reject(request2.error);
    });
  }
  function oldGroupsOf(row) {
    const groups = emptyGroups();
    for (const [name, tags] of Object.entries(normalizeGroups(row.groups))) {
      if (tags.length > 0) groups[name] = tags;
    }
    if (Object.keys(groups).length === 0) return null;
    return { groups, isImported: row.isImported === true };
  }
  async function readOldGroups(postId) {
    const row = await read(OLD, postId);
    return row ? oldGroupsOf(row) : null;
  }
  async function readAllOld() {
    const all = new Map();
    for (const row of await readAll(OLD)) {
      const old = oldGroupsOf(row);
      if (old) all.set(row.postId, old);
    }
    return all;
  }
  async function countOld() {
    const db = await open(OLD);
    return new Promise((resolve, reject) => {
      const request2 = db.transaction(OLD.name, "readonly").objectStore(OLD.name).count();
      request2.onsuccess = () => resolve(request2.result);
      request2.onerror = () => reject(request2.error);
    });
  }
  async function readAllRows() {
    const rows = await readAll(SHARED);
    return new Map(rows.map((row) => [row.postId, row]));
  }
  async function readRow(postId) {
    return await read(SHARED, postId) ?? emptyRow();
  }
  async function clearOldSent() {
    const db = await open(SHARED);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(SHARED.name, "readwrite");
      const request2 = transaction.objectStore(SHARED.name).openCursor();
      request2.onsuccess = () => {
        const cursor = request2.result;
        if (!cursor) return;
        const { isOldSent, ...row } = cursor.value;
        if (isOldSent && isBlank(row)) cursor.delete();
        else if (isOldSent) cursor.update(row);
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }
  function isBlank(row) {
    return !row.mine && !row.isOldReplaced && !row.isOldSent && (row.server?.version ?? 0) === 0;
  }
  async function updateRow(postId, change) {
    const db = await open(SHARED);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(SHARED.name, "readwrite");
      const store = transaction.objectStore(SHARED.name);
      let after;
      const fail = (error) => reject(error ?? new Error("The groups were not saved."));
      const request2 = store.get(postId);
      request2.onsuccess = () => {
        const before = request2.result ?? emptyRow();
        try {
          after = change(before);
          if (after === before) return;
          if (isBlank(after)) store.delete(postId);
          else store.put({ ...after, postId });
        } catch (error) {
          fail(error);
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(after);
      transaction.onerror = () => fail(transaction.error);
      transaction.onabort = () => fail(transaction.error);
    });
  }
  const NONE_LEFT_KEY = "grouping_tags_none_left_of";
  const NOTHING = { posts: [], imported: 0, isPrivate: 0, broken: 0 };
  async function findOldToShare() {
    const total = await countOld();
    if (total === 0 || _GM_getValue(NONE_LEFT_KEY, 0) === total) return NOTHING;
    const [old, rows] = await Promise.all([readAllOld(), readAllRows()]);
    const found = chooseUploads(old, rows);
    if (found.posts.length === 0) _GM_setValue(NONE_LEFT_KEY, total);
    return found;
  }
  async function forgetOldSent() {
    _GM_deleteValue(NONE_LEFT_KEY);
    await clearOldSent();
  }
  const REQUESTS_AT_ONCE = 15;
  const PAUSE_MS = 2500;
  const TRIES = 3;
  const RETRY_MS = 3e3;
  function wait(ms, signal) {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  async function sendOne(posts, token, signal) {
    for (let tries = 1; ; tries++) {
      const answer = await sendUploads(posts, token);
      const { status, body } = answer;
      const isTooFast = status === 429 && body["limit"] === "requests_per_minute";
      const canRetry = status === 0 || status >= 500 || isTooFast;
      if (!canRetry || tries === TRIES || signal.aborted) return answer;
      const seconds = Number(body["retry_after"]);
      await wait(isTooFast && seconds ? seconds * 1e3 : RETRY_MS, signal);
      if (signal.aborted) return answer;
    }
  }
  function reasonOf({ status, body }) {
    if (status === 401) return "your account has to be verified again";
    if (status === 403) return blockMessage(body);
    if (status === 429) {
      return "the server takes no more today. Share the rest tomorrow";
    }
    if (body["error"] === "writes_frozen") {
      return "the server takes no changes at the moment";
    }
    return "the server did not answer";
  }
  async function shareOld(posts, user, progress, signal) {
    const counts = { applied: 0, kept: 0, same: 0, done: 0, invalid: 0 };
    const batches = packUploads(posts);
    let sent = 0;
    for (const [i, batch] of batches.entries()) {
      if (i > 0 && batches.length > REQUESTS_AT_ONCE) {
        await wait(PAUSE_MS, signal);
      }
      if (signal.aborted) return { counts, stopped: "you stopped it" };
      const answer = await sendOne(batch, user.token, signal);
      const { outcomes } = answer;
      if (!outcomes) {
        if (answer.status === 401) dropToken(user.id, user.token);
        return { counts, stopped: reasonOf(answer) };
      }
      await Promise.all(
        batch.map(async ({ postId, groups }) => {
          const outcome = outcomes.get(postId) ?? "invalid";
          counts[outcome]++;
          if (outcome === "invalid") return;
          await updateRow(postId, (row) => afterUpload(row, groups, outcome));
        })
      );
      sent += batch.length;
      progress(sent);
    }
    return { counts, stopped: null };
  }
  const postsOf = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "post" : "posts"}`;
  function textsBefore(found) {
    const { posts, imported, isPrivate, broken } = found;
    const texts = [
      `This browser has groups of ${postsOf(posts.length)} from before groups were shared. Everyone who uses Grouping Tags will see them and can change them. They are kept in a public history with your Danbooru user id.`,
      "Where a post has other groups by now, those stay, and yours are only in its history. Nothing is deleted from this browser."
    ];
    const leftOut2 = [
      imported && `${postsOf(imported)} with groups another user made`,
      isPrivate && `${postsOf(isPrivate)} you chose to keep in this browser`,
      broken && `${postsOf(broken)} with groups the server does not take`
    ].filter(Boolean);
    if (leftOut2.length > 0) texts.push(`Left out: ${leftOut2.join(", ")}.`);
    if (posts.length > LIMITS.uploadsPerDay) {
      texts.push(
        `The server takes ${postsOf(LIMITS.uploadsPerDay)} a day. The rest can go tomorrow.`
      );
    }
    return texts;
  }
  function textsAfter({ counts }) {
    const { applied, kept, invalid } = counts;
    const there = counts.same + counts.done;
    return [
      applied && `${postsOf(applied)}: everyone sees your groups now.`,
      there && `${postsOf(there)}: the groups were there already.`,
      kept && `${postsOf(kept)}: other groups were there and stay. Yours are in the history.`,
      invalid && `${postsOf(invalid)}: the server did not take the groups.`
    ].filter((text) => Boolean(text));
  }
  function openDialog(found, user) {
    const { posts } = found;
    const { dialog, title, setTexts, setStatus, actions } = makeDialog(
      "Share your old groups?",
      textsBefore(found)
    );
    const close = makeButton("Cancel", "outline");
    const share = makeButton(`Share ${postsOf(posts.length)}`, "primary");
    actions.append(close, share);
    const stop = new AbortController();
    let running = null;
    const run = async () => {
      const bar = document.createElement("progress");
      bar.max = posts.length;
      bar.value = 0;
      bar.setAttribute("aria-label", "Posts shared");
      actions.before(bar);
      share.remove();
      close.textContent = "Stop";
      const progress = (sent) => {
        bar.value = sent;
        setStatus(`${sent} of ${postsOf(posts.length)}`);
      };
      progress(0);
      let result;
      try {
        result = await shareOld(posts, user, progress, stop.signal);
      } catch (error) {
        reportStoreError("save", error);
        dialog.close();
        return;
      }
      const { counts, stopped } = result;
      const through = Object.values(counts).reduce((sum, n) => sum + n, 0);
      const left = `Stopped: ${stopped}. ${postsOf(posts.length - through)} left to share.`;
      if (!dialog.open) {
        if (stopped) showToast(left, "warn");
        else showToast("Your old groups are shared.", "success");
        return;
      }
      bar.remove();
      title.textContent = stopped ? "Not all old groups are shared yet" : "Your old groups are shared";
      setTexts(textsAfter(result));
      setStatus(stopped ? left : "", stopped !== null);
      close.disabled = false;
      close.textContent = "Close";
      close.focus();
    };
    const halt = () => {
      stop.abort();
      close.disabled = true;
      setStatus("Stopping…");
    };
    share.addEventListener("click", (e) => {
      if (!e.isTrusted || running) return;
      running = run().finally(() => {
        running = null;
      });
    });
    close.addEventListener("click", () => running ? halt() : dialog.close());
    dialog.addEventListener("cancel", (e) => {
      if (!running) return;
      e.preventDefault();
      halt();
    });
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => {
        stop.abort();
        dialog.remove();
        void (running ?? Promise.resolve()).then(() => resolve());
      });
      document.body.append(dialog);
      dialog.showModal();
    });
  }
  let isOpen = false;
  async function shareOldGroups(userId) {
    if (isOpen) return;
    isOpen = true;
    try {
      const token = await tokenFor(userId, "share");
      if (!token) return;
      const found = await findOldToShare();
      if (found.posts.length === 0) {
        showToast("There are no old groups left to share.", "success");
        return;
      }
      await openDialog(found, { id: userId, token });
    } catch (error) {
      reportStoreError("read", error);
    } finally {
      isOpen = false;
    }
  }
  const DONE = { kind: "done" };
  function isBlockedNow({ blockedUntil }) {
    if (blockedUntil === void 0) return false;
    return blockedUntil === null || blockedUntil * 1e3 > Date.now();
  }
  function ruleBroken(groups) {
    const checked = checkGroups(groups);
    if (checked.ok) return null;
    const [what, name] = checked.detail.split(": ");
    switch (what) {
      case "too_many_groups":
        return `a post can have ${LIMITS.groups} groups at most`;
      case "too_large":
        return "the groups of this post are too long";
      case "name":
        return `a group's name can have ${LIMITS.name} characters at most: ${name}`;
      default:
        return `this cannot be a tag: ${name}`;
    }
  }
  function refusalOf({ status, body }) {
    switch (status) {
      case 403:
        return blockMessage(body);
      case 422:
        return "together with what others added, the groups are too many or too long";
      case 429:
        return "you reached a limit of the server";
      default:
        return body["error"] === "writes_frozen" ? "the server takes no changes at the moment" : "the server did not take them";
    }
  }
  class PostGroups {
    constructor(postId) {
      this.postId = postId;
    }
groups = emptyGroups();
    view = null;
    old = null;
    loading = null;
sending = Promise.resolve();
onTheirWay = 0;
    listeners = [];
    viewerId = getViewerId();
knownVersion = 0;
onChange(listener) {
      this.listeners.push(listener);
    }
load() {
      this.loading ??= this.readBoth();
      return this.loading;
    }
    async readBoth() {
      try {
        const [old, row] = await Promise.all([
          readOldGroups(this.postId),
          readRow(this.postId)
        ]);
        this.old = old;
        this.show(row);
      } catch (error) {
        reportStoreError("read", error);
        this.loading = null;
        return false;
      }
      void this.refresh();
      return true;
    }
get status() {
      const { view, viewerId } = this;
      if (!view || this.onTheirWay > 0) return null;
      const share = viewerId === null ? null : "Share";
      const again = viewerId === null ? null : "Try again";
      if (view.isOld) {
        const isOwn = this.old?.isImported === false;
        return {
          text: "Only in this browser",
          button: isOwn ? share : null,
          isOld: isOwn
        };
      }
      switch (view.hold?.why) {
        case "waiting":
          return { text: "Not shared yet", button: again, isOld: false };
        case "private":
          return { text: "Only in this browser", button: share, isOld: false };
        case "refused":
          return {
            text: `Not shared: ${view.hold.message}`,
            button: isBlockedNow(view.hold) ? null : again,
            isOld: false,
            isWarning: true
          };
        default:
          return null;
      }
    }
    show(row) {
      const before = this.view;
      this.knownVersion = row.server?.version ?? 0;
      this.view = viewOf(row, this.old);
      this.groups = this.view.groups;
      const isSame = before !== null && sameGroups(before.groups, this.view.groups) && before.isOld === this.view.isOld && JSON.stringify(before.hold) === JSON.stringify(this.view.hold);
      if (!isSame) this.notify();
    }
    notify() {
      for (const listener of this.listeners) listener();
    }
async update(change) {
      const row = await updateRow(this.postId, change);
      this.show(row);
      return row;
    }
async take(state, known2, sent) {
      let isBack = false;
      const row = await this.update((before) => {
        const after = takeAnswer(before, state, known2, sent);
        isBack = before.isOldSent === true && !after.isOldSent;
        return after;
      });
      if (isBack) await forgetOldSent();
      return row;
    }
async needLoaded() {
      if (!await this.load()) throw new Error("The groups could not be read.");
    }
async reread() {
      this.show(await readRow(this.postId));
      await this.refresh();
    }
async refresh() {
      const known2 = this.knownVersion;
      const state = await fetchState(this.postId);
      if (!state) return;
      try {
        const { hold } = await this.take(state, known2);
        if (hold?.why === "waiting" && hold.userId === this.viewerId) {
          await this.send({ ask: false });
        }
      } catch (error) {
        reportStoreError("save", error);
      }
    }
async change(change) {
      await this.needLoaded();
      const hold = { why: "waiting", userId: this.viewerId };
      const row = await readRow(this.postId);
      const changed = changeRow(row, this.old, change, hold);
      if (changed === row) return DONE;
      const message = ruleBroken(changed.mine ?? emptyGroups());
      if (message) return { kind: "invalid", message };
      if (changed.mine) {
        const choice = await this.mayShare(true);
        if (choice === "cancel") return { kind: "cancelled" };
        if (choice === "keep") hold.why = "private";
      }
      const keep = () => this.update((now) => changeRow(now, this.old, change, hold));
      if (hold.why !== "private") return this.keepAndSend(keep);
      await keep();
      return DONE;
    }
async share() {
      if (this.viewerId === null) return DONE;
      const choice = storedToken(this.viewerId) ? "yes" : await this.askUser(this.viewerId);
      if (choice === "cancel") return { kind: "cancelled" };
      if (choice === "keep") return DONE;
      await this.needLoaded();
      const hold = { why: "waiting", userId: this.viewerId };
      return this.keepAndSend(
        () => this.update((row) => {
          const { groups } = viewOf(row, this.old);
          return { ...row, mine: groups, hold, isOldReplaced: true };
        })
      );
    }
async onTheWay(run) {
      this.onTheirWay++;
      try {
        return await run();
      } finally {
        this.onTheirWay--;
        this.notify();
      }
    }
    keepAndSend(keep) {
      return this.onTheWay(async () => {
        await keep();
        return this.send({ ask: true });
      });
    }
async mayShare(ask2) {
      const { viewerId } = this;
      if (viewerId === null) return "keep";
      if (storedToken(viewerId)) return "yes";
      if (keepsPrivate(viewerId)) return "keep";
      if (!ask2) return "yes";
      return this.askUser(viewerId);
    }
    async askUser(viewerId) {
      const choice = await askToSignIn(viewerId);
      if (choice === "cancel") return "cancel";
      return choice === "keep" ? "keep" : "yes";
    }
send(options) {
      const sent = this.sending.then(
        () => this.onTheWay(() => this.sendNow(options))
      );
      this.sending = sent.catch(() => void 0);
      return sent;
    }
    async sendNow({ ask: ask2 }) {
      const { viewerId, postId } = this;
      const { mine, server } = await readRow(postId);
      if (!mine || viewerId === null) return DONE;
      const token = storedToken(viewerId);
      if (!token) {
        return { kind: "not-shared", message: "your account is not verified" };
      }
      const base = server?.version ?? 0;
      const answer = await sendGroups(postId, base, mine, token);
      const { status, state } = answer;
      if (state) {
        const taken = status === 200 ? mine : void 0;
        await this.take(state, base, taken);
        if (status === 200) return DONE;
      }
      if (status === 401) {
        dropToken(viewerId, token);
        const choice = await this.mayShare(ask2);
        if (choice === "yes" && storedToken(viewerId)) {
          return this.sendNow({ ask: false });
        }
        if (choice === "keep") await this.holdBack({ why: "private" });
        return { kind: "not-shared", message: "your account is not verified" };
      }
      const message = refusalOf(answer);
      if (status === 403) {
        const end = answer.body["expires_at"];
        const blockedUntil = Number.isInteger(end) ? end : null;
        await this.holdBack({ why: "refused", message, blockedUntil });
      } else if (status === 422) {
        await this.holdBack({ why: "refused", message });
      }
      return { kind: "not-shared", message };
    }
async restore(base, { groups }, token) {
      const known2 = this.knownVersion;
      const answer = await sendGroups(this.postId, base, groups, token);
      const { status, state } = answer;
      if (state) await this.take(state, known2);
      if (status === 200) return DONE;
      if (status === 401) {
        dropToken(this.viewerId, token);
        const message = "your account has to be verified again";
        return { kind: "not-shared", message };
      }
      return { kind: "not-shared", message: refusalOf(answer) };
    }
async holdBack(why) {
      const hold = { ...why, userId: this.viewerId };
      await this.update((row) => row.mine ? { ...row, hold } : row);
    }
  }
  const SECTIONS = [
    [4, "Character"],
    [0, "General"]
  ];
  const MIN_HEIGHT = 220;
  function place(el, anchor, side) {
    const gap = 5;
    const sight = window.visualViewport;
    const start = (sight?.offsetTop ?? 0) + gap;
    const end = (sight?.offsetTop ?? 0) + (sight?.height ?? window.innerHeight) - gap;
    const from = anchor?.getBoundingClientRect() ?? {
      top: start,
      bottom: start,
      left: 0,
      right: 0
    };
    const under = end - from.bottom - gap;
    const over = from.top - gap - start;
    el.style.maxHeight = "";
    const isOver = el.offsetHeight > under && over > under;
    el.style.maxHeight = `${Math.max(MIN_HEIGHT, isOver ? over : under)}px`;
    const height = el.offsetHeight;
    const wanted = isOver ? from.top - gap - height : from.bottom + gap;
    const top = Math.max(start, Math.min(wanted, end - height));
    const left = Math.min(
      side === "end" ? from.right - el.offsetWidth : from.left,
      document.documentElement.clientWidth - el.offsetWidth - gap
    );
    el.style.top = `${top + window.scrollY}px`;
    el.style.left = `${Math.max(gap, left) + window.scrollX}px`;
  }
  function askTags(question) {
    const { name, tags, isNew, impliedBy } = question;
    const picked = new Set(question.picked.filter((tag) => tags.has(tag)));
    const el = document.createElement("div");
    el.className = "grouping-tags-pick";
    el.classList.toggle("gt-dark", detectDarkTheme());
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", `Tags of ${name}`);
    el.tabIndex = -1;
    el.style.setProperty("--group-color", question.color);
    const title = document.createElement("div");
    title.className = "grouping-tags-pick-title";
    const circle = document.createElement("span");
    circle.className = "grouping-tags-menu-circle gt-selected";
    const label = document.createElement("b");
    label.textContent = name;
    label.title = name;
    const count = document.createElement("span");
    count.className = "grouping-tags-pick-count";
    count.setAttribute("role", "status");
    title.append(circle, label, count);
    const boxes = new Map();
    const list = document.createElement("div");
    list.className = "grouping-tags-pick-list";
    for (const [category, heading] of SECTIONS) {
      const names = [...tags.keys()].filter((tag) => tags.get(tag) === category).sort();
      if (names.length === 0) continue;
      const section2 = document.createElement("div");
      section2.className = `gt-category-${category}`;
      section2.setAttribute("role", "group");
      section2.setAttribute("aria-label", heading);
      const header = document.createElement("div");
      header.className = "grouping-tags-pick-heading";
      header.textContent = heading;
      section2.append(header);
      for (const tag of names) {
        const row = document.createElement("label");
        row.className = "grouping-tags-pick-row";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.value = tag;
        const text = document.createElement("span");
        text.className = "grouping-tags-pick-text";
        const shown = document.createElement("span");
        shown.className = "grouping-tags-pick-tag";
        shown.textContent = tag.replaceAll("_", " ");
        const note = document.createElement("small");
        text.append(shown, note);
        row.append(box, text);
        section2.append(row);
        boxes.set(tag, { box, note });
        box.addEventListener("change", () => {
          if (box.checked) {
            picked.add(tag);
          } else {
            picked.delete(tag);
            impliedBy(tag).forEach((implied) => picked.delete(implied));
          }
          update();
        });
      }
      list.append(section2);
    }
    const actions = document.createElement("div");
    actions.className = "grouping-tags-pick-actions";
    const cancel = makeButton("Cancel", "outline");
    const done = makeButton("Done", "primary");
    actions.append(cancel, done);
    el.append(title, list, actions);
    const update = () => {
      const brought = new Map();
      for (const tag of picked) {
        for (const implied of impliedBy(tag)) {
          if (boxes.has(implied)) brought.set(implied, tag);
        }
      }
      let size = 0;
      for (const [tag, { box, note }] of boxes) {
        const bringer = brought.get(tag);
        box.checked = picked.has(tag) || bringer !== void 0;
        box.disabled = bringer !== void 0;
        note.textContent = bringer === void 0 ? "" : `with ${bringer.replaceAll("_", " ")}`;
        if (box.checked) size++;
      }
      count.textContent = size === 0 ? "No tags" : `${size} ${size === 1 ? "tag" : "tags"}`;
      done.disabled = isNew && size === 0;
    };
    update();
    void question.ready.then(update);
    return new Promise((resolve) => {
      const stay = () => {
        window.visualViewport?.removeEventListener("resize", settle);
        document.removeEventListener("pointerdown", stay, true);
      };
      let isClosed = false;
      const close = (answer) => {
        isClosed = true;
        document.removeEventListener("click", onClickOutside, true);
        document.removeEventListener("keydown", onKeyDown, true);
        stay();
        el.remove();
        resolve(answer);
      };
      const finish = () => close(done.disabled ? null : [...picked]);
      const onClickOutside = (e) => {
        if (!e.composedPath().includes(el)) finish();
      };
      const onKeyDown = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target;
        if (e.key === "Enter" && e.repeat && el.contains(target)) ;
        else if (e.key === "Escape") {
          close(null);
        } else if (e.key === "Enter" && !target?.closest(
          "button, a, select, textarea, input:not([type=checkbox])"
        )) {
          if (!done.disabled) finish();
        } else {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      cancel.addEventListener("click", () => close(null));
      done.addEventListener("click", finish);
      document.addEventListener("keydown", onKeyDown, true);
      setTimeout(() => {
        if (!isClosed) document.addEventListener("click", onClickOutside, true);
      }, 0);
      document.body.append(el);
      let isPlaced = false;
      const settle = () => {
        const anchor = question.anchor();
        if (!anchor && isPlaced) return;
        place(el, anchor, question.side);
        isPlaced = true;
      };
      settle();
      window.visualViewport?.addEventListener("resize", settle);
      document.addEventListener("pointerdown", stay, true);
      (isNew ? done : el).focus({ preventScroll: true });
    });
  }
  function isTextField(target) {
    return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
  }
  function groupsByTag(groups) {
    const byTag = emptyGroups();
    for (const [name, tags] of Object.entries(groups)) {
      for (const tag of tags) (byTag[tag] ??= []).push(name);
    }
    return byTag;
  }
  const VIEW_KEY = "grouping_tags_view";
  class SidebarInjector {
    constructor(checkEnabled, postGroups2) {
      this.checkEnabled = checkEnabled;
      this.postGroups = postGroups2;
      postGroups2.onChange(() => {
        if (this.isShown) this.injectIndicators();
      });
    }
shareAll = null;
isShown = false;
get allGroups() {
      return this.postGroups.groups;
    }
async show() {
      if (!await this.postGroups.load()) return;
      if (!this.checkEnabled()) return;
      this.isShown = true;
      this.injectIndicators();
    }
hide() {
      this.closeMenu?.();
      this.isShown = false;
      this.renderDefaultView();
      document.querySelectorAll(".grouping-tags-view-switch, .grouping-tags-indicator").forEach((el) => el.remove());
      document.querySelectorAll(".grouping-tags-item").forEach((row) => row.classList.remove("grouping-tags-item"));
    }
addViewSwitch(tagList) {
      if (tagList.querySelector(".grouping-tags-view-switch")) return;
      const select = document.createElement("select");
      for (const [value, text] of [
        ["default", "View: Default"],
        ["groups", "View: Groups"]
      ]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text;
        select.append(option);
      }
      if (_GM_getValue(VIEW_KEY, "default") === "groups")
        select.value = "groups";
      select.addEventListener("change", () => {
        _GM_setValue(VIEW_KEY, select.value);
        if (select.value === "groups") this.renderGroupView();
        else this.renderDefaultView();
      });
      const container2 = document.createElement("div");
      container2.className = "grouping-tags-view-switch";
      const status = document.createElement("span");
      status.className = "grouping-tags-status";
      container2.append(select, status);
      tagList.prepend(container2);
    }
showStatus() {
      const line = document.querySelector(".grouping-tags-status");
      if (!line) return;
      const { status } = this.postGroups;
      line.replaceChildren(status?.text ?? "");
      line.classList.toggle("gt-warn", status?.isWarning === true);
      if (!status?.button) return;
      const addButton = (text, run) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = text;
        button.addEventListener("click", (e) => {
          if (e.isTrusted) run();
        });
        line.append(button);
      };
      addButton(
        status.button,
        () => void this.save(() => this.postGroups.share())
      );
      if (status.isOld && this.shareAll) addButton("Share all…", this.shareAll);
    }
offerShareAll(run) {
      this.shareAll = run;
      this.showStatus();
    }
async save(run) {
      try {
        const outcome = await run();
        if (outcome.kind === "invalid") {
          showToast(`Not saved: ${outcome.message}.`, "error");
        } else if (outcome.kind === "not-shared") {
          showToast(
            `Kept in this browser, but not shared: ${outcome.message}.`,
            "error"
          );
        }
        return outcome;
      } catch (error) {
        reportStoreError("save", error);
        return null;
      }
    }
injectIndicators() {
      const tagList = document.querySelector("#tag-list");
      if (tagList) {
        tagList.classList.toggle("grouping-tags-dark", detectDarkTheme());
        this.addViewSwitch(tagList);
        this.showStatus();
      }
      const byTag = groupsByTag(this.allGroups);
      const colors = this.colors();
      const rows = document.querySelectorAll(
        "li[data-tag-name]:is(.tag-type-0, .tag-type-4)"
      );
      for (const row of rows) {
        row.classList.add("grouping-tags-item");
        this.createButton(row, byTag[row.dataset.tagName] ?? [], colors);
      }
      const select = document.querySelector(
        ".grouping-tags-view-switch select"
      );
      if (select?.value === "groups") this.renderGroupView();
    }
    originalParents = new Map();
nativeSections() {
      const container2 = document.getElementById("grouping-tags-custom-list");
      return [
        ...document.querySelectorAll(
          "#tag-list .character-tag-list, #tag-list .general-tag-list"
        )
      ].filter((section2) => !container2?.contains(section2));
    }
renderDefaultView() {
      for (const [li, { parent, nextSibling }] of [
        ...this.originalParents
      ].reverse()) {
        parent.insertBefore(li, nextSibling);
      }
      this.originalParents.clear();
      document.getElementById("grouping-tags-custom-list")?.remove();
      for (const section2 of this.nativeSections()) {
        section2.classList.remove("grouping-tags-hidden");
      }
    }
renderGroupView() {
      this.renderDefaultView();
      const groups = this.allGroups;
      const colors = this.colors();
      const container2 = document.createElement("div");
      container2.id = "grouping-tags-custom-list";
      const first = this.nativeSections()[0];
      if (first) first.before(container2);
      else document.querySelector("#tag-list")?.append(container2);
      const moved = new Set();
      const moveOrCopy = (tag, list) => {
        const row = document.querySelector(
          `#tag-list li[data-tag-name="${CSS.escape(tag)}"]`
        );
        if (!row?.matches(".tag-type-0, .tag-type-4")) return false;
        if (!moved.has(tag)) {
          this.originalParents.set(row, {
            parent: row.parentElement,
            nextSibling: row.nextSibling
          });
          list.append(row);
          moved.add(tag);
          return true;
        }
        const copy = row.cloneNode(true);
        const names = Object.keys(groups).filter((g) => groups[g].includes(tag));
        this.createButton(copy, names, colors);
        list.append(copy);
        return true;
      };
      const addSection = (heading, tags, color) => {
        const header = document.createElement("h3");
        header.className = "grouping-tags-heading";
        header.textContent = heading;
        const list = document.createElement("ul");
        list.className = "general-tag-list";
        const shown = tags.filter((tag) => moveOrCopy(tag, list));
        list.prepend(...list.querySelectorAll(":scope > .tag-type-4"));
        if (color) {
          header.classList.add("gt-group");
          header.style.setProperty("--group-color", color);
          header.append(this.createPickButton(heading, shown));
        }
        if (shown.length > 0) container2.append(header, list);
      };
      for (const name of Object.keys(groups).sort()) {
        addSection(name, groups[name], colors.get(name));
      }
      const grouped = new Set(Object.values(groups).flat());
      const ungrouped = [
        ...document.querySelectorAll("li[data-tag-name]")
      ].map((row) => row.dataset.tagName).filter((tag) => !grouped.has(tag));
      addSection("Ungrouped", ungrouped);
      for (const section2 of this.nativeSections()) {
        section2.classList.add("grouping-tags-hidden");
      }
    }
colors(newName) {
      const names = Object.keys(this.allGroups);
      if (newName) names.push(newName);
      return groupColors(names, detectDarkTheme());
    }
createButton(li, groupNames, colors) {
      const existing = li.querySelector(".grouping-tags-indicator");
      const hadFocus = existing !== null && existing === document.activeElement;
      existing?.remove();
      const btn = document.createElement("span");
      btn.className = "grouping-tags-indicator";
      btn.setAttribute("role", "button");
      btn.tabIndex = 0;
      btn.setAttribute("aria-haspopup", "true");
      btn.setAttribute("aria-expanded", "false");
      const tag = li.dataset.tagName ?? "";
      btn.setAttribute(
        "aria-label",
        `Groups of ${tag}: ${groupNames.join(", ") || "none"}`
      );
      if (groupNames.length === 0) {
        btn.classList.add("gt-ghost");
        btn.title = "No Group (Click to add?)";
      } else if (groupNames.length > 1) {
        btn.classList.add("gt-multi");
        btn.title = `Groups: ${groupNames.join(", ")}`;
      } else {
        btn.classList.add("gt-single");
        btn.title = `Group: ${groupNames[0]}`;
        btn.style.backgroundColor = colors.get(groupNames[0]);
      }
      li.prepend(btn);
      if (existing && existing === this.menuButton) this.markMenuButton(btn);
      if (hadFocus) btn.focus();
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        btn.click();
      });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const tagName = li.dataset.tagName;
        if (!tagName) return;
        this.toggleGroupMenu(btn, tagName);
      });
    }
createMenuRow(text, key) {
      const row = document.createElement("div");
      row.className = "grouping-tags-menu-row";
      const circle = document.createElement("span");
      circle.className = "grouping-tags-menu-circle";
      const label = document.createElement("span");
      label.className = "grouping-tags-menu-name";
      label.textContent = text;
      label.title = text;
      const hint = document.createElement("kbd");
      hint.className = "grouping-tags-menu-key";
      hint.textContent = key;
      row.append(circle, label, hint);
      return { row, circle, label, hint };
    }
createNewGroupRow(onName) {
      const { row, circle, label, hint } = this.createMenuRow("New Group", "Space");
      circle.classList.add("gt-plus");
      const input = document.createElement("input");
      input.className = "grouping-tags-menu-input";
      input.placeholder = "Name";
      input.autocomplete = "off";
      input.autocapitalize = "off";
      input.spellcheck = false;
      input.enterKeyHint = "done";
      const open2 = () => {
        if (input.isConnected) return;
        label.replaceWith(input);
        hint.textContent = "Enter";
        input.focus();
      };
      const reset = () => {
        input.value = "";
        input.replaceWith(label);
        hint.textContent = "Space";
        circle.className = "grouping-tags-menu-circle gt-plus";
        row.style.removeProperty("--group-color");
      };
      const submit = () => {
        const name = input.value.trim();
        if (!name) return true;
        if (GROUP_NAME.test(name)) {
          onName(name);
          return true;
        }
        input.classList.add("gt-invalid");
        showToast(
          "A group name has letters, numbers, _ and - only, and no spaces.",
          "error"
        );
        return false;
      };
      row.addEventListener("click", open2);
      input.addEventListener("input", () => {
        input.classList.remove("gt-invalid");
        const name = input.value.trim();
        circle.classList.toggle("gt-plus", !name);
        circle.classList.toggle("gt-selected", !!name);
        if (name) {
          const group = findName(this.allGroups, name) ?? name;
          row.style.setProperty("--group-color", this.colors(group).get(group));
        } else {
          row.style.removeProperty("--group-color");
        }
      });
      input.addEventListener("keydown", (e) => {
        if (e.isComposing || e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") reset();
        else if (input.value.trim() && submit()) this.closeMenu?.();
      });
      return { row, open: open2, submit };
    }
menuButton = null;
closeMenu = null;
markMenuButton(btn) {
      this.menuButton?.classList.remove("gt-active");
      this.menuButton?.setAttribute("aria-expanded", "false");
      btn?.classList.add("gt-active");
      btn?.setAttribute("aria-expanded", "true");
      this.menuButton = btn;
    }
    toggleGroupMenu(btn, tagName) {
      const opened2 = this.menuButton;
      this.closeMenu?.();
      if (opened2 === btn) return;
      this.markMenuButton(btn);
      const menu = document.createElement("div");
      menu.className = "grouping-tags-menu";
      let hadFocus = false;
      menu.addEventListener("focusin", () => {
        hadFocus = true;
      });
      menu.classList.toggle("gt-dark", detectDarkTheme());
      const selectedGroups = new Set(
        Object.keys(this.allGroups).filter(
          (name) => this.allGroups[name].includes(tagName)
        )
      );
      const selectedBefore = new Set(selectedGroups);
      const postTags = readTagCategories();
      const implicationsReady = implications.load(postTags.keys());
      let isClosed = false;
      const saveAndClose = async () => {
        if (isClosed) return;
        isClosed = true;
        document.removeEventListener("click", outsideClickListener);
        document.removeEventListener("keydown", onKeyDown, true);
        this.closeMenu = null;
        const active = document.activeElement;
        if (hadFocus && (active === document.body || menu.contains(active))) {
          this.menuButton?.focus({ preventScroll: true });
        }
        this.markMenuButton(null);
        menu.classList.remove("gt-open");
        setTimeout(() => menu.remove(), 300);
        if (newName !== null) {
          void this.pickTags(
            newName,
            [tagName],
            () => this.circleOf(tagName),
            "start"
          );
        }
        await implicationsReady;
        const toggled = [
          ... new Set([...selectedGroups, ...selectedBefore])
        ].filter((name) => selectedGroups.has(name) !== selectedBefore.has(name));
        if (toggled.length === 0) return;
        const change = (saved) => {
          for (const name of toggled) {
            const group = findName(saved, name) ?? name;
            const tags = saved[group] ?? [];
            saved[group] = selectedGroups.has(name) ? withImplied(
              tags,
              tagName,
              implications.impliedBy(tagName),
              postTags
            ) : withoutImplied(tags, tagName, (tag) => implications.impliedBy(tag));
          }
          sortGroupTags(saved, postTags);
          return saved;
        };
        await this.save(() => this.postGroups.change(change));
      };
      this.closeMenu = () => void saveAndClose();
      const outsideClickListener = (e) => {
        if (!e.composedPath().includes(menu)) void saveAndClose();
      };
      setTimeout(() => {
        if (!isClosed) document.addEventListener("click", outsideClickListener);
      }, 0);
      requestAnimationFrame(() => menu.classList.add("gt-open"));
      const list = document.createElement("div");
      list.className = "grouping-tags-menu-list";
      const colors = this.colors();
      const names = Object.keys(this.allGroups).sort();
      const rows = names.map((name, i) => {
        const { row, circle: circle2 } = this.createMenuRow(name, i < 9 ? `${i + 1}` : "");
        row.style.setProperty("--group-color", colors.get(name));
        circle2.classList.toggle("gt-selected", selectedGroups.has(name));
        row.addEventListener("click", () => {
          if (!selectedGroups.delete(name)) selectedGroups.add(name);
          circle2.classList.toggle("gt-selected", selectedGroups.has(name));
        });
        return row;
      });
      list.append(...rows);
      let newName = null;
      const newGroup = this.createNewGroupRow((name) => {
        const existing = findName(this.allGroups, name);
        if (existing !== void 0) selectedGroups.add(existing);
        else newName = name;
      });
      const closeRow = document.createElement("div");
      closeRow.className = "grouping-tags-menu-close";
      closeRow.title = "Save & Close";
      closeRow.addEventListener("click", () => {
        if (newGroup.submit()) void saveAndClose();
      });
      menu.append(closeRow, list, newGroup.row);
      const onKeyDown = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target)) return;
        const row = /^[1-9]$/.test(e.key) ? rows[Number(e.key) - 1] : void 0;
        if (row) {
          if (!e.repeat) row.click();
          row.scrollIntoView({ block: "nearest" });
        } else if (e.key === " ") {
          newGroup.open();
        } else if (e.key === "Enter") {
          void saveAndClose();
        } else if (e.key === "Escape") {
          selectedGroups.clear();
          selectedBefore.forEach((name) => selectedGroups.add(name));
          void saveAndClose();
        } else {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      document.addEventListener("keydown", onKeyDown, true);
      document.body.appendChild(menu);
      const gap = 5;
      const circle = btn.getBoundingClientRect();
      const height = menu.offsetHeight + gap;
      const sight = window.visualViewport;
      const start = sight?.offsetTop ?? 0;
      const end = start + (sight?.height ?? window.innerHeight);
      const isOver = circle.bottom + height > end && circle.top - height > start;
      const top = isOver ? circle.top - height : circle.bottom + gap;
      const first = newGroup.row.firstElementChild;
      const inMenu = first.offsetLeft + first.offsetWidth / 2;
      const left = Math.min(
        circle.left + circle.width / 2 - inMenu,
        document.documentElement.clientWidth - menu.offsetWidth
      );
      menu.style.top = `${top + window.scrollY}px`;
      menu.style.left = `${Math.max(0, left) + window.scrollX}px`;
      menu.classList.toggle("gt-over", isOver);
    }
circleOf(tag) {
      return document.querySelector(
        `#tag-list li[data-tag-name="${CSS.escape(tag)}"] > .grouping-tags-indicator`
      );
    }
createPickButton(name, tags) {
      const btn = document.createElement("span");
      btn.className = "grouping-tags-heading-pick";
      btn.setAttribute("role", "button");
      btn.tabIndex = 0;
      btn.title = `Pick the tags of ${name}`;
      btn.setAttribute("aria-label", btn.title);
      btn.addEventListener("click", () => {
        void this.pickTags(
          name,
          tags,
          () => document.querySelector(
            `.grouping-tags-heading-pick[aria-label="${CSS.escape(btn.title)}"]`
          ),
          "end"
        );
      });
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        btn.click();
      });
      return btn;
    }
async pickTags(name, first, back, side) {
      const postTags = readTagCategories();
      const isNew = findName(this.allGroups, name) === void 0;
      const ready = implications.load(postTags.keys());
      const before = new Set(isNew ? [] : first);
      let picked = first;
      for (; ; ) {
        const answer = await askTags({
          name,
          color: this.colors(name).get(name),
          tags: postTags,
          picked,
          isNew,
          impliedBy: (tag) => implications.impliedBy(tag).filter((implied) => postTags.has(implied)),
          ready,
          anchor: back,
          side
        });
        if (!answer) break;
        await ready;
        let tags = [];
        for (const tag of answer) {
          tags = withImplied(tags, tag, implications.impliedBy(tag), postTags);
        }
        const now = new Set(tags);
        const added = tags.filter((tag) => !before.has(tag));
        const removed = new Set([...before].filter((tag) => !now.has(tag)));
        if (added.length === 0 && removed.size === 0) break;
        const change = (saved) => {
          const group = findName(saved, name) ?? name;
          const kept = (saved[group] ?? []).filter((tag) => !removed.has(tag));
          saved[group] = [... new Set([...kept, ...added])];
          sortGroupTags(saved, postTags);
          return saved;
        };
        const outcome = await this.save(() => this.postGroups.change(change));
        if (outcome?.kind === "done" || outcome?.kind === "not-shared") break;
        picked = answer;
      }
      if (document.activeElement === document.body) {
        back()?.focus({ preventScroll: true });
      }
    }
  }
  const STATS_PAGE = "/grouping_tags";
  const PERIODS = [7, 30, 90];
  const COUNT = new Intl.NumberFormat("en-US");
  function toNode(cell) {
    return typeof cell === "number" ? COUNT.format(cell) : cell;
  }
  function tiles(...items) {
    return element(
      "dl",
      "gt-tiles",
      ...items.map(
        ([label, value, more]) => element(
          "div",
          "",
          element("dt", "", label),
          element(
            "dd",
            "",
            COUNT.format(value),
            ...more ? [element("small", "", more)] : []
          )
        )
      )
    );
  }
  function table(heads, rows, className = "") {
    if (rows.length === 0) return element("p", "gt-none", "None yet.");
    const classOf = (column) => typeof rows[0][column] === "number" ? "gt-number" : "";
    const head = heads.map((text, i) => {
      const th = element("th", classOf(i), text);
      th.scope = "col";
      return th;
    });
    const body = rows.map(
      (cells) => element(
        "tr",
        "",
        ...cells.map((cell, i) => element("td", classOf(i), toNode(cell)))
      )
    );
    return element(
      "div",
      "gt-scroll",
      element(
        "table",
        className,
        element("thead", "", element("tr", "", ...head)),
        element("tbody", "", ...body)
      )
    );
  }
  function section(title, ...children) {
    return element("section", "", element("h2", "", title), ...children);
  }
  function postLink(postId) {
    const link = element("a", "", `#${postId}`);
    link.href = `/posts/${postId}`;
    return link;
  }
  function dayTable(daily) {
    const all = daily.map((day) => day.saves + day.uploads + day.reverts);
    const most = Math.max(...all);
    return table(
      ["Day (UTC)", "", "Changes", "Saves", "Old groups", "Reverts", "People"],
      daily.map((day, i) => {
        const bar = element("div", "gt-bar");
        bar.style.setProperty("--part", String(all[i] / most));
        const { saves, uploads, reverts, people } = day;
        return [day.day, bar, all[i], saves, uploads, reverts, people];
      })
    );
  }
  function latestRow(change) {
    const { posts, cause } = change;
    const what = {
      save: "changed the groups",
      upload: "shared old groups",
      revert: "took changes back"
    };
    const where = element("span", "", postLink(change.post_id));
    if (posts > 1) where.append(` and ${COUNT.format(posts - 1)} more`);
    return [
      formatTime(change.created_at),
      userLink(change.user_id),
      what[cause] ?? cause,
      where
    ];
  }
  function allTime(total) {
    const saves = COUNT.format(total.saves);
    const uploads = COUNT.format(total.uploads);
    return section(
      "All time",
      tiles(
        ["People", total.people],
        ["Posts with groups", total.posts],
        ["Changes", total.changes, `${saves} saves, ${uploads} old groups`]
      )
    );
  }
  const PEOPLE = "People are users who changed or shared groups. Who only looks at them is not counted";
  class StatsPage {
    constructor(root, viewerId) {
      this.viewerId = viewerId;
      this.status.setAttribute("role", "status");
      root.append(this.status, this.content);
      if (viewerId !== null && isAdmin(viewerId)) {
        void this.showDetails(viewerId);
      } else {
        void this.showTotals();
      }
    }
    content = element("div", "");
    status = element("p", "gt-none");
    days = PERIODS[0];
    asked = 0;
async showTotals(why = "") {
      this.status.textContent = why || "Loading…";
      const total = await fetchTotals();
      this.status.textContent = why || (total ? "" : "The server did not answer. Try again later.");
      this.content.replaceChildren();
      if (total) {
        const note = `${PEOPLE}. The numbers are counted once an hour.`;
        this.content.append(allTime(total), element("p", "gt-none", note));
      }
      const { viewerId } = this;
      if (!why || viewerId === null || !isAdmin(viewerId)) return;
      const again = makeButton("Try again", "outline");
      again.addEventListener("click", () => void this.showDetails(viewerId));
      this.content.append(again);
    }
async showDetails(adminId) {
      const asked = ++this.asked;
      this.status.textContent = "Loading…";
      const answer = await ask(adminId, `overview?days=${this.days}`);
      if (asked !== this.asked) return;
      const overview = typeof answer === "string" ? null : overviewFrom(answer.body);
      if (overview) {
        this.status.textContent = "";
        this.draw(overview, adminId);
        return;
      }
      const why = typeof answer === "string" ? answer : "the answer of the server could not be read";
      await this.showTotals(`The details cannot be shown: ${why}.`);
    }
bar({ frozen }, adminId) {
      const show = () => void this.showDetails(adminId);
      const period = element("select", "");
      period.setAttribute("aria-label", "Period");
      for (const days of PERIODS) {
        period.append(new Option(`Last ${days} days`, String(days)));
      }
      period.value = String(this.days);
      period.addEventListener("change", () => {
        this.days = Number(period.value);
        show();
      });
      const state = element(
        "span",
        frozen ? "gt-stopped" : "",
        frozen ? "All changes are stopped." : "Changes are allowed."
      );
      const freeze = makeButton(
        frozen ? "Allow changes…" : "Stop all changes…",
        "outline"
      );
      freeze.addEventListener(
        "click",
        () => openFreezeDialog(adminId, !frozen, show)
      );
      const blocks = element("a", "", "Blocked users");
      blocks.href = BLOCKS_PAGE;
      blocks.title = "The admin page of Highlight Important Tags, for both";
      return element("div", "gt-stats-bar", period, state, freeze, blocks);
    }
    draw(overview, adminId) {
      const { period } = overview;
      this.content.replaceChildren(
        this.bar(overview, adminId),
        allTime(overview.total),
        section(
          `Last ${this.days} days`,
          tiles(
            ["People", period.people],
            ["For the first time", period.newcomers],
            ["Posts changed", period.posts],
            ["Changes", period.changes]
          ),
          dayTable(overview.daily)
        ),
        element(
          "div",
          "gt-columns",
          section(
            "Most active people",
            table(
              ["User", "Saves", "Old groups"],
              overview.topUsers.map((row) => [
                userLink(row.user_id),
                row.saves,
                row.uploads
              ])
            )
          ),
          section(
            "Most changed posts",
            table(
              ["Post", "Changes", "People"],
              overview.topPosts.map((row) => [
                postLink(row.post_id),
                row.changes,
                row.people
              ])
            )
          )
        ),
        section(
          "Latest changes",
          table(
            ["Time", "User", "What", "Post"],
            overview.latest.map(latestRow),
            "gt-latest"
          )
        ),
        element(
          "p",
          "gt-none",
          `${PEOPLE}, and days without changes are left out.`
        )
      );
    }
  }
  function openStatsPage() {
    const notFound = document.querySelector("#a-not-found");
    if (!notFound) return;
    document.title = "Grouping Tags | Danbooru";
    const root = element(
      "div",
      "grouping-tags-stats",
      element("h1", "", "Grouping Tags")
    );
    notFound.replaceChildren(root);
    new StatsPage(root, getViewerId());
  }
  const GLOBAL_CSS = `
/* The on/off switch beside the heading of the tag box. The switch itself is
   Danbooru's (input.toggle-switch). */
.grouping-tags-switch {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  margin-left: 0.75rem;
}
/* As high as the letters beside it: its height is 1em. */
.grouping-tags-switch input {
  font-size: 0.75rem;
}
.grouping-tags-switch label {
  font-weight: bold;
  cursor: pointer;
}

.grouping-tags-view-switch {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  align-items: center;
  margin: 5px 0 10px;
}
.grouping-tags-view-switch select {
  width: auto;
  min-width: 80px;
  height: 24px;
  padding: 2px 4px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background-color: #fff;
  color: #000;
  font-size: 14px;
}
.grouping-tags-dark .grouping-tags-view-switch select {
  background-color: #333;
  color: #fff;
}
/* Groups that only this browser has. */
.grouping-tags-status {
  color: #555;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.grouping-tags-dark .grouping-tags-status {
  color: #aaa;
}
/* The server refused the groups. */
.grouping-tags-status.gt-warn {
  color: #9a4b00;
}
.grouping-tags-dark .grouping-tags-status.gt-warn {
  color: #f0a050;
}
.grouping-tags-status:empty {
  display: none;
}
/* Danbooru styles every button: this one is a link. */
.grouping-tags-status button {
  margin: 0 0 0 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--link-color, #0075f8);
  font: inherit;
  cursor: pointer;
}
.grouping-tags-status button:hover {
  text-decoration: underline;
}
/* Each of them publishes something: a finger must not hit the wrong one. */
@media (hover: none) {
  .grouping-tags-status button {
    margin: 0 8px 0 4px;
    padding: 6px 2px;
    font-size: 13px;
  }
}

/* The view of the sidebar by group. */
.grouping-tags-heading {
  margin-top: 10px;
  margin-bottom: 2px;
  border-bottom: 1px solid #777;
  color: #555;
}
.grouping-tags-dark .grouping-tags-heading {
  color: #aaa;
}
/* A group: its name as the page's headings, its color in the line. */
.grouping-tags-heading.gt-group {
  border-bottom: 2px solid var(--group-color);
  color: inherit;
}
/* A gap between the characters and the general tags of a list. No line: the
   colors of the two differ already, and the headings have lines. */
#grouping-tags-custom-list li.tag-type-4 + li.tag-type-0 {
  margin-top: 8px;
}
/* Picks the tags of the group. Its plus is not text of the heading. */
.grouping-tags-heading.gt-group {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.grouping-tags-heading-pick {
  flex-shrink: 0;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  background: linear-gradient(currentColor, currentColor) center / 10px 1.5px
      no-repeat,
    linear-gradient(currentColor, currentColor) center / 1.5px 10px no-repeat;
  opacity: 0.5;
  cursor: pointer;
}
/* Quiet until it is meant: then it has the ground of a button. */
.grouping-tags-heading-pick:hover,
.grouping-tags-heading-pick:focus-visible {
  background-color: rgba(128, 128, 128, 0.25);
  opacity: 1;
}
.grouping-tags-heading-pick:focus-visible {
  outline: 2px solid #0075ff;
  outline-offset: 2px;
}
@media (hover: none) {
  .grouping-tags-heading-pick {
    position: relative;
    width: 24px;
    height: 24px;
    opacity: 0.7;
  }
  .grouping-tags-heading-pick::after {
    content: '';
    position: absolute;
    inset: -6px;
  }
}
#tag-list .grouping-tags-hidden {
  display: none;
}

/* A row of the sidebar with a circle: the circle is placed in it. */
li.grouping-tags-item {
  position: relative;
  padding-left: 20px;
}

/* The circle left of a tag in the sidebar. */
.grouping-tags-indicator {
  display: block;
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 12px;
  height: 12px;
  margin: 0;
  box-sizing: border-box;
  border: 1px solid rgba(0, 0, 0, 0.2);
  border-radius: 50%;
  cursor: pointer;
}
/* Reached with Tab: also a circle that only shows under the mouse. */
.grouping-tags-indicator:focus-visible {
  opacity: 1;
  outline: 2px solid #0075ff;
  outline-offset: 2px;
}
/* A tag in several groups: black or white, a color no group has. */
.grouping-tags-indicator.gt-multi {
  background-color: #000;
  box-shadow: 2px -2px 0 rgba(0, 0, 0, 0.2);
  z-index: 10;
}
.grouping-tags-dark .grouping-tags-indicator.gt-multi {
  background-color: #fff;
}
/* A tag without a group shows its circle only under the mouse. */
.grouping-tags-indicator.gt-ghost {
  background-color: transparent;
  border-color: transparent;
  opacity: 0;
  transition: opacity 0.2s ease-in-out, border-color 0.2s;
}
li:hover .grouping-tags-indicator.gt-ghost {
  opacity: 1;
  border-color: rgba(150, 150, 150, 0.5);
  box-shadow: inset 0 0 4px rgba(0, 0, 0, 0.1);
}
/* The circle whose menu is open glows. */
.grouping-tags-indicator.gt-active,
li:hover .grouping-tags-indicator.gt-active {
  z-index: 11;
  opacity: 1;
  border-color: rgba(110, 180, 255, 0.9);
  box-shadow: 0 0 4px 1px rgba(80, 160, 255, 0.75),
    0 0 10px 3px rgba(80, 160, 255, 0.4);
}
/* The small window that asks for the tags of a group, of the menu's look:
   one list that scrolls, with its buttons in sight. */
.grouping-tags-pick {
  position: absolute;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 230px;
  max-width: calc(100vw - 10px);
  padding: 8px;
  border: 1px solid #ccc;
  border-radius: 10px;
  background-color: #eee;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  color: #222;
  font-size: 13px;
  line-height: 18px;
}
.grouping-tags-pick.gt-dark {
  border-color: #444;
  background-color: #222;
  color: #eee;
}
.grouping-tags-pick:focus {
  outline: none;
}
.grouping-tags-pick-title {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: 6px;
}
.grouping-tags-pick-title b {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.grouping-tags-pick-count {
  flex-shrink: 0;
  margin-left: auto;
  color: #595959;
  font-size: 11px;
}
.grouping-tags-pick.gt-dark .grouping-tags-pick-count,
.grouping-tags-pick.gt-dark .grouping-tags-pick-row small {
  color: #aaa;
}
/* Lower where the window has less room. */
.grouping-tags-pick-list {
  flex: 0 1 auto;
  min-height: 0;
  max-height: 300px;
  overflow: hidden auto;
  overscroll-behavior: contain;
  border-block: 1px solid rgba(128, 128, 128, 0.35);
}
.grouping-tags-pick-heading {
  padding: 4px 0 2px;
  font-weight: bold;
}
.grouping-tags-pick-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 2px 4px 2px 2px;
  border-radius: 6px;
  font-weight: normal;
  cursor: pointer;
}
@media (hover: hover) {
  .grouping-tags-pick-row:hover {
    background-color: rgba(128, 128, 128, 0.25);
  }
}
.grouping-tags-pick-row input {
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  margin: 2px 0 0;
  accent-color: var(--group-color);
}
/* The tag, and under it the tag that brings it. */
.grouping-tags-pick-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.grouping-tags-pick-row small {
  color: #595959;
  font-size: 11px;
  line-height: 14px;
}
.grouping-tags-pick-row small:empty {
  display: none;
}
.grouping-tags-pick-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
}
@media (hover: none) {
  .grouping-tags-pick {
    width: 250px;
    font-size: 14px;
    line-height: 20px;
  }
  .grouping-tags-pick-list {
    max-height: 330px;
  }
  .grouping-tags-pick-row {
    padding-block: 6px;
  }
  .grouping-tags-pick-row input {
    width: 18px;
    height: 18px;
    margin-top: 1px;
  }
  .grouping-tags-pick-actions {
    gap: 12px;
  }
  .grouping-tags-pick button {
    min-height: 36px;
    padding-inline: 14px;
    font-size: 14px;
  }
}
/* A touch screen has no mouse to show it, and needs more than 12px to hit. */
@media (hover: none) {
  .grouping-tags-indicator.gt-ghost {
    opacity: 1;
    border-color: rgba(150, 150, 150, 0.5);
  }
  /* 24px from row to row, the least a finger hits well. */
  li.grouping-tags-item {
    padding-block: 3px;
  }
  .grouping-tags-indicator {
    width: 14px;
    height: 14px;
  }
  .grouping-tags-indicator::after {
    content: '';
    position: absolute;
    inset: -5px -5px -5px -14px;
  }
}

.grouping-tags-menu {
  --menu-muted: #888;
  display: flex;
  flex-direction: column;
  position: absolute;
  z-index: 1000;
  box-sizing: border-box;
  max-width: 100vw;
  padding: 2px 4px 4px;
  border: 1px solid #ccc;
  border-radius: 10px;
  background-color: #eee;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  color: #222;
  font-size: 12px;
  line-height: 20px;
  user-select: none;
  opacity: 0;
  transform: scaleY(0);
  transform-origin: top left;
  transition: opacity 0.3s ease, transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.grouping-tags-menu.gt-dark {
  --menu-muted: #777;
  border-color: #444;
  background-color: #222;
  color: #eee;
}
.grouping-tags-menu.gt-dark .grouping-tags-menu-key {
  color: #aaa;
}
.grouping-tags-menu.gt-open {
  opacity: 1;
  transform: none;
}
/* Over its circle, it grows from its lower end. */
.grouping-tags-menu.gt-over {
  transform-origin: bottom left;
}
/* More groups than fit scroll. The half line at the end shows that there are
   more. */
.grouping-tags-menu-list {
  max-height: 170px;
  overflow: hidden auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.grouping-tags-menu-list::-webkit-scrollbar {
  width: 0;
}
.grouping-tags-menu-close,
.grouping-tags-menu-row {
  border-radius: 6px;
  cursor: pointer;
}
.grouping-tags-menu-close {
  height: 14px;
  padding-left: 4px;
  line-height: 18px;
}
.grouping-tags-menu-close::before {
  content: '⌃';
}
/* The key that does the same as a click on the line. */
.grouping-tags-menu-key {
  margin-left: auto;
  padding-left: 8px;
  color: #595959;
  font: inherit;
  font-size: 10px;
}
.grouping-tags-menu-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 20px;
  padding-right: 6px;
}
@media (hover: hover) {
  .grouping-tags-menu-close:hover,
  .grouping-tags-menu-row:hover {
    background-color: rgba(128, 128, 128, 0.25);
  }
}
.grouping-tags-menu-circle {
  flex-shrink: 0;
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  border: 2px solid var(--group-color, var(--menu-muted));
  border-radius: 50%;
  transition: background-color 0.2s;
}
.grouping-tags-menu-circle.gt-selected {
  background-color: var(--group-color);
}
.grouping-tags-menu-circle.gt-selected + .grouping-tags-menu-name {
  font-weight: bold;
}
.grouping-tags-menu-circle.gt-plus {
  background: linear-gradient(currentColor, currentColor) center / 8px 2px
      no-repeat,
    linear-gradient(currentColor, currentColor) center / 2px 8px no-repeat;
}
.grouping-tags-menu-name {
  max-width: 16ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
input.grouping-tags-menu-input {
  box-sizing: border-box;
  width: 16ch;
  height: 18px;
  min-width: 0;
  padding: 0 4px;
  border: 1px solid var(--menu-muted);
  border-radius: 4px;
  background-color: transparent;
  color: inherit;
  font-size: inherit;
}
input.grouping-tags-menu-input.gt-invalid {
  border-color: #d32f2f;
}
/* Lines a finger can hit, and the way out at the end, under the thumb. */
@media (hover: none) {
  .grouping-tags-menu {
    min-width: 150px;
    padding: 4px;
    font-size: 14px;
    touch-action: manipulation;
  }
  .grouping-tags-menu-row {
    gap: 8px;
    height: 36px;
    padding: 0 10px 0 6px;
  }
  .grouping-tags-menu-row:active,
  .grouping-tags-menu-close:active {
    background-color: rgba(128, 128, 128, 0.25);
  }
  .grouping-tags-menu-circle {
    width: 18px;
    height: 18px;
  }
  .grouping-tags-menu-list {
    max-height: 234px;
  }
  .grouping-tags-menu-key {
    display: none;
  }
  input.grouping-tags-menu-input {
    flex: 1;
    height: 30px;
    /* A phone zooms into a field with smaller text. */
    font-size: 16px;
  }
  .grouping-tags-menu-close {
    order: 1;
    align-self: flex-end;
    height: 32px;
    margin: 2px;
    padding: 0 16px;
    background-color: #0075ff;
    color: #fff;
    line-height: 32px;
    text-align: center;
  }
  .grouping-tags-menu-close::before {
    content: 'Done';
  }
}

/* One above the other, the newest nearest to the edge. */
.grouping-tags-toasts {
  position: fixed;
  right: 16px;
  bottom: calc(16px + var(--gt-hidden, 0px));
  z-index: 10000;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-width: 380px;
  pointer-events: none;
}
@media (max-width: 480px) {
  .grouping-tags-toasts {
    right: 8px;
    bottom: calc(8px + var(--gt-hidden, 0px));
    left: 8px;
    align-items: stretch;
    max-width: none;
  }
}
/* At the bottom of a small screen it could cover the buttons of the window. */
@media (max-width: 660px), (max-height: 560px) {
  .grouping-tags-dialog .grouping-tags-toasts {
    top: 8px;
    bottom: auto;
  }
}
.grouping-tags-toast {
  padding: 10px 16px;
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  color: #fff;
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  cursor: pointer;
  pointer-events: auto;
  opacity: 0;
  transform: translateY(20px);
  transition: transform 0.3s, opacity 0.3s;
}
/* White on each has a contrast of 4.5 or more. */
.grouping-tags-toast.gt-success {
  background-color: #006e19;
}
.grouping-tags-toast.gt-warn {
  background-color: #8d4f00;
}
.grouping-tags-toast.gt-error {
  background-color: #c93c37;
}
.grouping-tags-toast.gt-info {
  background-color: #0b57b0;
}
.grouping-tags-toast-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 8px;
}
/* The size of a tag on a card of Mistyped Tag Fixer, which asks about tags
   in the same corner. */
.grouping-tags-toast-actions button {
  position: relative;
  padding: 2px 6px;
  border: 1px solid #fff;
  border-radius: 4px;
  background: #fff;
  color: #0b57b0;
  font: inherit;
  line-height: 1.25;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.grouping-tags-toast-actions button:hover {
  background: #dce9fb;
}
.grouping-tags-toast-actions button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
/* A finger gets 44px: the button reaches past its edges as far as it is
   short of that, and looks as it does on a computer. */
@media (pointer: coarse) {
  .grouping-tags-toast-actions button {
    min-width: 44px;
    min-height: 26px;
    padding-top: 0;
    padding-bottom: 0;
  }
  .grouping-tags-toast-actions button::before {
    content: '';
    position: absolute;
    inset: -9px 0;
  }
}
.grouping-tags-toast.gt-shown {
  opacity: 1;
  transform: none;
}

/* The window that asks to verify the account. */
.grouping-tags-dialog {
  width: min(30rem, calc(100vw - 32px));
  padding: 16px;
  border: 1px solid var(--default-border-color, #ccc);
  border-radius: 6px;
  background: var(--body-background-color, #fff);
  color: var(--text-color, #000);
  font-size: 14px;
  line-height: 1.5;
}
.grouping-tags-dialog::backdrop {
  background: rgba(0, 0, 0, 0.5);
}
.grouping-tags-dialog h2 {
  margin: 0 0 8px;
  font-size: 18px;
}
.grouping-tags-dialog p {
  margin: 0 0 8px;
}
.grouping-tags-dialog-status {
  min-height: 1.5em;
  color: var(--muted-text-color, #777);
}
.grouping-tags-dialog-status.gt-error {
  color: var(--error-color, #c00004);
}
.grouping-tags-dialog progress {
  width: 100%;
  margin: 0 0 12px;
}
.grouping-tags-dialog.grouping-tags-wide {
  width: min(44rem, calc(100vw - 16px));
}
/* The history scrolls, and its buttons stay in sight. */
.grouping-tags-history {
  max-height: 60vh;
  margin: 0 0 8px;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
.grouping-tags-history > li {
  padding: 8px 0;
  border-top: 1px solid var(--default-border-color, #ccc);
}
.grouping-tags-history-head {
  color: var(--muted-text-color, #777);
  font-size: 12px;
}
.grouping-tags-changes {
  margin: 2px 0;
  padding: 0;
  list-style: none;
  overflow-wrap: anywhere;
}
/* As Danbooru draws its own changes. */
.grouping-tags-changes ins {
  color: var(--diff-list-added-color, #00882c);
  text-decoration: none;
}
.grouping-tags-changes del {
  color: var(--diff-list-removed-color, #c00004);
  text-decoration: none;
}
.grouping-tags-history-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 4px;
}
.grouping-tags-question {
  margin-top: 8px;
  padding: 8px;
  border: 1px solid var(--default-border-color, #ccc);
  border-radius: 4px;
}
.grouping-tags-dialog details {
  margin: 0 0 8px;
}
.grouping-tags-dialog summary {
  color: var(--link-color, #0075f8);
  cursor: pointer;
}
.grouping-tags-dialog details[open] summary {
  margin-bottom: 8px;
}
.grouping-tags-dialog-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}
/* A finger must not hit the button beside the one it means: some of them
   publish. */
@media (hover: none) {
  .grouping-tags-dialog button {
    min-height: 36px;
    padding-inline: 14px;
    font-size: 14px;
  }
  .grouping-tags-dialog-actions {
    gap: 12px;
  }
  .grouping-tags-dialog summary {
    padding-block: 6px;
  }
}

/* The page with the numbers, in place of Danbooru's "Page not found". */
.grouping-tags-stats {
  max-width: 60rem;
  font-size: 14px;
  line-height: 1.5;
}
.grouping-tags-stats h1 {
  margin: 0 0 12px;
  font-size: 21px;
}
.grouping-tags-stats h2 {
  margin: 24px 0 8px;
  font-size: 16px;
}
.grouping-tags-stats .gt-none {
  margin: 8px 0;
  color: var(--muted-text-color, #777);
}
.gt-stats-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}
.grouping-tags-stats .gt-stopped {
  color: var(--error-color, #c00004);
  font-weight: bold;
}
.gt-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
  gap: 8px;
  margin: 0 0 12px;
}
.gt-tiles > div {
  padding: 8px 12px;
  border: 1px solid var(--default-border-color, #ccc);
  border-radius: 6px;
}
.gt-tiles dt {
  color: var(--muted-text-color, #777);
  font-size: 12px;
  font-weight: normal;
}
.gt-tiles dd {
  margin: 0;
  font-size: 24px;
  line-height: 1.3;
}
.gt-tiles small {
  display: block;
  color: var(--muted-text-color, #777);
  font-size: 12px;
  line-height: 1.5;
}
.gt-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  gap: 0 32px;
}
.gt-scroll {
  overflow-x: auto;
}
.gt-scroll table {
  width: 100%;
  border-collapse: collapse;
}
.gt-scroll th,
.gt-scroll td {
  padding: 4px 12px 4px 0;
  border-bottom: 1px solid var(--default-border-color, #ccc);
  text-align: left;
  white-space: nowrap;
}
.gt-scroll th {
  color: var(--muted-text-color, #777);
  font-size: 12px;
  font-weight: normal;
}
.gt-scroll .gt-number {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
/* One color for all: the length says how many. */
.gt-bar {
  width: calc(var(--part) * 12rem);
  min-width: 2px;
  height: 10px;
  border-radius: 0 4px 4px 0;
  background: var(--link-color, #0075f8);
}
/* All columns are to be in sight on a phone: the post is the last one. */
@media (max-width: 660px) {
  .gt-bar {
    width: calc(var(--part) * 2rem);
  }
  .gt-scroll table {
    font-size: 13px;
  }
  .gt-scroll th,
  .gt-scroll td {
    padding-right: 8px;
    white-space: normal;
  }
  .gt-scroll td:first-child,
  .gt-scroll .gt-number {
    white-space: nowrap;
  }
  .gt-scroll .gt-latest td:first-child {
    white-space: normal;
  }
  /* Only a long name is broken: whole, it would squeeze the other columns. */
  .gt-latest td:nth-child(2) a {
    display: inline-block;
    width: 6rem;
    overflow-wrap: anywhere;
  }
}

/* The highlighting of the tag box: a backdrop behind a transparent textarea. */
.gh-container {
  position: relative;
  width: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
}
.gh-backdrop {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  pointer-events: none;
  overflow: hidden;
  margin: 0;
  color: #333;
  white-space: pre-wrap;
  word-break: break-word;
  word-wrap: break-word;
  box-sizing: border-box;
  opacity: 0;
}
.gh-dark .gh-backdrop {
  color: #eee;
}
.gh-backdrop.gh-visible {
  opacity: 1;
  transition: opacity 0.8s ease-in-out;
}
/* Twice the class: over the color Danbooru gives its text fields. */
textarea.gh-input.gh-input {
  position: relative;
  z-index: 2;
  margin: 0;
  background-color: transparent !important;
  color: #333;
  caret-color: #000;
}
.gh-dark textarea.gh-input.gh-input {
  color: #eee;
  caret-color: #fff;
}
textarea.gh-input.gh-ghost {
  color: transparent !important;
  caret-color: transparent !important;
  transition: color 0.8s ease-in-out;
}
textarea.gh-input.gh-ghost::selection {
  background-color: rgba(0, 117, 255, 0.3);
  color: transparent;
}
`;
  class TagCounter {
    constructor(input, checkEnabled) {
      this.input = input;
      this.checkEnabled = checkEnabled;
      const counter = input.closest(".tag-editor")?.querySelector(".tag-count");
      if (!counter) return;
      const update = () => this.update(counter);
      new MutationObserver(update).observe(counter, {
        childList: true,
        characterData: true,
        subtree: true
      });
      input.addEventListener("input", update);
      document.addEventListener("selectionchange", update);
      update();
    }
    update(counter) {
      if (!this.checkEnabled()) return;
      const tags = splitWords(flattenTags(this.input.value).toLowerCase());
      const count = new Set(tags).size;
      const shown = counter.textContent ?? "";
      const right = shown.replace(/^\s*\d+/, String(count));
      if (right !== shown) counter.textContent = right;
    }
  }
  const STORAGE_KEY_ENABLED = "grouping_tags_enabled";
  const TAG_BOX = "#post_tag_string";
  const GIST_SYNC_KEYS = [
    "github_gist_token",
    "my_gist_id",
    "dta_dirty_shards",
    "dta_last_activity_ts"
  ];
  function isScriptEnabled() {
    const checkbox = document.querySelector(
      ".grouping-tags-switch input"
    );
    return checkbox ? checkbox.checked : _GM_getValue(STORAGE_KEY_ENABLED, false);
  }
  let syncedGroups = emptyGroups();
  let syncedBox = null;
  const flattenedBoxes = new WeakSet();
  let postGroups = null;
  function shownGroups(box) {
    return box === syncedBox ? syncedGroups : emptyGroups();
  }
  function noteShown(box, groups) {
    syncedBox = box;
    syncedGroups = groups;
  }
  async function loadAndRestoreTags() {
    if (!isScriptEnabled()) return;
    if (!postGroups || !await postGroups.load()) return;
    const input = document.querySelector(TAG_BOX);
    if (!input || flattenedBoxes.has(input)) return;
    if (input === syncedBox && input === document.activeElement) {
      input.addEventListener("blur", restoreLater, { once: true });
      return;
    }
    const saved = onlyTagsOf(postGroups.groups, input.value);
    const typed = normalizeGroups(parseGroupedTags(input.value).groups);
    const groups = mergeGroups(shownGroups(input), typed, saved);
    noteShown(input, saved);
    if (sameGroups(groups, typed)) return;
    const newText = reconstructTags(input.value, groups, input.defaultValue);
    if (input.value !== newText) {
      input.value = newText;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  function restoreLater() {
    void loadAndRestoreTags();
  }
  function setupDynamicFormObserver() {
    const observer = new MutationObserver((mutations) => {
      let shouldRestore = false;
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          for (const node of Array.from(mutation.addedNodes)) {
            if (node instanceof HTMLElement) {
              if (node.matches && (node.matches(TAG_BOX) || node.querySelector(TAG_BOX))) {
                shouldRestore = true;
                break;
              }
            }
          }
        }
        if (shouldRestore) break;
      }
      if (shouldRestore) {
        setTimeout(() => void loadAndRestoreTags(), 100);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  function createToggleSwitch(onSwitch) {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = "grouping-tags-enabled";
    checkbox.className = "toggle-switch";
    checkbox.checked = _GM_getValue(STORAGE_KEY_ENABLED, false);
    checkbox.addEventListener("change", () => {
      _GM_setValue(STORAGE_KEY_ENABLED, checkbox.checked);
      const box = document.querySelector(TAG_BOX);
      if (checkbox.checked) {
        if (box) flattenedBoxes.delete(box);
        void loadAndRestoreTags();
      } else {
        if (box && findGroups(box.value).length > 0) {
          box.value = flattenTags(box.value, box.defaultValue);
          box.dispatchEvent(new Event("input", { bubbles: true }));
          box.dispatchEvent(new Event("change", { bubbles: true }));
        }
        noteShown(null, emptyGroups());
      }
      onSwitch();
    });
    const label = document.createElement("label");
    label.htmlFor = checkbox.id;
    label.textContent = "Grouping";
    const container2 = document.createElement("span");
    container2.className = "grouping-tags-switch";
    container2.append(checkbox, label);
    return container2;
  }
  function insertToggleButton(onSwitch) {
    const heading = document.querySelector('label[for="post_tag_string"]');
    if (!heading?.parentElement) return;
    const toggle = createToggleSwitch(onSwitch);
    heading.parentElement.append(toggle);
    new ResizeObserver(() => alignWithRating(toggle)).observe(heading);
  }
  function alignWithRating(toggle) {
    toggle.style.marginLeft = "";
    const button = document.querySelector(".post_rating .radio");
    const row = button?.parentElement;
    const line = toggle.parentElement;
    if (!button || !row || !line) return;
    const startIn = (el, parent) => el.getBoundingClientRect().left - parent.getBoundingClientRect().left;
    const missing = startIn(button, row) + row.scrollLeft - startIn(toggle, line);
    if (missing <= 0) return;
    const margin = parseFloat(getComputedStyle(toggle).marginLeft);
    toggle.style.marginLeft = `${margin + missing}px`;
  }
  function nextTask() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  function setSubmitDisabled(form, submitter, disabled) {
    const button = submitter instanceof HTMLInputElement || submitter instanceof HTMLButtonElement ? submitter : form.querySelector('input[type="submit"]');
    if (button) button.disabled = disabled;
  }
  function onlyTagsOf(groups, text) {
    const tags = splitWords(flattenTags(text));
    return removeMissingTagsFromGroups(groups, tags).updatedGroups;
  }
  function areGroupsChanged(shown, typed, text) {
    return !sameGroups(onlyTagsOf(shown, text), typed);
  }
  function tagsBeforeEdit(form) {
    const old = form.querySelector("#post_old_tag_string");
    return new Set(splitWords((old?.value ?? "").toLowerCase()));
  }
  function setupFormInterception() {
    let isSubmitting = false;
    let isHandingOn = false;
    const checkedText = new WeakMap();
    const handOn = (form, submitter) => {
      if (typeof form.requestSubmit !== "function") {
        const button = submitter;
        if (button && button.name) {
          const hiddenInput = document.createElement("input");
          hiddenInput.type = "hidden";
          hiddenInput.name = button.name;
          hiddenInput.value = button.value;
          form.appendChild(hiddenInput);
        }
        form.submit();
        return;
      }
      isHandingOn = true;
      try {
        try {
          form.requestSubmit(submitter);
        } catch {
          form.requestSubmit();
        }
      } finally {
        isHandingOn = false;
      }
    };
    document.addEventListener(
      "submit",
      async (e) => {
        if (isHandingOn) return;
        const target = e.target;
        if (!target) return;
        const input = target.querySelector(TAG_BOX);
        if (!input) return;
        if (isSubmitting) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        const form = target;
        const enabled = isScriptEnabled();
        const broken = enabled && checkedText.get(form) !== input.value ? findBrokenGroup(input.value, tagsBeforeEdit(form)) : null;
        if (broken !== null) {
          e.preventDefault();
          e.stopImmediatePropagation();
          showToast(
            `Not saved: "${broken}" is not a group. Write Name[ tag1 tag2 ], the name with letters, numbers, _ and - only. If it is a tag, put \\ before its [.`,
            "error"
          );
          return;
        }
        const typed = input.value;
        const text = enabled ? unescapeBrackets(typed) : typed;
        const groups = enabled ? parseGroupedTags(typed).groups : emptyGroups();
        const shown = shownGroups(input);
        const typedGroups = normalizeGroups(groups);
        const isChanged = enabled && areGroupsChanged(shown, typedGroups, typed);
        if (!isChanged && Object.keys(groups).length === 0) {
          if (text !== typed) input.value = text;
          checkedText.set(form, text);
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        isSubmitting = true;
        const submitter = e.submitter;
        setSubmitDisabled(form, submitter, true);
        let ready = false;
        try {
          if (postGroups) {
            const categories = readTagCategories();
            const before = new Set(Object.values(shown).flat());
            const restricted = findRestrictedTags(groups, categories).filter(
              (tag) => !before.has(tag.toLowerCase())
            );
            if (restricted.length > 0) {
              const first = restricted.slice(0, 3).join(", ");
              showToast(
                `Not saved: artist, copyright and meta tags cannot be in a group: ${first}${restricted.length > 3 ? "..." : ""}`,
                "error"
              );
              return;
            }
            try {
              const outcome = await postGroups.change((saved) => {
                if (!isChanged) return saved;
                const merged = mergeGroups(shown, typedGroups, saved);
                sortGroupTags(merged, categories);
                return merged;
              });
              if (outcome.kind === "cancelled") return;
              if (outcome.kind === "invalid") {
                showToast(`Not saved: ${outcome.message}.`, "error");
                return;
              }
            } catch (error) {
              console.error("GroupingTags: could not save the groups", error);
              showToast(
                "Not saved: the groups could not be kept in this browser. Turn Grouping Tags off to save the tags without them.",
                "error"
              );
              return;
            }
          }
          flattenedBoxes.add(input);
          noteShown(input, emptyGroups());
          input.value = flattenTags(typed, input.defaultValue);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          checkedText.set(form, input.value);
          ready = true;
        } catch (error) {
          console.error("GroupingTags: the submit failed", error);
          showToast(
            "Not saved: Grouping Tags failed. Turn it off to save the tags without groups.",
            "error"
          );
        } finally {
          isSubmitting = false;
          setSubmitDisabled(form, submitter, false);
        }
        if (!ready) return;
        await nextTask();
        handOn(form, submitter);
      },
      { capture: true }
    );
  }
  function dropGistSyncLeftovers() {
    GIST_SYNC_KEYS.forEach((key) => _GM_deleteValue(key));
  }
  async function offerOldGroups(posts, sidebar) {
    const viewerId = getViewerId();
    if (viewerId === null || !await posts.load()) return;
    const count = async () => (await findOldToShare()).posts.length;
    const share = async () => {
      await shareOldGroups(viewerId);
      await posts.reread();
      if (await count() < 2) sidebar.offerShareAll(null);
    };
    const run = () => {
      share().catch((error) => reportStoreError("read", error));
    };
    const found = await count();
    if (found > 0) _GM_registerMenuCommand("Share old groups…", run);
    if (found > 1) sidebar.offerShareAll(run);
  }
  function createHighlighter(box) {
    const overlay = box.closest(".colored-tag-input")?.querySelector(".colored-tag-input-overlay");
    return overlay ? new NativeOverlayMarker(overlay, isScriptEnabled) : new SyntaxHighlighter(box, isScriptEnabled);
  }
  function createDisplay(box, posts) {
    const sidebar = posts && new SidebarInjector(isScriptEnabled, posts);
    let highlighter = null;
    let historyLink = null;
    let isStarted = false;
    const start = () => {
      isStarted = true;
      if (box) highlighter = createHighlighter(box);
      if (!posts || !sidebar) return;
      historyLink = addHistoryLink(posts);
      addAdminCommands(getViewerId());
      offerOldGroups(posts, sidebar).catch(
        (error) => reportStoreError("read", error)
      );
    };
    return () => {
      const isOn = isScriptEnabled();
      if (isOn && !isStarted) start();
      highlighter?.redraw();
      if (historyLink) historyLink.hidden = !isOn;
      if (isOn) void sidebar?.show();
      else sidebar?.hide();
    };
  }
  function main() {
    dropGistSyncLeftovers();
    const style = document.createElement("style");
    style.textContent = GLOBAL_CSS;
    document.head.appendChild(style);
    showCarriedToast();
    if (location.pathname === STATS_PAGE) {
      openStatsPage();
      return;
    }
    const postId = getPostId();
    postGroups = postId ? new PostGroups(postId) : null;
    postGroups?.onChange(() => void loadAndRestoreTags());
    const box = document.querySelector(TAG_BOX);
    const display = createDisplay(box, postGroups);
    insertToggleButton(display);
    setupFormInterception();
    void loadAndRestoreTags();
    setupDynamicFormObserver();
    if (isScriptEnabled()) display();
    if (box) {
      new SmartInputHandler(box, isScriptEnabled);
      new TagCounter(box, isScriptEnabled);
    }
  }
  main();

})();