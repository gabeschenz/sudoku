import { describe, expect, it } from 'vitest';
import { Game, loadGame, saveGame } from '../src/game.js';
import { PEERS, computeCandidates, mulberry32 } from '../src/sudoku.js';

const newGame = (difficulty = 'easy') => {
  const game = new Game();
  game.newGame(difficulty, mulberry32(42));
  return game;
};

const emptyCells = (game) => game.values.flatMap((v, i) => (v ? [] : [i]));

const fakeStorage = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

describe('Game moves', () => {
  it('does not change given clues', () => {
    const game = newGame();
    const given = game.puzzle.findIndex(Boolean);
    expect(game.setValue(given, 1)).toBe(false);
    expect(game.erase(given)).toBe(false);
    expect(game.values[given]).toBe(game.puzzle[given]);
  });

  it('toggles a digit off when it is entered twice', () => {
    const game = newGame();
    const [cell] = emptyCells(game);
    game.setValue(cell, 5);
    expect(game.values[cell]).toBe(5);
    game.setValue(cell, 5);
    expect(game.values[cell]).toBe(0);
  });

  it('removes matching notes from related cells when a digit is placed', () => {
    const game = newGame();
    const [cell] = emptyCells(game);
    const peer = PEERS[cell].find((p) => !game.values[p]);
    const d = game.solution[cell];
    game.toggleNote(peer, d);
    game.toggleNote(peer, d === 9 ? 1 : d + 1);
    game.setValue(cell, d);
    expect(game.hasNote(peer, d)).toBe(false);
    expect(game.hasNote(peer, d === 9 ? 1 : d + 1)).toBe(true);
    game.undo();
    expect(game.hasNote(peer, d)).toBe(true);
    expect(game.values[cell]).toBe(0);
  });

  it('undoes and redoes an arbitrarily long history', () => {
    const game = newGame('medium');
    const start = JSON.stringify([game.values, game.notes]);
    const cells = emptyCells(game);
    const rng = mulberry32(3);
    const snapshots = [];
    for (let n = 0; n < 500; n++) {
      const cell = cells[(rng() * cells.length) | 0];
      const d = 1 + ((rng() * 9) | 0);
      const before = game.undoStack.length;
      if (rng() < 0.5) game.setValue(cell, d);
      else if (rng() < 0.8) game.toggleNote(cell, d);
      else game.erase(cell);
      if (game.completed) break;
      if (game.undoStack.length > before) snapshots.push(JSON.stringify([game.values, game.notes]));
    }
    expect(snapshots.length).toBeGreaterThan(200);
    const end = snapshots.at(-1);

    for (let n = snapshots.length - 2; n >= 0; n--) {
      expect(game.undo()).toBe(true);
      expect(JSON.stringify([game.values, game.notes])).toBe(snapshots[n]);
    }
    expect(game.undo()).toBe(true);
    expect(JSON.stringify([game.values, game.notes])).toBe(start);
    expect(game.undo()).toBe(false);

    while (game.redo());
    expect(JSON.stringify([game.values, game.notes])).toBe(end);
  });

  it('clears the redo history after a new move', () => {
    const game = newGame();
    const [a, b] = emptyCells(game);
    game.setValue(a, 1);
    game.undo();
    expect(game.canRedo).toBe(true);
    game.setValue(b, 2);
    expect(game.canRedo).toBe(false);
  });

  it('restart clears the board and can be undone', () => {
    const game = newGame();
    const [a, b] = emptyCells(game);
    game.setValue(a, 1);
    game.toggleNote(b, 2);
    game.restart();
    expect(game.values).toEqual(game.puzzle);
    expect(game.notes.every((n) => n === 0)).toBe(true);
    game.undo();
    expect(game.values[a]).toBe(1);
    expect(game.hasNote(b, 2)).toBe(true);
  });
});

describe('note tidying', () => {
  const setup = () => {
    const game = newGame();
    const [cell] = emptyCells(game);
    const peer = PEERS[cell].find((p) => !game.values[p]);
    const d = game.solution[cell];
    game.toggleNote(peer, d);
    return { game, cell, peer, d };
  };

  it('leaves related notes alone when the player turns tidying off', () => {
    const { game, cell, peer, d } = setup();
    game.tidyNotes = false;
    game.setValue(cell, d);
    expect(game.hasNote(peer, d)).toBe(true);
  });

  it('still tidies while auto-notes is on, since auto-notes keeps notes current', () => {
    const { game, cell, peer, d } = setup();
    game.tidyNotes = false;
    game.autoNotes = true;
    game.setValue(cell, d);
    expect(game.hasNote(peer, d)).toBe(false);
  });
});

describe('auto-notes', () => {
  const candidates = (game) => [...computeCandidates(game.values)];

  it('fills every empty cell when a game starts with the option on', () => {
    const game = new Game();
    game.autoNotes = true;
    game.newGame('medium', mulberry32(5));
    expect(game.notes).toEqual(candidates(game));
    expect(game.canUndo).toBe(false);
  });

  it('fills notes as one undoable move when switched on mid-game', () => {
    const game = newGame('medium');
    const [a, b] = emptyCells(game);
    game.setValue(a, game.solution[a]);
    game.toggleNote(b, 1);
    const before = game.notes.slice();
    expect(game.setAutoNotes(true)).toBe(true);
    expect(game.notes).toEqual(candidates(game));
    game.undo();
    expect(game.notes).toEqual(before);
  });

  it('keeps notes correct as digits are placed, replaced, and erased', () => {
    const game = new Game();
    game.autoNotes = true;
    game.newGame('medium', mulberry32(9));
    const start = game.notes.slice();
    const [cell] = emptyCells(game);
    const right = game.solution[cell];
    const wrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((d) => d !== right && game.hasNote(cell, d));

    game.setValue(cell, wrong);
    expect(game.notes).toEqual(candidates(game));
    game.setValue(cell, right); // replacing gives `wrong` back to the neighbours
    expect(game.notes).toEqual(candidates(game));
    game.erase(cell);
    expect(game.notes).toEqual(start);
  });

  it('leaves notes alone on erase when the option is off', () => {
    const game = newGame('medium');
    const [cell] = emptyCells(game);
    game.setValue(cell, game.solution[cell]);
    game.erase(cell);
    expect(game.notes.every((n) => n === 0)).toBe(true);
  });
});

describe('Game completion and hints', () => {
  it('completes when hints are applied until none remain', () => {
    const game = newGame('hard');
    let steps = 0;
    for (let hint = game.useHint(); hint; hint = game.useHint()) {
      game.applyHint(hint);
      steps++;
    }
    expect(game.completed).toBe(true);
    expect(game.values).toEqual(game.solution);
    expect(game.hintsUsed).toBe(steps);
    // A finished game is locked.
    expect(game.undo()).toBe(false);
  });

  it('reports rule conflicts and remaining counts', () => {
    const game = newGame();
    const [cell] = emptyCells(game);
    const clash = game.values[PEERS[cell].find((p) => game.values[p])];
    const before = game.remainingCounts()[clash];
    game.setValue(cell, clash);
    expect(game.conflicts().has(cell)).toBe(true);
    expect(game.remainingCounts()[clash]).toBe(before - 1);
    expect(game.hint()).toEqual({ type: 'mistake', cell });
  });
});

describe('saving', () => {
  it('round-trips a game in progress, including its history', () => {
    const storage = fakeStorage();
    const game = newGame('medium');
    const [a, b] = emptyCells(game);
    game.setValue(a, 3);
    game.toggleNote(b, 4);
    game.elapsedMs = 12345;
    saveGame(game, storage);

    const copy = new Game();
    expect(loadGame(copy, storage)).toBe(true);
    expect(copy.serialize()).toEqual(game.serialize());
    copy.undo();
    copy.undo();
    expect(copy.values).toEqual(copy.puzzle);
  });

  it('rejects missing or damaged saves', () => {
    const storage = fakeStorage();
    expect(loadGame(new Game(), storage)).toBe(false);
    storage.setItem('sudoku.save.v1', '{"version":1,"puzzle":[1,2,3]}');
    expect(loadGame(new Game(), storage)).toBe(false);
    storage.setItem('sudoku.save.v1', 'not json');
    expect(loadGame(new Game(), storage)).toBe(false);
  });
});
