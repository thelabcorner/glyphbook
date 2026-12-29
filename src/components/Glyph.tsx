import { memo, useEffect, useState } from "react";
import { getGlyph } from "@/lib/assets";
import { isPrivateUse } from "@/lib/catalog";
import { charOf, isCombining } from "@/lib/formats";
import { isBlank, type Raster } from "@/lib/raster";
import type { FontId } from "@/lib/types";
import { cn } from "@/utils/cn";
import { useApp, useGlyphStatus } from "./context";

/** A line box in GUI pixels: the tallest vanilla glyph is 12 rows with its baseline at 10. */
export const LINE = 12;
export const BASELINE = 10;
// Decorations sit at fixed offsets from the baseline, as in Minecraft: the strike 2.5–3.5 px above it, the underline 1–2 px below.
const STRIKE_Y = BASELINE - 3.5;
const UNDERLINE_Y = BASELINE + 1;

// Path strings per decoded raster and placement. Rasters are immutable, and the same glyph is drawn again on every re-render.
const pathCache = new WeakMap<Raster, Map<string, string>>();
const PATHS_PER_RASTER = 8;

/** Merge lit texels into horizontal runs so each glyph is a single path. */
export function rasterPath(r: Raster, x0 = 0, y0 = BASELINE - r.ascent, italic = false) {
  let paths = pathCache.get(r);
  if (!paths) pathCache.set(r, (paths = new Map()));
  const key = `${x0}|${y0}|${italic ? 1 : 0}`;
  const cached = paths.get(key);
  if (cached !== undefined) return cached;
  let d = "";
  const s = r.scale;
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      if (!r.bits[y * r.w + x]) continue;
      let n = 1;
      while (x + n < r.w && r.bits[y * r.w + x + n]) n++;
      // Minecraft's italic bitmap pass shears from the top of the glyph cell,
      // not from the line-box baseline. The top moves right; lower rows move left.
      const shear = italic ? 1 - y * s * 0.25 : 0;
      d += `M${x0 + x * s + shear} ${y0 + y * s}h${n * s}v${s}h${-n * s}z`;
      x += n;
    }
  if (paths.size < PATHS_PER_RASTER) paths.set(key, d);
  return d;
}

export interface GlyphAppearance {
  bold?: boolean;
  italic?: boolean;
  underlined?: boolean;
  strikethrough?: boolean;
}

const obfuscatedCache = new Map<string, Map<number, number[]>>();
/** Select a deterministic per-tick representative from Minecraft's same-advance obfuscation bucket. */
export function obfuscatedGlyph(model: import("@/lib/catalog").CatalogModel, versionId: string, fontId: FontId, cp: number, tick = 0) {
  const current = model.support(cp, versionId, fontId).mapping;
  if (!current) return cp;
  const profileId = model.version(versionId)?.profile;
  const font = model.font(versionId, fontId);
  if (profileId === undefined || !font) return cp;
  const key = `${profileId}/${fontId}`;
  let buckets = obfuscatedCache.get(key);
  if (!buckets) {
    // Walk the compressed mapping runs directly once. Doing a support lookup
    // for every code point here would add a binary search per glyph and cause
    // a noticeable pause the first time §k is previewed. The model has already
    // decoded this font's runs, so reuse that table.
    const table = model.table(profileId, fontId)!;
    buckets = new Map<number, number[]>();
    for (let i = 0; i < table.starts.length; i++) {
      const mapping = table.values[i];
      if (mapping.blank) continue;
      let bucket = buckets.get(mapping.advance);
      if (!bucket) buckets.set(mapping.advance, (bucket = []));
      const provider = font.providers[mapping.provider];
      for (let candidate = table.starts[i]; candidate < table.ends[i]; candidate++) {
        // Some indexed Unihex ranges include a code point whose bitmap was not
        // captured in the catalog. Minecraft has no drawable glyph to choose
        // there, so exclude it before it can turn an animated preview into `?`.
        if (provider.type === "unihex" && !model.unihexGlyph(provider.set, candidate)) continue;
        bucket.push(candidate);
      }
    }
    obfuscatedCache.set(key, buckets);
  }
  const choices = buckets.get(current.advance);
  if (!choices?.length) return cp;
  if (choices.length === 1) return choices[0];
  let hash = (Math.imul(cp, 0x9e3779b1) + Math.imul(tick, 0x85ebca6b)) >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d) >>> 0;
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b) >>> 0;
  hash ^= hash >>> 16;
  let index = hash % choices.length;
  if (choices[index] === cp) index = (index + 1) % choices.length;
  return choices[index];
}

/** Minecraft advances obfuscated substitutions once per client tick (20 Hz). */
export function useObfuscationTick(active: boolean) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTick(0);
      return;
    }
    const timer = window.setInterval(() => setTick(value => value + 1), 50);
    return () => window.clearInterval(timer);
  }, [active]);
  return tick;
}

/** The character as the selected version's font assets draw it. */
export const Glyph = memo(function Glyph({ versionId, fontId, cp, size, className, appearance }: { versionId: string; fontId: FontId; cp: number; size: number; className?: string; appearance?: GlyphAppearance }) {
  const { model } = useApp();
  useGlyphStatus(model, versionId, fontId, cp); // re-render when this glyph's texture arrives, not on every texture
  const g = getGlyph(model, versionId, fontId, cp);
  const box = cn("flex shrink-0 items-center justify-center", className);
  const style = { width: size, height: size };

  if (g.status === "loading")
    return (
      <span className={box} style={style} role="img" aria-label="Loading texture">
        <span className="size-1/3 animate-pulse rounded-sm bg-input" />
      </span>
    );
  if (g.status === "error")
    return (
      <span className={box} style={style} title={g.message} role="img" aria-label="Texture unavailable">
        <span className="flex size-1/2 items-center justify-center rounded-sm border border-dashed text-[10px] text-muted-foreground">?</span>
      </span>
    );
  if (g.status === "missing") {
    const s = model.support(cp, versionId, fontId);
    return (
      <span className={box} style={style} role="img" aria-label={s.state === "unknown" ? "Support unknown" : "Not supported"}>
        <span className="text-muted-foreground/50" style={{ fontSize: size * 0.3 }}>
          {s.state === "unknown" ? "?" : "✕"}
        </span>
      </span>
    );
  }
  const r = g.raster;
  if (isBlank(r)) {
    const advance = Math.max(0, r.advance + (appearance?.bold ? 1 : 0));
    if (appearance?.underlined || appearance?.strikethrough) {
      const vw = Math.max(LINE, advance + 2);
      const penX = (vw - advance) / 2;
      return (
        <span className={box} style={style} role="img" aria-label={`Blank glyph with decoration, advance ${advance} pixels`}>
          <svg width={size} height={size} viewBox={`0 0 ${vw} ${LINE}`} shapeRendering="crispEdges">
            {appearance.strikethrough && <rect x={penX - 1} y={STRIKE_Y} width={advance + 1} height="1" fill="currentColor" />}
            {appearance.underlined && <rect x={penX - 1} y={UNDERLINE_Y} width={advance + 1} height="1" fill="currentColor" />}
          </svg>
        </span>
      );
    }
    const w = Math.min(Math.max(advance, 0.5), LINE);
    return (
      <span className={box} style={style} role="img" aria-label={`Blank glyph, advance ${advance} pixels`}>
        <svg width={size} height={size} viewBox={`0 0 ${LINE} ${LINE}`} className="text-muted-foreground">
          <rect x={(LINE - w) / 2} y={3} width={w} height={7} fill="none" stroke="currentColor" strokeWidth={0.4} strokeDasharray="1 .8" />
        </svg>
      </span>
    );
  }
  const width = r.w * r.scale;
  const advance = r.advance + (appearance?.bold ? 1 : 0);
  const italicMin = appearance?.italic ? Math.min(0, 1 - (r.h - 1) * r.scale * 0.25) : 0;
  const italicMax = appearance?.italic ? 1 : 0;
  const visualMin = italicMin;
  const visualMax = width + italicMax + (appearance?.bold ? 1 : 0);
  const visualWidth = visualMax - visualMin;
  // Keep the artwork centered while reserving the true advance for decoration
  // lines, whose endpoints follow Minecraft's text pen rather than bitmap ink.
  const vw = Math.max(LINE, visualWidth, advance + 2);
  const x0 = (vw - visualWidth) / 2 - visualMin;
  const penX = (vw - advance) / 2;
  return (
    <span className={box} style={style}>
      <svg width={size} height={size} viewBox={`0 0 ${vw} ${LINE}`} shapeRendering="crispEdges" role="img" aria-label={`In-game glyph for ${isPrivateUse(cp) ? "private use character" : charOf(cp)}`}>
        <path d={rasterPath(r, x0, BASELINE - r.ascent, appearance?.italic)} fill="currentColor" />
        {appearance?.bold && <path d={rasterPath(r, x0 + 1, BASELINE - r.ascent, appearance.italic)} fill="currentColor" />}
        {appearance?.strikethrough && <rect x={penX - 1} y={STRIKE_Y} width={advance + 1} height="1" fill="currentColor" />}
        {appearance?.underlined && <rect x={penX - 1} y={UNDERLINE_Y} width={advance + 1} height="1" fill="currentColor" />}
      </svg>
    </span>
  );
});

/** The same character in a conventional web font, only when that font really has it. */
export function WebGlyph({ cp, size, className }: { cp: number; size: number; className?: string }) {
  const { model } = useApp();
  const name = model.name(cp);
  const covered = model.inWebFont(cp);
  const style = { width: size, height: size, fontSize: size * 0.58 };
  const box = cn("flex shrink-0 items-center justify-center overflow-hidden leading-none", className);
  if (name.category === "Zs" || name.category === "Cc" || name.category === "Cf")
    return (
      <span className={cn(box, "font-mono text-muted-foreground")} style={{ ...style, fontSize: Math.max(9, size * 0.14) }}>
        {name.category === "Zs" ? "SPACE" : name.category === "Cc" ? "CTRL" : "FORMAT"}
      </span>
    );
  if (!covered)
    return (
      <span className={box} style={style} title="The web fonts used here (Noto) have no glyph for this character" role="img" aria-label="No web font glyph">
        <span className="text-muted-foreground/60" style={{ fontSize: Math.max(10, size * 0.2) }}>
          —
        </span>
      </span>
    );
  return (
    <span className={cn(box, "web-glyph")} style={style}>
      {isCombining(name.category) ? "◌" + charOf(cp) : charOf(cp)}
    </span>
  );
}
