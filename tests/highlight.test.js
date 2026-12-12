import { describe, expect, it } from 'vitest';
import { boardShading } from '../src/highlight.js';
import { findConflicts } from '../src/sudoku.js';

const cell = (r, c) => r * 9 + c;
const board = (entries) => {
  const values = Array(81).fill(0);
  for (const [r, c, d] of entries) values[cell(r, c)] = d;
  return values;
};
const shade = (values, selected, hidden = false) =>
  boardShading({ values, selected, conflicts: findConflicts(values), hidden });

describe('board shading', () => {
  it('shades nothing with no selection', () => {
    const { digit, line, blocked } = shade(board([[0, 0, 5]]), -1);
    expect(digit).toBe(0);
    expect(line.size).toBe(0);
    expect(blocked.size).toBe(0);
  });

  it('shades only the row and column of a selected empty cell', () => {
    const { digit, line, blocked } = shade(board([[0, 0, 5]]), cell(4, 4));
    expect(digit).toBe(0);
    expect(line.size).toBe(17);
    expect(line.has(cell(4, 0))).toBe(true);
    expect(line.has(cell(0, 4))).toBe(true);
    expect(line.has(cell(3, 3))).toBe(false);
    expect(blocked.size).toBe(0);
  });

  it('shades the whole row and column of the digit, and the empty cells in its box', () => {
    const values = board([[0, 0, 5], [1, 1, 3], [0, 8, 2]]);
    const { digit, blocked } = shade(values, cell(0, 0));
    expect(digit).toBe(5);
    expect(blocked.has(cell(0, 8))).toBe(true); // same row, filled
    expect(blocked.has(cell(8, 0))).toBe(true); // same column
    expect(blocked.has(cell(2, 2))).toBe(true); // same box only, empty
    expect(blocked.has(cell(1, 1))).toBe(false); // same box only, filled
    expect(blocked.has(cell(4, 4))).toBe(false); // still open
  });

  it('shades the lines of every copy, not just the selected one', () => {
    const values = board([[0, 0, 7], [4, 5, 7]]);
    const { line, blocked } = shade(values, cell(0, 0));
    expect(blocked.has(cell(4, 8))).toBe(true); // row of the other 7
    expect(blocked.has(cell(8, 5))).toBe(true); // column of the other 7
    expect(line.has(cell(4, 8))).toBe(false); // not the selected row or column
  });

  it('adds no shading once all nine copies are placed', () => {
    const solved = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
    const values = [...solved].map(Number);
    values[cell(8, 8)] = 0; // one gap, which needs a 9
    const { line, blocked } = shade(values, cell(0, 0)); // a 5, already all placed
    expect(line.size).toBe(17);
    expect(blocked.size).toBe(0);
  });

  it('ignores entries that break a rule', () => {
    // Two 4s in row 0: both are flagged, and neither rules out its column.
    const values = board([[0, 0, 4], [0, 6, 4], [5, 3, 4]]);
    const { blocked } = shade(values, cell(5, 3));
    expect(blocked.has(cell(8, 6))).toBe(false); // column of a duplicate
    expect(blocked.has(cell(8, 3))).toBe(true); // column of the valid 4
  });

  it('gives nothing away about digits while the game is paused', () => {
    const { digit, line, blocked } = shade(board([[0, 0, 5], [4, 4, 5]]), cell(0, 0), true);
    expect(digit).toBe(0);
    expect(line.size).toBe(17);
    expect(blocked.size).toBe(0);
  });

  it('leaves out the selected row and column when that helper is off', () => {
    const values = board([[0, 0, 7], [4, 8, 7]]);
    const { digit, line, blocked } = boardShading({
      values,
      selected: cell(0, 0),
      conflicts: findConflicts(values),
      crosshair: false,
    });
    expect(digit).toBe(7);
    expect(line.size).toBe(0);
    // The 7 is still ruled out of its own row and column, so those stay shaded.
    expect(blocked.has(cell(6, 0))).toBe(true);
    expect(blocked.has(cell(0, 5))).toBe(true);
    expect(blocked.has(cell(4, 0))).toBe(true);
  });

  it('keeps shading the open cell when wrong copies cover its row and column', () => {
    // Eight 5s are right; row 8 still needs one at (8,8). Two wrong 5s, each
    // clashing with a right one, reach row 8 and column 8 between them.
    const right = [
      [0, 0], [1, 3], [2, 6], [3, 1], [4, 4], [5, 7], [6, 2], [7, 5],
    ].map(([r, c]) => [r, c, 5]);
    const values = board([...right, [8, 6, 5], [3, 8, 5]]);
    const { blocked } = shade(values, cell(0, 0));
    expect(blocked.size).toBeGreaterThan(0);
    expect(blocked.has(cell(8, 8))).toBe(false);
  });

  it('keeps shading when nine copies include a duplicate the player is not shown', () => {
    // Nine 3s, two of them in row 0, with rule-breaking hidden (no conflicts passed).
    const values = board([
      [0, 0, 3], [0, 4, 3], [1, 3, 3], [2, 6, 3], [3, 1, 3],
      [4, 5, 3], [5, 7, 3], [6, 2, 3], [7, 8, 3],
    ]);
    const { blocked } = boardShading({ values, selected: cell(0, 0), conflicts: new Set() });
    expect(blocked.size).toBeGreaterThan(0);
  });

  it('leaves out the ruled-out cells when that helper is off', () => {
    const values = board([[0, 0, 7], [4, 8, 7]]);
    const { digit, line, blocked } = boardShading({
      values,
      selected: cell(0, 0),
      conflicts: findConflicts(values),
      ruledOut: false,
    });
    expect(digit).toBe(7); // still known, for matching-digit highlights
    expect(line.size).toBe(17);
    expect(blocked.size).toBe(0);
  });
});
