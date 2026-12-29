/** Read model over the generated catalog: support, names, comparison. */
import { Reader, RunTable, unpackGz } from "./binary";
import type { Catalog, FontId, Mapping, Profile, ProfileFont, VersionInfo } from "./types";

/**
 * supported: a provider defines a designed glyph.
 * fallback: the only definition is Unifont's hex-box placeholder (the font has no glyph).
 */
export type SupportState = "supported" | "fallback" | "unsupported" | "unknown";

export interface Support {
  state: SupportState;
  mapping?: Mapping;
  reason?: string;
}

export interface CharName {
  name: string;
  category: string;
  aliases: string[];
}

const JAMO_L = ["G","GG","N","D","DD","R","M","B","BB","S","SS","","J","JJ","C","K","T","P","H"];
const JAMO_V = ["A","AE","YA","YAE","EO","E","YEO","YE","O","WA","WAE","OE","YO","U","WEO","WE","WI","YU","EU","YI","I"];
const JAMO_T = ["","G","GG","GS","N","NJ","NH","D","L","LG","LM","LB","LS","LT","LP","LH","M","B","BS","S","SS","NG","J","C","K","T","P","H"];

export const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(4, "0");
export const uplus = (cp: number) => "U+" + hex(cp);
export const isSurrogate = (cp: number) => cp >= 0xd800 && cp <= 0xdfff;
export const isPrivateUse = (cp: number) => (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0x10fffd);
const isCjk = (cp: number) => (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x20000 && cp <= 0x3347f);
const isHangulSyllable = (cp: number) => cp >= 0xac00 && cp <= 0xd7a3;

/**
 * A version and font resolved once. Loops over many code points use this so
 * they skip the version search and the table key on every lookup. Answers are
 * the same as CatalogModel.support() gives.
 */
export interface Lookup {
  /** False when the version has not been indexed. */
  readonly indexed: boolean;
  /** The font, or undefined when that version's profile has no such font. */
  readonly font?: ProfileFont;
  readonly table?: RunTable;
}

const UNINDEXED: Lookup = { indexed: false };

/** The mapping a resolved lookup holds for a code point, if any. */
export function mappingIn(l: Lookup, cp: number): Mapping | undefined {
  return l.table?.get(cp);
}

/** Support state, given the mapping already fetched by mappingIn(). */
export function stateIn(l: Lookup, cp: number, mapping: Mapping | undefined = mappingIn(l, cp)): SupportState {
  if (mapping) return mapping.fallback ? "fallback" : "supported";
  if (!l.indexed) return "unknown";
  if (!l.font) return "unsupported";
  return l.font.incomplete.length ? "unknown" : "unsupported";
}

export type Difference = "added" | "removed" | "changed" | "same" | "unknown";

/** Same answer as CatalogModel.diff(), from two resolved lookups. */
export function diffIn(la: Lookup, lb: Lookup, cp: number): Difference {
  const ma = mappingIn(la, cp);
  const mb = mappingIn(lb, cp);
  const x = stateIn(la, cp, ma);
  const y = stateIn(lb, cp, mb);
  if (x === "unknown" || y === "unknown") return "unknown";
  // Only designed glyphs count: a placeholder box is not a glyph the font has, so fallback and unsupported compare equal.
  const designedX = x === "supported";
  const designedY = y === "supported";
  if (designedX !== designedY) return designedX ? "added" : "removed";
  if (!designedX) return "same";
  return ma!.variant !== mb!.variant || ma!.advance !== mb!.advance ? "changed" : "same";
}

export class CatalogModel {
  readonly versions: VersionInfo[];
  private names = new Map<number, CharName>();
  private tables = new Map<number, Partial<Record<FontId, RunTable>>>();
  private hexSets = new Map<string, Map<number, Uint8Array>>();
  private versionById = new Map<string, VersionInfo>();
  private lookups = new Map<string, Map<FontId, Lookup>>();
  private oldest = new Map<FontId, Int32Array>();
  private universeCache?: number[];

  constructor(readonly data: Catalog) {
    this.versions = data.versions;
    for (const v of this.versions) this.versionById.set(v.id, v);
    for (const line of new TextDecoder().decode(unpackGz(data.names)).split("\n")) {
      const [h, category, name, aliases] = line.split(";");
      this.names.set(parseInt(h, 16), { name, category, aliases: aliases ? aliases.split("|") : [] });
    }
  }

  version(id: string) {
    return this.versionById.get(id);
  }
  profile(versionId: string): Profile | undefined {
    const v = this.version(versionId);
    return v && this.data.profiles[v.profile];
  }
  font(versionId: string, fontId: FontId): ProfileFont | undefined {
    return this.profile(versionId)?.fonts[fontId];
  }

  table(profileId: number, fontId: FontId): RunTable | undefined {
    let byFont = this.tables.get(profileId);
    if (!byFont) this.tables.set(profileId, (byFont = {}));
    let t = byFont[fontId];
    if (!t) {
      const f = this.data.profiles[profileId]?.fonts[fontId];
      if (!f) return;
      byFont[fontId] = t = new RunTable(unpackGz(f.runs));
    }
    return t;
  }

  /** Resolves a version and font once; see Lookup. */
  lookup(versionId: string, fontId: FontId): Lookup {
    let byFont = this.lookups.get(versionId);
    if (!byFont) this.lookups.set(versionId, (byFont = new Map()));
    let l = byFont.get(fontId);
    if (!l) {
      const v = this.versionById.get(versionId);
      if (!v) l = UNINDEXED;
      else {
        const font = this.data.profiles[v.profile].fonts[fontId];
        l = { indexed: true, font, table: font ? this.table(v.profile, fontId) : undefined };
      }
      byFont.set(fontId, l);
    }
    return l;
  }

  support(cp: number, versionId: string, fontId: FontId): Support {
    const l = this.lookup(versionId, fontId);
    if (!l.indexed) return { state: "unknown", reason: "This version has not been indexed." };
    if (!l.font) return { state: "unsupported", reason: `The ${fontId} font does not exist in ${versionId}.` };
    const mapping = l.table!.get(cp);
    if (mapping) return { state: mapping.fallback ? "fallback" : "supported", mapping };
    if (l.font.incomplete.length) return { state: "unknown", reason: `Index is incomplete: ${l.font.incomplete.join("; ")}.` };
    return { state: "unsupported" };
  }

  /** The Unicode category: the same as name(cp).category, without building algorithmic names. */
  category(cp: number): string {
    const known = this.names.get(cp);
    if (known) return known.category;
    if (isHangulSyllable(cp) || isCjk(cp)) return "Lo";
    if (isPrivateUse(cp)) return "Co";
    if (isSurrogate(cp)) return "Cs";
    return "Cn";
  }

  name(cp: number): CharName {
    const known = this.names.get(cp);
    if (known) return known;
    const algorithmic = (name: string, category: string) => ({ name, category, aliases: [] });
    if (isHangulSyllable(cp)) {
      const s = cp - 0xac00;
      return algorithmic(`HANGUL SYLLABLE ${JAMO_L[Math.floor(s / 588)]}${JAMO_V[Math.floor((s % 588) / 28)]}${JAMO_T[s % 28]}`, "Lo");
    }
    if (isCjk(cp)) return algorithmic(`CJK UNIFIED IDEOGRAPH-${hex(cp)}`, "Lo");
    if (isPrivateUse(cp)) return algorithmic(`PRIVATE USE-${hex(cp)}`, "Co");
    if (isSurrogate(cp)) return algorithmic(`SURROGATE-${hex(cp)}`, "Cs");
    return algorithmic("UNASSIGNED", "Cn");
  }

  block(cp: number) {
    return this.data.blocks.find((b) => cp >= b[0] && cp <= b[1])?.[2] ?? "No block";
  }

  /** Every code point that any indexed font defines, plus every individually named one. */
  universe(): number[] {
    if (this.universeCache) return this.universeCache;
    const seen = new Uint8Array(0x110000);
    for (const cp of this.names.keys()) if (!isSurrogate(cp)) seen[cp] = 1;
    for (const p of this.data.profiles)
      for (const id of Object.keys(p.fonts) as FontId[]) {
        const t = this.table(p.id, id)!;
        for (let i = 0; i < t.starts.length; i++) seen.fill(1, t.starts[i], t.ends[i]);
      }
    const out: number[] = [];
    for (let cp = 0; cp < seen.length; cp++) if (seen[cp] && !isSurrogate(cp)) out.push(cp);
    return (this.universeCache = out);
  }

  /** Oldest indexed version whose given font defines cp. */
  since(cp: number, fontId: FontId): VersionInfo | undefined {
    for (let i = this.versions.length - 1; i >= 0; i--)
      if (this.table(this.versions[i].profile, fontId)?.get(cp)) return this.versions[i];
  }

  /**
   * For every code point, the index in `versions` of the same version since()
   * returns, or -1 when no indexed version defines it. Built once per font, so
   * sorting by "newest support" needs no per-comparison search.
   */
  oldestIndexes(fontId: FontId): Int32Array {
    let out = this.oldest.get(fontId);
    if (!out) {
      out = new Int32Array(0x110000).fill(-1);
      // Versions that share a profile share a table, so only the newest-listed (largest index) matters per profile.
      const lastIndex = new Map<number, number>();
      this.versions.forEach((v, i) => lastIndex.set(v.profile, i));
      for (const [profile, i] of lastIndex) {
        const t = this.table(profile, fontId);
        if (!t) continue;
        for (let k = 0; k < t.starts.length; k++)
          for (let cp = t.starts[k]; cp < t.ends[k]; cp++) if (out[cp] < i) out[cp] = i;
      }
      this.oldest.set(fontId, out);
    }
    return out;
  }

  /**
   * The release nearest to versionId whose font data differs, so Compare shows where glyphs change.
   * `versions` is newest first. At each distance the older release is tried first.
   */
  nearestOtherProfile(versionId: string): string | undefined {
    const at = this.versions.findIndex((v) => v.id === versionId);
    const profile = this.versions[at]?.profile;
    for (let d = 1; d < this.versions.length; d++) {
      for (const j of [at + d, at - d]) {
        const v = this.versions[j];
        if (v && v.profile !== profile) return v.id;
      }
    }
    return this.versions.find((v) => v.id !== versionId)?.id;
  }

  /** Consecutive versions (oldest first) with the same outcome. */
  timeline(cp: number, fontId: FontId) {
    const out: { from: VersionInfo; to: VersionInfo; count: number; state: SupportState; provider: string; variant: number; advance: number }[] = [];
    for (let i = this.versions.length - 1; i >= 0; i--) {
      const v = this.versions[i];
      const s = this.support(cp, v.id, fontId);
      const provider = s.mapping ? providerLabel(this.data.profiles[v.profile].fonts[fontId]!, s.mapping.provider) : "";
      const variant = s.mapping?.variant ?? -1;
      const advance = s.mapping?.advance ?? 0;
      const last = out[out.length - 1];
      if (last && last.state === s.state && last.provider === provider && last.variant === variant && last.advance === advance) {
        last.to = v;
        last.count++;
      } else out.push({ from: v, to: v, count: 1, state: s.state, provider, variant, advance });
    }
    return out;
  }

  diff(cp: number, a: string, b: string, fontId: FontId): Difference {
    return diffIn(this.lookup(a, fontId), this.lookup(b, fontId), cp);
  }

  inWebFont(cp: number) {
    const r = this.data.webCoverage;
    let lo = 0;
    let hi = r.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cp < r[mid][0]) hi = mid - 1;
      else if (cp > r[mid][1]) lo = mid + 1;
      else return true;
    }
    return false;
  }

  unihexGlyph(set: string, cp: number): Uint8Array | undefined {
    return this.hexSet(set).get(cp) ?? this.hexSet("").get(cp);
  }

  private hexSet(set: string) {
    let m = this.hexSets.get(set);
    if (!m) {
      const src = set ? this.data.unihex.sets[set] : this.data.unihex.base;
      m = new Map();
      if (src) {
        const r = new Reader(unpackGz(src));
        let cp = 0;
        while (!r.eof) {
          cp += r.varint();
          m.set(cp, r.bytes(r.byte() * 16));
        }
      }
      this.hexSets.set(set, m);
    }
    return m;
  }
}

export function providerLabel(font: ProfileFont, index: number): string {
  const p = font.providers[index];
  if (!p) return "?";
  if (p.type === "space") return p.builtin ? "built-in space" : "space";
  if (p.type === "bitmap") return p.file.split("/").pop()!;
  if (p.type === "legacy_unicode") return "unicode_page";
  return p.file.split("/").pop()!.replace(".zip", "");
}
