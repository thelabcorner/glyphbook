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

/**
 * Unifont's placeholder for a code point the font has no glyph for: a solid
 * hex box with the code point's digits cut out of it. Recognised by shape, so
 * it holds for every Unifont release and for any digits. Real glyphs with a
 * solid frame, a blank top and bottom row, and digit-sized holes in both text
 * bands would also match, but none in the shipped fonts do.
 */
export function isFallbackBox(r: Raster): boolean {
  const { w, h, bits } = r;
  if (h !== 16 || w < 6 || w > 16) return false;
  const at = (x: number, y: number) => bits[y * w + x] === 1;
  for (let x = 0; x < w; x++) if (at(x, 0) || at(x, 15)) return false;
  for (const y of [1, 7, 8, 14]) for (let x = 0; x < w; x++) if (!at(x, y)) return false;
  for (let y = 1; y <= 14; y++) if (!at(0, y) || !at(w - 1, y)) return false;
  const holes = (y0: number, y1: number) => {
    let n = 0;
    for (let y = y0; y <= y1; y++) for (let x = 1; x < w - 1; x++) if (!at(x, y)) n++;
    return n;
  };
  return holes(2, 6) >= 3 && holes(9, 13) >= 3;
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
