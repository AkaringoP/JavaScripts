/**
 * @fileoverview The colors of the groups: away from the colors of Danbooru's
 * tag categories, and away from each other on one post.
 */

/** Danbooru's variables for the colors of its tag categories. */
const CATEGORY_COLORS = [
  '--artist-tag-color',
  '--copyright-tag-color',
  '--character-tag-color',
  '--general-tag-color',
  '--meta-tag-color',
];

/** The degrees on each side of a category's hue that no group gets. */
const CATEGORY_MARGIN = 25;

/** The hues left for groups, worked out once for each theme. */
const groupHues = new Map<boolean, number[]>();

function saturationAndLightness(isDark: boolean): [number, number] {
  return isDark ? [70, 70] : [65, 45];
}

/**
 * The hue of an sRGB color on the OKLab circle, in degrees. Equal steps look
 * equal there; on HSL's circle the greens alone take up a third.
 *
 * @param rgb The channels, each from 0 to 255.
 */
function perceivedHue(rgb: number[]): number {
  const [r, g, b] = rgb.map(value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const greenRed = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const blueYellow = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return (Math.atan2(blueYellow, greenRed) * 180) / Math.PI;
}

/** Converts a hue in degrees and two percentages to sRGB channels. */
function hslToRgb(
  hue: number,
  saturation: number,
  lightness: number,
): number[] {
  const l = lightness / 100;
  const range = (saturation / 100) * Math.min(l, 1 - l);
  return [0, 8, 4].map(n => {
    const k = (n + hue / 30) % 12;
    return 255 * (l - range * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  });
}

/**
 * The HSL hues that do not look like any of the given colors.
 *
 * @param categories The colors to keep away from, as sRGB channels.
 * @param isDark Whether the page is dark, which takes lighter colors.
 * @returns Whole degrees, or every hue when nothing is left.
 */
export function huesAwayFrom(
  categories: number[][],
  isDark: boolean,
): number[] {
  const [saturation, lightness] = saturationAndLightness(isDark);
  const taken = categories.map(perceivedHue);
  const all = Array.from({length: 360}, (_, hue) => hue);
  const free = all.filter(hue => {
    const own = perceivedHue(hslToRgb(hue, saturation, lightness));
    return taken.every(other => hueDistance(own, other) >= CATEGORY_MARGIN);
  });
  return free.length > 0 ? free : all;
}

/**
 * Reads the category colors of the page's theme. An element has to take each
 * one: a variable may hold any way of writing a color.
 */
function readCategoryColors(): number[][] {
  const probe = document.createElement('span');
  document.body.appendChild(probe);
  const colors = CATEGORY_COLORS.flatMap(name => {
    probe.style.color = `var(${name}, transparent)`;
    const color = window.getComputedStyle(probe).color;
    const rgb = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    return rgb ? [rgb.slice(1).map(Number)] : [];
  });
  probe.remove();
  return colors;
}

/**
 * The hues a group may have on this page. A red group name would read as an
 * artist: groups stand next to the tags, in the sidebar and in the tag box.
 */
function pageGroupHues(isDark: boolean): number[] {
  let hues = groupHues.get(isDark);
  if (!hues) {
    hues = huesAwayFrom(readCategoryColors(), isDark);
    groupHues.set(isDark, hues);
  }
  return hues;
}

/** The degrees two groups of one post are kept apart, while hues last. */
const GROUP_GAP = 20;

/** How many draws a group gets to find a hue no other group has. */
const MAX_DRAWS = 60;

/**
 * Borland C's rand(), the one StarCraft rolls its dice with: times 22695477,
 * plus 1, and bits 30 to 16 are the number. One seed gives one sequence,
 * which is why a replay repeats every miss, and why a group has its color
 * again on the next visit.
 *
 * @returns Numbers from 0 to 32767, without end.
 */
export function* borlandRand(seed: number): Generator<number, never> {
  let state = seed;
  for (;;) {
    state = (Math.imul(state, 22695477) + 1) & 0x7fffffff;
    yield state >>> 16;
  }
}

/** A number for a name, the same every time. */
function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
}

/** The degrees between two hues, the short way round. */
function hueDistance(one: number, other: number): number {
  const apart = Math.abs(one - other) % 360;
  return Math.min(apart, 360 - apart);
}

/**
 * Gives each group of a post its color. A group draws hues from its name
 * until one is far enough from the groups before it, so a group added later
 * leaves the others' colors alone. The color can differ between posts only
 * where two groups would look alike.
 *
 * @param names The names of the post's groups, in their saved order.
 * @param isDark Whether the page is dark, which takes lighter colors.
 * @param hues The hues to choose from.
 * @returns A CSS color for each name.
 */
export function groupColors(
  names: Iterable<string>,
  isDark: boolean,
  hues: number[] = pageGroupHues(isDark),
): Map<string, string> {
  const [saturation, lightness] = saturationAndLightness(isDark);
  const colors = new Map<string, string>();
  const taken: number[] = [];

  for (const name of new Set(names)) {
    const seed = hashName(name);
    const draws = borlandRand(seed);
    // The first draws of near seeds (Girl1, Girl2) are near each other.
    for (let i = 0; i < 3; i++) draws.next();

    let hue = 0;
    let seen = 0;
    let gap = -1;
    for (let i = 0; i < MAX_DRAWS && gap < GROUP_GAP; i++) {
      const drawn = hues[(draws.next().value * hues.length) >> 15];
      const look = perceivedHue(hslToRgb(drawn, saturation, lightness));
      const distance = Math.min(
        360,
        ...taken.map(other => hueDistance(look, other)),
      );
      if (distance > gap) [hue, seen, gap] = [drawn, look, distance];
    }
    taken.push(seen);

    // Groups with near hues still differ a little in these two.
    const s = saturation + (seed % 20) - 10;
    const l = lightness + (seed % 10) - 5;
    colors.set(name, `hsl(${hue}, ${s}%, ${l}%)`);
  }
  return colors;
}
