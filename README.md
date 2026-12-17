# Sudoku

A sudoku game for phone and laptop browsers. The board is drawn with
[three.js](https://threejs.org): raised tiles with real lighting and shadows,
viewed straight-on so the grid stays square.

## Features

- **Four difficulty levels**, graded by the logic a puzzle needs rather than
  just the number of clues. Every puzzle has exactly one solution.
  - Easy and Medium: single-candidate logic only
  - Hard: needs locked candidates, pairs, or triples
  - Expert: needs an X-Wing or something more advanced
- **Hints**, unlimited at every level. On Easy and Medium a hint points at a
  cell and explains why; pressing again fills it in. On Hard and Expert the
  first press is only a nudge (what to look for and where).
- **Highlighting** of the selected cell's row and column, and of every cell
  holding the same digit. When the selected cell holds a digit, the rows and
  columns of every copy of it are shaded, along with the empty cells in their
  boxes, so the cells where it can still go stand out; the selected row and
  column are a shade stronger. Digits that break a rule turn red and are left
  out of that shading, unless Broken rules is turned off in Helpers.
- **Unlimited undo and redo**, kept even if you close the page.
- **Pencil notes**, tidied up automatically as you place digits (this can be
  turned off in Helpers). An optional auto-notes mode pencils every possible
  digit into every empty cell and keeps the notes current.
- **Tutorial** with ten illustrated lessons, from the rules to the X-Wing.
- **Challenge a friend**: after you solve a board, send it with your time,
  for example "I finished this board in 3:45. How fast can you finish it?".
  Your friend opens the link and plays the exact same board, with your time
  shown as the one to beat and a comparison when they finish. On an iPhone
  home screen app, they paste the message in with **Paste a challenge**. See
  [Sharing a board](#sharing-a-board).
- **Play history**: wins, best time, and average time per level, stored on
  the device.
- **Helpers you can turn off** in Menu > Helpers, for players who want less
  help: the selected row and column, the shading of where a digit can't go,
  matching-digit highlights, red marking of digits that clash (with it off,
  clashes are not marked, though a digit with a misplaced copy never shows as
  finished), automatic note tidying (always on while auto-notes is on), the
  digits-left counts on the number pad, and the on-screen timer (and a
  friend's time to beat). All are on until you change them, and the choice is
  remembered on the device. A hidden timer keeps running, so play history and
  shared boards still get a time (shown on the win screen), and turning a
  helper off never changes the hint count. Helpers and Appearance leave the
  board in play while they are open, so each change shows straight away, and
  the clock keeps running. Escape closes them.
- **Appearance settings**: eight color schemes, custom colors, and six fonts.
  Digit colors are corrected automatically if a custom choice would make
  them unreadable.
- **Installable**: add it to a phone's home screen and it opens full screen
  and works offline.
- Timer with pause, auto-save, keyboard controls, light and dark themes.

Keyboard: arrow keys move, `1`-`9` enter a digit, `Backspace` erases, `N`
toggles notes, `H` asks for a hint, `P` pauses, `Ctrl/Cmd+Z` undoes, and
`Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y` redoes.

## Run it

```sh
npm install
npm run dev          # local development server
npm test             # unit tests
npm run audit        # check packages for known vulnerabilities
npm run build        # production site in dist/
npm run build:single # one self-contained file: dist-single/sudoku.html
```

`dist-single/sudoku.html` can be opened straight from disk with no server.
Installing to the home screen and offline support need the normal build
served over HTTPS.

## Put it on your phone

Pushing to `main` runs the tests and publishes `dist/` to GitHub Pages. One
time only, in the repository's Settings > Pages, set Source to "GitHub
Actions". Then open the Pages address on your phone and use Menu > Install
app (or, on iPhone, Safari's Share button > Add to Home Screen).

## Sharing a board

When you solve a puzzle, press **Challenge a friend** on the Solved screen
(it is also in the Menu until you start another game). On phones this opens
the share sheet, so you choose who gets it and with which app; elsewhere the
message and link are copied for you to paste. The game never sends anything
on its own.

The link carries the board itself, in the part after `#`, which the browser
does not send to the web server:

```
https://<your site>/#v=1&level=hard&board=000850021000012400...&time=225&hints=0
```

- `board` is the 81 given cells, row by row, with `0` for an empty cell.
  Puzzles are generated at random with no saved seed, so the clues travel in
  the link; this also keeps old links working if the generator changes.
- `level` is the difficulty label. It is only trusted when it fits how hard
  the puzzle really is.
- `time` (whole seconds) and `hints` are the sender's result. Leave them out
  to share a board with no time to beat.

Anyone can edit a link, so the game checks it before use: the board must be
81 digits with no broken rules and exactly one solution, and the numbers must
be sensible. A link that fails any check is not opened, and the game says so.
If you already have a puzzle under way, the game asks before replacing it.

A tapped link opens the game in the browser. On Android, Chrome can hand it
to the installed app. On iPhone a home screen app never opens links, and it
keeps its own saved games apart from Safari, so the friend uses **Paste a
challenge** instead: copy the message (or just the link), open the app, and
choose Menu > Paste a challenge, or "Got a challenge from a friend?" on the
New game screen. A box opens and, once the phone allows it, fills in from the
clipboard and says which board it found; **Play this board** starts it. If the
clipboard is refused or holds something else, paste into the box by hand.
The pasted link has to be whole, as the game sends it; one that a message
app cut off or broke across lines is reported as damaged. The board then gets
the same checks as a tapped link.

## Security

The game has no server, accounts, or network calls; everything stays in the
browser. Shared boards travel only in the link you choose to send. The hosted build also ships a Content Security Policy so the browser
only runs code from the site itself. Package versions and GitHub Actions are
pinned to exact versions, CI fails on known high-severity vulnerabilities, and
Dependabot proposes updates weekly.

## How the code is organized

| File | What it does |
| --- | --- |
| `src/sudoku.js` | Solver, puzzle generator, difficulty grading, hint finder |
| `src/game.js` | Game state, moves, undo/redo, saving |
| `src/board3d.js` | three.js board rendering and animation |
| `src/appearance.js` | Color schemes, fonts, and the readability guard |
| `src/assists.js` | Helper settings (Menu > Helpers): which helpers are on |
| `src/tutorial.js` | Tutorial lessons (examples in `src/tutorial-data.js`) |
| `src/history.js` | Play history |
| `src/share.js` | Share links: building them, checking them, comparing times |
| `src/main.js` | Page wiring: input, dialogs, timer |
| `scripts/` | Regenerate tutorial examples and app icons |

To change the picture on the "Solved" screen, replace
`src/assets/party-blob.gif`.
