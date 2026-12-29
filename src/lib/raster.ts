/**
 * Glyph decoding that mirrors the game's providers. Shared by the indexer
 * (to detect blank glyphs, widths and appearance changes) and the browser.
 */
import type { UnihexOverride } from "./types";

export interface Raster {
  w: number;
  h: number;
  /** row-major 0/1 */
  bits: Uint8Array;
  /** GUI pixels per texel (0.5 for Unicode pages and Unifont). */
  scale: number;
  /** Distance from glyph top to baseline, in GUI pixels. */
  ascent: number;
  advance: number;
}

export interface Rgba {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

const alpha = (img: Rgba, x: number, y: number) => img.data[(y * img.width + x) * 4 + 3];

// Rasters are never mutated after decoding, so the answer can be remembered per raster.
const blankCache = new WeakMap<Raster, boolean>();
export function isBlank(r: Raster) {
  let blank = blankCache.get(r);
  if (blank === undefined) blankCache.set(r, (blank = !r.bits.includes(1)));
  return blank;
}

export function bitmapGrid(chars: string[]) {
  const rows = chars.map((row) => Array.from(row, (c) => c.codePointAt(0)!));
  return { rows, cols: rows[0]?.length ?? 0 };
}

export function decodeBitmapCell(img: Rgba, cols: number, rowCount: number, col: number, row: number, height: number, ascent: number): Raster {
  const cw = Math.floor(img.width / cols);
  const ch = Math.floor(img.height / rowCount);
  const ox = col * cw;
  const oy = row * ch;
  // Actual width = rightmost column with any non-transparent pixel.
  let width = 0;
  for (let x = cw - 1; x >= 0 && !width; x--)
    for (let y = 0; y < ch; y++)
      if (alpha(img, ox + x, oy + y) !== 0) {
        width = x + 1;
        break;
      }
  const bits = new Uint8Array(width * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < width; x++) bits[y * width + x] = alpha(img, ox + x, oy + y) > 25 ? 1 : 0;
  const scale = height / ch;
  return { w: width, h: ch, bits, scale, ascent, advance: Math.floor(0.5 + width * scale) + 1 };
}

/** glyph_sizes.bin + unicode_page_xx.png (1.7 – 1.19.4). */
export function decodeLegacy(page: Rgba, size: number, cp: number, legacyRenderer: boolean): Raster {
  const left = (size >> 4) & 15;
  const right = (size & 15) + 1;
  const cell = page.width / 16;
  const ox = (cp % 16) * cell;
  const oy = Math.floor((cp & 255) / 16) * cell;
  const w = Math.max(0, right - left);
  const bits = new Uint8Array(w * cell);
  for (let y = 0; y < cell; y++) for (let x = 0; x < w; x++) bits[y * w + x] = alpha(page, ox + left + x, oy + y) > 25 ? 1 : 0;
  // Pre-1.13 computed this in floating point; data-driven versions use integer division.
  const advance = (legacyRenderer ? w / 2 : Math.floor(w / 2)) + 1;
  return { w, h: cell, bits, scale: 0.5, ascent: 7, advance };
}

export function unihexWidth(row: Uint8Array) {
  return row.length / 2; // 16 rows; bytes per row * 8
}

/** data = 16 rows, each width/8 bytes, MSB is the leftmost pixel. */
export function decodeUnihex(data: Uint8Array, cp: number, overrides: UnihexOverride[]): Raster {
  const bytesPerRow = data.length / 16;
  const bitWidth = bytesPerRow * 8;
  const px = (x: number, y: number) => (x >= 0 && x < bitWidth ? (data[y * bytesPerRow + (x >> 3)] >> (7 - (x & 7))) & 1 : 0);
  let left: number;
  let right: number;
  const o = overrides.find((r) => cp >= r.from && cp <= r.to);
  if (o) {
    left = o.left;
    right = o.right;
  } else {
    left = bitWidth;
    right = -1;
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < bitWidth; x++)
        if (px(x, y)) {
          if (x < left) left = x;
          if (x > right) right = x;
        }
    if (right < 0) {
      left = 0;
      right = bitWidth;
    }
  }
  const w = right - left + 1;
  const bits = new Uint8Array(w * 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < w; x++) bits[y * w + x] = px(left + x, y);
  return { w, h: 16, bits, scale: 0.5, ascent: 7, advance: Math.floor(w / 2) + 1 };
}

/** Largest enclosed paper region that still counts as one digit. */
const MAX_DIGIT_POCKET = 24;

/**
 * Unifont's placeholder for a code point the font has no glyph for: a solid hex
 * box with the code point's digits cut out of it. It is recognised by structure
 * rather than by one drawing, so it holds for every box width and frame style
 * and for any digits:
 *  - a solid outline around the ink,
 *  - a solid divider across the two middle rows of the cell,
 *  - small enclosed pockets of paper (the digits), in both halves of the box.
 * A designed glyph with a frame fails on the pockets: its openings are larger, or
 * they run together. Dotted or open frames fail on the outline.
 */
export function isFallbackBox(r: Raster): boolean {
  const { w: stride, h: rows, bits } = r;
  let x0 = stride;
  let x1 = -1;
  let y0 = rows;
  let y1 = -1;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < stride; x++)
      if (bits[y * stride + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return false;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (w < 6 || w > 16 || h < 12 || h > 16) return false;
  const ink = (x: number, y: number) => bits[y * stride + x] === 1;

  for (let x = x0; x <= x1; x++) if (!ink(x, y0) || !ink(x, y1)) return false;
  for (let y = y0; y <= y1; y++) if (!ink(x0, y) || !ink(x1, y)) return false;

  // The divider is the pair of rows across the centre of the 16-pixel cell, solid from
  // side to side. Every hex box is drawn on that grid, so it is always rows 7 and 8.
  if (rows !== 16) return false;
  for (let x = x0; x <= x1; x++) if (!ink(x, 7) || !ink(x, 8)) return false;

  // Flood-fill each enclosed paper region inside the outline and check it is digit-sized.
  const mid = (y0 + y1) / 2;
  const seen = new Uint8Array(stride * rows);
  let pockets = 0;
  let upper = false;
  let lower = false;
  for (let y = y0 + 1; y < y1; y++)
    for (let x = x0 + 1; x < x1; x++) {
      if (ink(x, y) || seen[y * stride + x]) continue;
      const stack = [y * stride + x];
      seen[y * stride + x] = 1;
      let size = 0;
      let sumY = 0;
      while (stack.length) {
        const p = stack.pop()!;
        const py = Math.floor(p / stride);
        const px = p - py * stride;
        size++;
        sumY += py;
        for (const [nx, ny] of [
          [px + 1, py],
          [px - 1, py],
          [px, py + 1],
          [px, py - 1],
        ]) {
          if (nx <= x0 || nx >= x1 || ny <= y0 || ny >= y1) continue;
          const q = ny * stride + nx;
          if (!seen[q] && !ink(nx, ny)) {
            seen[q] = 1;
            stack.push(q);
          }
        }
      }
      if (size > MAX_DIGIT_POCKET) return false;
      pockets++;
      if (sumY / size < mid) upper = true;
      else lower = true;
    }
  return pockets >= 4 && upper && lower;
}

export function spaceRaster(advance: number): Raster {
  return { w: 0, h: 8, bits: new Uint8Array(0), scale: 1, ascent: 7, advance };
}

/** Stable description of how a glyph looks and measures. */
export function signature(r: Raster) {
  if (isBlank(r)) return `blank/${r.advance}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < r.bits.length; i++) {
    h1 = Math.imul(h1 ^ r.bits[i], 16777619);
    h2 = Math.imul(h2 ^ (r.bits[i] + i), 2246822519);
  }
  return `${r.w}x${r.h}@${r.scale}/${r.ascent}/${r.advance}:${h1 >>> 0}.${h2 >>> 0}`;
}
