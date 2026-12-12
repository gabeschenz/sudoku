// Which cells the board shades around the selection. Pure logic, so it can be
// tested without WebGL; Board3D turns the result into colours.

import { UNITS, boxOf, colOf, rowOf } from './sudoku.js';

/**
 * Works out the shading for the board.
 *   values    - array of 81 digits, 0 for empty
 *   selected  - selected cell index, or -1
 *   conflicts - Set of cells that break a rule
 *   hidden    - true while paused, when nothing may give away where digits are
 *   crosshair - false to leave out the selected row and column (a player setting).
 *               The selected copy then does not shade its own row and column
 *               either, so turning this off really removes the cross.
 *   ruledOut  - false to leave out the cells the digit is ruled out of (a player setting)
 *
 * Returns:
 *   digit   - the selected cell's digit, or 0 (also 0 while hidden)
 *   line    - Set of cells in the selected cell's row and column
 *   blocked - Set of cells the digit is ruled out of: the whole row and column
 *             of every correctly placed copy of it, plus the empty cells in
 *             that copy's box. The empty cells left out are the ones where the
 *             digit can still go. Empty once the digit is finished (nine copies
 *             in nine different rows, columns and boxes), so a finished digit
 *             does not tint the whole board.
 */
export function boardShading({ values, selected, conflicts, hidden = false, crosshair = true, ruledOut = true }) {
  const line = new Set();
  const blocked = new Set();
  if (selected < 0) return { digit: 0, line, blocked };

  const selRow = rowOf(selected);
  const selCol = colOf(selected);
  for (let i = 0; crosshair && i < 81; i++) {
    if (rowOf(i) === selRow || colOf(i) === selCol) line.add(i);
  }

  const digit = hidden ? 0 : values[selected];
  if (!digit || !ruledOut) return { digit, line, blocked };

  // Entries that break a rule are left out: one of them is wrong, and shading
  // from the wrong one would mark cells closed that are really still open.
  const copies = [];
  for (let i = 0; i < 81; i++) {
    if (values[i] === digit && !conflicts.has(i)) copies.push(i);
  }
  if (finished(copies)) return { digit, line, blocked };

  for (const i of copies) {
    if (crosshair || i !== selected) {
      for (const cell of UNITS[rowOf(i)]) blocked.add(cell);
      for (const cell of UNITS[9 + colOf(i)]) blocked.add(cell);
    }
    for (const cell of UNITS[18 + boxOf(i)]) if (!values[cell]) blocked.add(cell);
  }
  return { digit, line, blocked };
}

// Nine copies only finish a digit when they sit in nine different rows,
// columns and boxes. With rule-breaking hidden, duplicates reach this check.
function finished(copies) {
  if (copies.length !== 9) return false;
  const distinct = (f) => new Set(copies.map(f)).size === 9;
  return distinct(rowOf) && distinct(colOf) && distinct(boxOf);
}
