// Game state: the player's entries, pencil notes, unlimited undo/redo,
// the timer, and saving to browser storage. No rendering code lives here.

import { isChallenge } from './share.js';
import { PEERS, computeCandidates, findConflicts, findHint, generate } from './sudoku.js';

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
    // Player preference: keep every empty cell's notes filled in automatically.
    this.autoNotes = false;
    // Player preference: remove a placed digit from the notes of related cells.
    // Auto-notes keeps notes current either way.
    this.tidyNotes = true;
    // For a board a friend shared: their result, { ms, hints }, or null.
    this.challenge = null;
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
    this.begin({ puzzle, solution, difficulty });
  }

  /**
   * Starts a board someone shared (see share.js), with the time to beat when
   * one came with it.
   */
  startShared({ puzzle, solution, difficulty, challenge }) {
    this.begin({ puzzle: puzzle.slice(), solution: solution.slice(), difficulty, challenge });
  }

  begin({ puzzle, solution, difficulty, challenge = null }) {
    this.difficulty = difficulty;
    this.challenge = challenge;
    this.puzzle = puzzle;
    this.solution = solution;
    this.values = puzzle.slice();
    this.notes = this.autoNotes ? [...computeCandidates(puzzle)] : new Array(81).fill(0);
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
    const fresh = this.autoNotes ? computeCandidates(this.puzzle) : new Array(81).fill(0);
    const changes = [];
    for (let i = 0; i < 81; i++) {
      if (this.isGiven(i)) continue;
      if (this.values[i] || this.notes[i] !== fresh[i]) changes.push(this.change(i, 0, fresh[i]));
    }
    this.commit(changes);
  }

  serialize() {
    const { difficulty, puzzle, solution, values, notes, undoStack, redoStack } = this;
    const { elapsedMs, hintsUsed, completed, challenge } = this;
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
      challenge,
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
      // Saves from before sharing existed have no challenge.
      challenge: isChallenge(data.challenge) ? data.challenge : null,
      loaded: true,
    });
    this.emit({ type: 'restore' });
    return true;
  }

  // --- queries -------------------------------------------------------------

  /** True when the given clues match `puzzle` exactly. */
  isPuzzle(puzzle) {
    return this.loaded && puzzle.length === 81 && puzzle.every((v, i) => v === this.puzzle[i]);
  }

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

  /**
   * Turns auto-notes on or off. Turning it on pencils every possible digit
   * into every empty cell, as one move that can be undone. While it is on,
   * notes are also restored when a digit is erased or replaced.
   */
  setAutoNotes(on) {
    this.autoNotes = on;
    if (!on || !this.loaded || this.completed) return false;
    const cand = computeCandidates(this.values);
    const changes = [];
    for (let i = 0; i < 81; i++) {
      if (!this.values[i] && this.notes[i] !== cand[i]) changes.push(this.change(i, 0, cand[i]));
    }
    return this.commit(changes);
  }

  /**
   * Note changes in related cells when cell `i` goes from its current value
   * to `d` (0 to clear): `d` stops being a candidate (unless the player has
   * turned note tidying off and auto-notes is off too), and with auto-notes
   * on the digit that was removed becomes a candidate again where it fits.
   */
  peerNoteChanges(i, d) {
    const old = this.values[i];
    const next = this.values.slice();
    next[i] = d;
    const restore = this.autoNotes && old ? computeCandidates(next) : null;
    const tidy = this.tidyNotes || this.autoNotes;
    const changes = [];
    for (const p of PEERS[i]) {
      if (this.values[p]) continue;
      let notes = this.notes[p];
      if (d && tidy) notes &= ~bit(d);
      if (restore) notes |= restore[p] & bit(old);
      if (notes !== this.notes[p]) changes.push(this.change(p, 0, notes));
    }
    return { changes, candidates: restore };
  }

  /** Enters a digit. Entering the digit a cell already holds clears it. */
  setValue(i, d) {
    if (this.isGiven(i)) return false;
    if (this.values[i] === d) return this.erase(i);
    // Tidy up (unless turned off): the digit can no longer be a candidate in related cells.
    const { changes } = this.peerNoteChanges(i, d);
    return this.commit([this.change(i, d, 0), ...changes], { placed: i });
  }

  erase(i) {
    if (this.isGiven(i) || (!this.values[i] && !this.notes[i])) return false;
    const { changes, candidates } = this.peerNoteChanges(i, 0);
    return this.commit([this.change(i, 0, candidates ? candidates[i] : 0), ...changes]);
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

export function saveGame(game, storage) {
  try {
    if (game.loaded) (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify(game.serialize()));
  } catch {
    // Storage can be full or blocked (private browsing); the game still works.
  }
}

export function loadGame(game, storage) {
  try {
    return game.restore(JSON.parse((storage ?? globalThis.localStorage).getItem(STORAGE_KEY)));
  } catch {
    return false;
  }
}
