// Player helpers that can be switched off in Menu > Helpers. Every helper is
// on by default, so a player who never opens the screen plays the game as it
// has always been. Switching one off only removes help; the clock, hints,
// saving and shared boards work the same either way.

/** [id, label, what it does], in the order the Helpers screen lists them. */
export const ASSISTS = [
  ['crosshair', 'Row and column', "Shade the selected cell's row and column"],
  ['ruledOut', "Where a digit can't go", 'Shade the rows, columns and boxes of the selected digit'],
  ['sameDigit', 'Matching digits', 'Highlight every cell and note with the selected digit'],
  ['mistakes', 'Broken rules', 'Show digits that clash in red'],
  ['tidyNotes', 'Tidy notes', 'Remove a placed digit from the notes around it. Always on with auto-notes'],
  ['counts', 'Digits left', 'Show how many of each digit are left on the number pad'],
  ['timer', 'Timer', 'Show the clock, and any time to beat'],
];

export const DEFAULT_ASSISTS = Object.fromEntries(ASSISTS.map(([id]) => [id, true]));

/** Drops anything unexpected so damaged or hand-edited data cannot break the page. */
export function sanitizeAssists(data) {
  const assists = { ...DEFAULT_ASSISTS };
  if (!data || typeof data !== 'object') return assists;
  for (const [id] of ASSISTS) {
    if (typeof data[id] === 'boolean') assists[id] = data[id];
  }
  return assists;
}

const KEY = 'sudoku.assists.v1';

export function loadAssists(storage) {
  try {
    return sanitizeAssists(JSON.parse((storage ?? globalThis.localStorage).getItem(KEY)));
  } catch {
    return sanitizeAssists(null);
  }
}

export function saveAssists(assists, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(KEY, JSON.stringify(assists));
  } catch {
    // The choice still applies for this visit; it just is not remembered.
  }
}
