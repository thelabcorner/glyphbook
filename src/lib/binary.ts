import { gunzipSync, gzipSync } from "fflate";
import type { Mapping } from "./types";

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const packGz = (bytes: Uint8Array) => toBase64(gzipSync(bytes, { level: 9, mtime: 0 }));
export const unpackGz = (b64: string) => gunzipSync(fromBase64(b64));

export class Writer {
  private buf: number[] = [];
  byte(n: number) {
    this.buf.push(n & 255);
  }
  varint(n: number) {
    while (n >= 0x80) {
      this.buf.push((n % 0x80) | 0x80);
      n = Math.floor(n / 0x80);
    }
    this.buf.push(n);
  }
  bytes(b: Uint8Array) {
    for (const x of b) this.buf.push(x);
  }
  done() {
    return Uint8Array.from(this.buf);
  }
}

export class Reader {
  pos = 0;
  constructor(private buf: Uint8Array) {}
  get eof() {
    return this.pos >= this.buf.length;
  }
  byte() {
    return this.buf[this.pos++];
  }
  varint() {
    let n = 0;
    let m = 1;
    let b: number;
    do {
      b = this.buf[this.pos++];
      n += (b & 0x7f) * m;
      m *= 128;
    } while (b & 0x80);
    return n;
  }
  bytes(len: number) {
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
}

const same = (a: Mapping, b: Mapping) =>
  a.provider === b.provider && a.shadowed === b.shadowed && a.blank === b.blank && a.fallback === b.fallback && a.variant === b.variant && a.advance === b.advance;

/** Run-length encode a code point → mapping table. */
export function encodeRuns(map: Map<number, Mapping>): Uint8Array {
  const cps = [...map.keys()].sort((a, b) => a - b);
  const w = new Writer();
  let prevEnd = 0;
  for (let i = 0; i < cps.length; ) {
    const start = cps[i];
    const m = map.get(start)!;
    let j = i + 1;
    while (j < cps.length && cps[j] === cps[j - 1] + 1 && same(map.get(cps[j])!, m)) j++;
    const len = j - i;
    w.varint(start - prevEnd);
    w.varint(len);
    w.varint(m.provider);
    w.varint(m.shadowed);
    // Flags share one varint with the appearance class: bit 0 blank, bit 1 fallback box.
    w.varint(m.variant * 4 + (m.fallback ? 2 : 0) + (m.blank ? 1 : 0));
    // advances are stored doubled: pre-1.13 has half-pixel widths
    w.varint(Math.round(m.advance * 2));
    prevEnd = start + len;
    i = j;
  }
  return w.done();
}

/** Compact, binary-searchable view of an encoded run list. */
export class RunTable {
  readonly starts: number[] = [];
  readonly ends: number[] = [];
  readonly values: Mapping[] = [];
  /** Number of mapped code points. */
  size = 0;

  constructor(bytes: Uint8Array) {
    const r = new Reader(bytes);
    let pos = 0;
    while (!r.eof) {
      const start = pos + r.varint();
      const len = r.varint();
      const provider = r.varint();
      const shadowed = r.varint();
      const vb = r.varint();
      const advance = r.varint() / 2;
      pos = start + len;
      this.starts.push(start);
      this.ends.push(pos);
      this.values.push({ provider, shadowed, blank: (vb & 1) === 1, fallback: (vb & 2) === 2, variant: Math.floor(vb / 4), advance });
      this.size += len;
    }
  }

  get(cp: number): Mapping | undefined {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cp < this.starts[mid]) hi = mid - 1;
      else if (cp >= this.ends[mid]) lo = mid + 1;
      else return this.values[mid];
    }
    return undefined;
  }
}

export const decodeRuns = (bytes: Uint8Array) => new RunTable(bytes);
