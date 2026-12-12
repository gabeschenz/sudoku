// Shared boards: a link that carries one exact puzzle, plus the time (and hint
// count) of the player who sent it, so a friend can play the same board and
// try to beat that time.
//
// Puzzles are generated from Math.random and no seed is kept, so the link
// carries the 81 given clues themselves. That also keeps old links working
// even if the generator changes later.
//
// The data sits in the part of the address after "#", which browsers never
// send to the web server. Everything is checked before use, because anyone
// can edit a link by hand.

import { DIFFICULTIES, countSolutions, findConflicts, grade, solve } from './sudoku.js';

const VERSION = '1';
// Generous upper bounds: 99:59:59 and every cell hinted.
const MAX_SECONDS = 99 * 3600 + 59 * 60 + 59;
const MAX_HINTS = 81;
// Anything longer than this is not one of our links.
const MAX_HASH_LENGTH = 300;
// No sudoku with fewer than 17 clues has a single solution.
const MIN_CLUES = 17;

// Which grades fit each level (see grade() in sudoku.js).
const LEVEL_GRADES = { easy: [1], medium: [1], hard: [2], expert: [3, 4] };

/**
 * The level to show for a puzzle whose label is missing or does not fit its
 * grade. Easy and Medium need the same logic and differ only in clues (the
 * generator leaves about 40 and about 30), so split them halfway.
 */
function levelForGrade(level, clues) {
  if (level === 1) return clues >= 35 ? 'easy' : 'medium';
  return level === 2 ? 'hard' : 'expert';
}

/**
 * Builds the address to share. `base` is the page address without any "#".
 * `ms` and `hints` are the sender's result; leave `ms` out to share the
 * board with no time to beat.
 */
export function buildShareUrl(base, { puzzle, difficulty, ms, hints = 0 }) {
  const params = new URLSearchParams({ v: VERSION, level: difficulty, board: puzzle.join('') });
  if (ms !== undefined) {
    params.set('time', String(Math.min(MAX_SECONDS, Math.max(1, Math.floor(ms / 1000)))));
    params.set('hints', String(Math.min(MAX_HINTS, Math.max(0, Math.floor(hints) || 0))));
  }
  return `${base.split('#')[0]}#${params}`;
}

/** The message that goes with the link. */
export function challengeText(timeText, hints = 0) {
  const help = hints ? ` with ${hints} ${hints === 1 ? 'hint' : 'hints'}` : '';
  return `I finished this board in ${timeText}${help}. How fast can you finish it?`;
}

const wholeNumber = (text, max) => {
  if (!/^\d{1,6}$/.test(text ?? '')) return null;
  const n = Number(text);
  return n <= max ? n : null;
};

/**
 * Reads a shared board from the "#..." part of an address.
 *
 * Returns null when the address holds no shared board at all, { error } when
 * it holds one that is damaged or not a valid puzzle, and otherwise
 * { puzzle, solution, difficulty, challenge }, where challenge is
 * { ms, hints } or null when no time came with the board.
 */
export function readShare(hash) {
  const text = String(hash ?? '').replace(/^#/, '');
  if (!text) return null;
  if (text.length > MAX_HASH_LENGTH) return { error: 'too-long' };
  let params;
  try {
    params = new URLSearchParams(text);
  } catch {
    return { error: 'unreadable' };
  }
  if (!params.has('board')) return null;
  if (params.get('v') !== VERSION) return { error: isNewerVersion(params.get('v')) ? 'version' : 'unreadable' };

  const board = params.get('board');
  if (!/^[0-9]{81}$/.test(board)) return { error: 'board' };
  const puzzle = [...board].map(Number);
  const clues = puzzle.filter(Boolean).length;
  if (clues < MIN_CLUES || findConflicts(puzzle).size) return { error: 'board' };
  if (countSolutions(puzzle, 2) !== 1) return { error: 'board' };
  const solution = solve(puzzle);

  // The level is only a label, so trust it only when it fits the puzzle.
  const label = params.get('level');
  const level = grade(puzzle);
  const difficulty =
    DIFFICULTIES.includes(label) && LEVEL_GRADES[label].includes(level) ? label : levelForGrade(level, clues);

  let challenge = null;
  if (params.has('time')) {
    const seconds = wholeNumber(params.get('time'), MAX_SECONDS);
    if (!seconds) return { error: 'time' };
    const hints = params.has('hints') ? wholeNumber(params.get('hints'), MAX_HINTS) : 0;
    if (hints === null) return { error: 'time' };
    challenge = { ms: seconds * 1000, hints };
  }
  return { puzzle, solution, difficulty, challenge };
}

/** True when a saved challenge looks like one readShare would produce. */
export function isChallenge(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    Number.isInteger(value.ms) &&
    value.ms >= 1000 &&
    value.ms <= MAX_SECONDS * 1000 &&
    Number.isInteger(value.hints) &&
    value.hints >= 0 &&
    value.hints <= MAX_HINTS
  );
}

/**
 * Compares the player's time with the one they were challenged with, to the
 * second (the same precision the clock shows). Returns the gap in ms and who
 * was faster: 'you', 'them', or 'tie'.
 */
export function compareTimes(yourMs, theirMs) {
  const yours = Math.floor(yourMs / 1000);
  const theirs = Math.floor(theirMs / 1000);
  const gap = Math.abs(yours - theirs) * 1000;
  if (yours === theirs) return { winner: 'tie', gap: 0 };
  return { winner: yours < theirs ? 'you' : 'them', gap };
}

// Text longer than this holding one of our links gets a request to copy just
// the link (a whole copied page, say). A real challenge message is a few
// hundred characters.
const MAX_PASTE_LENGTH = 4_000;

// A link in pasted text: "v=" and what follows it, after a "#" or at the
// start of a line (when only the part after "#" was pasted). Our links only
// use letters, digits, "=" and "&" there, which leaves out quotes, brackets
// and full stops that a message app may put around or after the link.
const PASTED_LINK = /(?:#|^[ \t>]*)(v=[A-Za-z0-9=&]*)/gm;
// A challenge link as buildShareUrl writes it, with its time to beat.
const WHOLE_LINK = /^v=1&level=[a-z]+&board=[0-9]{81}&time=[1-9][0-9]{0,5}&hints=(?:0|[1-9][0-9]?)/;
// The challenge wording when it ends right before a link, with the time and
// hint count it states.
const WORDING_BEFORE_LINK =
  /I finished this board in ([0-9]{1,2}(?::[0-9]{2}){1,2})(?: with ([0-9]{1,2}) hints?)?\. How fast can you finish it\?\s+\S*$/;

/**
 * Whether a link found in pasted text is ours: other sites use "#v=" too.
 * Ours go on with "&level=" and one of our level names, or are cut off
 * partway through those. (One cut off before its "&" cannot be told apart
 * from another site's, so it is not counted.)
 */
function isOurs(payload) {
  const rest = payload.replace(/^v=[0-9]+/, '');
  if (rest !== '' && '&level='.startsWith(rest)) return true;
  const level = /^&level=([a-z]+)(&|$)/.exec(rest);
  return Boolean(level) && DIFFICULTIES.some((name) => (level[2] ? name === level[1] : name.startsWith(level[1])));
}

/** Whether a link's version names a later version of the game than this one. */
function isNewerVersion(version) {
  return /^[0-9]{1,6}$/.test(version ?? '') && Number(version) > Number(VERSION);
}

/**
 * Whether the challenge wording right before a link, if there is any, states
 * the same time and hint count as the link. They are written together, so a
 * difference means the link lost digits on the way (a cut-off hint count,
 * say, which the link alone cannot show).
 */
function wordingAgrees(link, wording) {
  if (!wording) return true;
  const params = new URLSearchParams(link);
  const seconds = wording[1].split(':').reduce((total, part) => total * 60 + Number(part), 0);
  // The link caps the hint count at MAX_HINTS; the wording does not.
  const hints = Math.min(Number(wording[2] ?? 0), MAX_HINTS);
  return Math.abs(seconds - Number(params.get('time'))) <= 1 && hints === Number(params.get('hints'));
}

/**
 * Finds a shared board in pasted text: the challenge message with its link,
 * the link alone, or just the part after "#". This is how a board reaches a
 * copy installed on an iPhone home screen, which never opens links itself.
 *
 * Only the last link of ours in the text is read, since a copied
 * conversation has its newest message last. It has to be a whole challenge
 * link as the game sends it: one cut off, broken across lines or otherwise
 * changed is reported as damaged rather than guessed at. The one cut that
 * cannot always be seen is a two-digit hint count cut to one digit with no
 * "…" after it and no challenge wording before it to check against. Two changes are undone first, since they
 * never alter a whole link: "&amp;" for "&" (copied out of a mail's HTML)
 * and %-escapes (a link re-encoded, or wrapped inside a mail scanner's link).
 *
 * Returns the same as readShare: null when the text holds no shared board,
 * { error } when the link is damaged or from a newer version of the game,
 * and otherwise the board.
 */
export function readPastedShare(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const pasted = raw
    .replace(/&amp;/gi, '&')
    // Each run of escapes on its own, so a stray "100%" elsewhere does no harm.
    .replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    });

  const found = [...pasted.matchAll(PASTED_LINK)].filter((match) => isOurs(match[1])).at(-1);
  if (!found) return null;
  if (raw.length > MAX_PASTE_LENGTH) return { error: 'paste-too-long' };
  const payload = found[1];
  const start = found.index + found[0].length - payload.length;

  const version = /^v=([^&]*)/.exec(payload)[1];
  if (version !== VERSION) return { error: isNewerVersion(version) ? 'version' : 'board' };

  const link = WHOLE_LINK.exec(payload)?.[0];
  // What follows the link: only another link's own parts may run on from it
  // (a mail scanner's "&data=..."), not digits or letters it lost a break to.
  const rest = payload.slice(link?.length ?? 0);
  const wording = WORDING_BEFORE_LINK.exec(pasted.slice(Math.max(0, start - 200), start));
  // A message preview ends a cut-off link with "…". The link alone shows
  // such a cut everywhere but in a one-digit hint count, which could be the
  // start of a two-digit one (the game never writes "05"); wording before
  // the link, when there is some, settles that instead.
  const mayBeCut =
    !wording && /&hints=[1-9]$/.test(payload) && /^[ \t]*(?:…|\.{2})/.test(pasted.slice(start + payload.length));
  if (
    !link ||
    (rest && !rest.startsWith('&')) ||
    mayBeCut ||
    !wordingAgrees(link, wording)
  ) {
    return { error: 'board' };
  }
  return readShare(link);
}
