// Wires the page together: input handling, the timer, dialogs, themes, and
// keeping the three.js board in step with the game state.

import {
  COLOR_FIELDS,
  FONTS,
  SCHEMES,
  SCHEME_ORDER,
  baseColors,
  loadAppearance,
  resolveAppearance,
  saveAppearance,
} from './appearance.js';
import { ASSISTS, loadAssists, saveAssists } from './assists.js';
import { Board3D } from './board3d.js';
import { Game, loadGame, saveGame } from './game.js';
import { clearHistory, loadHistory, recordWin, summarize } from './history.js';
import { buildShareUrl, challengeText, compareTimes, readPastedShare, readShare } from './share.js';
import { DIFFICULTIES, unitCells } from './sudoku.js';
import { LESSONS } from './tutorial.js';

const $ = (id) => document.getElementById(id);

const LEVEL_INFO = {
  easy: { label: 'Easy', blurb: 'Plenty of clues' },
  medium: { label: 'Medium', blurb: 'Fewer clues, same basic logic' },
  hard: { label: 'Hard', blurb: 'Needs pairs and candidate elimination' },
  expert: { label: 'Expert', blurb: 'Needs advanced techniques' },
};

const game = new Game();
// Helpers the player can switch off in Menu > Helpers; all on by default.
const assists = loadAssists();
game.tidyNotes = assists.tidyNotes;
const board = new Board3D($('board'), { onSelect: selectCell });

const ui = {
  selected: -1,
  notesMode: false,
  hint: null, // hint currently being shown
  hintStage: '', // 'nudge' (area only) or 'explain' (exact cell and reason)
  hintArea: null, // cells highlighted by a nudge
  paused: false,
  message: '',
  shareNote: null, // { build, text }: the shared-board message, rebuilt when the timer is switched
};

// --- appearance --------------------------------------------------------------

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const appearance = loadAppearance();
let look = resolveAppearance(appearance, systemDark.matches);
let lessonBoard = null; // created the first time the tutorial opens

function applyAppearance() {
  look = resolveAppearance(appearance, systemDark.matches);
  const root = document.documentElement;
  root.dataset.theme = look.page.dark ? 'dark' : 'light';
  root.style.setProperty('--page', look.page.background);
  root.style.setProperty('--accent', look.page.accent);
  root.style.setProperty('--accent-text', look.page.accentText);
  root.style.setProperty('--font', look.font);
  document.querySelector('meta[name="theme-color"]').content = look.page.background;
  board.setTheme(look.palette, look.font);
  lessonBoard?.setTheme(look.palette, look.font);
}

systemDark.addEventListener('change', applyAppearance);

// --- rendering ---------------------------------------------------------------

const padButtons = [];
for (let d = 1; d <= 9; d++) {
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = `${d}<small></small>`;
  button.addEventListener('click', () => enterDigit(d));
  $('pad').append(button);
  padButtons[d] = button;
}

function formatTime(ms) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function refresh() {
  board.update({
    values: game.values,
    notes: game.notes,
    given: game.puzzle.map(Boolean),
    selected: ui.selected,
    // With Broken rules off the board shows no sign of clashes at all, so the
    // shading also treats every placed digit as placed, as the player sees it.
    conflicts: assists.mistakes ? game.conflicts() : new Set(),
    hintCell: ui.hint && ui.hintStage === 'explain' ? ui.hint.cell : -1,
    hidden: ui.paused,
    tints: ui.hintArea ? new Map(ui.hintArea.map((cell) => [cell, 'line'])) : undefined,
    assists,
  });

  const left = game.remainingCounts();
  for (let d = 1; d <= 9; d++) {
    if (!assists.counts) {
      padButtons[d].classList.remove('done');
      padButtons[d].lastElementChild.textContent = '';
      padButtons[d].setAttribute('aria-label', String(d));
      continue;
    }
    padButtons[d].classList.toggle('done', left[d] <= 0);
    padButtons[d].lastElementChild.textContent = left[d] > 0 ? `${left[d]} left` : 'done';
    padButtons[d].setAttribute('aria-label', `${d}, ${Math.max(left[d], 0)} left`);
  }
  $('pad').classList.toggle('notes', ui.notesMode);

  const locked = !game.loaded || game.completed || ui.paused;
  $('undo').disabled = locked || !game.canUndo;
  $('redo').disabled = locked || !game.canRedo;
  $('erase').disabled = locked;
  $('hint').disabled = locked;
  $('notes').disabled = locked;
  $('notes').setAttribute('aria-pressed', String(ui.notesMode));

  $('difficulty').textContent = game.loaded ? LEVEL_INFO[game.difficulty].label : '';
  const target = game.loaded ? game.challenge : null;
  // The time to beat goes with the on-screen timer.
  $('target').hidden = !target || !assists.timer;
  $('target-time').textContent = target ? formatTime(target.ms) : '';
  $('target').setAttribute('aria-label', target ? `Time to beat: ${formatTime(target.ms)}` : '');
  $('timer').textContent = formatTime(game.elapsedMs);
  // A hidden clock keeps running, for play history and shared boards.
  $('timer').hidden = !assists.timer;
  $('paused').hidden = !ui.paused;
  $('pause').setAttribute('aria-label', ui.paused ? 'Resume game' : 'Pause game');
  $('pause-icon').setAttribute('d', ui.paused ? 'M8 5v14l11-7z' : 'M7 5h3v14H7zM14 5h3v14h-3z');
  $('message').textContent = ui.message;
}

// --- player actions ----------------------------------------------------------

// The settings drawers (Helpers, Appearance) are not modal: the board stays in
// play and the clock keeps running while one is open, so a drawer is never a
// pause that still shows the board. That keeps shared-board times fair.
const drawerOpen = () => Boolean(document.querySelector('dialog.drawer[open]'));
function closeDrawers() {
  for (const drawer of document.querySelectorAll('dialog.drawer[open]')) drawer.close();
}
const canPlay = () => game.loaded && !game.completed && !ui.paused;

function clearHint() {
  ui.hint = null;
  ui.hintStage = '';
  ui.hintArea = null;
  ui.message = '';
}

function selectCell(cell) {
  if (!game.loaded || ui.paused) return;
  clearHint();
  ui.selected = cell;
  refresh();
}

function enterDigit(d) {
  if (!canPlay() || ui.selected < 0) return;
  clearHint();
  const cell = ui.selected;
  if (game.isGiven(cell)) {
    ui.message = 'That cell is part of the puzzle and cannot be changed.';
    refresh();
  } else if (ui.notesMode && !game.values[cell]) {
    game.toggleNote(cell, d);
  } else {
    game.setValue(cell, d);
  }
}

function erase() {
  if (!canPlay() || ui.selected < 0) return;
  clearHint();
  if (!game.erase(ui.selected)) refresh();
}

function toggleNotes() {
  if (!canPlay()) return;
  ui.notesMode = !ui.notesMode;
  refresh();
}

function describeHint(hint) {
  const again = 'Press Hint again to fill it in.';
  switch (hint.type) {
    case 'mistake':
      return 'This cell has the wrong digit. Erase it or undo, then try again.';
    case 'hidden-single':
      return `In this ${hint.unit.kind}, ${hint.value} can only go in this cell. ${again}`;
    case 'naked-single':
      return `Its row, column, and box already hold every other digit, so this cell must be ${hint.value}. ${again}`;
    case 'elimination':
      return `After ruling out candidates with ${hint.techniques.join(' and ')}, this cell can only be ${hint.value}. ${again}`;
    default:
      return `This step needs an advanced technique. This cell is ${hint.value}. ${again}`;
  }
}

// On the harder levels the first press only says what to look for and where.
function describeNudge(hint) {
  const more = 'Press Hint again for the exact cell.';
  switch (hint.type) {
    case 'hidden-single':
      return {
        area: unitCells(hint.unit),
        text: `One digit has only one possible cell in the highlighted ${hint.unit.kind}. ${more}`,
      };
    case 'naked-single':
      return {
        area: unitCells({ kind: 'row', index: Math.floor(hint.cell / 9) }),
        text: `One cell in the highlighted row has only one possible digit. ${more}`,
      };
    case 'elimination': {
      const unit = hint.first.units[0];
      return {
        area: unitCells(unit),
        text: `Pencil in notes, then look for ${hint.techniques[0]} in the highlighted ${unit.kind}. ${more}`,
      };
    }
    default:
      return {
        area: null,
        text: 'No standard technique gets further from here. Press Hint again to reveal a cell.',
      };
  }
}

function explainHint(hint) {
  ui.hintStage = 'explain';
  ui.hintArea = null;
  ui.selected = hint.cell;
  ui.message = describeHint(hint);
}

function showHint() {
  if (!canPlay()) return;
  if (ui.hint && ui.hintStage === 'nudge') {
    explainHint(ui.hint);
    refresh();
    return;
  }
  if (ui.hint && ui.hint.value) {
    const hint = ui.hint;
    clearHint();
    game.applyHint(hint);
    return;
  }
  const hint = game.useHint();
  if (!hint) return;
  ui.hint = hint;
  const gentle = (game.difficulty === 'hard' || game.difficulty === 'expert') && hint.type !== 'mistake';
  if (gentle) {
    const { area, text } = describeNudge(hint);
    ui.hintStage = 'nudge';
    ui.hintArea = area;
    ui.selected = -1;
    ui.message = text;
  } else {
    explainHint(hint);
  }
  refresh();
  saveGame(game);
}

function undo() {
  if (!canPlay()) return;
  clearHint();
  if (!game.undo()) refresh();
}

function redo() {
  if (!canPlay()) return;
  clearHint();
  if (!game.redo()) refresh();
}

function setPaused(paused) {
  if (!game.loaded || game.completed) return;
  ui.paused = paused;
  clearHint();
  refresh();
  saveGame(game);
}

$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('erase').addEventListener('click', erase);
$('notes').addEventListener('click', toggleNotes);
$('hint').addEventListener('click', showHint);
$('pause').addEventListener('click', () => setPaused(!ui.paused));
$('resume').addEventListener('click', () => setPaused(false));

// --- game events -------------------------------------------------------------

game.onChange((event) => {
  if (event.type === 'new' || event.type === 'restore') {
    ui.selected = -1;
    ui.notesMode = false;
    ui.paused = false;
    clearHint();
    if (event.type === 'new') board.dealIn();
  }
  if (event.placed !== undefined) board.pop(event.placed);
  // After undo or redo, move the selection to where the change happened.
  if ((event.type === 'undo' || event.type === 'redo') && event.cells.length) {
    ui.selected = event.cells[0];
  }
  refresh();
  saveGame(game);
  if (event.type === 'move' && game.completed) onSolved();
});

// --- dialogs -----------------------------------------------------------------

const newDialog = $('new-dialog');
const winDialog = $('win-dialog');

for (const difficulty of DIFFICULTIES) {
  const { label, blurb } = LEVEL_INFO[difficulty];
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = `${label}<small>${blurb}</small>`;
  button.addEventListener('click', () => {
    newDialog.close();
    game.newGame(difficulty);
  });
  $('levels').append(button);
}

// The last reason given for opening the New game dialog, so it can be shown
// again when the dialog comes back after the paste box is cancelled.
let newDialogNote = '';
function openNewDialog(note = '') {
  newDialogNote = note;
  $('new-intro').textContent = note ? `${note} Choose a difficulty.` : 'Choose a difficulty.';
  const inProgress = game.loaded && !game.completed;
  $('restart').hidden = !inProgress || !game.canUndo;
  // With no puzzle to return to, the player has to pick a level.
  $('new-cancel').hidden = !game.loaded;
  if (winDialog.open) winDialog.close();
  closeDrawers();
  if (!newDialog.open) newDialog.showModal();
}

newDialog.addEventListener('cancel', (event) => {
  if (!game.loaded) event.preventDefault();
});
$('new').addEventListener('click', () => openNewDialog());
$('new-cancel').addEventListener('click', () => newDialog.close());
$('restart').addEventListener('click', () => {
  newDialog.close();
  clearHint();
  game.restart();
  ui.message = 'Puzzle cleared. Undo brings your entries back.';
  refresh();
});

function onSolved() {
  ui.selected = -1;
  refresh();
  board.celebrate();
  const previous = summarize(loadHistory())[game.difficulty].best;
  recordWin({ difficulty: game.difficulty, ms: game.elapsedMs, hints: game.hintsUsed });
  const isRecord = previous !== null && game.elapsedMs < previous;
  const best = previous === null ? game.elapsedMs : Math.min(previous, game.elapsedMs);
  $('win-difficulty').textContent = LEVEL_INFO[game.difficulty].label;
  $('win-time').textContent = formatTime(game.elapsedMs);
  $('win-best').textContent = isRecord ? `${formatTime(best)} (new best)` : formatTime(best);
  $('win-hints').textContent = String(game.hintsUsed);
  showChallengeResult();
  $('win-share-status').hidden = true;
  setTimeout(() => winDialog.showModal(), board.reducedMotion ? 0 : 1500);
}

const hintsText = (n) => `${n} ${n === 1 ? 'hint' : 'hints'}`;

// On a board a friend shared, compare the finish with their time.
// Shown whatever the Timer helper says: once the board is solved there is no
// time pressure left, and comparing times is the point of a challenge.
function showChallengeResult() {
  const challenge = game.challenge;
  $('win-their-row').hidden = !challenge;
  $('win-verdict').hidden = !challenge;
  if (!challenge) return;
  const theirs = formatTime(challenge.ms);
  $('win-their-time').textContent = challenge.hints ? `${theirs} (${hintsText(challenge.hints)})` : theirs;
  const { winner, gap } = compareTimes(game.elapsedMs, challenge.ms);
  $('win-verdict').textContent =
    winner === 'you'
      ? `You beat their time by ${formatTime(gap)}.`
      : winner === 'them'
        ? `They were faster, by ${formatTime(gap)}.`
        : 'A tie, to the second.';
}

$('win-close').addEventListener('click', () => winDialog.close());
$('win-new').addEventListener('click', () => openNewDialog());

// --- sharing a board ---------------------------------------------------------

// A link to a page opened straight from disk would not work for anyone else.
const canShareLinks = location.protocol === 'https:' || location.protocol === 'http:';
const sharedDialog = $('shared-dialog');
let pendingShare = null; // a shared board waiting for the player to accept it

function showShareStatus(element, text, link) {
  element.replaceChildren(text);
  if (link) {
    const code = document.createElement('code');
    code.textContent = link;
    element.append(code);
  }
  element.hidden = false;
}

/**
 * Sends the finished board and the player's time. The device's own share
 * sheet is used where there is one, so the player picks who gets it; the
 * game never sends anything itself. Elsewhere the message is copied.
 */
async function shareChallenge(status) {
  if (!game.completed || !canShareLinks) return;
  const url = buildShareUrl(location.href, {
    puzzle: game.puzzle,
    difficulty: game.difficulty,
    ms: game.elapsedMs,
    hints: game.hintsUsed,
  });
  const text = challengeText(formatTime(game.elapsedMs), game.hintsUsed);
  status.hidden = true;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Sudoku challenge', text, url });
      return;
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (error?.name === 'AbortError') return;
    }
  }
  const message = `${text} ${url}`;
  try {
    await navigator.clipboard.writeText(message);
    showShareStatus(status, 'Copied. Paste it into a message to send it.');
  } catch {
    showShareStatus(status, 'Copy this and send it:', message);
  }
}

$('win-share').addEventListener('click', () => shareChallenge($('win-share-status')));
$('menu-share').addEventListener('click', () => shareChallenge($('menu-share-status')));
$('win-share').parentElement.hidden = !canShareLinks;

function describeShare({ difficulty, challenge }) {
  const level = LEVEL_INFO[difficulty].label;
  if (!challenge) return `Someone sent you this ${level} board.`;
  const help = challenge.hints ? ` with ${hintsText(challenge.hints)}` : '';
  // With the Timer helper off, the friend's time stays out of view, like the clock.
  if (!assists.timer) return `A friend finished this ${level} board${help}. Can you beat their time?`;
  return `A friend finished this ${level} board in ${formatTime(challenge.ms)}${help}. Can you beat it?`;
}

// What to say once a shared board is in play. With the Timer helper off, the
// friend's time stays out of view, like the clock.
function sharedMessage(shared) {
  if (!shared.challenge) return 'Here is the board you were sent.';
  if (!assists.timer) return 'A friend sent you this board. Can you beat their time?';
  return `Time to beat: ${formatTime(shared.challenge.ms)}. The clock is running.`;
}

/** Shows a shared-board message that is rebuilt if the Timer helper changes. */
function setShareMessage(build) {
  ui.shareNote = { build, text: build() };
  ui.message = ui.shareNote.text;
}

function playShared(shared) {
  // A settings drawer would cover the pad while the new board's clock runs.
  closeDrawers();
  game.startShared(shared);
  setShareMessage(() => sharedMessage(shared));
  refresh();
}

const DAMAGED_LINK = 'That shared board link is damaged or incomplete, so it could not be opened.';
const NEWER_LINK =
  'That board was shared from a newer version of the game. Close and reopen the game to update it, then try again.';
const TOO_LONG = 'That is a lot of text. Copy just the link your friend sent, then paste it again.';
/** What to tell the player about a shared board that could not be opened. */
function shareProblem(shared) {
  if (shared.error === 'version') return NEWER_LINK;
  if (shared.error === 'paste-too-long') return TOO_LONG;
  return DAMAGED_LINK;
}

/**
 * Plays a checked shared board, whether it came from a link or was pasted.
 * A different puzzle already under way is only replaced if the player agrees.
 */
function offerSharedBoard(shared) {
  // The same board, already under way: keep the progress, add the time to beat.
  if (game.isPuzzle(shared.puzzle) && !game.completed) {
    if (shared.challenge) game.challenge = shared.challenge;
    setShareMessage(() => describeShare(shared));
    refresh();
    saveGame(game);
    return;
  }

  const busy = game.loaded && !game.completed && (game.canUndo || game.elapsedMs >= 1000);
  if (!busy) {
    for (const dialog of [newDialog, winDialog]) if (dialog.open) dialog.close();
    playShared(shared);
    return;
  }
  pendingShare = shared;
  $('shared-text').textContent = `${describeShare(shared)} Playing it replaces the puzzle you have going.`;
  if (!sharedDialog.open) sharedDialog.showModal();
}

/**
 * Opens a board from a shared link ("#v=1&level=...&board=...&time=...").
 * Returns true when it took over the screen (started the board or asked
 * first), so the start-up code knows not to open the New game dialog.
 */
function openSharedLink() {
  const shared = readShare(location.hash);
  if (!shared) return false;
  // A link tapped while the paste box is open replaces what was pasted.
  if (pasteDialog.open) pasteDialog.close();
  // Take the board out of the address so a reload does not open it again.
  history.replaceState(null, '', location.pathname + location.search);

  if (shared.error) {
    if (game.loaded && !game.completed) {
      ui.message = shareProblem(shared);
      refresh();
      return false;
    }
    openNewDialog(shareProblem(shared));
    return true;
  }
  offerSharedBoard(shared);
  return true;
}

$('shared-play').addEventListener('click', () => {
  sharedDialog.close();
  if (pendingShare) playShared(pendingShare);
  pendingShare = null;
});
$('shared-keep').addEventListener('click', () => sharedDialog.close());
sharedDialog.addEventListener('close', () => {
  pendingShare = null;
});
// A link opened while the game is already showing in this tab.
window.addEventListener('hashchange', openSharedLink);

// Pasting a challenge. A copy installed on an iPhone home screen never opens
// links (they go to Safari, which keeps separate saved games), so the friend
// copies the message and pastes it here instead.
const pasteDialog = $('paste-dialog');

function showPasteError(text) {
  $('paste-error').textContent = text;
  $('paste-error').hidden = !text;
}

const NO_LINK = 'There is no challenge link in that text. Copy the whole message or link your friend sent, then paste it again.';

// Checking a board means solving it, so the last answer is kept for the
// next keystroke or press of Play.
let lastPaste = { text: null, shared: null };
function readPasteBox() {
  const text = $('paste-text').value;
  if (text !== lastPaste.text) lastPaste = { text, shared: readPastedShare(text) };
  return lastPaste.shared;
}

/** Under the box, says which board the pasted text holds, before it is played. */
function showPasteFound() {
  const shared = readPasteBox();
  const found = shared && !shared.error ? describeShare(shared) : '';
  $('paste-found').textContent = found;
  $('paste-found').hidden = !found;
  if (found) showPasteError('');
  return shared;
}

/** Plays the board in the box if there is one; otherwise says what is wrong. */
function playPasted() {
  clearTimeout(pasteTyping);
  const shared = showPasteFound();
  if (shared && !shared.error) {
    pasteDialog.close();
    offerSharedBoard(shared);
    return;
  }
  if (!$('paste-text').value.trim()) {
    // Keep the advice about a clipboard too long to read.
    if ($('paste-error').textContent !== TOO_LONG) {
      showPasteError('Paste the message or link your friend sent into the box first.');
    }
  }
  else showPasteError(shared ? shareProblem(shared) : NO_LINK);
}

// Each opening of the box gets a number, so a clipboard answer that arrives
// after the box was closed or reopened is ignored.
let pasteRequest = 0;

function openPaste() {
  for (const dialog of [menuDialog, newDialog]) if (dialog.open) dialog.close();
  $('paste-text').value = '';
  showPasteError('');
  showPasteFound();
  // Open the box first: it stops the clock while the phone asks about the
  // clipboard, and it is where the player pastes if that is refused.
  pasteDialog.showModal();
  const request = ++pasteRequest;
  // Reading the clipboard needs the player's say-so: iPhone shows a small
  // Paste button first. A board found there is put in the box and described,
  // and the player starts it with "Play this board", so an old link left on
  // the clipboard never replaces anything by surprise.
  navigator.clipboard?.readText?.().then(
    (text) => {
      if (request !== pasteRequest || !pasteDialog.open || $('paste-text').value) return;
      const shared = readPastedShare(text);
      if (!shared) return;
      if (shared.error === 'paste-too-long') {
        showPasteError(shareProblem(shared));
        return;
      }
      // With the Timer helper off, the box gets just the link, so the friend's
      // time in their message stays out of view.
      const { puzzle, difficulty, challenge } = shared;
      $('paste-text').value =
        assists.timer || shared.error || !challenge
          ? text.trim()
          : buildShareUrl(location.href, { puzzle, difficulty, ms: challenge.ms, hints: challenge.hints });
      lastPaste = { text: $('paste-text').value, shared };
      if (shared.error) showPasteError(shareProblem(shared));
      else showPasteFound();
    },
    () => {},
  );
}

// Checking can take a moment, so typing waits for a pause before it runs.
let pasteTyping = null;
$('paste-text').addEventListener('input', () => {
  showPasteError('');
  $('paste-found').hidden = true;
  clearTimeout(pasteTyping);
  pasteTyping = setTimeout(showPasteFound, 300);
});
$('menu-paste').addEventListener('click', openPaste);
$('new-paste').addEventListener('click', openPaste);
$('paste-open').addEventListener('click', playPasted);
$('paste-cancel').addEventListener('click', () => pasteDialog.close());
// With no puzzle to go back to, the player still has to pick one.
pasteDialog.addEventListener('close', () => {
  pasteRequest++;
  clearTimeout(pasteTyping);
  if (!game.loaded && !sharedDialog.open && !newDialog.open) openNewDialog(newDialogNote);
});

// --- menu, install, play history ----------------------------------------------

const menuDialog = $('menu-dialog');
const statsDialog = $('stats-dialog');
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// Chrome, Edge, and Android offer an install prompt we can trigger ourselves.
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
});

// Auto-notes: a preference that outlives individual games.
const AUTO_NOTES_KEY = 'sudoku.autoNotes';
try {
  game.autoNotes = localStorage.getItem(AUTO_NOTES_KEY) === '1';
} catch {
  // Preference storage is unavailable; the option still works for this visit.
}

function renderAutoNotes() {
  $('menu-autonotes').setAttribute('aria-pressed', String(game.autoNotes));
  $('autonotes-state').textContent = game.autoNotes ? 'On: every possible digit is penciled in' : 'Off';
}

$('menu-autonotes').addEventListener('click', () => {
  const on = !game.autoNotes;
  try {
    localStorage.setItem(AUTO_NOTES_KEY, on ? '1' : '0');
  } catch {
    // Not remembered next time.
  }
  clearHint();
  const filled = game.setAutoNotes(on);
  ui.message = filled ? 'Notes filled in for every empty cell. Undo takes them back out.' : '';
  renderAutoNotes();
  // Auto-notes decides whether Tidy notes is forced on.
  renderHelpers();
  refresh();
  if (filled) menuDialog.close();
});

$('menu').addEventListener('click', () => {
  renderAutoNotes();
  $('menu-install').hidden = isStandalone();
  $('menu-share').hidden = !(game.completed && canShareLinks);
  $('menu-share-status').hidden = true;
  $('install-help').hidden = true;
  menuDialog.showModal();
});
$('menu-close').addEventListener('click', () => menuDialog.close());

// --- helpers -----------------------------------------------------------------

const helpersDialog = $('helpers-dialog');

for (const [id, label, about] of ASSISTS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.assist = id;
  const text = document.createElement('span');
  const name = document.createElement('b');
  name.textContent = label;
  const detail = document.createElement('small');
  detail.textContent = about;
  text.append(name, detail);
  const state = document.createElement('small');
  state.className = 'state';
  // aria-pressed already tells screen readers the state.
  state.setAttribute('aria-hidden', 'true');
  button.append(text, state);
  button.addEventListener('click', () => {
    assists[id] = !assists[id];
    saveAssists(assists);
    // A shared-board message still showing follows the clock: with the
    // timer off it leaves out the friend's time, and with it on it gives it.
    if (id === 'timer' && ui.shareNote && ui.message === ui.shareNote.text) setShareMessage(ui.shareNote.build);
    game.tidyNotes = assists.tidyNotes;
    renderHelpers();
    refresh();
  });
  $('helpers').append(button);
}

function renderHelpers() {
  for (const button of $('helpers').children) {
    const on = assists[button.dataset.assist];
    // Auto-notes keeps notes current, which includes tidying them, so the
    // button is locked on until auto-notes is turned off.
    const forced = button.dataset.assist === 'tidyNotes' && game.autoNotes;
    button.disabled = forced;
    button.setAttribute('aria-pressed', String(on || forced));
    button.lastElementChild.textContent = forced ? 'On with auto-notes' : on ? 'On' : 'Off';
  }
}

$('menu-helpers').addEventListener('click', () => {
  menuDialog.close();
  appearanceDialog.close();
  renderHelpers();
  // Not modal: the board stays visible, so each change shows straight away.
  helpersDialog.show();
});
$('helpers-close').addEventListener('click', () => helpersDialog.close());

$('menu-install').addEventListener('click', async () => {
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    menuDialog.close();
    return;
  }
  // Other browsers do not let a page start the install, so explain the steps.
  const agent = navigator.userAgent;
  const isApple = /iPhone|iPad|iPod/.test(agent) || (navigator.maxTouchPoints > 1 && /Mac/.test(agent));
  let steps = 'Open your browser menu and choose "Install app" or "Add to Home screen".';
  if (isApple) steps = 'Tap the Share button in Safari, then choose "Add to Home Screen".';
  else if (/Firefox/.test(agent) && /Android/.test(agent)) {
    steps = 'Tap the three-dot menu in Firefox, then choose "Add app to Home screen" (or "Install").';
  } else if (/Firefox/.test(agent)) {
    steps = 'Firefox on computers cannot install web apps. Open this page in Chrome or Edge and use Install there.';
  }
  $('install-help').textContent = steps;
  $('install-help').hidden = false;
  $('install-help').scrollIntoView({ block: 'nearest' });
});

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderStats() {
  const history = loadHistory();
  const summary = summarize(history);
  const time = (ms) => (ms === null ? '-' : formatTime(ms));
  $('stats-body').replaceChildren(
    ...DIFFICULTIES.map((difficulty) => {
      const { won, noHints, best, average } = summary[difficulty];
      const row = document.createElement('tr');
      const cells = [LEVEL_INFO[difficulty].label, won, noHints, time(best), time(average)];
      cells.forEach((text, i) => {
        const cell = document.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) cell.scope = 'row';
        cell.textContent = String(text);
        row.append(cell);
      });
      return row;
    }),
  );
  const recent = history.slice(-20).reverse();
  $('stats-recent').replaceChildren(
    ...recent.map((entry) => {
      const item = document.createElement('li');
      const hints = entry.hints ? `, ${entry.hints} ${entry.hints === 1 ? 'hint' : 'hints'}` : '';
      const left = document.createElement('span');
      left.textContent = `${formatDate(entry.at)} - ${LEVEL_INFO[entry.difficulty].label}${hints}`;
      const right = document.createElement('span');
      right.textContent = formatTime(entry.ms);
      item.append(left, right);
      return item;
    }),
  );
  if (!recent.length) {
    const item = document.createElement('li');
    item.textContent = 'No solved puzzles yet.';
    $('stats-recent').append(item);
  }
  $('stats-clear').disabled = !history.length;
}

$('menu-stats').addEventListener('click', () => {
  menuDialog.close();
  renderStats();
  statsDialog.showModal();
});
$('stats-close').addEventListener('click', () => statsDialog.close());
$('stats-clear').addEventListener('click', () => {
  if (!window.confirm('Delete your play history on this device?')) return;
  clearHistory();
  renderStats();
});

// --- appearance settings -----------------------------------------------------

const appearanceDialog = $('appearance-dialog');

function renderAppearance() {
  const colors = baseColors(appearance, systemDark.matches);
  for (const button of $('schemes').children) {
    button.setAttribute('aria-pressed', String(button.dataset.scheme === appearance.scheme));
  }
  for (const button of $('fonts').children) {
    button.setAttribute('aria-pressed', String(button.dataset.font === appearance.font));
  }
  for (const input of $('color-fields').querySelectorAll('input')) input.value = colors[input.name];
  $('colors-reset').hidden = !Object.keys(appearance.custom).length;
  $('appearance-note').hidden = !look.adjusted;
}

function changeAppearance(change) {
  Object.assign(appearance, change);
  saveAppearance(appearance);
  applyAppearance();
  renderAppearance();
}

for (const id of SCHEME_ORDER) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.scheme = id;
  const swatch = document.createElement('span');
  swatch.className = 'swatch';
  if (id === 'auto') {
    swatch.classList.add('auto');
  } else {
    const c = SCHEMES[id].colors;
    swatch.style.background = c.slab;
    for (const [bg, fg, digit] of [[c.tile, c.ink, '5'], [c.line, c.entry, '3'], [c.same, c.ink, '7'], [c.selected, c.tile, '7']]) {
      const tile = document.createElement('i');
      tile.style.background = bg;
      tile.style.color = fg;
      tile.textContent = digit;
      swatch.append(tile);
    }
  }
  button.append(swatch, id === 'auto' ? 'Match device' : SCHEMES[id].name);
  // Picking a scheme starts from its own colours again.
  button.addEventListener('click', () => changeAppearance({ scheme: id, custom: {} }));
  $('schemes').append(button);
}

for (const [field, label] of COLOR_FIELDS) {
  const row = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'color';
  input.name = field;
  input.addEventListener('input', () => changeAppearance({ custom: { ...appearance.custom, [field]: input.value } }));
  row.append(label, input);
  $('color-fields').append(row);
}

for (const [id, font] of Object.entries(FONTS)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.font = id;
  const sample = document.createElement('b');
  sample.style.fontFamily = font.stack;
  sample.textContent = '123';
  button.append(sample, font.name);
  button.addEventListener('click', () => changeAppearance({ font: id }));
  $('fonts').append(button);
}

$('colors-reset').addEventListener('click', () => changeAppearance({ custom: {} }));
$('menu-appearance').addEventListener('click', () => {
  menuDialog.close();
  helpersDialog.close();
  renderAppearance();
  // Not modal: the board stays visible and in play, and the clock keeps
  // running, while colours change.
  appearanceDialog.show();
});
$('appearance-close').addEventListener('click', () => appearanceDialog.close());

// --- tutorial ----------------------------------------------------------------

const learnDialog = $('learn-dialog');
const lesson = { index: 0, step: 0 };

LESSONS.forEach((entry, i) => {
  const option = document.createElement('option');
  option.value = String(i);
  option.textContent = `${i + 1}. ${entry.title} (${entry.level})`;
  $('lesson-select').append(option);
});

function fitLessonBoard() {
  if (!learnDialog.open) return;
  const width = $('lesson-text').clientWidth;
  const size = Math.floor(Math.max(160, Math.min(width, window.innerHeight * 0.5)));
  $('lesson-frame').style.width = $('lesson-frame').style.height = `${size}px`;
  lessonBoard.resize(size);
}

function renderLesson() {
  const { steps } = LESSONS[lesson.index];
  const current = steps[lesson.step];
  const isLast = lesson.index === LESSONS.length - 1 && lesson.step === steps.length - 1;
  $('lesson-select').value = String(lesson.index);
  $('lesson-text').textContent = current.text;
  $('lesson-progress').textContent = `Step ${lesson.step + 1} of ${steps.length}`;
  $('lesson-back').disabled = lesson.index === 0 && lesson.step === 0;
  $('lesson-next').textContent = isLast ? 'Done' : lesson.step === steps.length - 1 ? 'Next lesson' : 'Next';
  lessonBoard.update(current.view);
}

$('menu-learn').addEventListener('click', () => {
  menuDialog.close();
  learnDialog.showModal();
  if (!lessonBoard) {
    lessonBoard = new Board3D($('lesson-board'), { onSelect: () => {} });
    lessonBoard.setTheme(look.palette, look.font);
  }
  fitLessonBoard();
  renderLesson();
});
$('learn-close').addEventListener('click', () => learnDialog.close());
$('lesson-select').addEventListener('change', (event) => {
  lesson.index = Number(event.target.value);
  lesson.step = 0;
  renderLesson();
});
$('lesson-next').addEventListener('click', () => {
  if (lesson.step < LESSONS[lesson.index].steps.length - 1) lesson.step++;
  else if (lesson.index < LESSONS.length - 1) {
    lesson.index++;
    lesson.step = 0;
  } else return learnDialog.close();
  renderLesson();
});
$('lesson-back').addEventListener('click', () => {
  if (lesson.step > 0) lesson.step--;
  else if (lesson.index > 0) {
    lesson.index--;
    lesson.step = LESSONS[lesson.index].steps.length - 1;
  }
  renderLesson();
});
window.addEventListener('resize', fitLessonBoard);

// The win screen shows a dancing blob. To use your own picture instead, add
// it as src/assets/party-blob.gif (or .png, .webp); the build picks it up.
const [customParty] = Object.values(
  import.meta.glob('./assets/party-blob.{gif,png,webp,svg}', { eager: true, query: '?url', import: 'default' }),
);
if (customParty) {
  const image = new Image();
  image.alt = '';
  image.src = customParty;
  $('party').replaceChildren(image);
}

// --- keyboard ----------------------------------------------------------------

const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

window.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]:not(.drawer)') || event.altKey) return;
  const key = event.key;
  // Escape closes a settings drawer. While the focus is inside one, its fields
  // and the arrow keys (for scrolling) stay with the drawer; digits and the
  // other game keys still play.
  const inDrawer = event.target.closest?.('dialog.drawer');
  if (drawerOpen() && key === 'Escape') {
    closeDrawers();
    if (inDrawer) $('menu').focus();
    return;
  }
  if (inDrawer && (key in ARROWS || event.target.matches('input, select, textarea'))) return;
  const command = event.ctrlKey || event.metaKey;

  if (command) {
    const lower = key.toLowerCase();
    if (lower === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (lower === 'y') {
      event.preventDefault();
      redo();
    }
    return;
  }

  if (key in ARROWS) {
    event.preventDefault();
    if (ui.selected < 0) return selectCell(40);
    // Wrap around at the edges.
    const row = (Math.floor(ui.selected / 9) + ARROWS[key][0] + 9) % 9;
    const col = ((ui.selected % 9) + ARROWS[key][1] + 9) % 9;
    return selectCell(row * 9 + col);
  }

  // Let Enter and Space activate a focused button as usual.
  if (event.target instanceof HTMLButtonElement && (key === 'Enter' || key === ' ')) return;

  if (key >= '1' && key <= '9') enterDigit(Number(key));
  else if (key === 'Backspace' || key === 'Delete' || key === '0') erase();
  else if (key === 'n' || key === 'N') toggleNotes();
  else if (key === 'h' || key === 'H') showHint();
  else if (key === 'p' || key === 'P') setPaused(!ui.paused);
  else if (key === 'Escape' && ui.selected >= 0) {
    clearHint();
    ui.selected = -1;
    refresh();
  }
});

// --- timer -------------------------------------------------------------------

let lastTick = performance.now();
let sinceSave = 0;

setInterval(() => {
  const now = performance.now();
  const delta = now - lastTick;
  lastTick = now;
  // The clock only runs while the puzzle is on screen and in play.
  if (!canPlay() || document.hidden || document.querySelector('dialog[open]:not(.drawer)')) return;
  game.elapsedMs += Math.min(delta, 1000);
  $('timer').textContent = formatTime(game.elapsedMs);
  sinceSave += delta;
  if (sinceSave > 5000) {
    sinceSave = 0;
    saveGame(game);
  }
}, 250);

document.addEventListener('visibilitychange', () => {
  lastTick = performance.now();
  if (document.hidden) saveGame(game);
});
window.addEventListener('pagehide', () => saveGame(game));

// --- sizing ------------------------------------------------------------------

const area = $('board-area');
const frame = $('board-frame');

function fitBoard() {
  const style = getComputedStyle(area);
  const width = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const size = Math.max(120, Math.floor(Math.min(width, area.clientHeight)));
  frame.style.width = frame.style.height = `${size}px`;
  board.resize(size);
}

new ResizeObserver(fitBoard).observe(area);

// --- start -------------------------------------------------------------------

applyAppearance();
fitBoard();
const restored = loadGame(game);
if (!openSharedLink() && (!restored || game.completed)) {
  refresh();
  openNewDialog();
}

// Offline support: the service worker is generated at build time.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// Handy for debugging from the browser console.
window.sudoku = { game, board, ui };
