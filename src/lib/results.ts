/** Pure query → ordered code point list, plus the facet counts the filter panel shows. */
import { diffIn, mappingIn, providerLabel, stateIn, type CatalogModel, type Difference, type Lookup, type SupportState } from "./catalog";
import { CATEGORY_GROUPS, WIDTH_BINS, categoryGroup, isWidthActive, type CategoryGroup, type Choice, type InkChoice, type WidthRange } from "./filters";
import { SCRIPT_GROUPS, scriptIndex, type ScriptId } from "./scripts";
import { scopeMatcher, type Scope } from "./scopes";
import { parseQuery, textSearch } from "./search";
import type { FontId } from "./types";

export type { Choice, InkChoice, WidthRange } from "./filters";

export type StatusFilter = SupportState | "all";
export type DiffFilter = "differences" | Exclude<Difference, "same" | "unknown"> | "all";
export type Sort =
  | "relevance"
  | "code-asc"
  | "code-desc"
  | "name-asc"
  | "name-desc"
  | "width-asc"
  | "width-desc"
  | "newest"
  | "oldest"
  | "category";

export interface Criteria {
  query: string;
  versionId: string;
  fontId: FontId;
  compareId: string | null;
  status: StatusFilter;
  diff: DiffFilter;
  scope: Scope;
  /** provider label, or "any" */
  provider: string;
  favoriteCps?: readonly number[];
  ink: InkChoice;
  /** yes: a Google web font covers it. */
  web: Choice;
  /** yes: a later provider in the same font also defines it. */
  overrides: Choice;
  width: WidthRange | null;
  /** Empty means every group. */
  categories: readonly CategoryGroup[];
  /** Version id. Keeps code points whose first appearance is this version or newer. */
  since: string | null;
  /** Writing systems to leave out. Empty or missing means none. */
  hideScripts?: readonly ScriptId[];
  sort: Sort;
}

/** Counts for each filter option. A facet ignores its own selection and respects every other one. */
export interface Facets {
  status: Record<StatusFilter, number>;
  categories: Record<CategoryGroup, number>;
  scripts: Record<ScriptId, number>;
  ink: Record<InkChoice, number>;
  web: Record<Choice, number>;
  overrides: Record<Choice, number>;
  /** widths[n] counts code points whose advance rounds down to n; the last bin holds everything wider. */
  widths: number[];
}

export interface Results {
  cps: number[];
  /** True when the user named specific code points: filters are bypassed. */
  exact: boolean;
  /** Per-difference totals before the difference filter is applied. */
  diffCounts?: Record<"added" | "removed" | "changed", number>;
  /** Matches that only the status filter removed. */
  hidden: number;
  facets: Facets;
}

const emptyFacets = (): Facets => ({
  status: { all: 0, supported: 0, fallback: 0, unsupported: 0, unknown: 0 },
  categories: Object.fromEntries(CATEGORY_GROUPS.map((g) => [g.id, 0])) as Record<CategoryGroup, number>,
  scripts: Object.fromEntries(SCRIPT_GROUPS.map((g) => [g.id, 0])) as Record<ScriptId, number>,
  ink: { any: 0, ink: 0, blank: 0 },
  web: { any: 0, yes: 0, no: 0 },
  overrides: { any: 0, yes: 0, no: 0 },
  widths: new Array<number>(WIDTH_BINS).fill(0),
});

export function computeResults(model: CatalogModel, c: Criteria): Results {
  const q = parseQuery(c.query);
  if (q.kind === "exact") {
    const extra = q.alsoText ? textSearch(model, q.alsoText).filter((cp) => !q.cps.includes(cp)) : [];
    return { cps: [...q.cps, ...extra], exact: !q.alsoText, hidden: 0, facets: emptyFacets() };
  }

  let base: number[];
  if (q.kind === "text") base = textSearch(model, q.text);
  else if (q.kind === "range") {
    // Small ranges list every slot, so holes are visible.
    base = q.to - q.from < 8192 ? Array.from({ length: q.to - q.from + 1 }, (_, i) => q.from + i) : model.universe().filter((cp) => cp >= q.from && cp <= q.to);
  } else if (c.scope.type === "favorites") base = [...(c.favoriteCps ?? [])];
  else base = model.universe();

  // Resolve the version, comparison and provider once; the per-code-point loop below then needs no lookups by name.
  const primary = model.lookup(c.versionId, c.fontId);
  const compare = c.compareId ? model.lookup(c.compareId, c.fontId) : undefined;
  const font = model.font(c.versionId, c.fontId);
  const providers = c.provider === "any" ? undefined : new Set((font?.providers ?? []).flatMap((_, i) => (providerLabel(font!, i) === c.provider ? [i] : [])));
  const inScopeOf = scopeMatcher(c.scope, { model, versionId: c.versionId, fontId: c.fontId, favorites: new Set(c.favoriteCps ?? []) });
  const sinceIndex = c.since === null ? -1 : model.versions.findIndex((v) => v.id === c.since);
  const oldest = sinceIndex >= 0 ? model.oldestIndexes(c.fontId) : undefined;
  const widthOn = isWidthActive(c.width);
  const wMin = c.width?.min ?? -Infinity;
  const wMax = c.width?.max ?? Infinity;
  const categories = c.categories.length ? new Set(c.categories) : undefined;
  // Writing system per code point (0 = none), and which groups are hidden, indexed the same way.
  const scriptOf = scriptIndex(model.data.blocks);
  const hiddenScript = new Uint8Array(SCRIPT_GROUPS.length + 1);
  for (const id of c.hideScripts ?? []) {
    const g = SCRIPT_GROUPS.findIndex((s) => s.id === id);
    if (g >= 0) hiddenScript[g + 1] = 1;
  }
  const counts = compare ? { added: 0, removed: 0, changed: 0 } : undefined;
  const facets = emptyFacets();

  const cps: number[] = [];
  let hidden = 0;
  for (const cp of base) {
    if (!inScopeOf(cp)) continue;
    const mapping = mappingIn(primary, cp);
    if (providers && !(mapping && providers.has(mapping.provider))) continue;

    const state = stateIn(primary, cp, mapping);
    const overridden = !!mapping && mapping.shadowed !== 0;
    const webCovered = model.inWebFont(cp);
    const group = categoryGroup(model.category(cp));

    // Every filter except status, one flag each. Facets combine these flags with one dimension left out.
    const okSince = !oldest || (oldest[cp] >= 0 && oldest[cp] <= sinceIndex);
    // Widths are whole GUI pixels, the same bins the histogram shows (a half-pixel advance counts as its floor).
    const okWidth = !widthOn || (!!mapping && Math.floor(mapping.advance) >= wMin && Math.floor(mapping.advance) <= wMax);
    const okInk = c.ink === "any" || (!!mapping && (c.ink === "blank") === mapping.blank);
    const okWeb = c.web === "any" || (c.web === "yes") === webCovered;
    const okOver = c.overrides === "any" || (!!mapping && (c.overrides === "yes") === overridden);
    const okCat = !categories || categories.has(group);
    const script = scriptOf[cp];
    const okScript = !hiddenScript[script];

    let okStatus: boolean;
    if (compare) {
      const d = diffIn(primary, compare, cp);
      const othersPass = okSince && okWidth && okInk && okWeb && okOver && okCat && okScript;
      if (othersPass && (d === "added" || d === "removed" || d === "changed")) counts![d]++;
      if (c.diff === "differences") okStatus = d !== "same" && d !== "unknown";
      else if (c.diff === "all") okStatus = state === "supported" || stateIn(compare, cp) === "supported";
      else okStatus = d === c.diff;
    } else okStatus = c.status === "all" || state === c.status;

    // Facet totals. Each facet leaves out its own dimension and keeps all the others.
    if (okSince && okWidth && okInk && okWeb && okOver && okCat && okScript) {
      facets.status.all++;
      facets.status[state]++;
    }
    if (okSince && okWidth && okInk && okWeb && okOver && okStatus && okScript) facets.categories[group]++;
    if (script && okSince && okWidth && okInk && okWeb && okOver && okCat && okStatus) facets.scripts[SCRIPT_GROUPS[script - 1].id]++;
    if (okSince && okWidth && okWeb && okOver && okCat && okStatus && okScript) {
      facets.ink.any++;
      if (mapping) facets.ink[mapping.blank ? "blank" : "ink"]++;
    }
    if (okSince && okWidth && okInk && okOver && okCat && okStatus && okScript) {
      facets.web.any++;
      facets.web[webCovered ? "yes" : "no"]++;
    }
    if (okSince && okWidth && okInk && okWeb && okCat && okStatus && okScript) {
      facets.overrides.any++;
      if (mapping) facets.overrides[overridden ? "yes" : "no"]++;
    }
    if (mapping && okSince && okInk && okWeb && okOver && okCat && okStatus && okScript) {
      facets.widths[Math.min(WIDTH_BINS - 1, Math.max(0, Math.floor(mapping.advance)))]++;
    }

    const others = okSince && okWidth && okInk && okWeb && okOver && okCat && okScript;
    if (!others) continue;
    if (!okStatus) {
      if (!compare) hidden++;
      continue;
    }
    cps.push(cp);
  }

  return { cps: sortCps(model, cps, c, primary, oldest), exact: false, diffCounts: counts, hidden, facets };
}

function sortCps(model: CatalogModel, cps: number[], c: Criteria, primary: Lookup, oldest: Int32Array | undefined): number[] {
  switch (c.sort) {
    case "relevance":
      return cps;
    case "code-asc":
      return Array.from(Int32Array.from(cps).sort());
    case "code-desc":
      return Array.from(Int32Array.from(cps).sort()).reverse();
    case "name-asc":
    case "name-desc": {
      const names = cps.map((cp) => model.name(cp).name);
      const sign = c.sort === "name-asc" ? 1 : -1;
      const order = cps.map((_, i) => i).sort((i, j) => sign * (names[i] < names[j] ? -1 : names[i] > names[j] ? 1 : 0) || cps[i] - cps[j]);
      return order.map((i) => cps[i]);
    }
    case "width-asc":
      // Unmapped code points sort last in both directions.
      return orderByRank(
        cps,
        cps.map((cp) => {
          const m = mappingIn(primary, cp);
          return m ? Math.round(m.advance * 2) : -1;
        }),
        false,
        true,
      );
    case "width-desc":
      return orderByRank(
        cps,
        cps.map((cp) => {
          const m = mappingIn(primary, cp);
          return m ? Math.round(m.advance * 2) : -1;
        }),
        true,
        true,
      );
    case "newest":
    case "oldest": {
      // Rank by the oldest version that still defines the glyph: a smaller index means a newer release.
      const index = oldest ?? model.oldestIndexes(c.fontId);
      const rank = cps.map((cp) => (index[cp] >= 0 ? index[cp] : -1));
      if (c.sort === "newest") return orderByRank(cps, rank.map((r) => (r < 0 ? 1e9 : r)), false, false);
      return orderByRank(cps, rank, true, true);
    }
    case "category": {
      const categories = cps.map((cp) => model.category(cp));
      const order = cps.map((_, i) => i).sort((i, j) => (categories[i] < categories[j] ? -1 : categories[i] > categories[j] ? 1 : cps[i] - cps[j]));
      return order.map((i) => cps[i]);
    }
  }
}

/**
 * Code points ordered by rank, then by code point. Typed keys make the sort native.
 * With `unmappedLast`, a rank of -1 always sorts after real ranks, whichever way the sort runs.
 */
function orderByRank(cps: number[], rank: number[], descending: boolean, unmappedLast = false): number[] {
  const K = 0x110000;
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rank) {
    if (r < lo) lo = r;
    if (r > hi) hi = r;
  }
  if (!rank.every((r) => Number.isInteger(r)) || (hi - lo + 1) * K > Number.MAX_SAFE_INTEGER) {
    const sign = descending ? -1 : 1;
    return cps.map((_, i) => i).sort((i, j) => sign * (rank[i] - rank[j]) || cps[i] - cps[j]).map((i) => cps[i]);
  }
  const keys = new Float64Array(cps.length);
  for (let i = 0; i < cps.length; i++) {
    const r = rank[i];
    // Steps run 0..hi-lo in sort order; one more than the largest step puts a missing rank after everything.
    const step = unmappedLast && r < 0 ? hi - lo + 1 : descending ? hi - r : r - lo;
    keys[i] = step * K + cps[i];
  }
  keys.sort();
  return Array.from(keys, (k) => ((k % K) + K) % K);
}
