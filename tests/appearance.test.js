import { describe, expect, it } from 'vitest';
import {
  COLOR_FIELDS,
  DEFAULT_SETTINGS,
  FONTS,
  SCHEMES,
  SCHEME_ORDER,
  contrast,
  readable,
  resolveAppearance,
  sanitizeSettings,
} from '../src/appearance.js';

/** Every pairing of digit colour and tile colour that can appear on the board. */
function expectReadable({ palette: p }) {
  for (const bg of [p.tile, p.tileGiven, p.line, p.cross, p.same, p.hint, p.conflict]) {
    expect(contrast(p.ink, bg)).toBeGreaterThanOrEqual(4.5);
  }
  for (const bg of [p.tile, p.line, p.cross, p.same, p.hint]) {
    expect(contrast(p.entry, bg)).toBeGreaterThanOrEqual(3.5);
    expect(contrast(p.note, bg)).toBeGreaterThanOrEqual(3);
  }
  expect(contrast(p.selectedInk, p.selected)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(p.conflictInk, p.conflict)).toBeGreaterThanOrEqual(3.5);
}

describe('colour helpers', () => {
  it('measures contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
  });

  it('leaves readable colours alone and fixes unreadable ones', () => {
    expect(readable('#1c2536', ['#ffffff'], 4.5)).toBe('#1c2536');
    const fixed = readable('#f0f0f0', ['#ffffff'], 4.5);
    expect(fixed).not.toBe('#f0f0f0');
    expect(contrast(fixed, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('appearance', () => {
  it('keeps every built-in scheme readable without corrections', () => {
    for (const id of SCHEME_ORDER) {
      for (const systemDark of [false, true]) {
        const resolved = resolveAppearance({ ...DEFAULT_SETTINGS, scheme: id }, systemDark);
        expectReadable(resolved);
        expect(resolved.adjusted, id).toBe(false);
      }
    }
  });

  it('follows the device setting in auto mode', () => {
    expect(resolveAppearance(DEFAULT_SETTINGS, false).page.dark).toBe(false);
    expect(resolveAppearance(DEFAULT_SETTINGS, true).page.dark).toBe(true);
  });

  it('stays readable for hostile custom colours', () => {
    const shades = ['#000000', '#ffffff', '#808080', '#ff0000', '#ffff00', '#00ff00', '#0000ff', '#ff00ff'];
    let seed = 1;
    const pick = () => shades[(seed = (seed * 16807) % 2147483647) % shades.length];
    for (let n = 0; n < 300; n++) {
      const custom = Object.fromEntries(COLOR_FIELDS.map(([field]) => [field, pick()]));
      expectReadable(resolveAppearance({ scheme: 'classic', custom, font: 'system' }, false));
    }
    // The classic failure: everything the same colour.
    const allWhite = Object.fromEntries(COLOR_FIELDS.map(([field]) => [field, '#ffffff']));
    const resolved = resolveAppearance({ scheme: 'classic', custom: allWhite, font: 'system' }, false);
    expectReadable(resolved);
    expect(resolved.adjusted).toBe(true);
  });

  it('discards invalid saved settings', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(
      sanitizeSettings({ scheme: 'nope', font: 'toString', custom: { tile: 'red', ink: '#ABCDEF', bogus: '#000000' } }),
    ).toEqual({ scheme: 'auto', font: 'system', custom: { ink: '#abcdef' } });
    expect(sanitizeSettings({ scheme: 'paper', font: 'serif' })).toEqual({ scheme: 'paper', font: 'serif', custom: {} });
  });

  it('has a name and font list for every option', () => {
    for (const id of SCHEME_ORDER.slice(1)) expect(SCHEMES[id].name).toBeTruthy();
    for (const font of Object.values(FONTS)) expect(font.stack).toMatch(/(sans-serif|serif|monospace|cursive)$/);
  });

  it('keeps the selected row and column distinct from the highlight, even with custom colours', () => {
    const cases = [
      ...SCHEME_ORDER.slice(1).map((scheme) => ({ scheme, custom: {} })),
      { scheme: 'classic', custom: { same: SCHEMES.classic.colors.line } },
      { scheme: 'classic', custom: { same: '#ffffff' } },
      { scheme: 'midnight', custom: { same: SCHEMES.midnight.colors.tile } },
      { scheme: 'contrast', custom: { line: '#3a6a0a' } },
    ];
    // Plus a spread of custom highlight and matching-number colours.
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const color = () => `#${[0, 0, 0].map(() => Math.floor(random() * 256).toString(16).padStart(2, '0')).join('')}`;
    for (let i = 0; i < 300; i++) {
      const scheme = SCHEME_ORDER[1 + (i % (SCHEME_ORDER.length - 1))];
      cases.push({ scheme, custom: random() < 0.5 ? { line: color() } : { line: color(), same: color() } });
    }
    for (const { scheme, custom } of cases) {
      const { palette: p } = resolveAppearance({ ...DEFAULT_SETTINGS, scheme, custom }, false);
      // When no step fits, the cross falls back to the plain highlight.
      if (p.cross !== p.line) {
        expect(contrast(p.cross, p.line)).toBeGreaterThanOrEqual(1.1);
        expect(contrast(p.cross, p.same)).toBeGreaterThanOrEqual(1.1);
        expect(contrast(p.cross, p.tile)).toBeGreaterThanOrEqual(1.1);
      }
      expect(contrast(p.ink, p.cross)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.entry, p.cross)).toBeGreaterThanOrEqual(3.5);
      expect(contrast(p.note, p.cross)).toBeGreaterThanOrEqual(3);
    }
    // The built-in schemes always use the stronger step.
    for (const scheme of SCHEME_ORDER.slice(1)) {
      const { palette: p } = resolveAppearance({ ...DEFAULT_SETTINGS, scheme }, false);
      expect(contrast(p.cross, p.tile)).toBeGreaterThan(contrast(p.line, p.tile));
    }
  });

  it('never changes the colours a player picked to make room for the selected row and column', () => {
    // A custom highlight that the board could use before the shading change.
    const { palette, adjusted } = resolveAppearance({ ...DEFAULT_SETTINGS, scheme: 'classic', custom: { line: '#a3c1f5' } }, false);
    expect(palette.line).toBe('#a3c1f5');
    expect(palette.entry).toBe(SCHEMES.classic.colors.entry);
    expect(adjusted).toBe(false);
  });
});

