/**
 * Loads Mojang textures into the browser without redistributing them:
 * each file is range-requested from the official client JAR on piston-data
 * (CORS-enabled), inflated, and verified against the indexed SHA-1.
 */
import type { CatalogModel } from "./catalog";
import { bitmapGrid, decodeBitmapCell, decodeLegacy, decodeUnihex, spaceRaster, type Raster, type Rgba } from "./raster";
import type { FontId, Profile, ProviderDef } from "./types";
import { extract, inflateEntry, readZip } from "./zip";

type Slot<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; message: string };

export interface AssetState {
  revision: number;
  pending: number;
  loaded: number;
  error?: string;
  note?: string;
}

let state: AssetState = { revision: 0, pending: 0, loaded: 0 };
const listeners = new Set<() => void>();
let scheduled = false;
function emit(patch: Partial<AssetState> = {}) {
  Object.assign(state, patch);
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    state = { ...state, revision: state.revision + 1 };
    listeners.forEach((l) => l());
  }, 16);
}
export const assetStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  snapshot: () => state,
};

const bytes = new Map<string, Uint8Array>(); // by sha1
const images = new Map<string, Slot<Rgba | Uint8Array>>(); // by sha1
const jars = new Map<string, Promise<Uint8Array>>();

async function sha1(data: Uint8Array) {
  if (!globalThis.crypto?.subtle) return undefined;
  const d = await crypto.subtle.digest("SHA-1", data as BufferSource);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

const CACHE_NAME = "glyph-assets-v1";
const cacheKey = (hash: string) => `https://glyph-cache.invalid/${hash}`;
async function fromCache(hash: string) {
  try {
    const hit = await (await caches.open(CACHE_NAME)).match(cacheKey(hash));
    return hit && new Uint8Array(await hit.arrayBuffer());
  } catch {
    return undefined; // Cache API unavailable (sandboxed frame, private mode)
  }
}
async function toCache(hash: string, data: Uint8Array) {
  try {
    await (await caches.open(CACHE_NAME)).put(cacheKey(hash), new Response(data as BodyInit));
  } catch {
    /* optional */
  }
}

function fullJar(profile: Profile) {
  let p = jars.get(profile.jarSha1);
  if (!p) {
    emit({ note: `Downloading ${profile.assetsFrom} client JAR (${(profile.jarSize / 1e6).toFixed(0)} MB)…` });
    p = fetch(profile.jarUrl).then(async (r) => {
      if (!r.ok) throw new Error(`Mojang returned HTTP ${r.status}`);
      const jar = new Uint8Array(await r.arrayBuffer());
      emit({ note: undefined });
      return jar;
    });
    p.catch(() => {
      jars.delete(profile.jarSha1);
      emit({ note: undefined });
    });
    jars.set(profile.jarSha1, p);
  }
  return p;
}

let active = 0;
const queue: (() => void)[] = [];
async function limit<T>(fn: () => Promise<T>) {
  if (active >= 6) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

export async function fetchEntry(profile: Profile, path: string): Promise<Uint8Array> {
  const entry = profile.files[path];
  if (!entry) throw new Error(`${path} is not in the ${profile.assetsFrom} manifest`);
  const [offset, size, method, hash] = entry;
  const known = bytes.get(hash) ?? (await fromCache(hash));
  if (known) {
    bytes.set(hash, known);
    return known;
  }
  if (!profile.jarUrl) throw new Error("Indexed from a local JAR: load that file to see its textures");
  let data: Uint8Array | undefined;
  try {
    const res = await limit(() => fetch(profile.jarUrl, { headers: { Range: `bytes=${offset}-${offset + size - 1}` } }));
    if (res.status === 206) data = inflateEntry(new Uint8Array(await res.arrayBuffer()), method);
    else if (res.ok) {
      // The CDN sometimes answers a range request with the whole JAR. Keep that copy rather than downloading it again;
      // the entry's SHA-1 check below still verifies the bytes that are used.
      const jar = new Uint8Array(await res.arrayBuffer());
      jars.set(profile.jarSha1, Promise.resolve(jar));
      data = inflateEntry(jar.subarray(offset, offset + size), method);
    }
  } catch {
    // Some browsers preflight Range requests, which the CDN rejects. Fall through.
  }
  if (!data) {
    const jar = await fullJar(profile);
    data = inflateEntry(jar.subarray(offset, offset + size), method);
  }
  const actual = await sha1(data);
  if (actual && actual !== hash) throw new Error(`Checksum mismatch for ${path}`);
  bytes.set(hash, data);
  void toCache(hash, data);
  return data;
}

async function decodePng(data: Uint8Array): Promise<Rgba> {
  const bmp = await createImageBitmap(new Blob([data as BlobPart], { type: "image/png" }), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, bmp.width, bmp.height);
}

function resource(profile: Profile, path: string): Slot<Rgba | Uint8Array> {
  const hash = profile.files[path]?.[3] ?? path;
  let slot = images.get(hash);
  if (!slot) {
    images.set(hash, (slot = { status: "loading" }));
    emit({ pending: state.pending + 1 });
    fetchEntry(profile, path)
      .then<Rgba | Uint8Array>((d) => (path.endsWith(".png") ? decodePng(d) : d))
      .then((value) => {
        images.set(hash, { status: "ready", value });
        emit({ pending: state.pending - 1, loaded: state.loaded + 1 });
      })
      .catch((e: Error) => {
        // fetch() rejects with a browser-specific TypeError when the network is blocked.
        const message = e instanceof TypeError ? "Mojang's download server is unreachable" : e.message;
        images.set(hash, { status: "error", message });
        emit({ pending: state.pending - 1, error: message });
      });
  }
  return slot;
}

export function retryAssets() {
  for (const [k, v] of images) if (v.status === "error") images.delete(k);
  emit({ error: undefined });
}

/** Fill the content-addressed cache from a JAR the user already has on disk. */
export async function loadLocalJar(file: File, model: CatalogModel) {
  const jar = new Uint8Array(await file.arrayBuffer());
  const wanted = new Set(model.data.profiles.flatMap((p) => Object.values(p.files).map((f) => f[3])));
  let matched = 0;
  for (const e of readZip(jar)) {
    if (!/^assets\/minecraft\/(font|textures\/font)\//.test(e.name) || e.name.endsWith("/")) continue;
    const data = extract(jar, e);
    const hash = await sha1(data);
    if (!hash) throw new Error("Checksums need a secure context (https or localhost).");
    if (wanted.has(hash)) {
      bytes.set(hash, data);
      void toCache(hash, data);
      images.delete(hash);
      matched++;
    }
  }
  emit({ error: undefined });
  return matched;
}

const cellMaps = new WeakMap<object, Map<number, [number, number]>>();
function cellsOf(p: Extract<ProviderDef, { type: "bitmap" }>) {
  let m = cellMaps.get(p);
  if (!m) {
    m = new Map();
    const { rows } = bitmapGrid(p.chars);
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) if (rows[r][c]) m.set(rows[r][c], [c, r]);
    cellMaps.set(p, m);
  }
  return m;
}

export type GlyphResult = { status: "ready"; raster: Raster } | { status: "loading" } | { status: "error"; message: string } | { status: "missing" };

const rasters = new Map<string, Raster>();

/** The glyph exactly as the given version's font would pick it. */
export function getGlyph(model: CatalogModel, versionId: string, fontId: FontId, cp: number): GlyphResult {
  const profile = model.profile(versionId);
  const s = model.support(cp, versionId, fontId);
  if (!profile || !s.mapping) return { status: "missing" };
  const key = `${profile.id}/${fontId}/${cp}`;
  const hit = rasters.get(key);
  if (hit) return { status: "ready", raster: hit };
  const p = profile.fonts[fontId]!.providers[s.mapping.provider];
  let raster: Raster | undefined;
  if (p.type === "space") raster = spaceRaster(s.mapping.advance);
  else if (p.type === "unihex") {
    const data = model.unihexGlyph(p.set, cp);
    if (!data) return { status: "error", message: "Unifont bitmap missing from catalog" };
    raster = decodeUnihex(data, cp, p.overrides);
  } else if (p.type === "bitmap") {
    const img = resource(profile, p.file);
    if (img.status !== "ready") return img;
    const { cols } = bitmapGrid(p.chars.slice(0, 1));
    const [c, r] = cellsOf(p).get(cp)!;
    raster = decodeBitmapCell(img.value as Rgba, cols, p.chars.length, c, r, p.height, p.ascent);
  } else {
    const sizes = resource(profile, p.sizes);
    const page = resource(profile, p.template.replace("%s", Math.floor(cp / 256).toString(16).padStart(2, "0")));
    if (sizes.status !== "ready") return sizes;
    if (page.status !== "ready") return page;
    const legacyRenderer = profile.fonts.default!.providers.some((x) => x.type === "bitmap" && x.hardcoded);
    raster = decodeLegacy(page.value as Rgba, (sizes.value as Uint8Array)[cp], cp, legacyRenderer);
  }
  if (rasters.size > 20000) rasters.clear();
  rasters.set(key, raster);
  return { status: "ready", raster };
}

/**
 * A short, stable description of one glyph's texture state. A component that
 * only needs to know when its own glyph resolves compares this string, instead
 * of re-rendering on every texture event.
 */
export function glyphStateKey(model: CatalogModel, versionId: string, fontId: FontId, cp: number): string {
  const g = getGlyph(model, versionId, fontId, cp);
  return g.status === "error" ? `error:${g.message}` : g.status;
}
