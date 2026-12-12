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

  it('finds the board in the whole message, the link, or the bare "#" part', () => {
    const message = `${challengeText('3:45')} ${url}`;
    for (const text of [message, url, `  ${url}\n`, `#${payload}`, payload, `Try this: ${url}.`, `(${url})`]) {
      const shared = readPastedShare(text);
      expect(shared.puzzle).toEqual(puzzle);
      expect(shared.challenge).toEqual({ ms: 225_000, hints: 0 });
    }
  });

  it('finds the bare "#" part on a line of its own', () => {
    expect(readPastedShare(`Beat this:\n${payload}`).puzzle).toEqual(puzzle);
    expect(readPastedShare(`> > ${payload}`).puzzle).toEqual(puzzle);
    const cut = payload.indexOf('board=') + 30;
    expect(readPastedShare(`Beat this:\n${payload.slice(0, cut)}\n${payload.slice(cut)}`).puzzle).toEqual(puzzle);
  });

  it('finds the board when the message is on several lines', () => {
    const shared = readPastedShare(`${challengeText('3:45')}\n\n${url}\nSent from my phone`);
    expect(shared.puzzle).toEqual(puzzle);
  });

  it('says there is nothing there for text with no board', () => {
    expect(readPastedShare('')).toBeNull();
    expect(readPastedShare('   ')).toBeNull();
    expect(readPastedShare(undefined)).toBeNull();
    expect(readPastedShare('see you at 3')).toBeNull();
    expect(readPastedShare(BASE)).toBeNull();
    expect(readPastedShare('https://example.com/#section-2')).toBeNull();
  });

  it('reports a damaged board rather than guessing', () => {
    const cut = url.slice(0, url.indexOf('board=') + 30);
    expect(readPastedShare(`${challengeText('3:45')} ${cut}`)).toEqual({ error: 'board' });
    expect(readPastedShare(url.replace('time=225', 'time=abc'))).toEqual({ error: 'board' });
  });

  it('finds the board in a long message', () => {
    expect(readPastedShare(`${'x'.repeat(2500)} ${url}`).puzzle).toEqual(puzzle);
    expect(readPastedShare('x'.repeat(3000))).toBeNull();
  });

  it('finds the board when the link is wrapped in quotes or brackets', () => {
    for (const text of [`“${url}”`, `"${url}"`, `<${url}>`, `«${url}»`, `[${url}]`, `‘${url}’`, `${url}!`]) {
      expect(readPastedShare(`Beat this ${text}`).puzzle).toEqual(puzzle);
    }
  });

  it('ignores other sites that also use "board="', () => {
    expect(readPastedShare('https://trello.com/b/x#board=abc')).toBeNull();
    expect(readPastedShare('https://site.example/page?board=5')).toBeNull();
    expect(readPastedShare('board=5')).toBeNull();
  });

  it('reports one of our links cut short before its board as damaged', () => {
    const cut = url.slice(0, url.indexOf('board=') + 2);
    expect(readPastedShare(`${challengeText('3:45')} ${cut}`)).toEqual({ error: 'board' });
  });

  it('reads a link that an app re-encoded or wrapped in another link', () => {
    const encodedAmp = url.replaceAll('&', '%26');
    const encodedEq = url.replace('board=', 'board%3D');
    const wrapped = `https://safelinks.example/?url=${encodeURIComponent(url)}&data=1`;
    for (const text of [encodedAmp, encodedEq, wrapped]) {
      const shared = readPastedShare(`Beat this ${text}`);
      expect(shared.puzzle).toEqual(puzzle);
      expect(shared.difficulty).toBe('medium');
      expect(shared.challenge).toEqual({ ms: 225_000, hints: 0 });
    }
  });

  it('ignores other sites that use "board=" in their links', () => {
    expect(readPastedShare(`https://other.example/#v=3&board=abc`)).toBeNull();
  });

  it('says a link came from a newer version of the game', () => {
    expect(readPastedShare(url.replace('#v=1&', '#v=2&'))).toEqual({ error: 'version' });
    expect(readPastedShare(url.replace('#v=1&level=', '#v=2&lvl='))).toEqual({ error: 'version' });
  });

  it('reads a link next to a stray "%" or with "&amp;" for "&"', () => {
    const wrapped = `https://safelinks.example/?url=${encodeURIComponent(url)}`;
    for (const text of [`I'm 100% sure you can't beat this ${wrapped}`, url.replaceAll('&', '&amp;')]) {
      expect(readPastedShare(text).puzzle).toEqual(puzzle);
    }
  });

  it('reads a link that a mail program broke across lines', () => {
    const cut = url.indexOf('board=') + 40;
    for (const text of [`${url.slice(0, cut)}\n${url.slice(cut)}`, `> ${url.slice(0, cut)}\r\n> ${url.slice(cut)}`]) {
      expect(readPastedShare(text).puzzle).toEqual(puzzle);
    }
  });

  it('prefers a good copy of the link over a damaged one before it', () => {
    const damaged = url.slice(0, url.indexOf('board=') + 20);
    expect(readPastedShare(`old: ${damaged} new: ${url}`).puzzle).toEqual(puzzle);
  });

  it('leaves alone other sites whose links start with "#v=1"', () => {
    expect(readPastedShare('See https://docs.example/#v=1.4 for details')).toBeNull();
    expect(readPastedShare('https://other.example/#v=1&page=2')).toBeNull();
    expect(readPastedShare('#v=1&ref=board=123')).toBeNull();
    expect(readPastedShare('see https://other.example/#v=1')).toBeNull();
    expect(readPastedShare('(https://other.example/#v=1)')).toBeNull();
    expect(readPastedShare('x #v=1&e')).toBeNull();
    expect(readPastedShare('https://other.example/#v=1&level=3')).toBeNull();
  });

  it('reads a link wrapped onto many lines', () => {
    const lines = url.match(/.{1,30}/g).join('\n');
    expect(lines.split('\n').length).toBeGreaterThan(3);
    expect(readPastedShare(lines).puzzle).toEqual(puzzle);
  });

  it('never reads a cut-off time to beat as a shorter one', () => {
    const sent = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 13 });
    const at = sent.indexOf('&time=');
    for (let cut = at; cut <= sent.length - 1; cut++) {
      const preview = `${challengeText('3:45', 13)} ${sent.slice(0, cut)}…`;
      expect(readPastedShare(preview), sent.slice(0, cut)).toEqual({ error: 'board' });
      expect(readPastedShare(`${sent}\n\n${preview}`).challenge).toEqual({ ms: 225_000, hints: 13 });
    }
    expect(readPastedShare(`${sent.slice(0, at + 8)}\n9 more boards`)).toEqual({ error: 'board' });
  });

  it('does not guess at a hint count broken across lines', () => {
    const sent = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 13 });
    expect(readPastedShare(`${sent.slice(0, -1)}\n3`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${url}\n2 more boards tomorrow`).challenge).toEqual({ ms: 225_000, hints: 0 });
    const six = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 6 });
    for (const after of ['612-555-0100', '5:42 PM', '2 more boards tomorrow', '1st try was 5 min']) {
      expect(readPastedShare(`${challengeText('3:45', 6)} ${six}\n${after}`).challenge).toEqual({ ms: 225_000, hints: 6 });
    }
  });

  it('reads long runs of spaces quickly', () => {
    const started = Date.now();
    expect(readPastedShare(`x${' '.repeat(1990)}x${'\na'.repeat(995)}`)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('checks the link against the time and hints in the wording', () => {
    const three = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 3 });
    const message = (tail) => `${challengeText('3:45', 3)} ${three}${tail}`;
    expect(readPastedShare(message('5:42 PM'))).toEqual({ error: 'board' });
    expect(readPastedShare(message('1st'))).toEqual({ error: 'board' });
    expect(readPastedShare(message(' 5:42 PM')).challenge).toEqual({ ms: 225_000, hints: 3 });
    expect(readPastedShare(`${url}2 more boards`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${challengeText('3:50')} ${url}`)).toEqual({ error: 'board' });
  });

  it('checks the wording only against the link right after it', () => {
    const other = generate('easy', mulberry32(5)).puzzle;
    const newer = buildShareUrl(BASE, { puzzle: other, difficulty: 'easy', ms: 180_000, hints: 0 });
    const text = `${challengeText('3:45')} ${url}\nAnd this one is even harder: ${newer}`;
    expect(readPastedShare(text).puzzle).toEqual(other);
  });

  it('only looks for "…" on the link\'s own line, and trusts agreeing wording', () => {
    const four = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 4 });
    expect(readPastedShare(`${four}\n\n...and good luck!`).challenge).toEqual({ ms: 225_000, hints: 4 });
    const three = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 3 });
    const text = `${challengeText('3:45', 3)}\r\n${three}\r\n2\r\n`;
    expect(readPastedShare(text).challenge).toEqual({ ms: 225_000, hints: 3 });
  });

  it('reads a wrapped Safe Links address broken inside an escape', () => {
    const wrapped = `https://safelinks.example/?url=${encodeURIComponent(url)}&data=1`;
    const at = wrapped.indexOf('%26board') + 2;
    expect(readPastedShare(`${wrapped.slice(0, at)}\n${wrapped.slice(at)}`).puzzle).toEqual(puzzle);
  });

  it('never swaps a damaged newest link for an older, different board', () => {
    const other = generate('easy', mulberry32(5)).puzzle;
    const older = buildShareUrl(BASE, { puzzle: other, difficulty: 'easy', ms: 100_000, hints: 0 });
    const four = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 4 });
    expect(readPastedShare(`${older}\nThanks!\n${four}… good luck`)).toEqual({ error: 'board' });
    const wrapped = `https://safelinks.example/?url=${encodeURIComponent(url)}&data=1`;
    expect(readPastedShare(`Monday: ${older}\nToday: ${wrapped}`).puzzle).toEqual(puzzle);
    expect(readPastedShare(`Monday: ${older}\nToday: ${url.replaceAll('&', '&amp;')}`).puzzle).toEqual(puzzle);
  });

  it('does not open an older board when the newest link stops before its board', () => {
    const other = generate('easy', mulberry32(5)).puzzle;
    const older = buildShareUrl(BASE, { puzzle: other, difficulty: 'easy', ms: 100_000, hints: 0 });
    for (const newest of [`${BASE}#v=1&level=medi…`, `${BASE}#v=1&level=medium&board=…`]) {
      expect(readPastedShare(`${older}\n${challengeText('3:45')} ${newest}`)).toEqual({ error: 'board' });
    }
    const v2 = `${BASE}#v=2&level=medium&board=AbC123xyz&time=225&hints=0`;
    expect(readPastedShare(`${older}\n${v2}`)).toEqual({ error: 'version' });
  });

  it('ignores another site\'s board link after a good challenge', () => {
    const text = `${challengeText('3:45')} ${url}\nsee https://boards.example/b/x#board=12345`;
    expect(readPastedShare(text).puzzle).toEqual(puzzle);
  });

  it('reads a link with no time to beat next to a line starting with "&", but not before "…"', () => {
    const boardOnly = buildShareUrl(BASE, { puzzle, difficulty: 'medium' });
    expect(readPastedShare(`${boardOnly}\n& see you`).puzzle).toEqual(puzzle);
    // The game always sends a time, so this preview was cut before it.
    expect(readPastedShare(`${boardOnly}…`)).toEqual({ error: 'board' });
  });

  it('keeps a good challenge when another site\'s board link follows it', () => {
    const otherSudoku = `https://sudoku.example/#board=${'0'.repeat(80)}5&hints=1`;
    for (const later of ['https://other.example/#board=abc&time=30', otherSudoku]) {
      expect(readPastedShare(`${challengeText('3:45')} ${url}\n${later}`).puzzle).toEqual(puzzle);
    }
  });

  it('asks for just the link only when a long paste holds one of ours', () => {
    expect(readPastedShare(`${'notes '.repeat(800)} https://docs.example/#v=2&page=3`)).toBeNull();
    expect(readPastedShare(`${'notes '.repeat(800)}\n${payload}`)).toEqual({ error: 'paste-too-long' });
    const escaped = url.replaceAll('&', '&amp;');
    expect(readPastedShare(`${'notes '.repeat(800)} ${escaped}`)).toEqual({ error: 'paste-too-long' });
  });

  it('does not join a new link onto an older one cut off above it', () => {
    expect(readPastedShare(`${BASE}#v=1&level=ha\n${payload}`).puzzle).toEqual(puzzle);
  });

  it('calls a link of ours cut off right after "v=1&" damaged', () => {
    for (const end of ['&', '&level', '&level=']) {
      expect(readPastedShare(`${BASE}#v=1${end}`)).toEqual({ error: 'board' });
    }
  });

  it('joins a link broken right after its "#" even with text after it', () => {
    for (const tail of ['.', ' Thanks!', ')']) {
      const text = `(${BASE}#\n${payload}${tail}`;
      expect(readPastedShare(text)?.puzzle, text).toEqual(puzzle);
    }
  });

  it('does not read a two-digit hint count split before punctuation as one digit', () => {
    const sent = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 23 });
    for (const tail of ['3.', '3)', '3 ok?']) {
      expect(readPastedShare(`Try this: ${sent.slice(0, -1)}\n${tail}`)).toEqual({ error: 'board' });
    }
  });

  it('treats "..." after a link like "…"', () => {
    const sent = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 13 });
    expect(readPastedShare(`${sent.slice(0, -1)}...`)).toEqual({ error: 'board' });
  });

  it('reads a wrapped link with more after it', () => {
    const wrapped = `https://safelinks.example/?url=${encodeURIComponent(url)}&data=1`;
    for (const text of [`${url}&utm=1`, wrapped, `${url}Beat that!`]) {
      const at = text.indexOf('board=') + 30;
      expect(readPastedShare(`${text.slice(0, at)}\n${text.slice(at)}`)?.puzzle, text).toEqual(puzzle);
    }
  });

  it('says a newer link with a board is from a newer version', () => {
    expect(readPastedShare(`${BASE}#v=2&board=AbC123xyz&time=225&hints=0`)).toEqual({ error: 'version' });
  });

  it('leaves alone another site\'s "#v=1&board=" link', () => {
    expect(readPastedShare('https://chess.example/#v=1&board=rnbqkbnr')).toBeNull();
    expect(readPastedShare('https://game.example/#v=2&level=3&board=xyz')).toBeNull();
    expect(readPastedShare('https://game.example/#v=1&level=3&board=xyz')).toBeNull();
  });

  it('calls a link of ours with no version damaged', () => {
    expect(readPastedShare(`${challengeText('3:45')} ${url.replace('v=1&', '')}`)).toEqual({ error: 'board' });
  });

  it('leaves off letters run onto the end of a link', () => {
    expect(readPastedShare(`${url}Beat that!`).challenge).toEqual({ ms: 225_000, hints: 0 });
  });

  it('solves only one board per paste', () => {
    // Fewer clues, still no conflicts: it passes the quick checks but has more
    // than one solution, so finding that out means solving it.
    const loose = [...puzzle];
    for (let i = 0, removed = 0; removed < 12; i++) if (loose[i]) (loose[i] = 0), removed++;
    const looseUrl = url.replace(/board=[0-9]+/, `board=${loose.join('')}`);
    expect(readPastedShare(`${url}\n${looseUrl}`)).toEqual({ error: 'board' });
    // A newest link that cannot be read never opens an older, different board.
    const conflicted = url.replace(/board=[0-9]+/, `board=${'1'.repeat(81)}`);
    expect(readPastedShare(`${url}\n${conflicted}`)).toEqual({ error: 'board' });
  });

  it('keeps the line after a broken link apart from it', () => {
    const cut = url.indexOf('board=') + 40;
    for (const after of ['Sent from my phone', '612-555-0100', '2 more boards tomorrow']) {
      const shared = readPastedShare(`${url.slice(0, cut)}\n${url.slice(cut)}\n${after}`);
      expect(shared.puzzle).toEqual(puzzle);
      expect(shared.challenge).toEqual({ ms: 225_000, hints: 0 });
    }
  });

  it('keeps the time and hints of a link broken anywhere', () => {
    const sent = buildShareUrl(BASE, { puzzle, difficulty: 'medium', ms: 225_000, hints: 13 });
    const start = sent.indexOf('#') + 1;
    for (let cut = start; cut < sent.length - 1; cut++) {
      const shared = readPastedShare(`Beat this ${sent.slice(0, cut)}\n${sent.slice(cut)}\nSent from my phone`);
      expect(shared?.challenge, `broken after ${sent.slice(0, cut)}`).toEqual({ ms: 225_000, hints: 13 });
    }
  });

  it('finds a good link after several cut-off ones', () => {
    const cutOff = (n) => url.slice(0, url.indexOf('board=') + 10 + n);
    const text = [cutOff(1), cutOff(2), cutOff(3), `${url.slice(0, 120)}\n${url.slice(120)}`].join('\n\n');
    expect(readPastedShare(text).puzzle).toEqual(puzzle);
  });

  it('asks for just the link when the paste is very long', () => {
    expect(readPastedShare(`${'x '.repeat(3000)} ${url}`)).toEqual({ error: 'paste-too-long' });
    expect(readPastedShare('x '.repeat(3000))).toBeNull();
  });

  it('plays the last of two good links', () => {
    const other = generate('easy', mulberry32(5)).puzzle;
    const older = buildShareUrl(BASE, { puzzle: other, difficulty: 'easy', ms: 100_000, hints: 0 });
    expect(readPastedShare(`${older}\n${url}`).puzzle).toEqual(puzzle);
  });

  it('calls a link cut off before its level damaged', () => {
    expect(readPastedShare(`${BASE}#v=1&le`)).toEqual({ error: 'board' });
    expect(readPastedShare(`${challengeText('3:45')} ${BASE}#v=1&le`)).toEqual({ error: 'board' });
    expect(readPastedShare('v=1&level=med')).toEqual({ error: 'board' });
  });

  it('skips an unrelated "#board=" link to find ours later in the text', () => {
    expect(readPastedShare(`see https://trello.com/b/x#board=abc and ${url}`).puzzle).toEqual(puzzle);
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
