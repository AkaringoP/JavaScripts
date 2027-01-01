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
    return taken.every(other => {
      const apart = Math.abs(own - other) % 360;
      return Math.min(apart, 360 - apart) >= CATEGORY_MARGIN;
    });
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

/** The hues a group may have on this page. */
function pageGroupHues(isDark: boolean): number[] {
  let hues = groupHues.get(isDark);
  if (!hues) {
    hues = huesAwayFrom(readCategoryColors(), isDark);
    groupHues.set(isDark, hues);
  }
  return hues;
}

/**
 * The color of a group, always the same for the same name and theme. It keeps
 * away from the colors of Danbooru's tag categories, next to which it stands
 * in the sidebar and in the tag box: a red group name would read as an artist.
 *
 * @param str The group's name.
 * @param isDark Whether the page is dark, which takes lighter colors.
 * @param hues The hues to choose from.
 * @returns A CSS color, `hsl(h, s%, l%)`.
 */
export function stringToColor(
  str: string,
  isDark: boolean,
  hues: number[] = pageGroupHues(isDark),
): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const seed = Math.abs(hash);

  // The golden ratio puts names with near hashes far apart.
  const goldenRatio = 0.618033988749895;
  const hue = hues[Math.floor(((seed * goldenRatio) % 1) * hues.length)];

  // Groups with near hues still differ a little in these two.
  const [saturation, lightness] = saturationAndLightness(isDark);
  const s = saturation + (seed % 20) - 10;
  const l = lightness + (seed % 10) - 5;
  return `hsl(${hue}, ${s}%, ${l}%)`;
}

/**
 * Detects if the current page is using a dark theme by checking the body's background color brightness.
 * Calculates luminance using the standard formula: `0.299*R + 0.587*G + 0.114*B`.
 *
 * @returns `true` if the background is dark (brightness < 128), `false` otherwise.
 */
export function detectDarkTheme(): boolean {
  const bg = window.getComputedStyle(document.body).backgroundColor;
  const rgb = bg.match(/\d+/g);

  if (rgb) {
    const r = parseInt(rgb[0]);
    const g = parseInt(rgb[1]);
    const b = parseInt(rgb[2]);
    return (r * 299 + g * 587 + b * 114) / 1000 < 128;
  }
  return false;
}

/**
 * Retrieves the current Post ID from the URL or the Form Action attribute.
 * Supports standard Danbooru URL usage (e.g., `/posts/12345`) and upload forms.
 *
 * @returns The Post ID as a number, or `null` if not found.
 */
export function getPostId(): number | null {
  // Option 1: URL (e.g., /posts/12345)
  const match = window.location.pathname.match(/\/posts\/(\d+)/);
  if (match) {
    return parseInt(match[1], 10);
  }

  // Option 2: Form action (Common on Edit pages)
  const form = document.querySelector('form#form') as HTMLFormElement;
  if (form) {
    const action = form.getAttribute('action');
    const actionMatch = action?.match(/\/posts\/(\d+)/);
    if (actionMatch) {
      return parseInt(actionMatch[1], 10);
    }
  }

  return null;
}

/**
 * Displays a simple toast notification at the bottom of the screen.
 *
 * @param message The message to display.
 * @param type The type of toast ('info' | 'error'). Defaults to 'info'.
 * @param duration Duration in milliseconds. Defaults to 3000ms.
 */
export function showToast(
  message: string,
  type: 'info' | 'error' = 'info',
  duration = 3000,
) {
  const toast = document.createElement('div');
  toast.textContent = message;

  // Basic Styles
  Object.assign(toast.style, {
    position: 'fixed',
    bottom: '20px',
    left: '50%',
    transform: 'translateX(-50%) translateY(20px)',
    backgroundColor: type === 'error' ? '#d32f2f' : '#323232',
    color: '#fff',
    padding: '10px 20px',
    borderRadius: '4px',
    fontSize: '14px',
    boxShadow: '0 2px 5px rgba(0,0,0,0.3)',
    opacity: '0',
    transition: 'transform 0.3s, opacity 0.3s',
    zIndex: '10000',
    pointerEvents: 'none',
  });

  document.body.appendChild(toast);

  // Animate In
  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
  });

  // Remove after duration
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(-50%) translateY(20px)';
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, duration);
}
