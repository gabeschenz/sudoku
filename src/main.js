// Wires the page together: input handling, the timer, dialogs, themes, and
// keeping the three.js board in step with the game state.

import { Board3D } from './board3d.js';
import { Game, loadGame, saveGame } from './game.js';
import { clearHistory, loadHistory, recordWin, summarize } from './history.js';
import { DIFFICULTIES, unitCells } from './sudoku.js';
import { LESSONS } from './tutorial.js';

const $ = (id) => document.getElementById(id);

const LEVEL_INFO = {
  easy: { label: 'Easy', blurb: 'Plenty of clues' },
  medium: { label: 'Medium', blurb: 'Fewer clues, same basic logic' },
  hard: { label: 'Hard', blurb: 'Needs pairs and candidate elimination' },
  expert: { label: 'Expert', blurb: 'Needs advanced techniques' },
};

// Board colours. Page colours for the same themes live in style.css.
const PALETTES = {
  light: {
    slab: '#33415e',
    tile: '#ffffff',
    tileGiven: '#eceff5',
    line: '#d3e0f8',
    same: '#a3c1f5',
    selected: '#3f78e8',
    conflict: '#f9cfd0',
    hint: '#ffd65c',
    ink: '#1c2536',
    entry: '#2259d6',
    selectedInk: '#ffffff',
    conflictInk: '#d42a2a',
    note: '#5d6b85',
  },
  dark: {
    slab: '#080a10',
    tile: '#2a3246',
    tileGiven: '#222838',
    line: '#36456a',
    same: '#4666ad',
    selected: '#6b9bf5',
    conflict: '#6a2b36',
    hint: '#b98a14',
    ink: '#e8ecf5',
    entry: '#8db3ff',
    selectedInk: '#0b1020',
    conflictInk: '#ff8a8a',
    note: '#9aa7c2',
  },
};

const game = new Game();
const board = new Board3D($('board'), { onSelect: selectCell });

const ui = {
  selected: -1,
  notesMode: false,
  hint: null, // hint currently being shown
  hintStage: '', // 'nudge' (area only) or 'explain' (exact cell and reason)
  hintArea: null, // cells highlighted by a nudge
  paused: false,
  message: '',
};

// --- theme -------------------------------------------------------------------

const THEME_KEY = 'sudoku.theme';
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function storedTheme() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function currentTheme() {
  return storedTheme() ?? (systemDark.matches ? 'dark' : 'light');
}

let lessonBoard = null; // created the first time the tutorial opens

function applyTheme() {
  const theme = currentTheme() === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#11151e' : '#eef1f6';
  $('theme-state').textContent = theme === 'dark' ? 'On' : 'Off';
  board.setTheme(PALETTES[theme]);
  lessonBoard?.setTheme(PALETTES[theme]);
}

$('menu-theme').addEventListener('click', () => {
  try {
    localStorage.setItem(THEME_KEY, currentTheme() === 'dark' ? 'light' : 'dark');
  } catch {
    // Theme simply will not be remembered.
  }
  applyTheme();
});
systemDark.addEventListener('change', applyTheme);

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
    conflicts: game.conflicts(),
    hintCell: ui.hint && ui.hintStage === 'explain' ? ui.hint.cell : -1,
    hidden: ui.paused,
    tints: ui.hintArea ? new Map(ui.hintArea.map((cell) => [cell, 'line'])) : undefined,
  });

  const left = game.remainingCounts();
  for (let d = 1; d <= 9; d++) {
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
  $('timer').textContent = formatTime(game.elapsedMs);
  $('paused').hidden = !ui.paused;
  $('pause').setAttribute('aria-label', ui.paused ? 'Resume game' : 'Pause game');
  $('pause-icon').setAttribute('d', ui.paused ? 'M8 5v14l11-7z' : 'M7 5h3v14H7zM14 5h3v14h-3z');
  $('message').textContent = ui.message;
}

// --- player actions ----------------------------------------------------------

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

function openNewDialog() {
  const inProgress = game.loaded && !game.completed;
  $('restart').hidden = !inProgress || !game.canUndo;
  // With no puzzle to return to, the player has to pick a level.
  $('new-cancel').hidden = !game.loaded;
  if (winDialog.open) winDialog.close();
  if (!newDialog.open) newDialog.showModal();
}

newDialog.addEventListener('cancel', (event) => {
  if (!game.loaded) event.preventDefault();
});
$('new').addEventListener('click', openNewDialog);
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
  setTimeout(() => winDialog.showModal(), board.reducedMotion ? 0 : 1500);
}

$('win-close').addEventListener('click', () => winDialog.close());
$('win-new').addEventListener('click', openNewDialog);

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

$('menu').addEventListener('click', () => {
  $('menu-install').hidden = isStandalone();
  $('install-help').hidden = true;
  menuDialog.showModal();
});
$('menu-close').addEventListener('click', () => menuDialog.close());

$('menu-install').addEventListener('click', async () => {
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    menuDialog.close();
    return;
  }
  const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
  $('install-help').textContent = isApple
    ? 'In Safari, tap the Share button, then choose "Add to Home Screen".'
    : 'Open your browser menu and choose "Install app" or "Add to Home screen".';
  $('install-help').hidden = false;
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
    lessonBoard.setTheme(PALETTES[currentTheme() === 'dark' ? 'dark' : 'light']);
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

// --- keyboard ----------------------------------------------------------------

const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

window.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]') || event.altKey) return;
  const key = event.key;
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
  if (!canPlay() || document.hidden || document.querySelector('dialog[open]')) return;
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

applyTheme();
fitBoard();
if (!loadGame(game) || game.completed) {
  refresh();
  openNewDialog();
}

// Offline support: the service worker is generated at build time.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// Handy for debugging from the browser console.
window.sudoku = { game, board, ui };
