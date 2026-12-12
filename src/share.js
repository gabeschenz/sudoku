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

// Text longer than this is not looked through at all (a whole copied page,
// say). A real challenge message is a few hundred characters.
const MAX_PASTE_LENGTH = 4_000;
// Checking a board means solving it, which can take seconds for a board made
// to be slow, so only one board in a paste is solved: the last one that
// passes the quick checks.
const MAX_SOLVED = 1;

/**
 * The quick checks on a whole link (see WHOLE_LINK), before the slow one of
 * solving its board.
 */
function looksRight(link) {
  const params = new URLSearchParams(link);
  const puzzle = [...params.get('board')].map(Number);
  if (puzzle.filter(Boolean).length < MIN_CLUES || findConflicts(puzzle).size) return false;
  if (!params.has('time')) return true;
  const seconds = Number(params.get('time'));
  return seconds >= 1 && seconds <= MAX_SECONDS && Number(params.get('hints')) <= MAX_HINTS;
}

/**
 * Whether a whole link found in pasted text lost or garbled its time to beat:
 * digits run on after it, a time that was cut off or changed, or our
 * challenge wording ("I finished this board in 3:45") with no time at all.
 */
function cutOrChanged(link, rest, wording) {
  if (/^[0-9]/.test(rest)) return true;
  if (link.includes('&time=')) return false;
  return rest.startsWith('&time=') || (rest !== '' && '&time='.startsWith(rest)) || Boolean(wording);
}

/**
 * Whether a whole link may have lost the end of its hint count: it is
 * followed by "…" (a message preview), or by a line that starts with a digit
 * that could be the rest of it (a mail program's line break). A count of 0 is
 * always whole, since the game never writes "05".
 */
function endCut(link, after) {
  const hints = /&hints=([0-9]+)$/.exec(link)?.[1];
  // The game always sends a time to beat, so a link without one that ends
  // in "…" was cut off before it.
  if (!hints) return /^[ \t]*(?:…|\.{2,})/.test(after);
  if (hints.length > 1 || hints === '0') return false;
  if (/^[ \t]*(?:…|\.{2,})/.test(after)) return true;
  // A line starting with a lone digit, which could be the rest of the count
  // (not a longer number, a time such as 5:42 or a date such as 5/12).
  const next = /^[ \t]*\r?\n[ \t>]*([0-9])(?![0-9]|[:/.-][0-9])/.exec(after)?.[1];
  return next !== undefined && Number(hints + next) <= MAX_HINTS;
}

/**
 * Whether the challenge wording right before a link (see wordingBefore), if
 * there is any, states the same time and hint count as the link. They are written together, so a
 * difference means the link lost or gained digits on the way.
 */
function wordingAgrees(link, wording) {
  if (!wording) return true;
  const params = new URLSearchParams(link);
  if (!params.has('time')) return false;
  const seconds = wording[1].split(':').reduce((total, part) => total * 60 + Number(part), 0);
  const hints = Number(wording[2] ?? 0);
  return Math.abs(seconds - Number(params.get('time'))) <= 1 && hints === Number(params.get('hints'));
}

/**
 * Whether a link that does not read cleanly is still one of ours: it has our
 * level or an 81-digit board, or our wording sits right before it. Other
 * sites use "board=" in their links too.
 */
function isOurs(payload, wording) {
  const level = /(?:^|&)level=([a-z]+)(?:&|$)/.exec(payload)?.[1];
  return DIFFICULTIES.includes(level) || /(?:^|&)board=[0-9]{81}(?:&|$)/.test(payload) || Boolean(wording);
}

/**
 * Whether "v=1..." with no board in it is one of our links, cut off early.
 * Before it shows a level, it counts as ours when our wording comes before
 * it, or when it got as far as "&" after a web address.
 */
function cutBeforeBoard(run, wording, address) {
  if (linkProgress(run) !== 'partial') return false;
  if (address && run.startsWith('v=1&')) return true;
  const level = /&level=([a-z]*)$/.exec(run)?.[1];
  return (
    /&level=[a-z]+&/.test(run) || (level && DIFFICULTIES.some((name) => name.startsWith(level))) || Boolean(wording)
  );
}
// Our links only use letters, digits, "=" and "&" after the "#". Matching just
// those leaves out quotes, brackets and full stops that a message app may put
// around or after the link.
const PAYLOAD = '[A-Za-z0-9=&]*';
const IN_LINK = new RegExp(`#((?:${PAYLOAD}&)?board=${PAYLOAD})`, 'g');
const BARE = new RegExp(`^(?:${PAYLOAD}&)?board=${PAYLOAD}$`);
// A link written by buildShareUrl, as far as it is whole: with or without its
// time to beat. Pasted links are read only in this form.
const WHOLE_LINK = /^v=1&level=[a-z]+&board=[0-9]{81}(?:&time=[1-9][0-9]{0,5}&hints=(?:0|[1-9][0-9]?)(?![0-9]))?/;
// The challenge wording, with the time and hint count it states.
const WORDING = /I finished this board in ([0-9]{1,2}(?::[0-9]{2}){1,2})(?: with ([0-9]{1,2}) hints?)?\. How fast can you finish it\?/;
// The wording when it ends right before a link: only spaces and the link's
// own address between them, as challengeText and the share sheet write it.
const WORDING_BEFORE_LINK = new RegExp(`${WORDING.source}\\s+\\S*$`);

/** Whether a link's version names a later version of the game than this one. */
function isNewerVersion(version) {
  return /^[0-9]{1,6}$/.test(version ?? '') && Number(version) > Number(VERSION);
}

// The parts of a link as buildShareUrl writes them, in order. The last two
// come together, with a time to beat.
const LINK_PARTS = [
  ['v', /^1$/, /^1?$/],
  ['level', /^[a-z]+$/, /^[a-z]*$/],
  ['board', /^[0-9]{81}$/, /^[0-9]{0,81}$/],
  ['time', /^[0-9]+$/, /^[0-9]*$/],
  ['hints', /^[0-9]+$/, /^[0-9]*$/],
];

/**
 * How far along a link written by buildShareUrl the text after its "#" is:
 * 'whole' (with its time to beat), 'board' (whole, with no time to beat),
 * 'partial' (cut off partway), or null when it is not one of ours.
 */
function linkProgress(text) {
  const parts = text.split('&');
  if (parts.length > LINK_PARTS.length) return null;
  for (const [i, part] of parts.entries()) {
    const [name, whole, start] = LINK_PARTS[i];
    const last = i === parts.length - 1;
    if (part.startsWith(`${name}=`)) {
      const value = part.slice(name.length + 1);
      if (whole.test(value)) continue;
      if (last && start.test(value)) return 'partial';
      return null;
    }
    // Cut off inside the name itself ("lev" of "level=").
    return last && `${name}=`.startsWith(part) ? 'partial' : null;
  }
  if (parts.length === 3) return 'board';
  return parts.length === 5 ? 'whole' : 'partial';
}

/**
 * Joins the lines of one of our links that a mail program broke across lines.
 * A line is joined only while the link before it is unfinished and the joined
 * text still reads as our link, so a line such as "Sent from my phone" or a
 * phone number after a whole link stays apart. (A break between the digits
 * of the hint count itself, at the very end, cannot be told from a line that
 * starts with a lone digit; endCut reports such a link as damaged.)
 */
function joinWrapped(text) {
  const [first, ...rest] = text.split(/\r?\n/);
  const done = [];
  let current = first;
  for (const line of rest) {
    const end = current.trimEnd();
    const next = line.replace(/^[ \t>]+/, '');
    const more = /^[A-Za-z0-9=&]{1,200}/.exec(next)?.[0] ?? '';
    const link = trailingLink(end);
    const progress = link === undefined ? null : linkProgress(link);
    // The next line carries the link on if it starts with what can come next
    // in it; whatever follows the link there (an outer link's own parts,
    // say) is left for the link reader to set aside.
    const carriesOn =
      more &&
      // A line that starts a link of its own is never the rest of another,
      // unless the line above ends in the "#" it goes with.
      (!more.startsWith('v=') || link === '') &&
      (progress === 'partial' || (progress === 'board' && more.startsWith('&t'))) &&
      linkProgress(link + more[0]) !== null;
    if (carriesOn) {
      current = end + next;
    } else {
      done.push(current);
      current = line;
    }
  }
  done.push(current);
  return done.join('\n');
}

/**
 * The link at the end of a line: what follows its "#", or the whole line when
 * only the part after "#" was pasted. Undefined when the line ends otherwise.
 */
function trailingLink(line) {
  let start = line.length;
  while (start > 0 && /[A-Za-z0-9=&]/.test(line[start - 1])) start--;
  if (line[start - 1] === '#') return line.slice(start);
  return /^[ \t>]*$/.test(line.slice(0, start)) ? line.slice(start) : undefined;
}

/**
 * The pasted text with the changes a link may have picked up on its way here
 * undone: "&amp;" for "&" (copied out of a mail's HTML), %-escapes (a link
 * re-encoded or wrapped inside another), and a long link a mail program broke
 * across lines. Our own links hold none of these, so undoing them never
 * changes one that came through whole.
 */
function reading(raw) {
  const unescaped = raw
    .replace(/&amp;/gi, '&')
    // An escape that a line break split in two ("%2" then "6board") is
    // put back together first.
    .replace(/(%[0-9A-Fa-f]?)[ \t]*\r?\n[ \t>]*(?=[0-9A-Fa-f])/g, '$1')
    // Each run of escapes on its own, so a stray "100%" elsewhere does no harm.
    .replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    });
  return joinWrapped(unescaped);
}

/**
 * Finds a shared board in pasted text: the challenge message with its link,
 * the link alone, or just the part after "#". This is how a board reaches a
 * copy installed on an iPhone home screen, which never opens links itself.
 *
 * Returns the same as readShare: null when the text holds no shared board,
 * { error } when it holds only a damaged one (or one from a newer version of
 * the game), and otherwise the board. A good copy of a link wins over one
 * that fails the quick checks, but only one board is solved: the last that
 * passes them. Of two links the last wins, since a copied conversation has
 * its newest message last; when the last cannot be read, an older copy of
 * the same board stands in for it, but never a different board.
 */
export function readPastedShare(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  if (raw.length > MAX_PASTE_LENGTH) {
    const ours = /(?:#|%23|^[ \t>]*)v(?:=|%3D)[0-9]+(?:&amp;|&|%26)(?:level|board)(?:=|%3D)/im;
    return ours.test(raw) ? { error: 'paste-too-long' } : null;
  }
  const pasted = reading(raw);
  const solved = new Set();
  let problem = null;
  // The board of the newest link of ours that could not be read, as far as
  // it goes. An older link is used in its place only if it has the same
  // board, so a damaged newest challenge never opens a different one.
  let damagedBoard = null;
  // A link only guessed to be ours (no version of ours in it) is reported
  // but does not hold back an older link.
  const failed = (payload, error, guessed = false) => {
    problem ??= { error };
    if (!guessed) damagedBoard ??= /(?:^|&)board=([0-9]*)/.exec(payload)?.[1] ?? '';
  };
  // Links in the order they appear, each with where it starts in the text:
  // in a "#..." part, or a line holding only the part after "#".
  const payloads = [];
  let lineStart = 0;
  for (const line of pasted.split('\n')) {
    const found = [];
    const add = (payload, start, cut = false) => found.push({ payload, cut, at: lineStart + start });
    for (const match of line.matchAll(IN_LINK)) add(match[1], match.index + 1);
    // One of ours cut off before its board shows only "v=1&level=...".
    for (const match of line.matchAll(/#(v=1[A-Za-z0-9=&]*)/g)) {
      if (!match[1].includes('board=')) add(match[1], match.index + 1, true);
    }
    const bare = line.replace(/^[ \t>]+/, '').trim();
    if (BARE.test(bare)) add(bare, line.indexOf(bare));
    else if (/^v=1[A-Za-z0-9=&]*$/.test(bare)) add(bare, line.indexOf(bare), true);
    payloads.push(...found.sort((a, b) => a.at - b.at));
    lineStart += line.length + 1;
  }
  for (const { payload, cut, at } of payloads.reverse()) {
    // The wording of the same message, when it sits right before the link.
    const wording = WORDING_BEFORE_LINK.exec(pasted.slice(Math.max(0, at - 200), at));
    if (cut) {
      const address = /https?:\/\/\S*#$/.test(pasted.slice(Math.max(0, at - 200), at));
      if (cutBeforeBoard(payload, wording, address)) failed(payload, 'board');
      continue;
    }
    // Other sites use "board=" too; ours always say which version they are.
    const version = /(?:^|&)v=([^&]*)/.exec(payload)?.[1];
    if (version !== VERSION) {
      // A newer version of ours may write its board another way, so its
      // time to beat also marks it as ours.
      if (isNewerVersion(version)) {
        if (isOurs(payload, wording) || /(?:^|&)(?:time|hints)=/.test(payload)) failed(payload, 'version');
      } else if (isOurs(payload, wording)) {
        failed(payload, 'board', true);
      }
      continue;
    }
    // The link as buildShareUrl wrote it. Letters run onto its end (a lost
    // line break) are left off; a link cut off partway is damaged, so a cut
    // time to beat is never read as a shorter one.
    const link = WHOLE_LINK.exec(payload)?.[0];
    const rest = payload.slice(link?.length ?? 0);
    if (
      !link ||
      cutOrChanged(link, rest, wording) ||
      // Wording that agrees already vouches for the hint count.
      (!rest && !wording && endCut(link, pasted.slice(at + payload.length, at + payload.length + 200))) ||
      !wordingAgrees(link, wording) ||
      !looksRight(link)
    ) {
      if (link || isOurs(payload, wording)) failed(payload, 'board');
      continue;
    }
    // Too little of the damaged board is left to tell it apart: stop there.
    if (damagedBoard !== null && damagedBoard.length < 9) break;
    if (damagedBoard !== null && !/board=([0-9]{81})/.exec(link)[1].startsWith(damagedBoard)) continue;
    if (solved.has(link)) continue;
    if (solved.size >= MAX_SOLVED) break;
    solved.add(link);
    const shared = readShare(link);
    if (!shared) continue;
    if (!shared.error) return shared;
    failed(link, shared.error);
  }
  return problem;
}
