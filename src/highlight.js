// Which cells the board shades around the selection. Pure logic, so it can be
// tested without WebGL; Board3D turns the result into colours.

import { PEERS, colOf, rowOf } from './sudoku.js';

/**
 * Works out the shading for the board.
 *   values    - array of 81 digits, 0 for empty
 *   selected  - selected cell index, or -1
 *   conflicts - Set of cells that break a rule
 *   hidden    - true while paused, when nothing may give away where digits are
 *
 * Returns:
 *   digit   - the selected cell's digit, or 0 (also 0 while hidden)
 *   line    - Set of cells in the selected cell's row and column
 *   blocked - Set of empty cells that cannot take `digit`, because a correctly
 *             placed copy of it shares their row, column or box. The empty
 *             cells left out are the ones where the digit can still go.
 */
export function boardShading({ values, selected, conflicts, hidden = false }) {
  const line = new Set();
  const blocked = new Set();
  if (selected < 0) return { digit: 0, line, blocked };

  const selRow = rowOf(selected);
  const selCol = colOf(selected);
  for (let i = 0; i < 81; i++) {
    if (rowOf(i) === selRow || colOf(i) === selCol) line.add(i);
  }

  const digit = hidden ? 0 : values[selected];
  if (!digit) return { digit, line, blocked };

  // Entries that break a rule are left out: one of them is wrong, and shading
  // from the wrong one would mark cells closed that are really still open.
  for (let i = 0; i < 81; i++) {
    if (values[i] !== digit || conflicts.has(i)) continue;
    for (const peer of PEERS[i]) {
      if (!values[peer]) blocked.add(peer);
    }
  }
  return { digit, line, blocked };
}
