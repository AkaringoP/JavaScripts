// ==UserScript==
// @name         Danbooru Grouping Tags
// @namespace    http://tampermonkey.net/
// @version      1.0.99
// @author       AkaringoP
// @description  Grouping Tags for Danbooru
// @icon         https://danbooru.donmai.us/favicon.ico
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js
// @match        https://danbooru.donmai.us/posts/*
// @grant        GM_deleteValue
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

  var _GM_deleteValue = (() => typeof GM_deleteValue != "undefined" ? GM_deleteValue : void 0)();
  var _GM_getValue = (() => typeof GM_getValue != "undefined" ? GM_getValue : void 0)();
  var _GM_setValue = (() => typeof GM_setValue != "undefined" ? GM_setValue : void 0)();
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
  function closingBracket(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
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
      const open = i++;
      if (!isBracket(text, open, "[")) continue;
      const start = wordStart(text, open);
      const name = text.slice(start, open);
      if (!GROUP_NAME.test(name)) continue;
      const close = closingBracket(text, open);
      if (close === -1) continue;
      const content = text.slice(open + 1, close);
      if (content === "" || /\s/.test(content)) {
        found.push({ name, start, open, close });
      }
      i = close + 1;
    }
    return found;
  }
  function opensGroup(text, open) {
    if (!isBracket(text, open, "[") || bracketDepth(text, open) > 0) return false;
    if (!GROUP_NAME.test(text.slice(wordStart(text, open), open))) return false;
    const close = closingBracket(text, open);
    return close === -1 || findGroups(text).some((group) => group.open === open);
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
    const groups = findGroups(text).map(({ name, start, open, close }) => {
      loose += text.slice(cursor, start) + " ";
      cursor = close + 1;
      return { name, content: text.slice(open + 1, close) };
    });
    return { loose: loose + text.slice(cursor), groups };
  }
  function parseGroupedTags(text) {
    const { loose, groups: cut } = cutGroups(text);
    const groups = emptyGroups();
    for (const { name, content } of cut) {
      const tags = splitWords(content).map(unescapeBrackets);
      groups[name] = groups[name] ? Array.from( new Set([...groups[name], ...tags])) : tags;
    }
    return { groups, originalTags: splitWords(loose).map(unescapeBrackets) };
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
  function finishedGroupTags(text, caret) {
    const finished = new Map();
    for (const { name, open, close } of findGroups(text)) {
      const tags = finished.get(name) ?? new Set();
      finished.set(name, tags);
      for (const { word, start, end } of wordsBetween(text, open + 1, close)) {
        if (caret < start || caret > end) tags.add(tagOf(word));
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
      ({ name, open, close }) => wordsBetween(text, open + 1, close).map(({ word, end }) => ({
        group: name,
        tag: tagOf(word),
        end
      }))
    );
    const taken = new Set();
    const edits = [];
    for (const { group, tag } of added) {
      taken.add(tag);
      const place = words.find((w) => w.group === group && w.tag === tag);
      if (!place) continue;
      const implied = impliedBy(tag).filter(
        (name) => present.has(name) && !words.some((w) => w.group === group && w.tag === name)
      );
      if (implied.length === 0) continue;
      for (const name of implied) {
        taken.add(name);
        words.push({ group, tag: name, end: place.end });
      }
      edits.push({
        start: place.end,
        end: place.end,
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
      const open = [...word].findIndex((_, i) => isBracket(word, i, "["));
      if (open < 1) return false;
      const close = closingBracket(word, open);
      if (close === -1) return true;
      return close === word.length - 1 && GROUP_NAME.test(word.slice(0, open)) && knownTags.has(word.slice(open + 1, close).toLowerCase());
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
  function flattenTags(text) {
    const grouped = Object.values(parseGroupedTags(text).groups).flat();
    const lines = dropRepeated([...looseLines(text), grouped]);
    return lines.length > 0 ? joinLines(lines) + " " : "";
  }
  function normalizeGroups(groups) {
    const normalized = emptyGroups();
    for (const [name, tags] of Object.entries(groups)) {
      normalized[name] = [...new Set(tags.map((tag) => tag.toLowerCase()))];
    }
    return normalized;
  }
  function reconstructTags(currentText, groupData) {
    const lines = flattenTags(currentText).split("\n").map(splitWords);
    const currentTags = lines.flat();
    const byName = new Map(currentTags.map((tag) => [tag.toLowerCase(), tag]));
    const used = new Set();
    const formedGroups = [];
    for (const [name, tags] of Object.entries(groupData)) {
      const present = tags.map((t) => t.toLowerCase()).filter((t) => byName.has(t));
      if (present.length === 0) continue;
      present.forEach((tag) => used.add(tag));
      const words = present.map((tag) => escapeTag(byName.get(tag)));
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
  function reasonOf(error) {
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
      `Grouping Tags could not ${action} this post's groups: ${reasonOf(error)}`,
      "error",
      6e3
    );
  }
  function showToast(message, type = "info", duration = 3e3) {
    const toast = document.createElement("div");
    toast.className = "grouping-tags-toast";
    toast.classList.toggle("gt-error", type === "error");
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("gt-shown"));
    setTimeout(() => {
      toast.classList.remove("gt-shown");
      setTimeout(() => toast.remove(), 300);
    }, duration);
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
    textarea;
    container;
    backdrop;
    debounceTimer = null;
    idleTimer = null;
    boxMargin = null;
    constructor(textarea) {
      this.textarea = textarea;
      this.init();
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
      const redraw = () => {
        this.onInputDebounced();
        this.showOwnText();
      };
      this.textarea.addEventListener("input", redraw);
      this.textarea.addEventListener("change", redraw);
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
      this.update();
      this.showOwnText();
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
      const groups = findGroups(text);
      const colors = groupColors(
        groups.map((group) => group.name),
        detectDarkTheme()
      );
      for (const { name, start, open, close } of groups) {
        const style = `style="color: ${colors.get(name)}; font-weight: bold;"`;
        html += escapeHtml(text.slice(cursor, start));
        html += `<span ${style}>${escapeHtml(name)}[</span>`;
        html += escapeHtml(text.slice(open + 1, close));
        html += `<span ${style}>]</span>`;
        cursor = close + 1;
      }
      return html + escapeHtml(text.slice(cursor));
    }
  }
  class NativeOverlayMarker {
    constructor(overlay) {
      this.overlay = overlay;
      this.observer = new MutationObserver(() => this.mark());
      this.mark();
    }
    observer;
    mark() {
      this.observer.disconnect();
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
      this.observer.observe(this.overlay, { childList: true });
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
  const CHUNK_SIZE = 100;
  const PAGE_LIMIT = 1e3;
  const TIMEOUT_MS = 8e3;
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
      signal: AbortSignal.timeout(TIMEOUT_MS)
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
    constructor(fetchNames = fetchDirect) {
      this.fetchNames = fetchNames;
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
      input.addEventListener("input", (e) => this.onInput(e));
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
        const caret = this.input.selectionStart;
        if (this.input.value[caret] === "]") {
          e.preventDefault();
          this.input.setSelectionRange(caret + 1, caret + 1);
        }
      }
    }
leaveGroup(e) {
      const { value: text, selectionStart: caret } = this.input;
      if (caret > 0 && /[^\s[]/.test(text[caret - 1])) return;
      const match = /^[ \t]*\]([ \t]*)/.exec(text.slice(caret));
      if (!match || !this.closesGroup(text, caret + match[0].indexOf("]"))) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      const target = caret + match[0].length;
      this.input.setSelectionRange(target, target);
      if (match[1] === "") this.edit(() => this.insert(" "));
    }
openGroup(nameEnd, end) {
      const text = this.input.value;
      if (bracketDepth(text, nameEnd) > 0) return false;
      const nameStart = wordStart(text, nameEnd);
      const name = text.slice(nameStart, nameEnd);
      if (!GROUP_NAME.test(name)) return false;
      const existing = findGroups(text).find((group) => group.name === name);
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
      return true;
    }
    onInput(e) {
      if (this.isEditing || this.isComposing || !this.checkEnabled()) return;
      if (/^(delete|history)/.test(e.inputType ?? "")) {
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
      if (/[^\s[]/.test(text[caret - 1] ?? "") && this.closesGroup(text, caret)) {
        this.edit(() => {
          this.insert(" ");
          this.moveCaret(-1);
        });
      }
      this.tidy();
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
  const DB_NAME = "GroupingTagsDB";
  const DB_VERSION = 1;
  const STORE_NAME = "post_tags";
  let dbPromise = null;
  function openDB() {
    dbPromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "postId" });
        }
      };
      request.onsuccess = () => {
        request.result.onclose = () => {
          dbPromise = null;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
    return dbPromise;
  }
  function groupsOf(row) {
    const groups = emptyGroups();
    for (const [name, tags] of Object.entries(row?.groups ?? {})) {
      groups[name] = [...tags];
    }
    return groups;
  }
  async function readGroups(postId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(postId);
      request.onsuccess = () => resolve(groupsOf(request.result));
      request.onerror = () => reject(request.error);
    });
  }
  async function changeGroups(postId, change) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      let groups = emptyGroups();
      const fail = (error) => {
        reject(error ?? new Error("The groups were not saved."));
      };
      const request = store.get(postId);
      request.onsuccess = () => {
        const row = request.result;
        const before = JSON.stringify(groupsOf(row));
        try {
          groups = change(groupsOf(row));
          if (JSON.stringify(groups) === before) return;
          if (Object.keys(groups).length === 0) {
            store.delete(postId);
          } else {
            const changed = {
              postId,
              updatedAt: Date.now(),
              isImported: false,
              groups
            };
            store.put(changed);
          }
        } catch (error) {
          fail(error);
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(groups);
      transaction.onerror = () => fail(transaction.error);
      transaction.onabort = () => fail(transaction.error);
    });
  }
  function canonical(groups) {
    const names = Object.keys(groups).sort();
    return JSON.stringify(names.map((name) => [name, [...groups[name]].sort()]));
  }
  function tagsOf(groups, name) {
    return Object.prototype.hasOwnProperty.call(groups, name) ? groups[name] : [];
  }
  function sameGroups(a, b) {
    return canonical(a) === canonical(b);
  }
  function mergeGroups(base, mine, theirs) {
    if (sameGroups(base, theirs)) return mine;
    const merged = emptyGroups();
    const names = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
    for (const name of names) {
      const was = tagsOf(base, name);
      const now = tagsOf(mine, name);
      const kept = tagsOf(theirs, name).filter(
        (tag) => !was.includes(tag) || now.includes(tag)
      );
      const added = now.filter((tag) => !was.includes(tag));
      const tags = [... new Set([...kept, ...added])];
      if (tags.length > 0) merged[name] = tags;
    }
    return merged;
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
  class SidebarInjector {
    checkEnabled;
    constructor(checkEnabled) {
      this.checkEnabled = checkEnabled;
      void this.init();
    }
allGroups = emptyGroups();
    async init() {
      if (!this.checkEnabled()) return;
      const postId = getPostId();
      if (!postId) return;
      try {
        this.allGroups = await readGroups(postId);
      } catch (error) {
        reportStoreError("read", error);
        return;
      }
      this.injectIndicators();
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
      select.addEventListener("change", () => {
        if (select.value === "groups") this.renderGroupView();
        else this.renderDefaultView();
      });
      const container = document.createElement("div");
      container.className = "grouping-tags-view-switch";
      container.append(select);
      tagList.prepend(container);
    }
injectIndicators() {
      const tagList = document.querySelector("#tag-list");
      if (tagList) {
        tagList.classList.toggle("grouping-tags-dark", detectDarkTheme());
        this.addViewSwitch(tagList);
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
      const container = document.getElementById("grouping-tags-custom-list");
      return [
        ...document.querySelectorAll(
          "#tag-list .character-tag-list, #tag-list .general-tag-list"
        )
      ].filter((section) => !container?.contains(section));
    }
renderDefaultView() {
      for (const [li, { parent, nextSibling }] of [
        ...this.originalParents
      ].reverse()) {
        parent.insertBefore(li, nextSibling);
      }
      this.originalParents.clear();
      document.getElementById("grouping-tags-custom-list")?.remove();
      for (const section of this.nativeSections()) {
        section.classList.remove("grouping-tags-hidden");
      }
    }
renderGroupView() {
      this.renderDefaultView();
      const groups = this.allGroups;
      const colors = this.colors();
      const container = document.createElement("div");
      container.id = "grouping-tags-custom-list";
      const first = this.nativeSections()[0];
      if (first) first.before(container);
      else document.querySelector("#tag-list")?.append(container);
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
        if (color) {
          header.style.color = color;
          header.style.borderBottomColor = color;
        }
        const list = document.createElement("ul");
        list.className = "general-tag-list";
        const shown = tags.filter((tag) => moveOrCopy(tag, list));
        if (shown.length > 0) container.append(header, list);
      };
      for (const name of Object.keys(groups).sort()) {
        addSection(name, groups[name], colors.get(name));
      }
      const grouped = new Set(Object.values(groups).flat());
      const ungrouped = [
        ...document.querySelectorAll("li[data-tag-name]")
      ].map((row) => row.dataset.tagName).filter((tag) => !grouped.has(tag));
      addSection("Ungrouped", ungrouped);
      for (const section of this.nativeSections()) {
        section.classList.add("grouping-tags-hidden");
      }
    }
colors(newName) {
      const names = Object.keys(this.allGroups);
      if (newName) names.push(newName);
      return groupColors(names, detectDarkTheme());
    }
createButton(li, groupNames, colors) {
      const existing = li.querySelector(".grouping-tags-indicator");
      existing?.remove();
      const btn = document.createElement("span");
      btn.className = "grouping-tags-indicator";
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
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const tagName = li.dataset.tagName;
        if (tagName) this.toggleGroupMenu(btn, tagName);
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
      return { row, circle, label };
    }
createNewGroupRow(onName) {
      const { row, circle, label } = this.createMenuRow("New Group", "Space");
      circle.classList.add("gt-plus");
      const input = document.createElement("input");
      input.className = "grouping-tags-menu-input";
      input.placeholder = "Name";
      input.autocomplete = "off";
      input.autocapitalize = "off";
      input.spellcheck = false;
      input.enterKeyHint = "done";
      const open = () => {
        if (input.isConnected) return;
        label.replaceWith(input);
        input.focus();
      };
      const reset = () => {
        input.value = "";
        input.replaceWith(label);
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
      row.addEventListener("click", open);
      input.addEventListener("input", () => {
        input.classList.remove("gt-invalid");
        const name = input.value.trim();
        circle.classList.toggle("gt-plus", !name);
        circle.classList.toggle("gt-selected", !!name);
        if (name) {
          row.style.setProperty("--group-color", this.colors(name).get(name));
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
      return { row, open, submit };
    }
menuButton = null;
closeMenu = null;
markMenuButton(btn) {
      this.menuButton?.classList.remove("gt-active");
      btn?.classList.add("gt-active");
      this.menuButton = btn;
    }
    toggleGroupMenu(btn, tagName) {
      const opened = this.menuButton;
      this.closeMenu?.();
      if (opened === btn) return;
      this.markMenuButton(btn);
      const menu = document.createElement("div");
      menu.className = "grouping-tags-menu";
      menu.classList.toggle("gt-dark", detectDarkTheme());
      const selectedGroups = new Set(
        Object.keys(this.allGroups).filter(
          (name) => this.allGroups[name].includes(tagName)
        )
      );
      const selectedBefore = new Set(selectedGroups);
      const postTags = readTagCategories();
      const implicationsReady = implications.load(postTags.keys());
      const saveAndClose = async () => {
        document.removeEventListener("click", outsideClickListener);
        document.removeEventListener("keydown", onKeyDown, true);
        this.closeMenu = null;
        this.markMenuButton(null);
        menu.classList.remove("gt-open");
        setTimeout(() => menu.remove(), 300);
        await implicationsReady;
        const toggled = [
          ... new Set([...selectedGroups, ...selectedBefore])
        ].filter((name) => selectedGroups.has(name) !== selectedBefore.has(name));
        const postId = getPostId();
        if (toggled.length === 0 || !postId) return;
        try {
          this.allGroups = await changeGroups(postId, (saved) => {
            for (const name of toggled) {
              const tags = saved[name] ?? [];
              saved[name] = selectedGroups.has(name) ? withImplied(
                tags,
                tagName,
                implications.impliedBy(tagName),
                postTags
              ) : withoutImplied(
                tags,
                tagName,
                (tag) => implications.impliedBy(tag)
              );
            }
            sortGroupTags(saved, postTags);
            return saved;
          });
        } catch (error) {
          reportStoreError("save", error);
          return;
        }
        this.injectIndicators();
        window.dispatchEvent(new CustomEvent("grouping-tags-db-update"));
      };
      this.closeMenu = () => void saveAndClose();
      const outsideClickListener = (e) => {
        if (!e.composedPath().includes(menu)) void saveAndClose();
      };
      setTimeout(
        () => document.addEventListener("click", outsideClickListener),
        0
      );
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
      const newGroup = this.createNewGroupRow((name) => {
        selectedGroups.add(name);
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
      const isOver = circle.bottom + height > window.innerHeight && circle.top > height;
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
  }
  const GLOBAL_CSS = `
/* As wide as Danbooru's tag box (.fixed-width-container), so that the
   toggle ends where the box does. On a phone it wraps to a line of its
   own: the row would hide it past its edge. */
.grouping-tags-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  max-width: 60rem;
}
.grouping-tags-row > * {
  flex-shrink: 0;
}
.grouping-tags-toggle-container {
  margin-left: auto;
  padding-left: 20px;
  display: inline-flex;
  align-items: center;
}
.grouping-tags-label {
  margin-right: 8px;
  font-weight: bold;
}
.grouping-tags-switch {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 20px;
}
.grouping-tags-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}
.grouping-tags-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #ccc;
  transition: .4s;
  border-radius: 20px;
}
.grouping-tags-slider:before {
  position: absolute;
  content: "";
  height: 16px;
  width: 16px;
  left: 2px;
  bottom: 2px;
  background-color: white;
  transition: .4s;
  border-radius: 50%;
}
input:checked + .grouping-tags-slider {
  background-color: #0075ff;
}
input:focus + .grouping-tags-slider {
  box-shadow: 0 0 1px #2196F3;
}
input:checked + .grouping-tags-slider:before {
  transform: translateX(20px);
}

.grouping-tags-view-switch {
  display: flex;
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
  color: var(--menu-muted);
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
    min-width: 190px;
    font-size: 16px;
    touch-action: manipulation;
  }
  .grouping-tags-menu-row {
    gap: 10px;
    height: 44px;
    padding: 0 10px 0 6px;
  }
  .grouping-tags-menu-row:active,
  .grouping-tags-menu-close:active {
    background-color: rgba(128, 128, 128, 0.25);
  }
  .grouping-tags-menu-circle {
    width: 24px;
    height: 24px;
  }
  .grouping-tags-menu-list {
    max-height: 286px;
  }
  .grouping-tags-menu-key {
    display: none;
  }
  input.grouping-tags-menu-input {
    flex: 1;
    height: 34px;
  }
  .grouping-tags-menu-close {
    order: 1;
    height: 44px;
    margin-top: 4px;
    padding: 0;
    background-color: #0075ff;
    color: #fff;
    font-weight: bold;
    line-height: 44px;
    text-align: center;
  }
  .grouping-tags-menu-close::before {
    content: 'Done';
  }
}

.grouping-tags-toast {
  position: fixed;
  bottom: 20px;
  left: 50%;
  z-index: 10000;
  max-width: 90vw;
  padding: 10px 20px;
  border-radius: 4px;
  background-color: #323232;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.3);
  color: #fff;
  font-size: 14px;
  pointer-events: none;
  opacity: 0;
  transform: translateX(-50%) translateY(20px);
  transition: transform 0.3s, opacity 0.3s;
}
.grouping-tags-toast.gt-error {
  background-color: #d32f2f;
}
.grouping-tags-toast.gt-shown {
  opacity: 1;
  transform: translateX(-50%);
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
  function shownGroups(box) {
    return box === syncedBox ? syncedGroups : emptyGroups();
  }
  function noteShown(box, groups) {
    syncedBox = box;
    syncedGroups = groups;
  }
  async function loadAndRestoreTags() {
    if (!isScriptEnabled()) return;
    const postId = getPostId();
    if (!postId) return;
    const input = document.querySelector(TAG_BOX);
    if (!input) return;
    let saved;
    try {
      saved = await readGroups(postId);
    } catch (error) {
      reportStoreError("read", error);
      return;
    }
    const typed = normalizeGroups(parseGroupedTags(input.value).groups);
    const groups = mergeGroups(shownGroups(input), typed, saved);
    noteShown(input, saved);
    if (sameGroups(groups, typed)) return;
    const newText = reconstructTags(input.value, groups);
    if (input.value !== newText) {
      input.value = newText;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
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
  function createToggleSwitch() {
    const container = document.createElement("span");
    container.className = "grouping-tags-toggle-container";
    const label = document.createElement("label");
    label.className = "grouping-tags-label";
    label.textContent = "Grouping Tags:";
    const switchLabel = document.createElement("label");
    switchLabel.className = "grouping-tags-switch";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = _GM_getValue(STORAGE_KEY_ENABLED, false);
    checkbox.addEventListener("change", () => {
      _GM_setValue(STORAGE_KEY_ENABLED, checkbox.checked);
      if (checkbox.checked) {
        void loadAndRestoreTags();
      } else {
        const input = document.querySelector(TAG_BOX);
        if (input) {
          const currentText = input.value;
          if (findGroups(currentText).length > 0) {
            input.value = flattenTags(currentText);
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }
        noteShown(null, emptyGroups());
      }
    });
    const slider = document.createElement("span");
    slider.className = "grouping-tags-slider";
    switchLabel.appendChild(checkbox);
    switchLabel.appendChild(slider);
    container.appendChild(label);
    container.appendChild(switchLabel);
    return container;
  }
  function insertToggleButton() {
    const labels = Array.from(document.querySelectorAll("label"));
    const ratingLabel = labels.find((l) => l.innerText.includes("Rating"));
    if (ratingLabel && ratingLabel.parentElement) {
      const parent = ratingLabel.parentElement;
      parent.classList.add("grouping-tags-row");
      parent.appendChild(createToggleSwitch());
    }
  }
  function nextTask() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  function setSubmitDisabled(form, submitter, disabled) {
    const button = submitter instanceof HTMLInputElement || submitter instanceof HTMLButtonElement ? submitter : form.querySelector('input[type="submit"]');
    if (button) button.disabled = disabled;
  }
  async function followPlainSubmit(postId, text, isEmptiedByUser, shown) {
    const tags = splitWords(text);
    await changeGroups(postId, (saved) => {
      const groups = isEmptiedByUser ? mergeGroups(shown, emptyGroups(), saved) : saved;
      return removeMissingTagsFromGroups(groups, tags).updatedGroups;
    });
  }
  function tagsBeforeEdit(form) {
    const old = form.querySelector("#post_old_tag_string");
    return new Set(splitWords((old?.value ?? "").toLowerCase()));
  }
  function setupFormInterception() {
    let isSubmitting = false;
    let isHandingOn = false;
    const flattenedForms = new WeakSet();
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
            "error",
            8e3
          );
          return;
        }
        const typed = input.value;
        const text = enabled ? unescapeBrackets(typed) : typed;
        const postId = getPostId();
        const parsed = enabled ? parseGroupedTags(typed) : null;
        if (!parsed || Object.keys(parsed.groups).length === 0) {
          if (text !== typed) input.value = text;
          checkedText.set(form, text);
          const isEmptiedByUser = enabled && !flattenedForms.has(form);
          const shown = shownGroups(input);
          setTimeout(() => {
            if (e.defaultPrevented || !postId) return;
            followPlainSubmit(postId, text, isEmptiedByUser, shown).catch(
              (err) => console.error("GroupingTags: the groups did not follow", err)
            );
          }, 0);
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        isSubmitting = true;
        const submitter = e.submitter;
        setSubmitDisabled(form, submitter, true);
        let ready = false;
        try {
          if (postId) {
            const categories = readTagCategories();
            const restricted = findRestrictedTags(parsed.groups, categories);
            if (restricted.length > 0) {
              const shown = restricted.slice(0, 3).join(", ");
              showToast(
                `Not saved: artist, copyright and meta tags cannot be in a group: ${shown}${restricted.length > 3 ? "..." : ""}`,
                "error",
                5e3
              );
              return;
            }
            sortGroupTags(parsed.groups, categories);
            const typedGroups = normalizeGroups(parsed.groups);
            try {
              const shown = shownGroups(input);
              const kept = await changeGroups(postId, (saved) => {
                const groups = mergeGroups(shown, typedGroups, saved);
                sortGroupTags(groups, categories);
                return groups;
              });
              noteShown(input, kept);
            } catch (error) {
              console.error("GroupingTags: could not save the groups", error);
              showToast(
                "Not saved: the groups could not be kept in this browser. Turn Grouping Tags off to save the tags without them.",
                "error",
                8e3
              );
              return;
            }
          }
          input.value = flattenTags(typed);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          flattenedForms.add(form);
          checkedText.set(form, input.value);
          ready = true;
        } catch (error) {
          console.error("GroupingTags: the submit failed", error);
          showToast(
            "Not saved: Grouping Tags failed. Turn it off to save the tags without groups.",
            "error",
            8e3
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
    window.addEventListener(
      "grouping-tags-db-update",
      () => void loadAndRestoreTags()
    );
  }
  function dropGistSyncLeftovers() {
    GIST_SYNC_KEYS.forEach((key) => _GM_deleteValue(key));
  }
  function main() {
    dropGistSyncLeftovers();
    const style = document.createElement("style");
    style.textContent = GLOBAL_CSS;
    document.head.appendChild(style);
    insertToggleButton();
    setupFormInterception();
    void loadAndRestoreTags();
    setupDynamicFormObserver();
    const box = document.querySelector(TAG_BOX);
    if (box) {
      if (isScriptEnabled()) {
        const overlay = box.closest(".colored-tag-input")?.querySelector(".colored-tag-input-overlay");
        if (overlay) new NativeOverlayMarker(overlay);
        else new SyntaxHighlighter(box);
      }
      new SmartInputHandler(box, isScriptEnabled);
      new TagCounter(box, isScriptEnabled);
    }
    new SidebarInjector(isScriptEnabled);
  }
  main();

})();