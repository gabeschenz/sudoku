import { describe, expect, it } from 'vitest';
import { clearHistory, loadHistory, recordWin, summarize } from '../src/history.js';

const fakeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
};

describe('play history', () => {
  it('records wins and summarizes them by difficulty', () => {
    const storage = fakeStorage();
    recordWin({ difficulty: 'easy', ms: 60000, hints: 0 }, storage);
    recordWin({ difficulty: 'easy', ms: 120000, hints: 2 }, storage);
    recordWin({ difficulty: 'hard', ms: 300000, hints: 0 }, storage);

    const summary = summarize(loadHistory(storage));
    expect(summary.easy).toEqual({ won: 2, best: 60000, average: 90000, noHints: 1 });
    expect(summary.hard).toEqual({ won: 1, best: 300000, average: 300000, noHints: 1 });
    expect(summary.expert).toEqual({ won: 0, best: null, average: null, noHints: 0 });
  });

  it('survives damaged data and can be cleared', () => {
    const storage = fakeStorage();
    storage.setItem('sudoku.history.v1', '{broken');
    expect(loadHistory(storage)).toEqual([]);
    recordWin({ difficulty: 'medium', ms: 1000, hints: 0 }, storage);
    expect(loadHistory(storage)).toHaveLength(1);
    clearHistory(storage);
    expect(loadHistory(storage)).toEqual([]);
  });
});
