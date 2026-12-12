// Play history: a record of every solved puzzle, kept in this browser only.

import { DIFFICULTIES } from './sudoku.js';

const HISTORY_KEY = 'sudoku.history.v1';

export function loadHistory(storage) {
  try {
    const list = JSON.parse((storage ?? globalThis.localStorage).getItem(HISTORY_KEY));
    return Array.isArray(list) ? list.filter((e) => e && DIFFICULTIES.includes(e.difficulty)) : [];
  } catch {
    return [];
  }
}

/** Adds a finished game and returns the updated history. */
export function recordWin({ difficulty, ms, hints }, storage, now = new Date()) {
  const history = loadHistory(storage);
  history.push({ difficulty, ms: Math.round(ms), hints, at: now.toISOString() });
  try {
    (storage ?? globalThis.localStorage).setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    // Storage full or blocked: the win is still shown, just not remembered.
  }
  return history;
}

export function clearHistory(storage) {
  try {
    (storage ?? globalThis.localStorage).removeItem(HISTORY_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Per-difficulty totals: { easy: { won, best, average, noHints }, ... }. */
export function summarize(history) {
  const summary = {};
  for (const difficulty of DIFFICULTIES) {
    const games = history.filter((e) => e.difficulty === difficulty);
    const total = games.reduce((sum, e) => sum + e.ms, 0);
    summary[difficulty] = {
      won: games.length,
      best: games.length ? Math.min(...games.map((e) => e.ms)) : null,
      average: games.length ? total / games.length : null,
      noHints: games.filter((e) => !e.hints).length,
    };
  }
  return summary;
}
