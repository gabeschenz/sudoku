import { describe, expect, it } from 'vitest';
import { Game, loadGame, saveGame } from '../src/game.js';
import { buildShareUrl, challengeText, compareTimes, isChallenge, readPastedShare, readShare } from '../src/share.js';
import { generate, mulberry32 } from '../src/sudoku.js';

const BASE = 'https://example.github.io/sudoku/';
const hashOf = (url) => url.slice(url.indexOf('#'));

const fakeStorage = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

describe('share links', () => {
  it('carries the exact board, level, time, and hints to the other player', () => {
    for (const [i, difficulty] of ['easy', 'medium', 'hard', 'expert'].entries()) {
      const { puzzle, solution } = generate(difficulty, mulberry32(100 + i));
      const url = buildShareUrl(BASE, { puzzle, difficulty, ms: 225_400, hints: 2 });
      expect(url.startsWith(`${BASE}#`)).toBe(true);
      const shared = readShare(hashOf(url));
      expect(shared.puzzle).toEqual(puzzle);
      expect(shared.solution).toEqual(solution);
      expect(shared.difficulty).toBe(difficulty);
      expect(shared.challenge).toEqual({ ms: 225_000, hints: 2 });
    }
  });

  it('drops any old "#..." part of the page address', () => {
    const { puzzle } = generate('easy', mulberry32(1));
    const url = buildShareUrl(`${BASE}#v=1&board=old`, { puzzle, difficulty: 'easy', ms: 60_000 });
    expect(url.split('#')).toHaveLength(2);
  });

  it('can share a board with no time to beat', () => {
    const { puzzle } = generate('easy', mulberry32(2));
    const shared = readShare(hashOf(buildShareUrl(BASE, { puzzle, difficulty: 'easy' })));
    expect(shared.puzzle).toEqual(puzzle);
    expect(shared.challenge).toBeNull();
  });

  it('ignores addresses that hold no shared board', () => {
    expect(readShare('')).toBeNull();
    expect(readShare('#')).toBeNull();
    expect(readShare('#section-2')).toBeNull();
    expect(readShare(undefined)).toBeNull();
  });

  describe('rejects damaged or tampered links', () => {
    const { puzzle } = generate('medium', mulberry32(3));
    const good = new URLSearchParams(hashOf(buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 90_000 })).slice(1));
    const withParam = (key, value) => {
      const params = new URLSearchParams(good);
      if (value === null) params.delete(key);
      else params.set(key, value);
      return `#${params}`;
    };

    it('a board that is cut short, too long, or not digits', () => {
      const board = good.get('board');
      expect(readShare(withParam('board', board.slice(0, 80)))).toEqual({ error: 'board' });
      expect(readShare(withParam('board', `${board}1`))).toEqual({ error: 'board' });
      expect(readShare(withParam('board', `${board.slice(0, 80)}x`))).toEqual({ error: 'board' });
      expect(readShare(withParam('board', `<script>${board.slice(8)}`))).toEqual({ error: 'board' });
    });

    it('a board that breaks the rules', () => {
      const board = [...good.get('board')];
      const first = board.findIndex((c) => c !== '0');
      const empty = board.findIndex((c, i) => c === '0' && Math.floor(i / 9) === Math.floor(first / 9));
      board[empty] = board[first]; // the same digit twice in one row
      expect(readShare(withParam('board', board.join('')))).toEqual({ error: 'board' });
    });

    it('a board with more than one solution, or none', () => {
      expect(readShare(withParam('board', '0'.repeat(81)))).toEqual({ error: 'board' });
      const board = [...good.get('board')];
      const given = board.findIndex((c) => c !== '0');
      board[given] = '0'; // usually opens up more solutions
      const shared = readShare(withParam('board', board.join('')));
      if (shared.error) expect(shared.error).toBe('board');
      else expect(shared.puzzle[given]).toBe(0);
    });

    it('an unknown version, or a missing one', () => {
      expect(readShare(withParam('v', '2'))).toEqual({ error: 'version' });
      expect(readShare(withParam('v', null))).toEqual({ error: 'unreadable' });
      expect(readShare(withParam('v', '0'))).toEqual({ error: 'unreadable' });
    });

    it('a time or hint count that is not a sensible whole number', () => {
      for (const time of ['0', '-5', '1.5', 'abc', '', '999999', '1e3']) {
        expect(readShare(withParam('time', time))).toEqual({ error: 'time' });
      }
      for (const hints of ['-1', '82', 'x', '']) {
        expect(readShare(withParam('hints', hints))).toEqual({ error: 'time' });
      }
    });

    it('an address far longer than a real link', () => {
      expect(readShare(`#board=${'1'.repeat(400)}`)).toEqual({ error: 'too-long' });
    });

    it('a level label that does not fit the puzzle', () => {
      const { puzzle: easy } = generate('easy', mulberry32(4));
      const asExpert = buildShareUrl(BASE, { puzzle: easy, difficulty: 'expert', ms: 1000 });
      expect(readShare(hashOf(asExpert)).difficulty).toBe('easy');
      expect(readShare(withParam('level', 'impossible')).difficulty).toBe('medium');
    });
  });

  it('writes the challenge message', () => {
    expect(challengeText('3:45')).toBe('I finished this board in 3:45. How fast can you finish it?');
    expect(challengeText('3:45', 1)).toBe('I finished this board in 3:45 with 1 hint. How fast can you finish it?');
    expect(challengeText('12:03', 4)).toBe('I finished this board in 12:03 with 4 hints. How fast can you finish it?');
  });

  it('compares times to the second', () => {
    expect(compareTimes(200_900, 225_000)).toEqual({ winner: 'you', gap: 25_000 });
    expect(compareTimes(230_000, 225_000)).toEqual({ winner: 'them', gap: 5_000 });
    expect(compareTimes(225_700, 225_000)).toEqual({ winner: 'tie', gap: 0 });
  });

  it('checks saved challenges', () => {
    expect(isChallenge({ ms: 225_000, hints: 0 })).toBe(true);
    expect(isChallenge(null)).toBe(false);
    expect(isChallenge({ ms: 'soon', hints: 0 })).toBe(false);
    expect(isChallenge({ ms: 225_000, hints: -1 })).toBe(false);
  });
});

describe('pasted challenges', () => {
  const { puzzle } = generate('medium', mulberry32(11));
  const url = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 0 });
  const payload = url.slice(url.indexOf('#') + 1);
  const other = generate('easy', mulberry32(5)).puzzle;
  const older = buildShareUrl(BASE, { puzzle: other, difficulty: 'easy', ms: 100_000, hints: 0 });

  it('finds the board in the whole message, the link, or the bare "#" part', () => {
    const message = `${challengeText('3:45')} ${url}`;
    for (const text of [message, url, `  ${url}\n`, `#${payload}`, payload, `Beat this:\n${payload}`, `> > ${payload}`]) {
      const shared = readPastedShare(text);
      expect(shared.puzzle, text).toEqual(puzzle);
      expect(shared.challenge).toEqual({ ms: 225_000, hints: 0 });
    }
    expect(readPastedShare(`${message}\n\nSent from my phone`).puzzle).toEqual(puzzle);
  });

  it('finds the link inside quotes, brackets or punctuation', () => {
    for (const text of [`“${url}”`, `"${url}"`, `<${url}>`, `«${url}»`, `(${url})`, `${url}.`, `${url}!`]) {
      expect(readPastedShare(`Beat this ${text}`).puzzle, text).toEqual(puzzle);
    }
  });

  it('says there is nothing there for text with no link of ours', () => {
    for (const text of ['', '   ', undefined, 'see you at 3', BASE, 'https://example.com/#section-2', 'board=5']) {
      expect(readPastedShare(text), String(text)).toBeNull();
    }
    for (const text of [
      'https://trello.com/b/x#board=abc',
      'See https://docs.example/#v=1.4 for details',
      'https://other.example/#v=1&page=2',
      'https://other.example/#v=3&board=abc',
      'https://chess.example/#v=1&board=rnbqkbnr',
      'https://game.example/#v=1&level=3&board=xyz',
    ]) {
      expect(readPastedShare(text), text).toBeNull();
    }
  });

  it('reads a link re-encoded, wrapped in a mail scanner\'s link, or with "&amp;" for "&"', () => {
    const wrapped = `https://safelinks.example/?url=${encodeURIComponent(url)}&data=1`;
    for (const text of [
      url.replaceAll('&', '%26'),
      url.replace('board=', 'board%3D'),
      wrapped,
      `I'm 100% sure you can't beat this ${wrapped}`,
      url.replaceAll('&', '&amp;'),
    ]) {
      const shared = readPastedShare(text);
      expect(shared.puzzle, text).toEqual(puzzle);
      expect(shared.challenge).toEqual({ ms: 225_000, hints: 0 });
    }
  });

  it('reports a cut-off or changed link as damaged rather than guessing', () => {
    const sent = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 13 });
    const start = sent.indexOf('#v=1&') + 5;
    // Cut anywhere, as a message preview does, with or without "…".
    for (let cut = start; cut < sent.length; cut++) {
      for (const end of ['', '…', '...']) {
        const text = `${challengeText('3:45', 13)} ${sent.slice(0, cut)}${end}`;
        expect(readPastedShare(text), text).toEqual({ error: 'board' });
      }
    }
    expect(readPastedShare(url.replace('time=225', 'time=abc'))).toEqual({ error: 'board' });
    expect(readPastedShare(`${url}5`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${url}Beat that!`)).toEqual({ error: 'board' });
    // A link with no time to beat: the game always sends one.
    expect(readPastedShare(buildShareUrl(BASE, { puzzle, difficulty: 'medium' }))).toEqual({ error: 'board' });
  });

  it('reads a whole link followed by "..." when its hint count cannot have been cut', () => {
    expect(readPastedShare(`Beat this ${url}... good luck`).puzzle).toEqual(puzzle);
    const twelve = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 12 });
    expect(readPastedShare(`${twelve}… good luck`).challenge).toEqual({ ms: 225_000, hints: 12 });
    expect(readPastedShare(`${twelve.slice(0, -1)}… good luck`)).toEqual({ error: 'board' });
    const one = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 1 });
    expect(readPastedShare(`${challengeText('3:45', 1)} ${one}...`).challenge).toEqual({ ms: 225_000, hints: 1 });
  });

  it('reports a link broken across lines as damaged', () => {
    for (const at of [url.indexOf('board=') + 30, url.length - 3]) {
      expect(readPastedShare(`${url.slice(0, at)}\n${url.slice(at)}`)).toEqual({ error: 'board' });
    }
  });

  it('checks the link against the time and hints in the wording', () => {
    expect(readPastedShare(`${challengeText('3:50')} ${url}`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${challengeText('3:45', 1)} ${url}`)).toEqual({ error: 'board' });
    const thirteen = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 13 });
    // A hint count cut from 13 to 1 shows only against the wording.
    expect(readPastedShare(`${challengeText('3:45', 13)} ${thirteen.slice(0, -1)}`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${challengeText('3:45', 13)} ${thirteen}`).challenge).toEqual({ ms: 225_000, hints: 13 });
  });

  it('reads only the last link of ours, since the newest message comes last', () => {
    expect(readPastedShare(`${older}\n${url}`).puzzle).toEqual(puzzle);
    expect(readPastedShare(`${challengeText('3:45')} ${url}\nAnd this one: ${older}`).puzzle).toEqual(other);
    // A damaged newest link never opens an older one instead.
    expect(readPastedShare(`${older}\nThanks!\n${url.slice(0, -5)}…`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${older}\n${BASE}#v=1&level=medi…`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${older}\n${BASE}#v=1&lev…`)).toEqual({ error: 'board' });
    // Other sites' links after ours are not ours.
    for (const later of [
      'https://boards.example/b/x#board=xyz',
      'https://other.example/#v=2&page=1&board=5',
      'https://other.example/#v=1&level=info',
      'https://other.example/#v=2&board=1234',
    ]) {
      expect(readPastedShare(`${url}\nsee ${later}`).puzzle, later).toEqual(puzzle);
    }
  });

  it('says a link came from a newer version of the game', () => {
    expect(readPastedShare(url.replace('#v=1&', '#v=2&'))).toEqual({ error: 'version' });
    expect(readPastedShare(`${older}\n${BASE}#v=2&level=medium&board=AbC123&time=225&hints=0`)).toEqual({
      error: 'version',
    });
  });

  it('solves only the last board in a paste', () => {
    // Fewer clues, no conflicts: it passes the quick checks but has more than
    // one solution, so it is damaged even with a good link before it.
    const loose = [...puzzle];
    for (let i = 0, removed = 0; removed < 12; i++) if (loose[i]) (loose[i] = 0), removed++;
    const looseUrl = url.replace(/board=[0-9]+/, `board=${loose.join('')}`);
    expect(readPastedShare(`${url}\n${looseUrl}`)).toEqual({ error: 'board' });
  });

  it('asks for just the link when a long paste holds one of ours', () => {
    expect(readPastedShare(`${'x'.repeat(2500)} ${url}`).puzzle).toEqual(puzzle);
    expect(readPastedShare(`${'notes '.repeat(800)}\n${payload}`)).toEqual({ error: 'paste-too-long' });
    expect(readPastedShare(`${'notes '.repeat(800)} ${url.replaceAll('&', '&amp;')}`)).toEqual({ error: 'paste-too-long' });
    expect(readPastedShare(`${'notes '.repeat(800)} https://docs.example/#v=2&page=3`)).toBeNull();
    expect(readPastedShare(`${'notes '.repeat(800)} https://trello.com/b/x#v=1&board=abc`)).toBeNull();
    expect(readPastedShare('x '.repeat(3000))).toBeNull();
  });

  it('caps the wording\'s hint count the way the link does', () => {
    const many = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 90 });
    expect(readPastedShare(`${challengeText('3:45', 90)} ${many}`).challenge).toEqual({ ms: 225_000, hints: 81 });
  });
});

describe('playing a shared board', () => {
  it('starts the exact board with a fresh clock and the time to beat', () => {
    const { puzzle } = generate('hard', mulberry32(5));
    const shared = readShare(hashOf(buildShareUrl(BASE, { puzzle, difficulty: 'hard', ms: 300_000, hints: 1 })));
    const game = new Game();
    game.newGame('easy', mulberry32(6));
    game.elapsedMs = 50_000;
    game.startShared(shared);
    expect(game.puzzle).toEqual(puzzle);
    expect(game.values).toEqual(puzzle);
    expect(game.difficulty).toBe('hard');
    expect(game.elapsedMs).toBe(0);
    expect(game.challenge).toEqual({ ms: 300_000, hints: 1 });
    expect(game.isPuzzle(puzzle)).toBe(true);
  });

  it('keeps the time to beat through a save and reload', () => {
    const { puzzle } = generate('easy', mulberry32(7));
    const shared = readShare(hashOf(buildShareUrl(BASE, { puzzle, difficulty: 'easy', ms: 61_000 })));
    const game = new Game();
    game.startShared(shared);
    const storage = fakeStorage();
    saveGame(game, storage);
    const again = new Game();
    expect(loadGame(again, storage)).toBe(true);
    expect(again.challenge).toEqual({ ms: 61_000, hints: 0 });
  });

  it('a new game drops the challenge', () => {
    const { puzzle } = generate('easy', mulberry32(8));
    const game = new Game();
    game.startShared(readShare(hashOf(buildShareUrl(BASE, { puzzle, difficulty: 'easy', ms: 61_000 }))));
    game.newGame('easy', mulberry32(9));
    expect(game.challenge).toBeNull();
  });

  it('ignores a damaged challenge in a saved game', () => {
    const game = new Game();
    game.newGame('easy', mulberry32(10));
    const data = { ...game.serialize(), challenge: { ms: 'never' } };
    const again = new Game();
    expect(again.restore(data)).toBe(true);
    expect(again.challenge).toBeNull();
  });
});
