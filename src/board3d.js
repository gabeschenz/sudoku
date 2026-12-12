// The three.js board: 81 raised tiles on a slab, drawn with real lighting and
// shadows. It only draws what it is told to and reports taps; all game rules
// live in game.js.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { boardShading } from './highlight.js';

const TILE = 0.93; // tile width; cells are 1 unit apart
const DEPTH = 0.28; // tile thickness
const BOX_GAP = 0.12; // extra space between 3x3 boxes
const SLAB = 9 + 2 * BOX_GAP + 0.34;
const TEXT_PX = 160; // resolution of each tile's digit texture

const offset = (k) => k - 4 + (Math.floor(k / 3) - 1) * BOX_GAP;
const easeOutBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export class Board3D {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ onSelect: (cell: number) => void }} options
   */
  constructor(canvas, { onSelect }) {
    this.canvas = canvas;
    this.palette = null;
    this.font = 'system-ui, sans-serif';
    this.view = null;
    this.raf = 0;
    this.lastFrame = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();

    // Straight-on with no perspective, so the grid is perfectly square.
    // Depth comes from the lighting, the shadows, and tiles that rise.
    const half = SLAB / 2 + 0.14;
    this.camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, 100);
    this.camera.position.set(0, 0, 20);
    this.camera.lookAt(0, 0, 0);

    // Light levels are balanced so a tile's top face shows its palette colour
    // almost exactly; the sides and shadows supply the depth.
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.75));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(-4, 6, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -6.5;
    sun.shadow.camera.right = sun.shadow.camera.top = 6.5;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 25;
    sun.shadow.bias = -0.0008;
    sun.shadow.radius = 4;
    this.scene.add(sun);

    this.slab = new THREE.Mesh(
      new RoundedBoxGeometry(SLAB, SLAB, 0.4, 4, 0.16),
      new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    );
    this.slab.position.z = -0.2;
    this.slab.receiveShadow = true;
    this.scene.add(this.slab);

    const tileGeometry = new RoundedBoxGeometry(TILE, TILE, DEPTH, 4, 0.07);
    const textGeometry = new THREE.PlaneGeometry(TILE, TILE);
    this.tiles = [];
    for (let i = 0; i < 81; i++) {
      const mesh = new THREE.Mesh(tileGeometry, new THREE.MeshStandardMaterial({ roughness: 0.85 }));
      mesh.position.set(offset(i % 9), -offset(Math.floor(i / 9)), DEPTH / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.cell = i;

      const textCanvas = document.createElement('canvas');
      textCanvas.width = textCanvas.height = TEXT_PX;
      const texture = new THREE.CanvasTexture(textCanvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const text = new THREE.Mesh(
        textGeometry,
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
      );
      text.position.z = DEPTH / 2 + 0.003;
      mesh.add(text);
      this.scene.add(mesh);

      this.tiles.push({
        mesh,
        text,
        texture,
        ctx: textCanvas.getContext('2d'),
        textKey: '',
        color: new THREE.Color(),
        targetColor: new THREE.Color(),
        colorSet: false,
        lift: 0,
        targetLift: 0,
        hint: false,
        popAt: 0,
        dealAt: 0,
        spinAt: 0,
      });
    }
    this.tileMeshes = this.tiles.map((t) => t.mesh);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    canvas.addEventListener('pointerdown', (event) => {
      const rect = canvas.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, this.camera);
      const hit = raycaster.intersectObjects(this.tileMeshes, false)[0];
      if (hit) onSelect(hit.object.userData.cell);
    });
  }

  /** Sets the canvas to a square of `size` CSS pixels. */
  resize(size) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    this.renderer.setSize(size, size, false);
    this.invalidate();
  }

  /** Sets the board colours and, optionally, the CSS font list for digits. */
  setTheme(palette, font = this.font) {
    this.palette = palette;
    this.font = font;
    this.slab.material.color.set(palette.slab);
    for (const tile of this.tiles) tile.textKey = '';
    if (this.view) this.update(this.view);
  }

  /**
   * Redraws the board for the given view:
   *   values, notes  - arrays of 81 (notes are 9-bit masks)
   *   given          - array of 81 booleans
   *   selected       - selected cell index or -1
   *   conflicts      - Set of cells that break a rule
   *   hintCell       - cell a hint is pointing at, or -1
   *   hidden         - true to hide all digits (while paused)
   *   tints          - optional Map of cell -> palette colour name; replaces
   *                    the usual highlighting (used by the tutorial)
   *   noteMarks      - optional Map of cell -> { digit: 'key' | 'remove' } to
   *                    emphasise or cross out individual pencil marks
   *   assists        - optional player settings (see assists.js); crosshair,
   *                    ruledOut, sameDigit and mistakes switch those
   *                    highlights off when false. Missing means on.
   */
  update(view) {
    this.view = view;
    const p = this.palette;
    const { values, notes, given, selected, conflicts, hintCell, hidden, tints, noteMarks } = view;
    const { crosshair = true, ruledOut = true, sameDigit = true, mistakes = true } = view.assists ?? {};
    // The selected row and column, plus, for a filled cell, the rows, columns
    // and boxes its digit is ruled out of, so the cells still open to it stand out.
    const shading = boardShading({ values, selected, conflicts, hidden, crosshair, ruledOut });
    const { line, blocked } = shading;
    // The digit whose other copies (and pencil marks) are highlighted.
    const selDigit = sameDigit ? shading.digit : 0;

    for (let i = 0; i < 81; i++) {
      const tile = this.tiles[i];
      const isSelected = i === selected;
      // Clashes still keep their cells out of the ruled-out shading above;
      // the player's setting only decides whether they are marked in red.
      const isConflict = mistakes && conflicts.has(i);

      // Highest priority first.
      let color = given[i] ? p.tileGiven : p.tile;
      if (tints) color = p[tints.get(i)] ?? color;
      else if (i === hintCell) color = p.hint;
      else if (isSelected) color = p.selected;
      else if (isConflict) color = p.conflict;
      else if (selDigit && values[i] === selDigit) color = p.same;
      // The selected row and column take a darker shade only when the
      // ruled-out shading is there for them to stand out from.
      else if (line.has(i)) color = blocked.size ? p.cross : p.line;
      else if (blocked.has(i)) color = p.line;

      tile.targetColor.set(color);
      if (!tile.colorSet) {
        tile.color.copy(tile.targetColor);
        tile.colorSet = true;
      }
      tile.targetLift = isSelected || i === hintCell ? 0.16 : 0;
      tile.hint = i === hintCell;

      let ink = given[i] ? p.ink : p.entry;
      if (isConflict && !given[i]) ink = p.conflictInk;
      if (isSelected && i !== hintCell) ink = p.selectedInk;
      const marks = noteMarks?.get(i);
      this.drawText(tile, hidden ? 0 : values[i], hidden ? 0 : notes[i], ink, selDigit, isSelected, marks);
    }
    this.invalidate();
  }

  drawText(tile, value, notes, ink, highlightDigit, onSelected, marks) {
    const p = this.palette;
    const key = `${value}|${notes}|${ink}|${value ? 0 : highlightDigit}|${onSelected}|${marks ? JSON.stringify(marks) : ''}`;
    if (key === tile.textKey) return;
    tile.textKey = key;

    const ctx = tile.ctx;
    const s = TEXT_PX;
    ctx.clearRect(0, 0, s, s);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (value) {
      // Measure the glyph so any font is centred and never spills off the tile.
      const text = String(value);
      let size = s * 0.62;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.font = `600 ${size}px ${this.font}`;
      let box = ctx.measureText(text);
      const width = box.actualBoundingBoxLeft + box.actualBoundingBoxRight;
      const height = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
      const fit = Math.min(1, (s * 0.6) / width, (s * 0.6) / height);
      if (fit < 1) {
        size *= fit;
        ctx.font = `600 ${size}px ${this.font}`;
        box = ctx.measureText(text);
      }
      ctx.fillStyle = ink;
      const x = s / 2 + (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2;
      const y = s / 2 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
      ctx.fillText(text, x, y);
    } else if (notes) {
      for (let d = 1; d <= 9; d++) {
        if (!(notes & (1 << (d - 1)))) continue;
        const mark = marks?.[d];
        const strong = d === highlightDigit || mark === 'key';
        ctx.font = `${strong ? 800 : 500} ${s * 0.27}px ${this.font}`;
        ctx.fillStyle = onSelected ? p.selectedInk : strong ? p.entry : p.note;
        if (mark === 'remove') ctx.fillStyle = p.conflictInk;
        const x = s * (0.2 + ((d - 1) % 3) * 0.3);
        const y = s * (0.22 + Math.floor((d - 1) / 3) * 0.3);
        ctx.fillText(String(d), x, y);
        if (mark === 'remove') {
          ctx.strokeStyle = p.conflictInk;
          ctx.lineWidth = s * 0.03;
          ctx.beginPath();
          ctx.moveTo(x - s * 0.1, y + s * 0.09);
          ctx.lineTo(x + s * 0.1, y - s * 0.11);
          ctx.stroke();
        }
      }
    }
    tile.texture.needsUpdate = true;
  }

  // --- effects ---------------------------------------------------------------

  /** Quick bounce when a digit is placed. */
  pop(cell) {
    if (this.reducedMotion) return;
    this.tiles[cell].popAt = performance.now();
    this.invalidate();
  }

  /** Tiles grow in diagonally when a new puzzle starts. */
  dealIn() {
    if (this.reducedMotion) return;
    const now = performance.now();
    this.tiles.forEach((tile, i) => {
      tile.dealAt = now + (Math.floor(i / 9) + (i % 9)) * 28;
    });
    this.invalidate();
  }

  /** A ripple of flipping tiles from the centre when the puzzle is solved. */
  celebrate() {
    if (this.reducedMotion) return;
    const now = performance.now();
    this.tiles.forEach((tile, i) => {
      const dist = Math.hypot(Math.floor(i / 9) - 4, (i % 9) - 4);
      tile.spinAt = now + dist * 85;
    });
    this.invalidate();
  }

  // --- render loop -----------------------------------------------------------

  // Frames are drawn only while something is changing, which keeps the game
  // easy on phone batteries.
  invalidate() {
    if (!this.raf) this.raf = requestAnimationFrame((now) => this.frame(now));
  }

  frame(now) {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const k = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 16);
    let busy = false;

    for (const tile of this.tiles) {
      const c = tile.color;
      const t = tile.targetColor;
      if (Math.abs(c.r - t.r) + Math.abs(c.g - t.g) + Math.abs(c.b - t.b) > 0.004) {
        c.lerp(t, k);
        busy = true;
      } else {
        c.copy(t);
      }
      tile.mesh.material.color.copy(c);

      if (Math.abs(tile.targetLift - tile.lift) > 0.002) {
        tile.lift += (tile.targetLift - tile.lift) * k;
        busy = true;
      } else {
        tile.lift = tile.targetLift;
      }

      let z = tile.lift;
      // Without perspective a raised tile would not look any closer, so it
      // also grows slightly.
      let scale = 1 + tile.lift * 0.45;
      let spin = 0;

      if (tile.hint && !this.reducedMotion) {
        z += 0.07 * (1 + Math.sin(now / 170));
        busy = true;
      }
      if (tile.popAt) {
        const u = (now - tile.popAt) / 220;
        if (u >= 1) tile.popAt = 0;
        else {
          scale += 0.13 * Math.sin(Math.PI * u);
          busy = true;
        }
      }
      if (tile.dealAt) {
        const u = (now - tile.dealAt) / 380;
        if (u >= 1) tile.dealAt = 0;
        else {
          scale *= u <= 0 ? 0.001 : Math.max(0.001, easeOutBack(u));
          busy = true;
        }
      }
      if (tile.spinAt) {
        const u = (now - tile.spinAt) / 750;
        if (u >= 1) tile.spinAt = 0;
        else {
          if (u > 0) {
            spin = easeInOut(u) * Math.PI * 2;
            z += 0.55 * Math.sin(Math.PI * u);
          }
          busy = true;
        }
      }

      tile.mesh.position.z = DEPTH / 2 + z;
      tile.mesh.scale.setScalar(scale);
      tile.mesh.rotation.x = spin;
    }

    this.renderer.render(this.scene, this.camera);
    if (busy) this.invalidate();
  }
}
