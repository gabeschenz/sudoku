// Appearance settings: colour schemes, custom colours, and fonts.
//
// A scheme is eight base colours. Everything else the board needs is derived
// from them, and digit colours are corrected when they would be hard to read,
// so no combination a player picks can make the board unusable.

// --- colour maths ------------------------------------------------------------

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export const isHexColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function mix(a, b, amount) {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex(x.map((v, i) => v + (y[i] - v) * amount));
}

/** Relative luminance, 0 (black) to 1 (white), as defined by WCAG. */
export function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 (identical) to 21 (black on white). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const worstContrast = (color, backgrounds) => Math.min(...backgrounds.map((bg) => contrast(color, bg)));

/**
 * Returns `color`, or the closest shade of it that reaches `minimum` contrast
 * against every background. The colour is pushed toward black or white,
 * whichever works better, only as far as needed.
 */
export function readable(color, backgrounds, minimum) {
  if (worstContrast(color, backgrounds) >= minimum) return color;
  const target = worstContrast('#000000', backgrounds) >= worstContrast('#ffffff', backgrounds) ? '#000000' : '#ffffff';
  for (let amount = 0.1; amount < 1; amount += 0.1) {
    const candidate = mix(color, target, amount);
    if (worstContrast(candidate, backgrounds) >= minimum) return candidate;
  }
  return target;
}

// --- schemes -----------------------------------------------------------------

/** The colours a player can change, in the order the settings screen lists them. */
export const COLOR_FIELDS = [
  ['page', 'Page background'],
  ['slab', 'Grid lines'],
  ['tile', 'Tiles'],
  ['line', 'Row and column highlight'],
  ['same', 'Matching numbers'],
  ['selected', 'Selected cell'],
  ['ink', 'Puzzle digits'],
  ['entry', 'Your digits'],
];

const scheme = (name, page, slab, tile, line, same, selected, ink, entry) => ({
  name,
  colors: { page, slab, tile, line, same, selected, ink, entry },
});

export const SCHEMES = {
  classic: scheme('Classic', '#eef1f6', '#33415e', '#ffffff', '#d3e0f8', '#a3c1f5', '#3f78e8', '#1c2536', '#1f50c1'),
  midnight: scheme('Midnight', '#11151e', '#080a10', '#2a3246', '#34426a', '#3d5796', '#6b9bf5', '#e8ecf5', '#9dbdff'),
  paper: scheme('Paper', '#f3ecdd', '#5a4632', '#fbf6ea', '#eadcbd', '#dcc08a', '#b5651d', '#3a2c1e', '#9a4a10'),
  forest: scheme('Forest', '#e9f0e7', '#2f4a3a', '#fafdf8', '#d5e8d4', '#a8d0a6', '#2e8b57', '#1e2d24', '#1c6e43'),
  rose: scheme('Rose', '#f7ecee', '#5b3345', '#fffafb', '#f6d9e0', '#eeb0c0', '#c8446b', '#33202a', '#9e2b51'),
  ocean: scheme('Ocean', '#0d1a1f', '#061014', '#1f3138', '#2a4a55', '#2f7183', '#4fc3d9', '#e6f1f3', '#7fdcec'),
  contrast: scheme('High contrast', '#ffffff', '#000000', '#ffffff', '#fff2a8', '#ffd000', '#0033cc', '#000000', '#0033cc'),
};

/** 'auto' follows the device's light or dark setting. */
export const SCHEME_ORDER = ['auto', 'classic', 'midnight', 'paper', 'forest', 'rose', 'ocean', 'contrast'];

// --- fonts -------------------------------------------------------------------

// Only fonts that ship with phones and computers, so nothing is downloaded and
// the game keeps working offline. Each list falls back to a similar font.
export const FONTS = {
  system: { name: 'Standard', stack: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  rounded: {
    name: 'Rounded',
    stack: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Varela Round", Nunito, system-ui, sans-serif',
  },
  geometric: { name: 'Geometric', stack: '"Avenir Next", Avenir, Futura, "Century Gothic", "Trebuchet MS", sans-serif' },
  serif: { name: 'Serif', stack: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif' },
  mono: { name: 'Typewriter', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, "Roboto Mono", "Courier New", monospace' },
  hand: { name: 'Handwritten', stack: '"Bradley Hand", "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive' },
};

// --- resolving settings into colours -------------------------------------------

export const DEFAULT_SETTINGS = { scheme: 'auto', custom: {}, font: 'system' };

/** The eight base colours for the settings, before any corrections. */
export function baseColors(settings, systemDark) {
  const id = settings.scheme === 'auto' ? (systemDark ? 'midnight' : 'classic') : settings.scheme;
  return { ...(SCHEMES[id] ?? SCHEMES.classic).colors, ...settings.custom };
}

/**
 * Turns settings into everything the page and board need:
 *   palette  - board colours for Board3D
 *   page     - { background, dark, accent, accentText }
 *   font     - CSS font-family list
 *   adjusted - true when a colour had to be corrected for readability
 */
export function resolveAppearance(settings, systemDark) {
  const base = baseColors(settings, systemDark);
  const darkTiles = luminance(base.tile) < 0.3;

  // Readability guard. Puzzle digits must stand out from the plain tile, and
  // every highlight colour must stay on the tile's side of the digit colour
  // (light tiles keep light highlights). A highlight that would swallow the
  // digits is pulled toward the tile colour until it no longer does.
  const ink = readable(base.ink, [base.tile], 4.5);
  const tileIsLighter = luminance(base.tile) > luminance(ink);
  const isSafe = (color) =>
    luminance(color) > luminance(ink) === tileIsLighter && contrast(ink, color) >= 4.5;
  const safeSurface = (color) => {
    for (let amount = 0; amount < 1; amount += 0.1) {
      const candidate = mix(color, base.tile, amount);
      if (isSafe(candidate)) return candidate;
    }
    return base.tile;
  };
  const same = safeSurface(base.same);

  const line = safeSurface(base.line);
  const tileGiven = safeSurface(mix(base.tile, darkTiles ? '#000000' : base.ink, darkTiles ? 0.18 : 0.07));
  const conflict = safeSurface(mix(base.tile, darkTiles ? '#ff4d5e' : '#e5484d', darkTiles ? 0.3 : 0.25));
  const hint = safeSurface(darkTiles ? '#6e5512' : '#ffd65c');

  // The player's digits never sit on a given tile.
  const surfaces = [base.tile, line, same, hint];
  const entry = readable(base.entry, surfaces, 3.5);
  const note = readable(mix(ink, base.tile, 0.3), surfaces, 3);

  // The selected row and column while a digit is selected: a step further from
  // the tile than the row and column highlight, which then marks where the
  // digit is ruled out. It comes from the matching-numbers colour, or failing
  // that a step toward the digit colour. It never changes the player's other
  // colours, so when a custom highlight leaves no room for a stronger step
  // while keeping every digit and note readable, it takes a softer step (back
  // toward the tile) instead, and only if neither fits does it stay the same as
  // the highlight.
  const readableOn = (c) => isSafe(c) && contrast(entry, c) >= 3.5 && contrast(note, c) >= 3;
  // The conflict and hint tiles are told apart by hue (and the hint cell by its
  // lift), not brightness, so they are left out here; checking them too would
  // push the built-in schemes' cross back toward the tile.
  const distinct = (c) => contrast(c, line) >= 1.1 && contrast(c, same) >= 1.1;
  const further = (c) => contrast(c, base.tile) > contrast(line, base.tile);
  const stronger = [mix(line, same, 0.45), ...[0.15, 0.25, 0.35, 0.5].map((a) => mix(line, ink, a))];
  const softer = [0.35, 0.5, 0.65, 0.8].map((a) => mix(line, base.tile, a));
  const cross =
    stronger.find((c) => readableOn(c) && distinct(c) && further(c)) ??
    softer.find((c) => readableOn(c) && distinct(c) && contrast(c, base.tile) >= 1.1) ??
    line;
  const selectedInk = readable(base.tile, [base.selected], 4.5);

  const pageDark = luminance(base.page) < 0.3;
  const panel = pageDark ? '#1d2331' : '#ffffff';
  const accent = readable(base.selected, [panel, base.page], 3);

  return {
    palette: {
      slab: base.slab,
      tile: base.tile,
      tileGiven,
      line,
      cross,
      same,
      selected: base.selected,
      conflict,
      hint,
      ink,
      entry,
      selectedInk,
      conflictInk: readable(darkTiles ? '#ff8a8a' : '#d42a2a', [base.tile, conflict], 3.5),
      note,
    },
    page: {
      background: base.page,
      dark: pageDark,
      accent,
      accentText: readable(panel, [accent], 4.5),
    },
    font: (FONTS[settings.font] ?? FONTS.system).stack,
    adjusted: ink !== base.ink || entry !== base.entry || line !== base.line || same !== base.same,
  };
}

// --- saving ------------------------------------------------------------------

const KEY = 'sudoku.appearance.v1';

/** Drops anything unexpected so damaged or hand-edited data cannot break the page. */
export function sanitizeSettings(data) {
  const settings = { ...DEFAULT_SETTINGS, custom: {} };
  if (!data || typeof data !== 'object') return settings;
  if (SCHEME_ORDER.includes(data.scheme)) settings.scheme = data.scheme;
  if (Object.hasOwn(FONTS, data.font)) settings.font = data.font;
  for (const [field] of COLOR_FIELDS) {
    if (isHexColor(data.custom?.[field])) settings.custom[field] = data.custom[field].toLowerCase();
  }
  return settings;
}

export function loadAppearance(storage) {
  try {
    return sanitizeSettings(JSON.parse((storage ?? globalThis.localStorage).getItem(KEY)));
  } catch {
    return sanitizeSettings(null);
  }
}

export function saveAppearance(settings, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(KEY, JSON.stringify(settings));
  } catch {
    // The look still applies for this visit; it just is not remembered.
  }
}
