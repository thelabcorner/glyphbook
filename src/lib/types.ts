/** Data contract between scripts/index-fonts.ts and the web app. */

export const FONT_IDS = ["default", "uniform", "alt", "illageralt", "pua"] as const;
export type FontId = (typeof FONT_IDS)[number];

export interface UnihexOverride {
  from: number;
  to: number;
  left: number;
  right: number;
}

export type ProviderDef =
  | { type: "space"; advances: Record<string, number>; builtin?: boolean }
  | {
      type: "bitmap";
      /** Path inside the client JAR. */
      file: string;
      height: number;
      ascent: number;
      /** One string per grid row, exactly as the game reads it. */
      chars: string[];
      /** Pre-1.13 table read from the client's bytecode rather than JSON. */
      hardcoded?: boolean;
    }
  | { type: "legacy_unicode"; sizes: string; template: string }
  | { type: "unihex"; file: string; set: string; overrides: UnihexOverride[] };

export interface ProfileFont {
  providers: ProviderDef[];
  /** base64 varint runs, see binary.ts */
  runs: string;
  /** Reasons the coverage may be incomplete. Non-empty makes misses "unknown". */
  incomplete: string[];
  /** Not read from a font JSON; reconstructed from game behaviour. */
  derived?: string;
}

/** [dataOffset, compressedSize, zipMethod, sha1] inside the client JAR. */
export type JarEntry = [number, number, number, string];

export interface Profile {
  id: number;
  /** Version whose JAR is used to fetch textures (bytes identical across the profile). */
  assetsFrom: string;
  jarUrl: string;
  jarSha1: string;
  jarSize: number;
  files: Record<string, JarEntry>;
  fonts: Partial<Record<FontId, ProfileFont>>;
}

export interface VersionInfo {
  id: string;
  date: string;
  type: string;
  profile: number;
}

export interface Catalog {
  generated: string;
  unicodeVersion: string;
  versions: VersionInfo[];
  profiles: Profile[];
  blocks: [number, number, string][];
  /** gzip+base64 text: "hex;category;name;alias|alias" per line */
  names: string;
  /** Unifont bitmaps: a base set plus per-set differences. gzip+base64 binary. */
  unihex: { base: string; sets: Record<string, string> };
  /** Code points covered by the web fonts, as [start,end] pairs. */
  webCoverage: [number, number][];
  webFamilies: string[];
}

/** Per code point facts for one (profile, font). */
export interface Mapping {
  provider: number;
  /** Bitmask of later providers that also define it (shadowed). */
  shadowed: number;
  blank: boolean;
  /** Unifont's hex-box placeholder rather than a designed glyph (see isFallbackBox). */
  fallback: boolean;
  /** Appearance class: equal numbers look identical across versions. */
  variant: number;
  /** Advance width in GUI pixels. */
  advance: number;
}
