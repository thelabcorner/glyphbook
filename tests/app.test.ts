import { zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import raw from "../src/data/catalog.json";
import { decodeRuns, encodeRuns } from "../src/lib/binary";
import { CatalogModel, providerLabel } from "../src/lib/catalog";
import { copyText } from "../src/lib/clipboard";
import { categoryGroup } from "../src/lib/filters";
import { formats, javaEscape } from "../src/lib/formats";
import { bitmapGrid, decodeBitmapCell, decodeLegacy, decodeUnihex, isBlank, isFallbackBox } from "../src/lib/raster";
import { computeResults, type Criteria } from "../src/lib/results";
import { SCRIPT_GROUPS, scriptIndex } from "../src/lib/scripts";
import { COLLECTIONS, scopeMatcher } from "../src/lib/scopes";
import { parseQuery, textSearch } from "../src/lib/search";
import type { Catalog, FontId } from "../src/lib/types";
import { extract, readZip } from "../src/lib/zip";

const model = new CatalogModel(raw as unknown as Catalog);
const latest = model.versions[0].id;
const cp = (c: string) => c.codePointAt(0)!;
const source = (c: string, v: string, font: FontId = "default") => {
  const s = model.support(cp(c), v, font);
  return s.mapping ? providerLabel(model.font(v, font)!, s.mapping.provider) : s.state;
};

describe("extraction primitives", () => {
  it("round-trips run-length encoded mappings, including half-pixel advances", () => {
    const m = { provider: 1, shadowed: 4, blank: false, fallback: false, variant: 2, advance: 3.5 };
    const t = decodeRuns(encodeRuns(new Map([[65, m], [66, m], [0x1f600, { ...m, blank: true }], [0x1249, { ...m, fallback: true, variant: 9 }]])));
    expect(t.size).toBe(4);
    expect(t.get(66)).toEqual(m);
    expect(t.get(0x1f600)!.blank).toBe(true);
    expect(t.get(0x1249)).toMatchObject({ fallback: true, blank: false, variant: 9, advance: 3.5 });
    expect(t.get(67)).toBeUndefined();
  });

  it("reads ZIP entries at the offsets used for range requests", () => {
    const zip = zipSync({ "assets/minecraft/font/a.json": new TextEncoder().encode("x".repeat(500)) });
    const [e] = readZip(zip);
    expect(e.method).toBe(8);
    expect(new TextDecoder().decode(extract(zip, e))).toBe("x".repeat(500));
  });

  it("measures bitmap cells by their rightmost opaque column", () => {
    const img = { width: 16, height: 8, data: new Uint8Array(16 * 8 * 4) };
    img.data[(2 * 16 + 3) * 4 + 3] = 255;
    const r = decodeBitmapCell(img, 2, 1, 0, 0, 8, 7);
    expect([r.w, r.advance]).toEqual([4, 5]);
    expect(decodeBitmapCell(img, 2, 1, 1, 0, 8, 7).advance).toBe(1);
  });

  it("trims unihex glyphs unless a size override applies", () => {
    const data = new Uint8Array(16).fill(0b00111000);
    expect(decodeUnihex(data, 65, [])).toMatchObject({ w: 3, advance: 2 });
    expect(decodeUnihex(data, 65, [{ from: 0, to: 100, left: 0, right: 7 }])).toMatchObject({ w: 8, advance: 5 });
    expect(isBlank(decodeUnihex(new Uint8Array(16), 65, []))).toBe(true);
  });

  it("applies glyph_sizes.bin nibbles to legacy pages", () => {
    const page = { width: 256, height: 256, data: new Uint8Array(256 * 256 * 4) };
    expect(decodeLegacy(page, 0x25, 65, false)).toMatchObject({ w: 4, advance: 3 });
    expect(decodeLegacy(page, 0x26, 65, false).advance).toBe(3);
    expect(decodeLegacy(page, 0x26, 65, true).advance).toBe(3.5);
  });
});

describe("indexed catalog", () => {
  it("covers legacy, data-driven and unihex eras", () => {
    for (const id of ["1.7.10", "1.8.9", "1.12.2", "1.13", "1.16.5", "1.19.4", "1.20.1", "1.21.4"]) expect(model.version(id), id).toBeDefined();
    for (const p of model.data.profiles) for (const f of Object.values(p.fonts)) expect(f!.incomplete).toEqual([]);
  });

  it("maps basic Latin and the 4px space in every version", () => {
    for (const v of model.versions) {
      expect(source("A", v.id), v.id).toBe("ascii.png");
      expect(model.support(32, v.id, "default").mapping!.advance, v.id).toBe(4);
    }
  });

  it("defines every non-empty cell of each bitmap provider", () => {
    for (const p of model.data.profiles)
      for (const [id, font] of Object.entries(p.fonts) as [FontId, NonNullable<(typeof p.fonts)["default"]>][]) {
        const table = model.table(p.id, id)!;
        for (const provider of font.providers) {
          // The pre-1.13 Galactic table deliberately skips empty cells.
          if (provider.type !== "bitmap" || (provider.hardcoded && provider.file.endsWith("_sga.png"))) continue;
          for (const c of bitmapGrid(provider.chars).rows.flat()) if (c) expect(table.get(c), `${p.assetsFrom} ${id} ${c}`).toBeDefined();
        }
      }
  });

  it("limits pre-1.20 versions to the BMP, except listed bitmap glyphs from 1.16", () => {
    expect(model.support(0x1f600, "1.12.2", "default").state).toBe("unsupported");
    expect(model.support(0x1f600, "1.19.4", "default").state).toBe("unsupported");
    expect(source("😀", "1.20")).toBe("unifont");
    expect(model.support(0x1f5e1, "1.19.4", "default").state).toBe("supported");
    expect(model.support(0x1f5e1, "1.15.2", "default").state).toBe("unsupported");
  });

  it("preserves the source provider across versions", () => {
    expect(source("☃", "1.12.2")).toBe("unicode_page");
    expect(source("☃", "1.16.5")).toBe("nonlatin_european.png");
    expect(source("☃", "1.20.1", "uniform")).toBe("unifont");
    const m = model.support(cp("☃"), latest, "default").mapping!;
    expect(m.shadowed).toBeGreaterThan(0);
  });

  it("distinguishes unsupported from unknown", () => {
    expect(model.support(65, "99.9", "default").state).toBe("unknown");
    expect(model.support(0xe000, latest, "default").state).toBe("unsupported");
    expect(model.support(65, "1.12.2", "illageralt").state).toBe("unsupported");
    const copy = structuredClone(raw) as unknown as Catalog;
    copy.profiles[0].fonts.default!.incomplete = ['unsupported provider type "ttf"'];
    const partial = new CatalogModel(copy);
    expect(partial.support(0xe000, latest, "default").state).toBe("unknown");
    expect(partial.support(65, latest, "default").state).toBe("supported");
  });

  it("agrees with a sample of the community list (mortuusars gist)", () => {
    for (const c of "←↑→↓⇄☀☁☈⚔☠⛏❤⭐♩♪♫⚀⚅▲▶▼◀●") expect(model.support(cp(c), latest, "default").state, c).toBe("supported");
  });

  it("reports version differences", () => {
    expect(model.diff(0x1f600, latest, "1.19.4", "default")).toBe("added");
    expect(model.diff(0x1f600, "1.19.4", latest, "default")).toBe("removed");
    expect(model.diff(cp('"'), latest, "1.12.2", "default")).toBe("changed"); // ascii.png was redrawn
    expect(model.diff(65, latest, latest, "default")).toBe("same");
    expect(model.diff(65, latest, "99.9", "default")).toBe("unknown");
  });

  it("has bundled bitmaps for every Unifont mapping", () => {
    for (const p of model.data.profiles) {
      const t = model.table(p.id, "default")!;
      const providers = p.fonts.default!.providers;
      let missing = 0;
      for (let i = 0; i < t.starts.length; i++) {
        const provider = providers[t.values[i].provider];
        if (provider.type === "unihex") for (let c = t.starts[i]; c < t.ends[i]; c++) if (!model.unihexGlyph(provider.set, c)) missing++;
      }
      expect(missing, p.assetsFrom).toBe(0);
    }
  });
});

describe("search", () => {
  it.each(["☃", "U+2603", "u+2603", "0x2603", "2603", "\\u2603", "&#9731;", "&#x2603;"])("resolves %s", (q) => {
    expect(parseQuery(q)).toMatchObject({ kind: "exact", cps: [0x2603] });
  });

  it("joins surrogate pairs, parses ranges and splits pasted symbols", () => {
    expect(parseQuery("\\uD83D\\uDE00")).toMatchObject({ cps: [0x1f600] });
    expect(parseQuery("2500-257F")).toEqual({ kind: "range", from: 0x2500, to: 0x257f });
    expect(parseQuery("★☆")).toMatchObject({ cps: [0x2605, 0x2606] });
    expect(parseQuery(" ")).toMatchObject({ cps: [32] });
    expect(parseQuery("face")).toMatchObject({ kind: "exact", alsoText: "face" });
  });

  it("ranks names and finds aliases", () => {
    expect(textSearch(model, "snowman")[0]).toBe(0x2603);
    expect(textSearch(model, "heart")[0]).toBe(0x2665);
    expect(textSearch(model, "tick")).toContain(0x2714);
    expect(textSearch(model, "nbsp")).toContain(0xa0);
  });

  const base: Criteria = { query: "", versionId: "1.12.2", fontId: "default", compareId: null, status: "supported", diff: "differences", scope: { type: "all" }, provider: "any", ink: "any", web: "any", overrides: "any", width: null, categories: [], since: null, sort: "relevance" };

  it("filters by support, counts hidden matches and never hides explicit lookups", () => {
    const r = computeResults(model, { ...base, query: "grinning face" });
    expect(r.cps).not.toContain(0x1f600);
    expect(r.hidden).toBeGreaterThan(0);
    expect(computeResults(model, { ...base, query: "U+1F600" }).cps).toEqual([0x1f600]);
  });

  it("filters by comparison", () => {
    const r = computeResults(model, { ...base, versionId: latest, compareId: "1.19.4", diff: "added" });
    expect(r.cps).toContain(0x1f600);
    expect(r.cps).not.toContain(65);
    expect(r.diffCounts!.added).toBe(r.cps.length);
  });

  it("answers inherited-key words such as constructor without throwing", () => {
    for (const q of ["constructor", "toString", "__proto__", "hasOwnProperty"]) expect(Array.isArray(textSearch(model, q))).toBe(true);
  });
});

describe("fast paths agree with their definitions", () => {
  const latestId = model.versions[0].id;
  const fontIds = Object.keys(model.data.profiles[model.versions[0].profile].fonts) as FontId[];
  // Number of adjacent pairs that break the order `cmp` defines (cmp > 0 means out of order).
  const outOfOrder = (xs: number[], cmp: (a: number, b: number) => number) => xs.filter((_, i) => i > 0 && cmp(xs[i - 1], xs[i]) > 0).length;

  it("category() equals the full name's category for every code point", () => {
    expect(model.universe().filter((cp) => model.category(cp) !== model.name(cp).category)).toEqual([]);
  });

  it("oldestIndexes() matches since() for each font", () => {
    const sample = model.universe().filter((_, i) => i % 13 === 0);
    for (const fontId of fontIds) {
      const oldest = model.oldestIndexes(fontId);
      const bad = sample.filter((cp) => {
        const since = model.since(cp, fontId);
        return oldest[cp] !== (since ? model.versions.indexOf(since) : -1);
      });
      expect(bad).toEqual([]);
    }
  });

  it("scope matchers agree with the collection and category definitions", () => {
    const sample = model.universe().filter((_, i) => i % 17 === 0);
    const ctx = { model, versionId: latestId, fontId: "default" as FontId, favorites: new Set([0x2603]) };
    for (const c of COLLECTIONS) {
      const m = scopeMatcher({ type: "collection", id: c.id }, ctx);
      expect(sample.filter((cp) => m(cp) !== c.test(cp, ctx))).toEqual([]);
    }
    const byCategory = scopeMatcher({ type: "category", id: "L" }, ctx);
    expect(sample.filter((cp) => byCategory(cp) !== model.name(cp).category.startsWith("L"))).toEqual([]);
  });

  it("orders results by width, introduction, code point and name as the sort options describe", () => {
    const criteria: Criteria = { query: "", versionId: latestId, fontId: "default", compareId: null, status: "all", diff: "all", scope: { type: "all" }, provider: "any", ink: "any", web: "any", overrides: "any", width: null, categories: [], since: null, sort: "relevance" };
    const adv = (cp: number) => model.support(cp, latestId, "default").mapping?.advance ?? -1;
    // Unmapped code points have no width; they sort last whichever way widths run.
    const widthKey = (cp: number) => (adv(cp) < 0 ? Infinity : adv(cp));
    const widest = computeResults(model, { ...criteria, sort: "width-desc" }).cps;
    expect(outOfOrder(widest, (a, b) => adv(b) - adv(a) || a - b)).toBe(0);
    const narrowest = computeResults(model, { ...criteria, sort: "width-asc" }).cps;
    expect(outOfOrder(narrowest, (a, b) => widthKey(a) - widthKey(b) || a - b)).toBe(0);

    const oldest = model.oldestIndexes("default");
    const rank = (cp: number) => (oldest[cp] >= 0 ? oldest[cp] : 1e9);
    const newest = computeResults(model, { ...criteria, sort: "newest" }).cps;
    expect(outOfOrder(newest, (a, b) => rank(a) - rank(b) || a - b)).toBe(0);
    const earliest = computeResults(model, { ...criteria, sort: "oldest" }).cps;
    const earliestRank = (cp: number) => (oldest[cp] >= 0 ? -oldest[cp] : 1e9);
    expect(outOfOrder(earliest, (a, b) => earliestRank(a) - earliestRank(b) || a - b)).toBe(0);

    const codeAsc = computeResults(model, { ...criteria, sort: "code-asc" }).cps;
    const codeDesc = computeResults(model, { ...criteria, sort: "code-desc" }).cps;
    expect(outOfOrder(codeAsc, (a, b) => a - b)).toBe(0);
    expect(outOfOrder(codeDesc, (a, b) => b - a)).toBe(0);

    const nameOf = (cp: number) => model.name(cp).name;
    const named = computeResults(model, { ...criteria, sort: "name-asc" }).cps;
    expect(outOfOrder(named, (a, b) => (nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : a - b))).toBe(0);
    const namedDesc = computeResults(model, { ...criteria, sort: "name-desc" }).cps;
    expect(outOfOrder(namedDesc, (a, b) => (nameOf(a) < nameOf(b) ? 1 : nameOf(a) > nameOf(b) ? -1 : a - b))).toBe(0);

    expect([...widest].sort((a, b) => a - b)).toEqual([...named].sort((a, b) => a - b));
  });
});

/** A 14×16 Unifont hex box: solid frame and bars, blank top and bottom rows, digits cut out as holes. */
function hexBox(holes: [number, number][]) {
  const w = 14;
  const h = 16;
  const bits = new Uint8Array(w * h);
  for (let y = 1; y <= 14; y++) bits.fill(1, y * w, y * w + w);
  for (const [x, y] of holes) bits[y * w + x] = 0;
  return { w, h, bits, scale: 0.5, ascent: 7, advance: 8 };
}

describe("fallback boxes and the filter engine", () => {
  const latestId = model.versions[0].id;
  const criteria: Criteria = { query: "", versionId: latestId, fontId: "default", compareId: null, status: "supported", diff: "all", scope: { type: "all" }, provider: "any", ink: "any", web: "any", overrides: "any", width: null, categories: [], since: null, sort: "relevance" };
  const advance = (cp: number) => model.support(cp, latestId, "default").mapping!.advance;

  it("recognises the hex-box placeholder by its shape, whatever the digits", () => {
    const digits = [[3, 2], [3, 3], [3, 4], [6, 2], [6, 3], [6, 4], [9, 10], [9, 11], [9, 12], [12, 10], [12, 11], [12, 12]] as [number, number][];
    expect(isFallbackBox(hexBox(digits))).toBe(true);
    expect(isFallbackBox(hexBox([]))).toBe(false);
    expect(isFallbackBox(hexBox([[3, 2]]))).toBe(false);
    const solid = { ...hexBox([]), h: 16, bits: new Uint8Array(14 * 16).fill(1) };
    expect(isFallbackBox(solid)).toBe(false);
  });

  it("recognises the 16-pixel and thick-frame boxes from real Unifont glyphs, and not an emoji with a similar frame", () => {
    // Rows copied from U+3040 (blank outer columns from the 16-pixel override), U+FDD0 (thick noncharacter frame)
    // and U+1F309 BRIDGE AT NIGHT (a real emoji, solid outer rows but no solid side columns).
    const bitmap = (rows: string[]) => ({ w: 16, h: 16, bits: Uint8Array.from(rows.join("").split(""), (c) => (c === "#" ? 1 : 0)), scale: 0.5, ascent: 7, advance: 9 });
    const inset = [
      "................", ".##############.", ".##...####..###.", ".#####.##.##.##.", ".###...##.##.##.", ".#####.##.##.##.", ".##...####..###.", ".##############.",
      ".##############.", ".##.##.###..###.", ".##.##.##.##.##.", ".##....##.##.##.", ".#####.##.##.##.", ".#####.###..###.", ".##############.", "................",
    ];
    const thick = [
      "################", "################", "###....##...####", "###.#####.##.###", "###...###.##.###", "###.#####.##.###", "###.#####...####", "################",
      "################", "###...####..####", "###.##.##.##.###", "###.##.##.##.###", "###.##.##.##.###", "###...####..####", "################", "################",
    ];
    const bridge = [
      "################", "################", "######.######.##", "##.#############", "#########.######", "################", "####.#######.###", "################",
      "################", "################", "#..............#", "#...##....##...#", "#..####..####..#", "#..####..####..#", "################", "################",
    ];
    expect(isFallbackBox(bitmap(inset))).toBe(true);
    expect(isFallbackBox(bitmap(thick))).toBe(true);
    expect(isFallbackBox(bitmap(bridge))).toBe(false);
    // The divider must be solid across both middle rows, so a box with a gap in row 8 is not a placeholder.
    const gapped = inset.map((row, y) => (y === 8 ? ".##.##.##.##.##." : row));
    expect(isFallbackBox(bitmap(gapped))).toBe(false);
  });

  it("classifies placeholders as fallback and designed glyphs as supported", () => {
    expect(model.support(0x1249, latestId, "default").state).toBe("fallback");
    expect(model.support(0x3040, latestId, "default").state).toBe("fallback");
    expect(model.support(0xfdd0, latestId, "default").state).toBe("fallback");
    expect(model.support(0x41, latestId, "default").state).toBe("supported");
    expect(model.support(0x2603, latestId, "default").state).toBe("supported");
    // Designed Unifont glyphs that look boxed: a CJK ideograph, a tag label, and an emoji.
    expect(model.support(0x3897, latestId, "default").state).toBe("supported");
    expect(model.support(0xe007f, latestId, "default").state).toBe("supported");
    expect(model.support(0x1f309, latestId, "default").state).toBe("supported");
    // More placeholder variants: unassigned slots in the CJK compatibility block, drawn as 16-pixel boxes ...
    for (const cp of [0xfa6e, 0xfa6f, 0xfada, 0xfae8, 0xfaff]) expect(model.support(cp, latestId, "default").state).toBe("fallback");
    // ... and designed glyphs with frames, pips or squares that must never be flagged.
    for (const cp of [0x1f170, 0x1f18a, 0x1f18c, 0x1f190, 0x1f196, 0x1f1a5, 0x1f1e7, 0x1f1e9, 0x1f06c, 0x1f3b0, 0x1f7e6, 0x1fbc4])
      expect(model.support(cp, latestId, "default").state).toBe("supported");
  });

  it("hides placeholders by default and lists them under their own status", () => {
    expect(computeResults(model, criteria).cps).not.toContain(0x1249);
    const boxes = computeResults(model, { ...criteria, status: "fallback" }).cps;
    expect(boxes).toContain(0x1249);
    expect(boxes.every((c) => model.support(c, latestId, "default").state === "fallback")).toBe(true);
  });

  it("keeps facet counts consistent with the list they describe", () => {
    const supported = computeResults(model, criteria);
    expect(supported.facets.status.supported).toBe(supported.cps.length);
    expect(Object.values(supported.facets.categories).reduce((a, b) => a + b, 0)).toBe(supported.cps.length);

    const all = computeResults(model, { ...criteria, status: "all" });
    expect(all.cps.length).toBe(all.facets.status.all);
    expect(all.facets.status.supported + all.facets.status.fallback + all.facets.status.unsupported + all.facets.status.unknown).toBe(all.facets.status.all);
    expect(all.hidden).toBe(0);
    expect(supported.hidden).toBe(all.cps.length - supported.cps.length);
  });

  it("filters by whole-pixel width and agrees with the histogram", () => {
    const all = computeResults(model, { ...criteria, status: "all" });
    const inRange = computeResults(model, { ...criteria, status: "all", width: { min: 5, max: 8 } });
    expect(inRange.cps.every((c) => Math.floor(advance(c)) >= 5 && Math.floor(advance(c)) <= 8)).toBe(true);
    expect(inRange.cps.length).toBe(all.facets.widths.slice(5, 9).reduce((a, b) => a + b, 0));
    const open = computeResults(model, { ...criteria, status: "all", width: { min: 11, max: null } });
    expect(open.cps.every((c) => Math.floor(advance(c)) >= 11)).toBe(true);
  });

  it("filters by character class and by introduction version", () => {
    const letters = computeResults(model, { ...criteria, status: "all", categories: ["L"] });
    expect(letters.cps.length).toBeGreaterThan(0);
    expect(letters.cps.every((c) => categoryGroup(model.category(c)) === "L")).toBe(true);

    const since = model.versions[10].id;
    const index = model.versions.findIndex((v) => v.id === since);
    const introduced = computeResults(model, { ...criteria, status: "all", since });
    const oldest = model.oldestIndexes("default");
    expect(introduced.cps.length).toBeGreaterThan(0);
    expect(introduced.cps.every((c) => oldest[c] >= 0 && oldest[c] <= index)).toBe(true);
  });

  it("picks the nearest release whose font data differs for Compare", () => {
    const picked = model.nearestOtherProfile(latestId)!;
    const profile = model.version(latestId)!.profile;
    expect(model.version(picked)!.profile).not.toBe(profile);
    const distance = model.versions.findIndex((v) => v.id === picked);
    expect(model.versions.slice(1, distance).every((v) => v.profile === profile)).toBe(true);
  });
});

describe("writing systems", () => {
  const latestId = model.versions[0].id;
  const base: Criteria = { query: "", versionId: latestId, fontId: "default", compareId: null, status: "all", diff: "all", scope: { type: "all" }, provider: "any", ink: "any", web: "any", overrides: "any", width: null, categories: [], since: null, sort: "relevance" };
  const scriptOf = scriptIndex(model.data.blocks);
  const idOf = (cp: number) => (scriptOf[cp] ? SCRIPT_GROUPS[scriptOf[cp] - 1].id : null);

  it("assigns language blocks to a writing system and leaves symbols and numbers out", () => {
    expect(idOf(0x4e00)).toBe("han");
    expect(idOf(0x3042)).toBe("kana");
    expect(idOf(0xac00)).toBe("hangul");
    expect(idOf(0x0e01)).toBe("southeast-asian");
    expect(idOf(0x0627)).toBe("middle-east");
    expect(idOf(0x0416)).toBe("cyrillic");
    expect(idOf(0x0041)).toBe("latin");
    expect(idOf(0x2603)).toBeNull();
    expect(idOf(0x1f600)).toBeNull();
    expect(idOf(0x2211)).toBeNull();
  });

  it("hides a writing system and keeps every facet consistent with that choice", () => {
    const all = computeResults(model, base);
    const han = all.cps.filter((cp) => idOf(cp) === "han");
    expect(han.length).toBeGreaterThan(1000);
    expect(all.facets.scripts.han).toBe(han.length);

    const hidden = computeResults(model, { ...base, hideScripts: ["han"] });
    expect(hidden.cps.some((cp) => idOf(cp) === "han")).toBe(false);
    expect(hidden.cps).toContain(0x41);
    expect(hidden.cps.length).toBe(all.cps.length - han.length);
    // The script facet ignores its own choice; the other facets respect it.
    expect(hidden.facets.scripts.han).toBe(han.length);
    expect(hidden.facets.scripts.latin).toBe(all.facets.scripts.latin);
    expect(hidden.facets.status.all).toBe(all.facets.status.all - han.length);
    const hanLetters = han.filter((cp) => categoryGroup(model.category(cp)) === "L").length;
    expect(hidden.facets.categories.L).toBe(all.facets.categories.L - hanLetters);
  });
});

describe("copy values", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("escapes supplementary characters as surrogate pairs", () => {
    expect(javaEscape("😀")).toBe("\\uD83D\\uDE00");
    const f = Object.fromEntries(formats(0x1f600).map((x) => [x.id, x.value]));
    expect(f).toMatchObject({ char: "😀", code: "U+1F600", js: "\\u{1F600}", python: "\\U0001F600", html: "&#x1F600;", utf8: "F0 9F 98 80" });
    expect(JSON.parse(f.tellraw.slice("/tellraw @a ".length)).text).toBe("😀");
  });

  it("offers a provider snippet for private-use characters", () => {
    const snippet = formats(0xe000).find((f) => f.id === "provider")!.value;
    expect(JSON.parse(snippet).chars[0]).toBe("\ue000");
  });

  it("uses the clipboard API, then falls back to execCommand", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("☃")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("☃");

    const area = { value: "", style: {}, setAttribute() {}, select() {}, remove() {} };
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    vi.stubGlobal("document", { activeElement: null, createElement: () => area, body: { appendChild() {} }, execCommand: () => true });
    expect(await copyText("★")).toBe(true);
    expect(area.value).toBe("★");
  });
});

// Network test against Mojang's servers: LIVE=1 npm test
describe.runIf(process.env.LIVE)("live assets", () => {
  it("range-fetches and verifies each profile's ascii.png", async () => {
    const { fetchEntry } = await import("../src/lib/assets");
    for (const p of model.data.profiles) {
      const data = await fetchEntry(p, "assets/minecraft/textures/font/ascii.png");
      expect(Array.from(data.subarray(1, 4))).toEqual([80, 78, 71]);
    }
  }, 60_000);
});
