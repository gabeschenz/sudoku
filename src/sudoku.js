// Sudoku engine: solver, puzzle generator, difficulty grader, and hint finder.
// Pure logic with no DOM or rendering dependencies.
//
// A grid is an array of 81 numbers in row-major order; 0 means empty.
// Candidates are 9-bit masks: bit (d - 1) set means digit d is still possible.

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];

const ALL = 0x1ff;

export const rowOf = (i) => (i / 9) | 0;
export const colOf = (i) => i % 9;
export const boxOf = (i) => ((rowOf(i) / 3) | 0) * 3 + ((colOf(i) / 3) | 0);

// 27 units: rows 0-8, columns 9-17, boxes 18-26.
export const UNITS = [];
for (let r = 0; r < 9; r++) UNITS.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) UNITS.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
for (let b = 0; b < 9; b++) {
  const r0 = ((b / 3) | 0) * 3;
  const c0 = (b % 3) * 3;
  UNITS.push(Array.from({ length: 9 }, (_, k) => (r0 + ((k / 3) | 0)) * 9 + c0 + (k % 3)));
}

export const PEERS = Array.from({ length: 81 }, (_, i) => {
  const set = new Set();
  for (const u of [rowOf(i), 9 + colOf(i), 18 + boxOf(i)]) for (const j of UNITS[u]) set.add(j);
  set.delete(i);
  return [...set];
});

const POPCOUNT = new Uint8Array(512);
for (let m = 1; m < 512; m++) POPCOUNT[m] = POPCOUNT[m >> 1] + (m & 1);

const bit = (d) => 1 << (d - 1);
const digitOf = (mask) => 32 - Math.clz32(mask); // valid for single-bit masks

/** Small seedable RNG so puzzles can be reproduced in tests. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------------------------------------------------------------------------
// Backtracking solver
// ---------------------------------------------------------------------------

/**
 * Depth-first search with the "fewest candidates first" heuristic.
 * Calls onSolution(grid) for each solution; stops when it returns true.
 */
function search(grid, onSolution, rng) {
  const g = grid.slice();
  const rows = new Uint16Array(9);
  const cols = new Uint16Array(9);
  const boxes = new Uint16Array(9);
  for (let i = 0; i < 81; i++) {
    const d = g[i];
    if (!d) continue;
    const b = bit(d);
    if ((rows[rowOf(i)] | cols[colOf(i)] | boxes[boxOf(i)]) & b) return; // contradiction
    rows[rowOf(i)] |= b;
    cols[colOf(i)] |= b;
    boxes[boxOf(i)] |= b;
  }

  const step = () => {
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const mask = ~(rows[rowOf(i)] | cols[colOf(i)] | boxes[boxOf(i)]) & ALL;
      const n = POPCOUNT[mask];
      if (n === 0) return false;
      if (n < bestCount) {
        best = i;
        bestMask = mask;
        bestCount = n;
        if (n === 1) break;
      }
    }
    if (best === -1) return onSolution(g);

    const digits = [];
    for (let d = 1; d <= 9; d++) if (bestMask & bit(d)) digits.push(d);
    if (rng) shuffle(digits, rng);

    const r = rowOf(best);
    const c = colOf(best);
    const bx = boxOf(best);
    for (const d of digits) {
      const b = bit(d);
      g[best] = d;
      rows[r] |= b;
      cols[c] |= b;
      boxes[bx] |= b;
      if (step()) return true;
      rows[r] &= ~b;
      cols[c] &= ~b;
      boxes[bx] &= ~b;
    }
    g[best] = 0;
    return false;
  };
  step();
}

/** Counts solutions, stopping once `limit` is reached. */
export function countSolutions(grid, limit = 2) {
  let count = 0;
  search(grid, () => ++count >= limit);
  return count;
}

/** Returns one solution as a new grid, or null when there is none. */
export function solve(grid, rng) {
  let result = null;
  search(
    grid,
    (g) => {
      result = g.slice();
      return true;
    },
    rng,
  );
  return result;
}

// ---------------------------------------------------------------------------
// Logical (human-style) solver, used for grading and hints
// ---------------------------------------------------------------------------

export function computeCandidates(grid) {
  const cand = new Uint16Array(81);
  for (let i = 0; i < 81; i++) {
    if (grid[i]) continue;
    let used = 0;
    for (const p of PEERS[i]) if (grid[p]) used |= bit(grid[p]);
    cand[i] = ~used & ALL;
  }
  return cand;
}

const UNIT_KINDS = ['row', 'column', 'box'];
const unitInfo = (u) => ({ kind: UNIT_KINDS[(u / 9) | 0], index: u % 9 });

/** The nine cells of a unit described as { kind, index }. */
export const unitCells = ({ kind, index }) => UNITS[UNIT_KINDS.indexOf(kind) * 9 + index];

/**
 * Finds the next cell that can be filled with a single-candidate technique.
 * Hidden singles in a box come first because they are the easiest for a
 * person to spot, then rows and columns, then naked singles.
 */
export function findSingle(grid, cand) {
  for (const u of [...range(18, 27), ...range(0, 18)]) {
    for (let d = 1; d <= 9; d++) {
      const b = bit(d);
      let spot = -1;
      let n = 0;
      for (const i of UNITS[u]) {
        if (grid[i] === d) {
          n = 2; // already placed in this unit
          break;
        }
        if (cand[i] & b) {
          spot = i;
          if (++n > 1) break;
        }
      }
      if (n === 1) return { type: 'hidden-single', cell: spot, value: d, unit: unitInfo(u) };
    }
  }
  for (let i = 0; i < 81; i++) {
    if (!grid[i] && POPCOUNT[cand[i]] === 1) {
      return { type: 'naked-single', cell: i, value: digitOf(cand[i]) };
    }
  }
  return null;
}

function* range(a, b) {
  for (let i = a; i < b; i++) yield i;
}

export function place(grid, cand, i, d) {
  grid[i] = d;
  cand[i] = 0;
  const mask = ~bit(d);
  for (const p of PEERS[i]) cand[p] &= mask;
}

// Elimination techniques. Each finder looks for its pattern and calls
// emit({ cells, mask, units, elim }) for every instance that removes at least
// one candidate:
//   cells - the cells that form the pattern
//   mask  - the digits involved
//   units - indexes into UNITS that give the pattern its context
//   elim  - [cell, maskToRemove] pairs
// A finder stops early when emit returns true.

function findLockedCandidates(cand, emit) {
  for (let u = 0; u < 27; u++) {
    for (let d = 1; d <= 9; d++) {
      const b = bit(d);
      const cells = UNITS[u].filter((i) => cand[i] & b);
      if (cells.length < 2 || cells.length > 3) continue;
      // If every spot for d in this unit also shares a second unit, d can be
      // removed from the rest of that second unit.
      const others =
        u >= 18
          ? [rowOf(cells[0]), 9 + colOf(cells[0])] // pointing: box -> row / column
          : [18 + boxOf(cells[0])]; // claiming: row / column -> box
      for (const o of others) {
        if (!cells.every((i) => UNITS[o].includes(i))) continue;
        const elim = [];
        for (const j of UNITS[o]) if (cand[j] & b && !cells.includes(j)) elim.push([j, b]);
        if (elim.length && emit({ cells, mask: b, units: [u, o], elim })) return;
      }
    }
  }
}

const findNakedSubsets = (size) => (cand, emit) => {
  for (let u = 0; u < 27; u++) {
    const unit = UNITS[u];
    const open = unit.filter((i) => cand[i] && POPCOUNT[cand[i]] <= size);
    if (open.length < size) continue;
    for (const combo of combinations(open, size)) {
      let union = 0;
      for (const i of combo) union |= cand[i];
      if (POPCOUNT[union] !== size) continue;
      const elim = [];
      for (const j of unit) if (cand[j] & union && !combo.includes(j)) elim.push([j, cand[j] & union]);
      if (elim.length && emit({ cells: combo, mask: union, units: [u], elim })) return;
    }
  }
};

function findHiddenPairs(cand, emit) {
  for (let u = 0; u < 27; u++) {
    for (let a = 1; a <= 8; a++) {
      for (let b2 = a + 1; b2 <= 9; b2++) {
        const pair = bit(a) | bit(b2);
        const cells = UNITS[u].filter((i) => cand[i] & pair);
        if (cells.length !== 2) continue;
        if (!cells.every((i) => (cand[i] & pair) === pair)) continue;
        const elim = [];
        for (const i of cells) if (cand[i] !== pair) elim.push([i, cand[i] & ~pair]);
        if (elim.length && emit({ cells, mask: pair, units: [u], elim })) return;
      }
    }
  }
}

function findXWing(cand, emit) {
  // `base` 0 looks for the pattern in two rows and removes from columns;
  // `base` 9 does the reverse.
  for (const base of [0, 9]) {
    const cover = 9 - base;
    for (let d = 1; d <= 9; d++) {
      const b = bit(d);
      const lines = [];
      for (let k = 0; k < 9; k++) {
        const cells = UNITS[base + k].filter((i) => cand[i] & b);
        if (cells.length === 2) lines.push({ unit: base + k, cells });
      }
      const crossOf = (i) => (base === 0 ? colOf(i) : rowOf(i));
      for (let x = 0; x < lines.length; x++) {
        for (let y = x + 1; y < lines.length; y++) {
          const p = lines[x];
          const q = lines[y];
          if (crossOf(p.cells[0]) !== crossOf(q.cells[0])) continue;
          if (crossOf(p.cells[1]) !== crossOf(q.cells[1])) continue;
          const cells = [...p.cells, ...q.cells];
          const covers = [cover + crossOf(p.cells[0]), cover + crossOf(p.cells[1])];
          const elim = [];
          for (const c of covers) {
            for (const j of UNITS[c]) if (cand[j] & b && !cells.includes(j)) elim.push([j, b]);
          }
          if (elim.length && emit({ cells, mask: b, units: [p.unit, q.unit, ...covers], elim })) return;
        }
      }
    }
  }
}

function* combinations(items, k, start = 0, picked = []) {
  if (picked.length === k) {
    yield picked.slice();
    return;
  }
  for (let i = start; i <= items.length - (k - picked.length); i++) {
    picked.push(items[i]);
    yield* combinations(items, k, i + 1, picked);
    picked.pop();
  }
}

// Ordered from simplest to most involved. `level` feeds the difficulty grade.
export const TECHNIQUES = [
  { id: 'locked-candidates', name: 'locked candidates', level: 2, find: findLockedCandidates },
  { id: 'naked-pair', name: 'naked pairs', level: 2, find: findNakedSubsets(2) },
  { id: 'hidden-pair', name: 'hidden pairs', level: 2, find: findHiddenPairs },
  { id: 'naked-triple', name: 'naked triples', level: 2, find: findNakedSubsets(3) },
  { id: 'x-wing', name: 'an X-Wing', level: 3, find: findXWing },
];

const digitsOf = (mask) => [...range(1, 10)].filter((d) => mask & bit(d));

/**
 * Describes the first place a technique applies, without changing anything:
 * { technique, cells, digits, units: [{ kind, index }], eliminations: [[cell, digit]] }
 * Returns null when the technique finds nothing to remove.
 */
export function findTechnique(id, cand) {
  const technique = TECHNIQUES.find((t) => t.id === id);
  let found = null;
  technique.find(cand, (step) => {
    found = {
      technique: id,
      cells: step.cells.slice(),
      digits: digitsOf(step.mask),
      units: step.units.map(unitInfo),
      eliminations: step.elim.flatMap(([cell, mask]) => digitsOf(mask).map((d) => [cell, d])),
    };
    return true;
  });
  return found;
}

/** Applies the simplest technique that makes progress; returns it or null. */
function eliminate(cand) {
  for (const technique of TECHNIQUES) {
    let changed = false;
    technique.find(cand, (step) => {
      for (const [cell, mask] of step.elim) cand[cell] &= ~mask;
      changed = true;
      return false;
    });
    if (changed) return technique;
  }
  return null;
}

/**
 * Grades a puzzle by the hardest technique the logical solver needs:
 *   1 - singles only
 *   2 - candidate eliminations (locked candidates, pairs, triples)
 *   3 - an X-Wing
 *   4 - the logical solver gets stuck (needs something more advanced)
 */
export function grade(puzzle) {
  const grid = puzzle.slice();
  const cand = computeCandidates(grid);
  let remaining = grid.reduce((n, v) => n + (v ? 0 : 1), 0);
  let level = 1;
  while (remaining > 0) {
    const single = findSingle(grid, cand);
    if (single) {
      place(grid, cand, single.cell, single.value);
      remaining--;
      continue;
    }
    const technique = eliminate(cand);
    if (!technique) return 4;
    level = Math.max(level, technique.level);
  }
  return level;
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

// `keep` decides whether a puzzle is still acceptable after removing clues.
// `minClues` stops the digging early so easier levels keep more clues.
// `accept` checks that the finished puzzle really belongs to the level.
const LEVELS = {
  easy: { minClues: 40, keep: (p) => grade(p) === 1, accept: () => true },
  medium: { minClues: 30, keep: (p) => grade(p) === 1, accept: () => true },
  hard: { minClues: 24, keep: (p) => grade(p) <= 2, accept: (p) => grade(p) === 2 },
  expert: { minClues: 22, keep: (p) => countSolutions(p, 2) === 1, accept: (p) => grade(p) >= 3 },
};

function dig(solution, level, rng) {
  const puzzle = solution.slice();
  let clues = 81;
  // Remove clues in rotationally symmetric pairs, which gives the classic look.
  const order = shuffle([...range(0, 41)], rng);
  for (const i of order) {
    if (clues <= level.minClues) break;
    const j = 80 - i;
    const saved = [puzzle[i], puzzle[j]];
    puzzle[i] = 0;
    puzzle[j] = 0;
    if (level.keep(puzzle)) {
      clues -= i === j ? 1 : 2;
    } else {
      puzzle[i] = saved[0];
      puzzle[j] = saved[1];
    }
  }
  return puzzle;
}

/**
 * Generates a puzzle with exactly one solution at the requested difficulty.
 * Returns { puzzle, solution, difficulty }.
 */
export function generate(difficulty = 'easy', rng = Math.random) {
  const level = LEVELS[difficulty];
  if (!level) throw new Error(`Unknown difficulty: ${difficulty}`);
  let puzzle;
  let solution;
  // Hard and expert puzzles occasionally come out too easy, so retry a few
  // times. The cap keeps generation time bounded on slow phones.
  for (let attempt = 0; attempt < 60; attempt++) {
    solution = solve(new Array(81).fill(0), rng);
    puzzle = dig(solution, level, rng);
    if (level.accept(puzzle)) break;
  }
  return { puzzle, solution, difficulty };
}

// ---------------------------------------------------------------------------
// Conflicts and hints
// ---------------------------------------------------------------------------

/** Returns the set of cell indexes that break the one-per-row/column/box rule. */
export function findConflicts(grid) {
  const conflicts = new Set();
  for (const unit of UNITS) {
    const seen = new Map();
    for (const i of unit) {
      const d = grid[i];
      if (!d) continue;
      if (seen.has(d)) {
        conflicts.add(i);
        conflicts.add(seen.get(d));
      } else {
        seen.set(d, i);
      }
    }
  }
  return conflicts;
}

/**
 * Finds the most useful next step for the player.
 *
 * Returns one of:
 *   { type: 'mistake', cell }                      - a filled cell is wrong
 *   { type: 'hidden-single', cell, value, unit }   - only spot for value in unit
 *   { type: 'naked-single', cell, value }          - only value left for the cell
 *   { type: 'elimination', cell, value, techniques, first } - single found after
 *       eliminations; `first` describes the first one (see findTechnique)
 *   { type: 'reveal', cell, value }                - no simple logic applies
 *   null                                           - the board is complete
 */
export function findHint(grid, solution) {
  for (let i = 0; i < 81; i++) {
    if (grid[i] && grid[i] !== solution[i]) return { type: 'mistake', cell: i };
  }
  if (grid.every((v) => v)) return null;

  const cand = computeCandidates(grid);
  const techniques = [];
  let first = null; // details of the first elimination, for a gentler nudge
  for (;;) {
    const single = findSingle(grid, cand);
    if (single) {
      return techniques.length
        ? { type: 'elimination', cell: single.cell, value: single.value, techniques, first }
        : single;
    }
    const before = first ? null : cand.slice();
    const technique = eliminate(cand);
    if (!technique) break;
    first ??= findTechnique(technique.id, before);
    if (!techniques.includes(technique.name)) techniques.push(technique.name);
  }

  // Nothing simple works: reveal the empty cell with the fewest candidates.
  let best = -1;
  for (let i = 0; i < 81; i++) {
    if (grid[i]) continue;
    if (best === -1 || POPCOUNT[cand[i]] < POPCOUNT[cand[best]]) best = i;
  }
  return { type: 'reveal', cell: best, value: solution[best] };
}
