/**
 * Builds src/data/catalog.json from official Minecraft client JARs.
 *
 *   npm run index                      reindex what the catalog already has (or every release >= 1.7.10)
 *   npm run index -- 26.5 25w41a       add versions (release or snapshot ids)
 *   npm run index -- --releases        add every release >= 1.7.10
 *   npm run index -- --only 1.8.9,1.21 index exactly these
 *   npm run index -- --local my-id=path/to/client.jar
 *
 * JARs and assets are cached in .mc-cache/ and are never written to src/ or dist/.
 * Only derived facts (which code points exist, widths, hashes) and OFL-licensed
 * Unifont bitmaps are written to the catalog.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { Writer, encodeRuns, packGz } from "../src/lib/binary";
import { bitmapGrid, decodeBitmapCell, decodeLegacy, decodeUnihex, isBlank, isFallbackBox, signature, spaceRaster, type Rgba } from "../src/lib/raster";
import { FONT_IDS, type Catalog, type FontId, type JarEntry, type Mapping, type Profile, type ProfileFont, type ProviderDef, type UnihexOverride } from "../src/lib/types";
import { extract, readZip } from "../src/lib/zip";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE = path.join(ROOT, ".mc-cache");
const OUT = path.join(ROOT, "src/data/catalog.json");
const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const OLDEST_RELEASE = "2013-10-01"; // 1.7.2+; --releases starts at 1.7.10
const UCD = "https://www.unicode.org/Public/UCD/latest/ucd/";
/** 1.16 was the first release whose renderer iterates code points instead of UTF-16 units. */
const CODEPOINT_RENDERER_SINCE = "2020-03-01";

const sha1 = (b: Uint8Array | string) => createHash("sha1").update(b).digest("hex");

async function download(url: string, expectSha1?: string, tries = 3): Promise<Buffer> {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (expectSha1 && sha1(buf) !== expectSha1) throw new Error("SHA-1 mismatch");
      return buf;
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${(e as Error).message}`);
    }
  }
}

async function cached(rel: string, url: string, expectSha1?: string) {
  const file = path.join(CACHE, rel);
  if (existsSync(file)) return readFileSync(file);
  const buf = await download(url, expectSha1);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, buf);
  return buf;
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/* ───────────────────────── extraction ───────────────────────── */

interface Extracted {
  id: string;
  date: string;
  type: string;
  jarUrl: string;
  jarSha1: string;
  jarSize: number;
  files: Record<string, JarEntry>;
  /** asset-index objects under minecraft/font/: path -> sha1 */
  objects: Record<string, string>;
  /** pre-1.13 hardcoded ascii.png table */
  charset?: string;
}

/** Scan class constant pools for the pre-1.13 FontRenderer character table. */
function findCharset(jar: Buffer): string | undefined {
  const marker = Buffer.from("ÀÁÂÈÊË", "utf8");
  for (const e of readZip(jar)) {
    if (!e.name.endsWith(".class")) continue;
    const b = Buffer.from(extract(jar, e));
    const at = b.indexOf(marker);
    if (at < 3 || b[at - 3] !== 1) continue; // CONSTANT_Utf8 tag
    const len = b.readUInt16BE(at - 2);
    // Java "modified UTF-8" encodes NUL as C0 80.
    const raw = b.subarray(at, at + len);
    const bytes: number[] = [];
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === 0xc0 && raw[i + 1] === 0x80) {
        bytes.push(0);
        i++;
      } else bytes.push(raw[i]);
    }
    const s = Buffer.from(bytes).toString("utf8");
    if (s.length === 256) return s;
  }
}

const blobPath = (hash: string) => path.join(CACHE, "blobs", hash);

function saveBlob(data: Uint8Array) {
  const hash = sha1(data);
  mkdirSync(path.dirname(blobPath(hash)), { recursive: true });
  if (!existsSync(blobPath(hash))) writeFileSync(blobPath(hash), data);
  return hash;
}

async function extractJar(jar: Buffer, base: Omit<Extracted, "files" | "objects" | "charset">, objects: Record<string, string>) {
  const files: Record<string, JarEntry> = {};
  for (const e of readZip(jar)) {
    if (!/^assets\/minecraft\/(font\/|textures\/font\/)/.test(e.name) || e.name.endsWith("/")) continue;
    files[e.name] = [e.dataOffset, e.compressedSize, e.method, saveBlob(extract(jar, e))];
  }
  const dataDriven = "assets/minecraft/font/default.json" in files;
  const charset = dataDriven ? undefined : findCharset(jar);
  if (!dataDriven && !charset) console.warn(`  ! ${base.id}: hardcoded character table not found; ascii.png coverage is unknown`);
  return { ...base, files, objects, charset } satisfies Extracted;
}

async function extractVersion(v: ManifestVersion): Promise<Extracted> {
  const metaFile = path.join(CACHE, "extracted", `${v.id}.json`);
  if (existsSync(metaFile)) return JSON.parse(readFileSync(metaFile, "utf8"));
  const info = JSON.parse((await cached(`meta/${v.id}.json`, v.url, v.sha1)).toString());
  const client = info.downloads.client;
  const index = JSON.parse((await cached(`indexes/${info.assetIndex.sha1}.json`, info.assetIndex.url, info.assetIndex.sha1)).toString());
  const objects: Record<string, string> = {};
  for (const [name, o] of Object.entries<{ hash: string }>(index.objects)) {
    if (!name.startsWith("minecraft/font/")) continue;
    const data = await cached(`blobs/${o.hash}`, `https://resources.download.minecraft.net/${o.hash.slice(0, 2)}/${o.hash}`, o.hash);
    objects[`assets/${name}`] = saveBlob(data);
  }
  const jar = await download(client.url, client.sha1);
  const out = await extractJar(jar, { id: v.id, date: v.releaseTime.slice(0, 10), type: v.type, jarUrl: client.url, jarSha1: client.sha1, jarSize: client.size }, objects);
  mkdirSync(path.dirname(metaFile), { recursive: true });
  writeFileSync(metaFile, JSON.stringify(out));
  console.log(`  extracted ${v.id}`);
  return out;
}

/* ───────────────────────── resolution ───────────────────────── */

interface ResolvedFont {
  providers: ProviderDef[];
  incomplete: string[];
  derived?: string;
}

const resourcePath = (id: string, prefix: string) => {
  const [ns, p] = id.includes(":") ? id.split(":") : ["minecraft", id];
  return `assets/${ns}/${prefix}${p}`;
};

const hashOf = (x: Extracted, p: string) => x.objects[p] ?? x.files[p]?.[3];
const read = (x: Extracted, p: string) => {
  const h = hashOf(x, p);
  return h ? readFileSync(blobPath(h)) : undefined;
};

const BLOCK_NAMES_OK = (o: { from: string | number; to: string | number; left: number; right: number }): UnihexOverride => ({
  from: typeof o.from === "number" ? o.from : o.from.codePointAt(0)!,
  to: typeof o.to === "number" ? o.to : o.to.codePointAt(0)!,
  left: o.left,
  right: o.right,
});

/** The game reads font JSON with Gson in lenient mode; some shipped files have trailing commas. */
function parseLenientJson(text: string) {
  return JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/g, (_, str) => str ?? ""));
}

function resolveJson(x: Extracted, fontPath: string, options: Record<string, boolean>, out: ResolvedFont, seen = new Set<string>()) {
  if (seen.has(fontPath)) return;
  seen.add(fontPath);
  const raw = read(x, fontPath);
  if (!raw) {
    out.incomplete.push(`missing definition ${fontPath}`);
    return;
  }
  for (const p of parseLenientJson(raw.toString("utf8")).providers) {
    if (p.filter && !Object.entries(p.filter).every(([k, val]) => (options[k] ?? false) === val)) continue;
    switch (p.type) {
      case "reference":
        resolveJson(x, resourcePath(p.id, "font/") + ".json", options, out, seen);
        break;
      case "space":
        out.providers.push({ type: "space", advances: p.advances });
        break;
      case "bitmap":
        out.providers.push({ type: "bitmap", file: resourcePath(p.file, "textures/"), height: p.height ?? 8, ascent: p.ascent, chars: p.chars });
        break;
      case "legacy_unicode":
        out.providers.push({ type: "legacy_unicode", sizes: resourcePath(p.sizes, ""), template: resourcePath(p.template, "textures/") });
        break;
      case "unihex": {
        const file = resourcePath(p.hex_file, "");
        const set = hashOf(x, file);
        if (!set) out.incomplete.push(`unavailable asset ${file}`);
        else out.providers.push({ type: "unihex", file, set: set.slice(0, 12), overrides: (p.size_overrides ?? []).map(BLOCK_NAMES_OK) });
        break;
      }
      default:
        // ttf and any future provider type: we cannot enumerate it, so misses become "unknown".
        out.incomplete.push(`unsupported provider type "${p.type}"`);
    }
  }
}

function legacyFonts(x: Extracted): Partial<Record<FontId, ResolvedFont>> {
  const space: ProviderDef = { type: "space", advances: { " ": 4 }, builtin: true };
  const pages: ProviderDef = {
    type: "legacy_unicode",
    sizes: "assets/minecraft/font/glyph_sizes.bin",
    template: "assets/minecraft/textures/font/unicode_page_%s.png",
  };
  const table = (file: string): ProviderDef[] => {
    if (!x.charset) return [];
    const chars = Array.from({ length: 16 }, (_, r) => x.charset!.slice(r * 16, r * 16 + 16));
    return [{ type: "bitmap", file: `assets/minecraft/textures/font/${file}`, height: 8, ascent: 7, chars, hardcoded: true }];
  };
  const missing = x.charset ? [] : ["hardcoded ascii.png table not found"];
  return {
    default: { providers: [space, ...table("ascii.png"), pages], incomplete: missing },
    uniform: { providers: [space, pages], incomplete: [], derived: "Force Unicode option (no font JSON before 1.13)" },
    alt: { providers: [space, ...table("ascii_sga.png")], incomplete: missing, derived: "Enchanting-table font (no font JSON before 1.13)" },
  };
}

function resolveFonts(x: Extracted): Partial<Record<FontId, ResolvedFont>> {
  if (!("assets/minecraft/font/default.json" in x.files)) return legacyFonts(x);
  const exists = (name: string) => hashOf(x, `assets/minecraft/font/${name}.json`) !== undefined;
  const make = (name: string, uniform: boolean) => {
    const f: ResolvedFont = { providers: [], incomplete: [] };
    resolveJson(x, `assets/minecraft/font/${name}.json`, { uniform, jp: false }, f);
    // Before the "space" provider (1.19) the 4px space was hardcoded in the renderer.
    if (!f.providers.some((p) => p.type === "space")) f.providers.unshift({ type: "space", advances: { " ": 4 }, builtin: true });
    return f;
  };
  const out: Partial<Record<FontId, ResolvedFont>> = { default: make("default", false) };
  if (exists("uniform")) out.uniform = make("uniform", true);
  else {
    const pages = out.default!.providers.filter((p) => p.type !== "bitmap");
    out.uniform = { providers: pages, incomplete: [], derived: "Force Unicode option (uniform.json appears in 1.16)" };
  }
  if (exists("alt")) out.alt = make("alt", false);
  if (exists("illageralt")) out.illageralt = make("illageralt", false);
  if (exists("include/unifont_pua")) {
    out.pua = make("include/unifont_pua", false);
    out.pua.derived = "include/unifont_pua: shipped, but referenced by no vanilla font. A resource pack must reference it.";
  }
  return out;
}

/* ───────────────────────── glyph enumeration ───────────────────────── */

interface Glyph {
  blank: boolean;
  /** Unifont's hex-box placeholder, not a designed glyph. */
  fallback: boolean;
  sig: string;
  advance: number;
}

const pngCache = new Map<string, Rgba>();
function png(x: Extracted, p: string): Rgba | undefined {
  const h = hashOf(x, p);
  if (!h) return;
  let img = pngCache.get(h);
  if (!img) pngCache.set(h, (img = PNG.sync.read(readFileSync(blobPath(h)))));
  return img;
}

const hexCache = new Map<string, Map<number, Uint8Array>>();
function loadHex(set: string, data: Uint8Array) {
  let m = hexCache.get(set);
  if (m) return m;
  m = new Map();
  for (const e of readZip(data)) {
    if (!e.name.endsWith(".hex")) continue;
    for (const line of Buffer.from(extract(data, e)).toString("latin1").split("\n")) {
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const hex = line.slice(colon + 1).trim();
      if (![32, 64, 96, 128].includes(hex.length)) continue;
      m.set(parseInt(line.slice(0, colon), 16), new Uint8Array(Buffer.from(hex, "hex")));
    }
  }
  hexCache.set(set, m);
  return m;
}

const toGlyph = (r: ReturnType<typeof spaceRaster>): Glyph => ({ blank: isBlank(r), fallback: isFallbackBox(r), sig: signature(r), advance: r.advance });

const providerCache = new Map<string, Map<number, Glyph>>();
function enumerate(x: Extracted, p: ProviderDef, utf16: boolean, legacyRenderer: boolean, incomplete: string[]): Map<number, Glyph> {
  const deps =
    p.type === "bitmap" ? [hashOf(x, p.file)]
    : p.type === "legacy_unicode" ? [hashOf(x, p.sizes), ...Object.keys(x.files).filter((f) => f.includes("unicode_page")).map((f) => x.files[f][3])]
    : [];
  const key = sha1(JSON.stringify([p, deps, utf16, legacyRenderer]));
  const hit = providerCache.get(key);
  if (hit) return hit;
  const out = new Map<number, Glyph>();
  if (p.type === "space") {
    for (const [c, adv] of Object.entries(p.advances)) out.set(c.codePointAt(0)!, toGlyph(spaceRaster(adv)));
  } else if (p.type === "bitmap") {
    const img = png(x, p.file);
    if (!img) incomplete.push(`missing texture ${p.file}`);
    else {
      const { rows, cols } = bitmapGrid(p.chars);
      rows.forEach((row, ri) =>
        row.forEach((cp, ci) => {
          if (cp === 0 || (utf16 && cp > 0xffff)) return;
          const r = decodeBitmapCell(img, cols, rows.length, ci, ri, p.height, p.ascent);
          // The pre-1.13 SGA font only draws Latin letters; empty cells are not glyphs there.
          if (p.hardcoded && p.file.endsWith("_sga.png") && isBlank(r)) return;
          out.set(cp, toGlyph(r));
        }),
      );
    }
  } else if (p.type === "legacy_unicode") {
    const sizes = read(x, p.sizes);
    if (!sizes) incomplete.push(`missing ${p.sizes}`);
    else
      for (let page = 0; page < 256; page++) {
        const img = png(x, p.template.replace("%s", page.toString(16).padStart(2, "0")));
        if (!img) continue; // no texture: the game draws nothing for this page
        for (let cp = page * 256; cp < page * 256 + 256; cp++)
          if (sizes[cp]) out.set(cp, toGlyph(decodeLegacy(img, sizes[cp], cp, legacyRenderer)));
      }
  } else {
    for (const [cp, data] of loadHex(p.set, read(x, p.file)!)) out.set(cp, toGlyph(decodeUnihex(data, cp, p.overrides)));
  }
  providerCache.set(key, out);
  return out;
}

/* ───────────────────────── Unicode + web font data ───────────────────────── */

async function unicodeData(extra: Set<number>) {
  const data = (await cached("ucd/UnicodeData.txt", UCD + "UnicodeData.txt")).toString();
  const namesList = (await cached("ucd/NamesList.txt", UCD + "NamesList.txt")).toString();
  const blocksTxt = (await cached("ucd/Blocks.txt", UCD + "Blocks.txt")).toString();
  const version = /Blocks-([\d.]+)\.txt/.exec(blocksTxt)?.[1] ?? "unknown";
  const aliases = new Map<number, string[]>();
  let current = -1;
  for (const line of namesList.split("\n")) {
    const head = /^([0-9A-F]{4,6})\t/.exec(line);
    if (head) current = parseInt(head[1], 16);
    else if (line.startsWith("\t= ") || line.startsWith("\t% ")) {
      const list = aliases.get(current) ?? [];
      if (list.length < 4) list.push(line.slice(3).trim().replace(/;/g, ","));
      aliases.set(current, list);
    } else if (line.startsWith("@")) current = -1;
  }
  const lines: string[] = [];
  for (const row of data.split("\n")) {
    const f = row.split(";");
    if (f.length < 11) continue;
    const cp = parseInt(f[0], 16);
    if (f[1].endsWith("First>") || f[1].endsWith("Last>")) continue; // algorithmic, computed in the app
    const name = f[1] === "<control>" ? f[10] || "CONTROL" : f[1];
    const al = aliases.get(cp);
    lines.push(`${cp.toString(16)};${f[2]};${name}${al ? ";" + al.join("|") : ""}`);
    extra.add(cp);
  }
  const blocks = [...blocksTxt.matchAll(/^([0-9A-F]+)\.\.([0-9A-F]+); (.+)$/gm)].map(
    (m) => [parseInt(m[1], 16), parseInt(m[2], 16), m[3].trim()] as [number, number, string],
  );
  return { version, blocks, names: packGz(new TextEncoder().encode(lines.join("\n"))) };
}

const WEB_FONTS: [family: string, dir: string, file: string][] = [
  ["Noto Sans", "notosans", "NotoSans[wdth,wght].ttf"],
  ["Noto Sans Symbols", "notosanssymbols", "NotoSansSymbols[wght].ttf"],
  ["Noto Sans Symbols 2", "notosanssymbols2", "NotoSansSymbols2-Regular.ttf"],
  ["Noto Sans Math", "notosansmath", "NotoSansMath-Regular.ttf"],
  ["Noto Sans Armenian", "notosansarmenian", "NotoSansArmenian[wdth,wght].ttf"],
  ["Noto Sans Georgian", "notosansgeorgian", "NotoSansGeorgian[wdth,wght].ttf"],
  ["Noto Sans Hebrew", "notosanshebrew", "NotoSansHebrew[wdth,wght].ttf"],
  ["Noto Sans Arabic", "notosansarabic", "NotoSansArabic[wdth,wght].ttf"],
  ["Noto Sans Thai", "notosansthai", "NotoSansThai[wdth,wght].ttf"],
  ["Noto Sans Runic", "notosansrunic", "NotoSansRunic-Regular.ttf"],
  ["Noto Sans Gothic", "notosansgothic", "NotoSansGothic-Regular.ttf"],
  ["Noto Sans SC", "notosanssc", "NotoSansSC[wght].ttf"],
  ["Noto Sans KR", "notosanskr", "NotoSansKR[wght].ttf"],
];

function cmap(ttf: Buffer, into: Set<number>) {
  const n = ttf.readUInt16BE(4);
  let off = 0;
  for (let i = 0; i < n; i++) if (ttf.toString("latin1", 12 + i * 16, 16 + i * 16) === "cmap") off = ttf.readUInt32BE(20 + i * 16);
  const subs = ttf.readUInt16BE(off + 2);
  for (let i = 0; i < subs; i++) {
    const s = off + ttf.readUInt32BE(off + 8 + i * 8);
    const format = ttf.readUInt16BE(s);
    if (format === 12) {
      const groups = ttf.readUInt32BE(s + 12);
      for (let g = 0; g < groups; g++) {
        const a = ttf.readUInt32BE(s + 16 + g * 12);
        const b = ttf.readUInt32BE(s + 20 + g * 12);
        for (let c = a; c <= b; c++) into.add(c);
      }
    } else if (format === 4) {
      const segs = ttf.readUInt16BE(s + 6) / 2;
      for (let g = 0; g < segs; g++) {
        const end = ttf.readUInt16BE(s + 14 + g * 2);
        const start = ttf.readUInt16BE(s + 16 + segs * 2 + g * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) into.add(c);
      }
    }
  }
}

async function webCoverage() {
  const set = new Set<number>();
  const families: string[] = [];
  for (const [family, dir, file] of WEB_FONTS) {
    try {
      cmap(await cached(`webfonts/${dir}.ttf`, `https://raw.githubusercontent.com/google/fonts/main/ofl/${dir}/${encodeURIComponent(file)}`), set);
      families.push(family);
    } catch (e) {
      console.warn(`  ! web font ${family} skipped: ${(e as Error).message}`);
    }
  }
  const ranges: [number, number][] = [];
  for (const c of [...set].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && c === last[1] + 1) last[1] = c;
    else ranges.push([c, c]);
  }
  return { ranges, families };
}

/* ───────────────────────── main ───────────────────────── */

interface ManifestVersion {
  id: string;
  type: string;
  url: string;
  sha1: string;
  releaseTime: string;
}

async function main() {
  const args = process.argv.slice(2);
  const manifest = JSON.parse((await download(MANIFEST)).toString()) as { versions: ManifestVersion[] };
  const releases = manifest.versions.filter((v) => v.type === "release" && v.releaseTime >= OLDEST_RELEASE && !/^1\.7\.[2-9]$/.test(v.id));
  const previous: string[] = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as Catalog).versions.map((v) => v.id) : [];
  const wanted = new Set<string>();
  const locals: [string, string][] = [];
  let only = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--releases") releases.forEach((v) => wanted.add(v.id));
    else if (args[i] === "--only") {
      only = true;
      args[++i].split(",").forEach((v) => wanted.add(v));
    } else if (args[i] === "--local") {
      const [id, file] = args[++i].split("=");
      locals.push([id, file]);
    } else wanted.add(args[i]);
  }
  if (!only) {
    previous.forEach((v) => wanted.add(v));
    if (!previous.length && !args.length) releases.forEach((v) => wanted.add(v.id));
  }
  const selected = [...wanted].flatMap((id) => {
    const v = manifest.versions.find((m) => m.id === id);
    if (!v && !locals.some((l) => l[0] === id)) console.warn(`  ! ${id} is not in Mojang's manifest; skipped`);
    return v ? [v] : [];
  });

  console.log(`Indexing ${selected.length + locals.length} versions…`);
  const extracted = await pool(selected, 6, extractVersion);
  for (const [id, file] of locals) {
    const jar = readFileSync(file);
    const date = new Date().toISOString().slice(0, 10);
    extracted.push(await extractJar(jar, { id, date, type: "local", jarUrl: "", jarSha1: sha1(jar), jarSize: jar.length }, {}));
  }
  extracted.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id, undefined, { numeric: true }));

  // Group versions whose resolved font data is byte-identical.
  interface Group {
    x: Extracted;
    fonts: Partial<Record<FontId, ResolvedFont>>;
    utf16: boolean;
    legacy: boolean;
  }
  const groups: Group[] = [];
  const keys = new Map<string, number>();
  const versions: Catalog["versions"] = [];
  for (const x of extracted) {
    const fonts = resolveFonts(x);
    const utf16 = x.date < CODEPOINT_RENDERER_SINCE;
    const legacy = !("assets/minecraft/font/default.json" in x.files);
    const textures = Object.entries(x.files)
      .filter(([f]) => f.endsWith(".png") || f.endsWith(".bin"))
      .map(([f, e]) => [f, e[3]])
      .sort();
    const key = sha1(JSON.stringify([fonts, textures, utf16, legacy]));
    let id = keys.get(key);
    if (id === undefined) {
      id = groups.length;
      keys.set(key, id);
      groups.push({ x, fonts, utf16, legacy });
    }
    versions.push({ id: x.id, date: x.date, type: x.type, profile: id });
  }
  console.log(`${versions.length} versions → ${groups.length} distinct font profiles`);

  const variants = new Map<number, string[]>();
  const union = new Set<number>();
  const usedHex = new Map<string, Set<number>>();
  const profiles: Profile[] = groups.map((g, id) => {
    const files: Record<string, JarEntry> = {};
    const fonts: Profile["fonts"] = {};
    for (const fontId of FONT_IDS) {
      const f = g.fonts[fontId];
      if (!f) continue;
      const map = new Map<number, Mapping>();
      const incomplete = [...f.incomplete];
      f.providers.forEach((p, pi) => {
        if (p.type === "bitmap" && g.x.files[p.file]) files[p.file] = g.x.files[p.file];
        if (p.type === "legacy_unicode")
          for (const [name, e] of Object.entries(g.x.files)) if (name === p.sizes || name.includes("unicode_page_")) files[name] = e;
        for (const [cp, gl] of enumerate(g.x, p, g.utf16, g.legacy, incomplete)) {
          const prior = map.get(cp);
          if (prior) {
            map.set(cp, { ...prior, shadowed: prior.shadowed | (1 << pi) });
            continue;
          }
          let sigs = variants.get(cp);
          if (!sigs) variants.set(cp, (sigs = []));
          let variant = sigs.indexOf(gl.sig);
          if (variant < 0) variant = sigs.push(gl.sig) - 1;
          map.set(cp, { provider: pi, shadowed: 0, blank: gl.blank, fallback: gl.fallback, variant, advance: gl.advance });
          union.add(cp);
          if (p.type === "unihex") {
            let used = usedHex.get(p.set);
            if (!used) usedHex.set(p.set, (used = new Set()));
            used.add(cp);
          }
        }
      });
      const font: ProfileFont = { providers: f.providers, runs: packGz(encodeRuns(map)), incomplete, derived: f.derived };
      fonts[fontId] = font;
    }
    console.log(`  profile ${id}: ${g.x.id} (${versions.filter((v) => v.profile === id).length} versions)`);
    return { id, assetsFrom: g.x.id, jarUrl: g.x.jarUrl, jarSha1: g.x.jarSha1, jarSize: g.x.jarSize, files, fonts };
  });

  // Unifont: the largest set is the base, the others store only differences.
  const order = [...usedHex.keys()].sort((a, b) => usedHex.get(b)!.size - usedHex.get(a)!.size || 0);
  const newestMain = profiles.flatMap((p) => p.fonts.default?.providers ?? []).find((p) => p.type === "unihex");
  const baseSet = newestMain?.type === "unihex" ? newestMain.set : order[0];
  const encodeHex = (cps: number[], src: Map<number, Uint8Array>) => {
    const w = new Writer();
    let prev = 0;
    for (const cp of cps.sort((a, b) => a - b)) {
      const d = src.get(cp)!;
      w.varint(cp - prev);
      w.byte(d.length / 16);
      w.bytes(d);
      prev = cp;
    }
    return packGz(w.done());
  };
  const base = baseSet ? hexCache.get(baseSet)! : new Map<number, Uint8Array>();
  const sets: Record<string, string> = {};
  for (const set of order) {
    const src = hexCache.get(set)!;
    const diff = [...usedHex.get(set)!].filter((cp) => set !== baseSet && Buffer.compare(base.get(cp) ?? new Uint8Array(), src.get(cp)!) !== 0);
    sets[set] = encodeHex(diff, src);
  }

  console.log("Unicode names and web font coverage…");
  const ucd = await unicodeData(union);
  const web = await webCoverage();
  const catalog: Catalog = {
    generated: new Date().toISOString(),
    unicodeVersion: ucd.version,
    versions,
    profiles,
    blocks: ucd.blocks,
    names: ucd.names,
    unihex: { base: encodeHex([...base.keys()].filter((cp) => [...usedHex.values()].some((s) => s.has(cp))), base), sets },
    webCoverage: web.ranges,
    webFamilies: web.families,
  };
  // Unifont is redistributed, so ship its licence next to the site.
  const zip = profiles.flatMap((_, i) => groups[i].fonts.default?.providers ?? []).find((p) => p.type === "unihex");
  if (zip?.type === "unihex") {
    const data = read(groups[0].x, zip.file)!;
    const licence = readZip(data).find((e) => e.name === "LICENSE.txt");
    if (licence) {
      mkdirSync(path.join(ROOT, "public"), { recursive: true });
      writeFileSync(path.join(ROOT, "public/UNIFONT-LICENSE.txt"), extract(data, licence));
    }
  }
  mkdirSync(path.dirname(OUT), { recursive: true });
  // The timestamp is the only field that moves when nothing upstream changed. Leave the file alone then, so the scheduled job commits only real data changes.
  const withoutStamp = (c: Catalog) => JSON.stringify({ ...c, generated: "" });
  if (existsSync(OUT) && withoutStamp(JSON.parse(readFileSync(OUT, "utf8")) as Catalog) === withoutStamp(catalog)) {
    console.log(`${path.relative(ROOT, OUT)} is already up to date.`);
    return;
  }
  writeFileSync(OUT, JSON.stringify(catalog));
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${(JSON.stringify(catalog).length / 1e6).toFixed(2)} MB)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
