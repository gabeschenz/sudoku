import { describe, expect, it } from 'vitest';
import { countSolutions, solve } from '../src/sudoku.js';
import { LESSONS } from '../src/tutorial.js';
import { EXAMPLES } from '../src/tutorial-data.js';

describe('tutorial', () => {
  it('uses example boards whose claims match the real solution', () => {
    for (const [id, example] of Object.entries(EXAMPLES)) {
      const grid = [...example.grid].map(Number);
      expect(countSolutions(grid), id).toBe(1);
      const solution = solve(grid);
      const placed = example.result ?? example;
      expect(solution[placed.cell], id).toBe(placed.value);
      // A crossed-out note must never be the cell's real answer.
      for (const [cell, digit] of example.eliminations ?? []) {
        expect(solution[cell], id).not.toBe(digit);
      }
    }
  });

  it('builds every lesson with explained steps', () => {
    expect(LESSONS.length).toBeGreaterThanOrEqual(10);
    for (const lesson of LESSONS) {
      expect(lesson.steps.length).toBeGreaterThanOrEqual(3);
      for (const step of lesson.steps) {
        expect(step.text.length).toBeGreaterThan(20);
        expect(step.text).not.toMatch(/undefined|NaN/);
        expect(step.view.values).toHaveLength(81);
      }
    }
  });
});
