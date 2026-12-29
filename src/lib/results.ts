/** Pure query → ordered code point list. */
import { diffIn, mappingIn, providerLabel, stateIn, type CatalogModel, type Difference } from "./catalog";
import { scopeMatcher, type Scope } from "./scopes";
import { parseQuery, textSearch } from "./search";
import type { FontId } from "./types";

export type StatusFilter = "supported" | "unsupported" | "unknown" | "all";
export type DiffFilter = "differences" | Exclude<Difference, "same" | "unknown"> | "all";
export type Sort = "relevance" | "code" | "name" | "width" | "newest";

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
  trait: "any" | "blank" | "combining" | "wide" | "noweb";
  sort: Sort;
}

export interface Results {
  cps: number[];
  /** True when the user named specific code points: filters are bypassed. */
  exact: boolean;
  /** Per-difference totals before the difference filter is applied. */
  diffCounts?: Record<"added" | "removed" | "changed", number>;
  /** Matches that only the support filter removed. */
  hidden: number;
}

export function computeResults(model: CatalogModel, c: Criteria): Results {
  const q = parseQuery(c.query);
  if (q.kind === "exact") {
    const extra = q.alsoText ? textSearch(model, q.alsoText).filter((cp) => !q.cps.includes(cp)) : [];
    return { cps: [...q.cps, ...extra], exact: !q.alsoText, hidden: 0 };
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
  const counts = compare ? { added: 0, removed: 0, changed: 0 } : undefined;

  let hidden = 0;
  let cps = base.filter((cp) => {
    if (!inScopeOf(cp)) return false;
    const mapping = mappingIn(primary, cp);
    if (providers && !(mapping && providers.has(mapping.provider))) return false;
    if (c.trait === "blank" && !mapping?.blank) return false;
    if (c.trait === "wide" && !((mapping?.advance ?? 0) > 9)) return false;
    if (c.trait === "combining" && model.category(cp)[0] !== "M") return false;
    if (c.trait === "noweb" && model.inWebFont(cp)) return false;
    const state = stateIn(primary, cp, mapping);
    if (compare) {
      const d = diffIn(primary, compare, cp);
      if (d === "added" || d === "removed" || d === "changed") counts![d]++;
      if (c.diff === "differences") return d !== "same" && d !== "unknown";
      if (c.diff !== "all") return d === c.diff;
      return state === "supported" || stateIn(compare, cp) === "supported";
    }
    const keep = c.status === "all" || state === c.status;
    if (!keep) hidden++;
    return keep;
  });

  if (c.sort === "code" && q.kind === "text") cps = Array.from(Int32Array.from(cps).sort());
  else if (c.sort === "name") {
    const names = cps.map((cp) => model.name(cp).name);
    const order = cps.map((_, i) => i).sort((i, j) => (names[i] < names[j] ? -1 : names[i] > names[j] ? 1 : cps[i] - cps[j]));
    cps = order.map((i) => cps[i]);
  } else if (c.sort === "width") {
    cps = orderByRank(
      cps,
      cps.map((cp) => mappingIn(primary, cp)?.advance ?? -1),
      true,
    );
  } else if (c.sort === "newest") {
    // Rank by the newest version that still defines the glyph; undefined sorts last.
    const oldest = model.oldestIndexes(c.fontId);
    cps = orderByRank(
      cps,
      cps.map((cp) => (oldest[cp] >= 0 ? oldest[cp] : 1e9)),
      false,
    );
  }
  return { cps, exact: false, diffCounts: counts, hidden };
}

/** Code points ordered by rank (highest first when descending), then by code point. Typed keys make the sort native. */
function orderByRank(cps: number[], rank: number[], descending: boolean): number[] {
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
  for (let i = 0; i < cps.length; i++) keys[i] = (descending ? hi - rank[i] : rank[i] - lo) * K + cps[i];
  keys.sort();
  return Array.from(keys, (k) => k % K);
}
