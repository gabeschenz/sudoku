import { describe, expect, it } from 'vitest';
import { ASSISTS, DEFAULT_ASSISTS, loadAssists, sanitizeAssists, saveAssists } from '../src/assists.js';

const fakeStorage = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

describe('helper settings', () => {
  it('has every helper on by default, so nothing changes until the player chooses', () => {
    expect(Object.keys(DEFAULT_ASSISTS)).toEqual(ASSISTS.map(([id]) => id));
    expect(Object.values(DEFAULT_ASSISTS).every((on) => on === true)).toBe(true);
  });

  it('keeps only known helpers with true or false values', () => {
    const assists = sanitizeAssists({ timer: false, crosshair: 'no', unknown: false, mistakes: 0 });
    expect(assists).toEqual({ ...DEFAULT_ASSISTS, timer: false });
  });

  it('falls back to the defaults for damaged data', () => {
    expect(sanitizeAssists(null)).toEqual(DEFAULT_ASSISTS);
    expect(sanitizeAssists('timer')).toEqual(DEFAULT_ASSISTS);
    const storage = fakeStorage();
    storage.setItem('sudoku.assists.v1', '{not json');
    expect(loadAssists(storage)).toEqual(DEFAULT_ASSISTS);
  });

  it('remembers choices between visits', () => {
    const storage = fakeStorage();
    saveAssists({ ...DEFAULT_ASSISTS, crosshair: false, counts: false }, storage);
    expect(loadAssists(storage)).toEqual({ ...DEFAULT_ASSISTS, crosshair: false, counts: false });
  });

  it('keeps working when storage is unavailable', () => {
    const broken = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    expect(loadAssists(broken)).toEqual(DEFAULT_ASSISTS);
    expect(() => saveAssists(DEFAULT_ASSISTS, broken)).not.toThrow();
  });

  it('keeps working when the browser blocks access to storage altogether', () => {
    // Browsers that block site data throw as soon as localStorage is read.
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });
    try {
      expect(loadAssists()).toEqual(DEFAULT_ASSISTS);
      expect(() => saveAssists(DEFAULT_ASSISTS)).not.toThrow();
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else delete globalThis.localStorage;
    }
  });
});
