import { describe, expect, it } from 'vitest';
import {
  DIFFICULTIES,
  UNITS,
  countSolutions,
  findConflicts,
  findHint,
  generate,
  grade,
  mulberry32,
  solve,
} from '../src/sudoku.js';

const parse = (s) => [...s].map((ch) => (ch === '.' ? 0 : Number(ch)));

const KNOWN =
  '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79';
const KNOWN_SOLUTION =
  '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

const isValidSolution = (grid) =>
  UNITS.every((unit) => new Set(unit.map((i) => grid[i])).size === 9) &&
  grid.every((v) => v >= 1 && v <= 9);

describe('solver', () => {
  it('solves a known puzzle', () => {
    expect(solve(parse(KNOWN)).join('')).toBe(KNOWN_SOLUTION);
  });

  it('detects unique, multiple, and impossible puzzles', () => {
    expect(countSolutions(parse(KNOWN))).toBe(1);
    expect(countSolutions(new Array(81).fill(0))).toBe(2);
    const broken = parse(KNOWN);
    broken[2] = 5; // duplicates the 5 in row 1
    expect(countSolutions(broken)).toBe(0);
  });
});

describe('generator', () => {
  const expectedGrade = { easy: [1], medium: [1], hard: [2], expert: [3, 4] };

  for (const difficulty of DIFFICULTIES) {
    it(`makes valid ${difficulty} puzzles with one solution`, () => {
      for (let seed = 1; seed <= 5; seed++) {
        const { puzzle, solution } = generate(difficulty, mulberry32(seed));
        expect(isValidSolution(solution)).toBe(true);
        expect(countSolutions(puzzle)).toBe(1);
        expect(puzzle.every((v, i) => v === 0 || v === solution[i])).toBe(true);
        expect(expectedGrade[difficulty]).toContain(grade(puzzle));
      }
    });
  }

  it('leaves fewer clues on medium than on easy', () => {
    const clues = (d) => generate(d, mulberry32(7)).puzzle.filter(Boolean).length;
    expect(clues('easy')).toBeGreaterThan(clues('medium'));
  });
});

describe('conflicts', () => {
  it('flags every cell involved in a duplicate', () => {
    const grid = new Array(81).fill(0);
    grid[0] = 4;
    grid[8] = 4; // same row
    grid[40] = 7;
    expect([...findConflicts(grid)].sort((a, b) => a - b)).toEqual([0, 8]);
  });
});

describe('hints', () => {
  it('points at a wrong entry before anything else', () => {
    const grid = parse(KNOWN);
    const solution = parse(KNOWN_SOLUTION);
    grid[2] = solution[2] === 1 ? 2 : 1;
    expect(findHint(grid, solution)).toEqual({ type: 'mistake', cell: 2 });
  });

  it('always suggests the correct value, all the way to a solved board', () => {
    for (const difficulty of DIFFICULTIES) {
      const { puzzle, solution } = generate(difficulty, mulberry32(11));
      const grid = puzzle.slice();
      for (let hint = findHint(grid, solution); hint; hint = findHint(grid, solution)) {
        expect(grid[hint.cell]).toBe(0);
        expect(hint.value).toBe(solution[hint.cell]);
        grid[hint.cell] = hint.value;
      }
      expect(grid).toEqual(solution);
    }
  });

  it('returns null for a finished board', () => {
    const solution = parse(KNOWN_SOLUTION);
    expect(findHint(solution, solution)).toBeNull();
  });
});
