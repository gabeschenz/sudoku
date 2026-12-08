// Game state: the player's entries, pencil notes, unlimited undo/redo,
// the timer, and saving to browser storage. No rendering code lives here.

import { PEERS, findConflicts, findHint, generate } from './sudoku.js';

const bit = (d) => 1 << (d - 1);

export class Game {
  constructor() {
    this.listeners = new Set();
    this.loaded = false; // true once a puzzle is in play
    this.difficulty = 'easy';
    this.puzzle = new Array(81).fill(0); // the given clues
    this.solution = new Array(81).fill(0);
    this.values = new Array(81).fill(0); // clues plus the player's entries
    this.notes = new Array(81).fill(0); // 9-bit mask of pencil marks per cell
    this.undoStack = [];
    this.redoStack = [];
    this.elapsedMs = 0;
    this.hintsUsed = 0;
    this.completed = false;
  }

  // --- change notification -------------------------------------------------

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event = {}) {
    for (const fn of this.listeners) fn(event);
  }

  // --- starting and restoring games ---------------------------------------

  newGame(difficulty, rng) {
    const { puzzle, solution } = generate(difficulty, rng);
    this.difficulty = difficulty;
    this.puzzle = puzzle;
    this.solution = solution;
    this.values = puzzle.slice();
    this.notes = new Array(81).fill(0);
    this.undoStack = [];
    this.redoStack = [];
    this.elapsedMs = 0;
    this.hintsUsed = 0;
    this.completed = false;
    this.loaded = true;
    this.emit({ type: 'new' });
  }

  /** Clears the player's work on the current puzzle. Can be undone. */
  restart() {
    const changes = [];
    for (let i = 0; i < 81; i++) {
      if (this.isGiven(i)) continue;
      if (this.values[i] || this.notes[i]) changes.push(this.change(i, 0, 0));
    }
    this.commit(changes);
  }

  serialize() {
    const { difficulty, puzzle, solution, values, notes, undoStack, redoStack } = this;
    const { elapsedMs, hintsUsed, completed } = this;
    return {
      version: 1,
      difficulty,
      puzzle,
      solution,
      values,
      notes,
      undoStack,
      redoStack,
      elapsedMs,
      hintsUsed,
      completed,
    };
  }

  /** Restores a saved game. Returns false when the data is not usable. */
  restore(data) {
    const isGrid = (g) => Array.isArray(g) && g.length === 81 && g.every(Number.isInteger);
    if (!data || data.version !== 1) return false;
    if (![data.puzzle, data.solution, data.values, data.notes].every(isGrid)) return false;
    if (!Array.isArray(data.undoStack) || !Array.isArray(data.redoStack)) return false;
    Object.assign(this, {
      difficulty: data.difficulty,
      puzzle: data.puzzle,
      solution: data.solution,
      values: data.values,
      notes: data.notes,
      undoStack: data.undoStack,
      redoStack: data.redoStack,
      elapsedMs: Number(data.elapsedMs) || 0,
      hintsUsed: Number(data.hintsUsed) || 0,
      completed: Boolean(data.completed),
      loaded: true,
    });
    this.emit({ type: 'restore' });
    return true;
  }

  // --- queries -------------------------------------------------------------

  isGiven(i) {
    return this.puzzle[i] !== 0;
  }

  hasNote(i, d) {
    return (this.notes[i] & bit(d)) !== 0;
  }

  conflicts() {
    return findConflicts(this.values);
  }

  /** How many of each digit are still missing; index 1-9. */
  remainingCounts() {
    const left = new Array(10).fill(9);
    for (const v of this.values) if (v) left[v]--;
    return left;
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** Looks up the next hint without counting it. */
  hint() {
    return this.completed ? null : findHint(this.values, this.solution);
  }

  /** Looks up the next hint and counts it against the player. */
  useHint() {
    const hint = this.hint();
    if (hint) this.hintsUsed++;
    return hint;
  }

  // --- moves ---------------------------------------------------------------

  // A move is a list of cell changes: [cell, oldValue, oldNotes, newValue, newNotes].
  // Undo and redo replay those lists, so every action is reversible and the
  // history has no size limit.

  change(i, value, notes) {
    return [i, this.values[i], this.notes[i], value, notes];
  }

  commit(changes, event = {}) {
    if (!changes.length || this.completed) return false;
    for (const [i, , , value, notes] of changes) {
      this.values[i] = value;
      this.notes[i] = notes;
    }
    this.undoStack.push(changes);
    this.redoStack = [];
    this.completed = this.values.every((v, i) => v === this.solution[i]);
    this.emit({ type: 'move', cells: changes.map((c) => c[0]), ...event });
    return true;
  }

  /** Enters a digit. Entering the digit a cell already holds clears it. */
  setValue(i, d) {
    if (this.isGiven(i)) return false;
    if (this.values[i] === d) return this.erase(i);
    const changes = [this.change(i, d, 0)];
    // Tidy up: the digit can no longer be a candidate in related cells.
    for (const p of PEERS[i]) {
      if (this.notes[p] & bit(d)) changes.push(this.change(p, this.values[p], this.notes[p] & ~bit(d)));
    }
    return this.commit(changes, { placed: i });
  }

  erase(i) {
    if (this.isGiven(i) || (!this.values[i] && !this.notes[i])) return false;
    return this.commit([this.change(i, 0, 0)]);
  }

  toggleNote(i, d) {
    if (this.isGiven(i) || this.values[i]) return false;
    return this.commit([this.change(i, 0, this.notes[i] ^ bit(d))]);
  }

  /** Fills in the cell a hint pointed at. */
  applyHint(hint) {
    if (!hint || !hint.value) return false;
    return this.setValue(hint.cell, hint.value);
  }

  undo() {
    if (this.completed) return false;
    const changes = this.undoStack.pop();
    if (!changes) return false;
    for (const [i, value, notes] of changes) {
      this.values[i] = value;
      this.notes[i] = notes;
    }
    this.redoStack.push(changes);
    this.emit({ type: 'undo', cells: changes.map((c) => c[0]) });
    return true;
  }

  redo() {
    if (this.completed) return false;
    const changes = this.redoStack.pop();
    if (!changes) return false;
    for (const [i, , , value, notes] of changes) {
      this.values[i] = value;
      this.notes[i] = notes;
    }
    this.undoStack.push(changes);
    this.completed = this.values.every((v, i) => v === this.solution[i]);
    this.emit({ type: 'redo', cells: changes.map((c) => c[0]) });
    return true;
  }
}

// --- persistence -------------------------------------------------------------

const STORAGE_KEY = 'sudoku.save.v1';

export function saveGame(game, storage = globalThis.localStorage) {
  try {
    if (game.loaded) storage.setItem(STORAGE_KEY, JSON.stringify(game.serialize()));
  } catch {
    // Storage can be full or blocked (private browsing); the game still works.
  }
}

export function loadGame(game, storage = globalThis.localStorage) {
  try {
    return game.restore(JSON.parse(storage.getItem(STORAGE_KEY)));
  } catch {
    return false;
  }
}
