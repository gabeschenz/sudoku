// Tutorial lessons. Each lesson is a list of steps, and each step is a board
// to show plus a sentence or two of explanation. The example boards come from
// tutorial-data.js, which scripts/build-tutorial.mjs generates.

import { PEERS, computeCandidates, unitCells } from './sudoku.js';
import { EXAMPLES } from './tutorial-data.js';

const BOX_NAMES = [
  'top-left', 'top-middle', 'top-right',
  'middle-left', 'center', 'middle-right',
  'bottom-left', 'bottom-middle', 'bottom-right',
];

const unitName = ({ kind, index }) => (kind === 'box' ? `the ${BOX_NAMES[index]} box` : `${kind} ${index + 1}`);
const listDigits = (digits) =>
  digits.length === 2 ? digits.join(' and ') : `${digits.slice(0, -1).join(', ')}, and ${digits.at(-1)}`;
const parse = (grid) => [...grid].map(Number);
const bit = (d) => 1 << (d - 1);

/** Builds one step. `tints` maps palette colour names to lists of cells. */
function step(text, grid, { tints = {}, notes = null, marks = null, placed = null } = {}) {
  const values = grid.slice();
  const given = grid.map(Boolean);
  if (placed) values[placed.cell] = placed.value;
  const tintMap = new Map();
  // Later entries win, so list the most important colour last.
  for (const [name, cells] of Object.entries(tints)) for (const c of cells) tintMap.set(c, name);
  return {
    text,
    view: {
      values,
      given,
      notes: notes ?? new Array(81).fill(0),
      selected: -1,
      conflicts: new Set(),
      hintCell: -1,
      hidden: false,
      tints: tintMap,
      noteMarks: marks ?? new Map(),
    },
  };
}

/** Pencil marks for the given cells only, so the board stays readable. */
function notesFor(grid, cells) {
  const cand = computeCandidates(grid);
  const notes = new Array(81).fill(0);
  for (const c of cells) notes[c] = cand[c];
  return notes;
}

function markDigits(map, cells, digits, kind) {
  for (const c of cells) {
    const entry = map.get(c) ?? {};
    for (const d of digits) entry[d] = kind;
    map.set(c, entry);
  }
  return map;
}

// --- lessons -----------------------------------------------------------------

function rulesLesson() {
  const grid = parse(EXAMPLES['hidden-single-box'].grid);
  const row = unitCells({ kind: 'row', index: 4 });
  const column = unitCells({ kind: 'column', index: 4 });
  const box = unitCells({ kind: 'box', index: 4 });
  return {
    id: 'rules',
    title: 'How to play',
    level: 'Basics',
    steps: [
      step(
        'Fill the grid so that every row, every column, and every 3x3 box contains the digits 1 to 9 exactly once. A row, a column, and a box are highlighted here.',
        grid,
        { tints: { line: [...row, ...column], same: box } },
      ),
      step(
        'Tap a cell, then tap a digit to fill it in. Tap the same digit again to clear it. Digits that break the rules turn red. Every puzzle has exactly one solution and never requires guessing at the Easy, Medium, or Hard levels.',
        grid,
      ),
      step(
        'Undo steps back as far as you like. Notes lets you pencil small candidate digits into a cell. Hint points out the next logical move and explains it; on harder levels it starts with a gentler nudge.',
        grid,
      ),
    ],
  };
}

function hiddenSingleLesson(id, title) {
  const e = EXAMPLES[id];
  const grid = parse(e.grid);
  const unit = { kind: id.endsWith('box') ? 'box' : 'row', index: e.unit % 9 };
  const cells = unitCells(unit);
  const name = unitName(unit);
  return {
    id,
    title,
    level: 'Easy',
    steps: [
      step(`Pick a digit and ask where it can go. Look at ${name}: it still needs a ${e.value}.`, grid, {
        tints: { line: cells },
      }),
      step(
        `The highlighted ${e.value}s already cover their own rows, columns, and boxes. Between them they rule out every empty cell in ${name} except one.`,
        grid,
        { tints: { line: cells, same: e.blockers, hint: [e.cell] } },
      ),
      step(
        `So the ${e.value} goes here. This is called a hidden single: the cell could hold other digits, but it is the only place left for this one.`,
        grid,
        { tints: { line: cells, same: e.blockers, hint: [e.cell] }, placed: e },
      ),
    ],
  };
}

function nakedSingleLesson() {
  const e = EXAMPLES['naked-single'];
  const grid = parse(e.grid);
  const seen = PEERS[e.cell].filter((p) => grid[p]);
  return {
    id: 'naked-single',
    title: 'Naked single',
    level: 'Easy',
    steps: [
      step(
        'Sometimes it is easier to turn the question around: instead of asking where a digit can go, ask what one cell can hold. Look at the gold cell.',
        grid,
        { tints: { line: PEERS[e.cell], hint: [e.cell] } },
      ),
      step(
        `Its row, column, and box already contain every digit except ${e.value}. Count them off using the highlighted cells.`,
        grid,
        { tints: { line: PEERS[e.cell], same: seen, hint: [e.cell] } },
      ),
      step(`Only ${e.value} is left, so it must go here. This is called a naked single.`, grid, {
        tints: { line: PEERS[e.cell], same: seen, hint: [e.cell] },
        placed: e,
      }),
    ],
  };
}

function notesLesson() {
  const grid = parse(EXAMPLES['locked-candidates'].grid);
  const empty = grid.flatMap((v, i) => (v ? [] : [i]));
  const box = unitCells({ kind: 'box', index: 4 });
  return {
    id: 'notes',
    title: 'Pencil notes',
    level: 'Medium',
    steps: [
      step(
        'When the obvious moves run out, write down what is still possible. Turn on Notes and pencil in every digit that could go in a cell. Start with one box.',
        grid,
        { tints: { line: box }, notes: notesFor(grid, box) },
      ),
      step(
        'Here is the whole board with notes filled in. When you place a digit, the game erases that note from the rest of its row, column, and box for you.',
        grid,
        { notes: notesFor(grid, empty) },
      ),
      step(
        'The remaining lessons all work the same way: find a pattern that lets you cross out notes. When a cell is down to one note, or a digit is down to one cell, you can fill it in.',
        grid,
        { notes: notesFor(grid, empty) },
      ),
    ],
  };
}

/** Shared shape for the candidate-elimination lessons. */
function eliminationLesson(id, title, level, describe) {
  const e = EXAMPLES[id];
  const grid = parse(e.grid);
  const context = [...new Set(e.units.flatMap(unitCells))];
  const showNotes = [...new Set([...context, e.result.cell])].filter((c) => !grid[c]);
  const notes = notesFor(grid, showNotes);
  const removed = e.eliminations.map(([cell]) => cell);
  const [spot, use] = describe(e);

  const patternMarks = () => markDigits(new Map(), e.cells, e.digits, 'key');
  const crossedOut = patternMarks();
  for (const [cell, d] of e.eliminations) markDigits(crossedOut, [cell], [d], 'remove');
  const after = notes.slice();
  for (const [cell, d] of e.eliminations) after[cell] &= ~bit(d);

  return {
    id,
    title,
    level,
    steps: [
      step(spot, grid, { tints: { line: context, same: e.cells }, notes, marks: patternMarks() }),
      step(use, grid, {
        tints: { line: context, same: e.cells, conflict: removed.filter((c) => !e.cells.includes(c)) },
        notes,
        marks: crossedOut,
      }),
      step(
        `With those notes gone, the gold cell can be solved: it must be ${e.result.value}. Harder puzzles are a chain of small steps like this one.`,
        grid,
        { tints: { line: context, same: e.cells, hint: [e.result.cell] }, notes: after, marks: patternMarks() },
      ),
    ],
  };
}

export const LESSONS = [
  rulesLesson(),
  hiddenSingleLesson('hidden-single-box', 'Hidden single in a box'),
  hiddenSingleLesson('hidden-single-row', 'Hidden single in a row'),
  nakedSingleLesson(),
  notesLesson(),
  eliminationLesson('locked-candidates', 'Locked candidates', 'Hard', (e) => {
    const [box, line] = e.units.map(unitName);
    const d = e.digits[0];
    return [
      `In ${box}, the only cells that can hold ${d} are the two highlighted ones, and both sit in ${line}.`,
      `Whichever of them gets the ${d}, it will be in ${line}. So no other cell in ${line} can be ${d}: cross it out there.`,
    ];
  }),
  eliminationLesson('naked-pair', 'Naked pair', 'Hard', (e) => {
    const unit = unitName(e.units[0]);
    const digits = listDigits(e.digits);
    return [
      `In ${unit}, the two highlighted cells have the same two notes and nothing else: ${digits}.`,
      `One of them will be ${e.digits[0]} and the other ${e.digits[1]}. Either way both digits are used up, so cross ${digits} out of every other cell in ${unit}.`,
    ];
  }),
  eliminationLesson('hidden-pair', 'Hidden pair', 'Hard', (e) => {
    const unit = unitName(e.units[0]);
    const digits = listDigits(e.digits);
    return [
      `In ${unit}, the digits ${digits} each appear as a note in only the two highlighted cells. The pair is hidden among other notes.`,
      `Those two cells must hold ${digits} between them, so there is no room for anything else. Cross out their other notes.`,
    ];
  }),
  eliminationLesson('naked-triple', 'Naked triple', 'Hard', (e) => {
    const unit = unitName(e.units[0]);
    const digits = listDigits(e.digits);
    return [
      `The same idea works with three cells. In ${unit}, the three highlighted cells contain only the digits ${digits} between them. No single cell needs all three.`,
      `Three cells, three digits: they will use up ${digits}. Cross those digits out of every other cell in ${unit}.`,
    ];
  }),
  eliminationLesson('x-wing', 'X-Wing', 'Expert', (e) => {
    const [rowA, rowB, colA, colB] = e.units.map(unitName);
    const d = e.digits[0];
    return [
      `In ${rowA} and in ${rowB}, ${d} can go in only two cells, and those cells line up in the same two columns. The four cells form a rectangle.`,
      `The ${d}s must land on opposite corners of the rectangle. Either way, ${colA} and ${colB} each get their ${d} from these two rows, so cross ${d} out of the rest of both columns.`,
    ];
  }),
];
