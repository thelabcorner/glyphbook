import { Columns2, Grid3x3, Info, List, Menu, Moon, MousePointerClick, Search, Sun, TextCursorInput, X } from "lucide-react";
import { ActiveFilters, FilterPanel, PANEL_DEFAULTS, SortMenu, StatusControl, type FilterValues } from "./FilterBar";
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { loadLocalJar, retryAssets } from "@/lib/assets";
import { hex, providerLabel, uplus, type CatalogModel } from "@/lib/catalog";
import { copyText } from "@/lib/clipboard";
import { charOf, javaEscape } from "@/lib/formats";
import { CATEGORY_GROUPS, type CategoryGroup, type Choice, type InkChoice, type WidthRange } from "@/lib/filters";
import { computeResults, type DiffFilter, type Sort, type StatusFilter } from "@/lib/results";
import { SCRIPT_GROUPS, type ScriptId } from "@/lib/scripts";
import { CATEGORIES, COLLECTIONS, COLLECTION_GROUPS, scopeLabel, type Scope } from "@/lib/scopes";
import { FONT_IDS, type FontId } from "@/lib/types";
import { cn } from "@/utils/cn";
import { About } from "./About";
import { Browser, type BrowserHandle, type BrowserProps } from "./Browser";
import { Composer } from "./Composer";
import { AppContext, useAssets } from "./context";
import { Inspector } from "./Inspector";
import type { AppearanceEffect } from "./Appearance";
import { Sidebar } from "./Sidebar";
import { useFavorites } from "./Favorites";
import { Button, Dialog, Kbd, Select, Tip } from "./ui";

const FONT_LABEL: Record<FontId, string> = {
  default: "Default",
  uniform: "Uniform (Force Unicode)",
  alt: "Alt (Galactic)",
  illageralt: "Illageralt",
  pua: "Unifont PUA (opt-in)",
};

const UI_STATE_KEY = "glyphbook.ui.v3";

const STATUSES = ["supported", "fallback", "unsupported", "unknown", "all"] as const;
const CHOICES = ["any", "yes", "no"] as const;
const INKS = ["any", "ink", "blank"] as const;
const SORTS = ["relevance", "code-asc", "code-desc", "name-asc", "name-desc", "width-asc", "width-desc", "newest", "oldest", "category"] as const;
const GROUPS = CATEGORY_GROUPS.map((g) => g.id) as readonly CategoryGroup[];

/** A saved value if it is one of the allowed ones, otherwise the default. */
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed as readonly string[]).includes(value as string) ? (value as T) : fallback;

function sanitizeWidth(value: unknown): WidthRange | null {
  if (!value || typeof value !== "object") return null;
  const { min, max } = value as { min?: unknown; max?: unknown };
  const bound = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 64 ? Math.round(x) : null);
  const lo = bound(min);
  const hi = bound(max);
  if ((lo === null && hi === null) || (lo !== null && hi !== null && lo > hi)) return null;
  return { min: lo, max: hi };
}

/** Sort values saved before sorts had directions. */
const LEGACY_SORT: Record<string, Sort> = { code: "code-asc", name: "name-asc", width: "width-desc", newest: "newest" };
type UiSnapshot = {
  version: 3;
  versionId: string;
  compareId: string | null;
  fontId: FontId;
  selected: number;
  selection: number[];
  selectionAnchor: number | null;
  query: string;
  scope: Scope;
  status: StatusFilter;
  diff: DiffFilter;
  provider: string;
  ink: InkChoice;
  web: Choice;
  overrides: Choice;
  width: WidthRange | null;
  categories: string[];
  hideScripts?: string[];
  since: string | null;
  /** Schema v3 before the filter panel. Read once to migrate, never written. */
  trait?: string;
  sort: Sort;
  view: "grid" | "list";
  clickCopies: boolean;
  dark: boolean;
  glyphColor: string;
  appearanceDraft: string;
  appearanceEffects: AppearanceEffect[];
  appearanceLight: boolean;
  text: string;
  composer: boolean;
  expandedSections: string[];
  sidebarFilter: string;
  scrollPositions: Record<string, number>;
  sidebarScroll: number;
  inspectorScroll: number;
};
const DEFAULT_EXPANDED = [...COLLECTION_GROUPS.map(group => `group:${group.label}`), "categories"];

function initialState(model: CatalogModel, saved: Partial<UiSnapshot>) {
  const p = new URLSearchParams(location.hash.slice(1));
  const v = p.get("v");
  const vs = p.get("vs");
  const f = p.get("f") as FontId;
  const c = parseInt(p.get("c") ?? "", 16);
  const validCp = (cp: unknown): cp is number => Number.isInteger(cp) && Number(cp) >= 0 && Number(cp) <= 0x10ffff;
  const savedScope = saved.scope;
  const scope = savedScope?.type === "all" || savedScope?.type === "favorites" ? savedScope
    : savedScope?.type === "collection" && COLLECTIONS.some(item => item.id === savedScope.id) ? savedScope
    : savedScope?.type === "category" && CATEGORIES.some(([id]) => id === savedScope.id) ? savedScope
    : savedScope?.type === "block" && Number.isInteger(savedScope.id) && savedScope.id >= 0 && savedScope.id < model.data.blocks.length ? savedScope
    : ({ type: "all" } as Scope);
  const selected = p.has("c") && validCp(c) ? c : validCp(saved.selected) ? saved.selected : 0x2603;
  const selection = Array.isArray(saved.selection) ? [...new Set(saved.selection.filter(validCp).slice(0, 512))] : [selected];
  return {
    versionId: v && model.version(v) ? v : saved.versionId && model.version(saved.versionId) ? saved.versionId : model.versions[0].id,
    compareId: p.has("vs") ? (vs && model.version(vs) ? vs : null) : saved.compareId && model.version(saved.compareId) ? saved.compareId : null,
    fontId: p.has("f") && FONT_IDS.includes(f) ? f : saved.fontId && FONT_IDS.includes(saved.fontId) ? saved.fontId : ("default" as FontId),
    selected,
    selection,
    selectionAnchor: validCp(saved.selectionAnchor) ? saved.selectionAnchor : selected,
    scope,
  };
}

const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage may be blocked */
  }
};

function loadUiState(): Partial<UiSnapshot> {
  const raw = stored(UI_STATE_KEY);
  if (raw) {
    try {
      const value = JSON.parse(raw) as Partial<UiSnapshot> & { version?: number };
      if (value.version === 3) return value;
    } catch { /* try the prior schema or defaults */ }
  }
  const previousRaw = stored("glyphbook.ui.v2");
  if (previousRaw) {
    try {
      const previous = JSON.parse(previousRaw) as Record<string, unknown>;
      if (previous.version === 2) return { ...previous, version: 3, composer: true } as Partial<UiSnapshot>;
    } catch { /* corrupted prior schema falls back to defaults */ }
  }
  return {
    view: stored("view") === "list" ? "list" : "grid",
    dark: (stored("theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark",
    glyphColor: stored("glyphColor") ?? undefined,
  };
}

function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, React.ReactNode, string?][] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-7 shrink-0 items-center rounded-md bg-muted p-0.5">
      {options.map(([v, text, title]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value}
          aria-label={title}
          title={title}
          onClick={() => onChange(v)}
          className={cn(
            "flex h-6 items-center gap-1 whitespace-nowrap rounded-[5px] px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5",
            v === value ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function AssetStatus({ model }: { model: CatalogModel }) {
  const a = useAssets();
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const open = async (file?: File) => {
    if (!file) return;
    try {
      const n = await loadLocalJar(file, model);
      setMessage(n ? `${n} textures loaded from ${file.name}` : "No textures in that JAR match the index");
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const text = a.error ?? a.note ?? (a.pending ? `Loading ${a.pending} texture${a.pending > 1 ? "s" : ""} from Mojang…` : message || (a.loaded ? "Textures verified" : "Textures on demand"));
  return (
    <div className="flex min-w-0 items-center gap-1.5" role="status">
      <span className={cn("size-1.5 shrink-0 rounded-full", a.error ? "bg-bad" : a.pending || a.note ? "animate-pulse bg-warn" : "bg-ok")} />
      <span className="truncate">{text}</span>
      {a.error && (
        <>
          <button type="button" className="font-medium text-foreground underline" onClick={retryAssets}>
            Retry
          </button>
          <button type="button" className="whitespace-nowrap font-medium text-foreground underline" onClick={() => input.current?.click()}>
            Open local JAR
          </button>
          <input ref={input} type="file" accept=".jar,.zip" className="hidden" onChange={(e) => open(e.target.files?.[0])} />
        </>
      )}
    </div>
  );
}

type VersionOption = { value: string; label: string; detail: string };

type HeaderControlsProps = {
  model: CatalogModel;
  versionId: string;
  fontId: FontId;
  compareId: string | null;
  fonts: FontId[];
  versionOptions: VersionOption[];
  dark: boolean;
  onVersion: (id: string) => void;
  onFont: (font: FontId) => void;
  onCompare: (id: string | null) => void;
  onOpenAbout: () => void;
  onToggleDark: () => void;
};

// Version, font, compare and info/theme controls. Memoized so keystrokes in the search box do not
// re-render the Radix selects: a closed Select still mounts every one of its options.
const HeaderControls = memo(function HeaderControls({ model, versionId, fontId, compareId, fonts, versionOptions, dark, onVersion, onFont, onCompare, onOpenAbout, onToggleDark }: HeaderControlsProps) {
  return (
    <>
      <div className="order-2 flex w-full flex-wrap items-center gap-2 md:order-none md:ml-auto md:w-auto md:flex-nowrap">
        <Select label="Minecraft version" prefix="Java" value={versionId} onChange={onVersion} options={versionOptions} />
        <Select label="Font" value={fontId} onChange={(v) => onFont(v as FontId)} options={fonts.map((f) => ({ value: f, label: FONT_LABEL[f] }))} className="max-w-36" />
        {compareId ? (
          <div className="flex items-center">
            <Select label="Compare with version" prefix="vs" value={compareId} onChange={onCompare} options={versionOptions} />
            <Button variant="ghost" size="icon" onClick={() => onCompare(null)} aria-label="Stop comparing">
              <X />
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            onClick={() => onCompare(model.nearestOtherProfile(versionId) ?? versionId)}
          >
            <Columns2 /> Compare
          </Button>
        )}
      </div>
      <div className="order-1 flex items-center md:order-none">
        <Tip label="Shortcuts & method">
          <Button variant="ghost" size="icon" onClick={onOpenAbout} aria-label="Shortcuts and method">
            <Info />
          </Button>
        </Tip>
        <Tip label={dark ? "Light theme" : "Dark theme"}>
          <Button variant="ghost" size="icon" onClick={onToggleDark} aria-label="Toggle theme">
            {dark ? <Sun /> : <Moon />}
          </Button>
        </Tip>
      </div>
    </>
  );
});

export function Explorer({ model }: { model: CatalogModel }) {
  const favorites = useFavorites();
  const [saved] = useState<Partial<UiSnapshot>>(() => loadUiState());
  const init = useMemo(() => initialState(model, saved), [model, saved]);
  const [versionId, setVersionId] = useState(init.versionId);
  const [compareId, setCompareId] = useState(init.compareId);
  const [fontId, setFontId] = useState<FontId>(init.fontId);
  const [selected, setSelected] = useState<number | null>(init.selected);
  const [selectedCps, setSelectedCps] = useState<number[]>(init.selection);
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(init.selectionAnchor);
  const [glyphColor, setGlyphColor] = useState(() => saved.glyphColor && /^#[0-9a-f]{6}$/i.test(saved.glyphColor) ? saved.glyphColor.toLowerCase() : stored("glyphColor") && /^#[0-9a-f]{6}$/i.test(stored("glyphColor")!) ? stored("glyphColor")!.toLowerCase() : "#ffffff");
  const [appearanceDraft, setAppearanceDraft] = useState(() => typeof saved.appearanceDraft === "string" && saved.appearanceDraft.length <= 32 ? saved.appearanceDraft : glyphColor);
  const [appearanceEffects, setAppearanceEffects] = useState<AppearanceEffect[]>(() => Array.isArray(saved.appearanceEffects) ? saved.appearanceEffects.filter((x): x is AppearanceEffect => ["bold", "italic", "underlined", "strikethrough", "obfuscated"].includes(x)) : []);
  const [appearanceLight, setAppearanceLight] = useState(() => saved.appearanceLight === true);
  const [query, setQuery] = useState(() => typeof saved.query === "string" ? saved.query.slice(0, 512) : "");
  const [scope, setScope] = useState<Scope>(init.scope);
  const [status, setStatus] = useState<StatusFilter>(() => oneOf(saved.status, STATUSES, "supported"));
  const [diff, setDiff] = useState<DiffFilter>(() => ["differences", "added", "removed", "changed", "all"].includes(saved.diff ?? "") ? saved.diff! : "differences");
  const [provider, setProvider] = useState(() => typeof saved.provider === "string" ? saved.provider : "any");
  // Schema v3 had one "trait" choice. Its values map onto the first-class filters below.
  const legacyTrait = typeof saved.trait === "string" ? saved.trait : undefined;
  const [ink, setInk] = useState<InkChoice>(() => oneOf(saved.ink, INKS, legacyTrait === "blank" ? "blank" : "any"));
  const [web, setWeb] = useState<Choice>(() => oneOf(saved.web, CHOICES, legacyTrait === "noweb" ? "no" : "any"));
  const [overrides, setOverrides] = useState<Choice>(() => oneOf(saved.overrides, CHOICES, "any"));
  const [width, setWidth] = useState<WidthRange | null>(() => sanitizeWidth(saved.width) ?? (legacyTrait === "wide" ? { min: 10, max: null } : null));
  const [categories, setCategories] = useState<CategoryGroup[]>(() => {
    if (Array.isArray(saved.categories)) return saved.categories.filter((g): g is CategoryGroup => GROUPS.includes(g as CategoryGroup));
    return legacyTrait === "combining" ? ["M"] : [];
  });
  const [hideScripts, setHideScripts] = useState<ScriptId[]>(() =>
    Array.isArray(saved.hideScripts) ? saved.hideScripts.filter((id): id is ScriptId => SCRIPT_GROUPS.some((g) => g.id === id)) : [],
  );
  const [since, setSince] = useState<string | null>(() => (typeof saved.since === "string" && model.version(saved.since) ? saved.since : null));
  const [sort, setSort] = useState<Sort>(() => {
    const raw = typeof saved.sort === "string" ? (LEGACY_SORT[saved.sort] ?? saved.sort) : undefined;
    return oneOf(raw, SORTS, "relevance");
  });
  const filterValues: FilterValues = useMemo(
    () => ({ status, ink, web, overrides, width, categories, hideScripts, since, provider, sort }),
    [status, ink, web, overrides, width, categories, hideScripts, since, provider, sort],
  );
  const patchFilters = useCallback((patch: Partial<FilterValues>) => {
    if (patch.status !== undefined) setStatus(patch.status);
    if (patch.ink !== undefined) setInk(patch.ink);
    if (patch.web !== undefined) setWeb(patch.web);
    if (patch.overrides !== undefined) setOverrides(patch.overrides);
    if (patch.width !== undefined) setWidth(patch.width);
    if (patch.categories !== undefined) setCategories(patch.categories);
    if (patch.hideScripts !== undefined) setHideScripts(patch.hideScripts);
    if (patch.since !== undefined) setSince(patch.since);
    if (patch.provider !== undefined) setProvider(patch.provider);
    if (patch.sort !== undefined) setSort(patch.sort);
  }, []);
  const [view, setView] = useState<"grid" | "list">(() => saved.view === "list" || (!saved.version && stored("view") === "list") ? "list" : "grid");
  const [clickCopies, setClickCopies] = useState(() => typeof saved.clickCopies === "boolean" ? saved.clickCopies : true);
  const [dark, setDark] = useState(() => typeof saved.dark === "boolean" ? saved.dark : (stored("theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark");
  const [text, setText] = useState(() => typeof saved.text === "string" ? saved.text.slice(0, 20000) : "");
  const [composer, setComposer] = useState(() => typeof saved.composer === "boolean" ? saved.composer : true);
  const knownSections = useMemo(() => new Set([...DEFAULT_EXPANDED, "blocks"]), []);
  const [expandedSections, setExpandedSections] = useState<string[]>(() => {
    const value = Array.isArray(saved.expandedSections) ? saved.expandedSections.filter((x): x is string => typeof x === "string" && knownSections.has(x)) : DEFAULT_EXPANDED;
    return init.scope.type === "block" && !value.includes("blocks") ? [...value, "blocks"] : value;
  });
  const [sidebarFilter, setSidebarFilter] = useState(() => typeof saved.sidebarFilter === "string" ? saved.sidebarFilter.slice(0, 120) : "");
  const [scrollPositions, setScrollPositions] = useState<Record<string, number>>(() => {
    const entries = Object.entries(saved.scrollPositions ?? {}).filter(([key, value]) => typeof key === "string" && Number.isFinite(value) && value >= 0).slice(-80);
    return Object.fromEntries(entries);
  });
  const scrollPositionsRef = useRef(scrollPositions);
  scrollPositionsRef.current = scrollPositions;
  const [sidebarScroll, setSidebarScroll] = useState(() => Number.isFinite(saved.sidebarScroll) ? Math.max(0, saved.sidebarScroll!) : 0);
  const [inspectorScroll, setInspectorScroll] = useState(() => Number.isFinite(saved.inspectorScroll) ? Math.max(0, saved.inspectorScroll!) : 0);
  const [about, setAbout] = useState(false);
  const [nav, setNav] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [toast, setToast] = useState<{ id: number; label: string; value: string; ok: boolean } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const browser = useRef<BrowserHandle>(null);
  const sidebarScroller = useRef<HTMLElement>(null);
  const inspectorScroller = useRef<HTMLElement>(null);
  const panelScrollTimers = useRef<{ sidebar?: number; inspector?: number }>({});
  const pendingPanelScroll = useRef<{ sidebar?: number; inspector?: number }>({});

  useLayoutEffect(() => {
    for (const [element, position] of [[sidebarScroller.current, sidebarScroll], [inspectorScroller.current, inspectorScroll]] as const) {
      if (element?.clientHeight) element.scrollTop = Math.min(position, Math.max(0, element.scrollHeight - element.clientHeight));
    }
  }, []);

  const deferredQuery = useDeferredValue(query);
  const lastDeferredQuery = useRef(deferredQuery);
  // Favorites shape the results only in the Favorites scope, so starring a glyph elsewhere does not recompute them.
  const favoriteCps = scope.type === "favorites" ? favorites.cps : undefined;
  const results = useMemo(
    () => computeResults(model, { query: deferredQuery, versionId, fontId, compareId, status, diff, scope, provider, favoriteCps, ink, web, overrides, width, categories, hideScripts, since, sort }),
    [model, deferredQuery, versionId, fontId, compareId, status, diff, scope, provider, favoriteCps, ink, web, overrides, width, categories, hideScripts, since, sort],
  );

  const scrollKey = useMemo(
    () => JSON.stringify([scope, deferredQuery, versionId, fontId, compareId, status, diff, provider, ink, web, overrides, width, categories, hideScripts, since, sort, view]),
    [scope, deferredQuery, versionId, fontId, compareId, status, diff, provider, ink, web, overrides, width, categories, hideScripts, since, sort, view],
  );
  const rememberScroll = useCallback((key: string, top: number) => {
    const next = { ...scrollPositionsRef.current };
    delete next[key];
    next[key] = Math.max(0, Math.round(top));
    const entries = Object.entries(next);
    scrollPositionsRef.current = entries.length > 80 ? Object.fromEntries(entries.slice(-80)) : next;
    setScrollPositions(scrollPositionsRef.current);
  }, []);
  const rememberPanelScroll = useCallback((panel: "sidebar" | "inspector", top: number) => {
    pendingPanelScroll.current[panel] = Math.max(0, Math.round(top));
    if (panelScrollTimers.current[panel]) clearTimeout(panelScrollTimers.current[panel]);
    panelScrollTimers.current[panel] = window.setTimeout(() => {
      const value = pendingPanelScroll.current[panel];
      if (value !== undefined) {
        if (panel === "sidebar") setSidebarScroll(value);
        else setInspectorScroll(value);
        delete pendingPanelScroll.current[panel];
      }
      delete panelScrollTimers.current[panel];
    }, 180);
  }, []);

  const selectSingle = useCallback((cp: number) => {
    setSelected(cp);
    setSelectedCps([cp]);
    setSelectionAnchor(cp);
  }, []);
  const toggleSelect = useCallback((cp: number) => {
    setSelected(cp);
    setSelectedCps(current => current.includes(cp) ? current.filter(value => value !== cp) : [...current, cp]);
    // A Ctrl/⌘ click is also the pivot for a following additive range. Without
    // moving the anchor here, Ctrl+Shift-click keeps extending from an old
    // single-click anchor and makes disjoint range selection unpredictable.
    setSelectionAnchor(cp);
  }, []);
  const selectRange = useCallback((cp: number, additive = false) => {
    const anchor = selectionAnchor ?? selected ?? cp;
    const from = results.cps.indexOf(anchor);
    const to = results.cps.indexOf(cp);
    const start = from < 0 ? to : from;
    const range = results.cps.slice(Math.min(start, to), Math.max(start, to) + 1);
    setSelected(cp);
    setSelectedCps(current => additive ? [...new Set([...current, ...range])] : range);
    if (selectionAnchor === null) setSelectionAnchor(anchor);
  }, [selectionAnchor, selected, results.cps]);
  const moveFocus = useCallback((cp: number) => setSelected(cp), []);
  const selectAll = useCallback(() => {
    if (!results.cps.length) return;
    const active = selected !== null && results.cps.includes(selected) ? selected : results.cps[0];
    setSelected(active);
    setSelectionAnchor(active);
    setSelectedCps(results.cps);
  }, [results.cps, selected]);
  const collapseSelection = useCallback(() => {
    if (selected !== null) selectSingle(selected);
    else setSelectedCps([]);
  }, [selectSingle, selected]);

  useEffect(() => {
    const available = new Set(results.cps);
    if (selected !== null && !available.has(selected)) {
      const next = results.cps[0] ?? null;
      setSelected(next);
      setSelectionAnchor(next);
    }
    setSelectedCps(current => {
      const next = current.filter(cp => available.has(cp));
      if (next.length) return next;
      const active = selected !== null && available.has(selected) ? selected : results.cps[0];
      return active === undefined ? [] : [active];
    });
    if (selectionAnchor !== null && !available.has(selectionAnchor)) setSelectionAnchor(selected !== null && available.has(selected) ? selected : results.cps[0] ?? null);
  }, [results.cps]);

  const profile = model.profile(versionId)!;
  const fonts = useMemo(() => FONT_IDS.filter((f) => profile.fonts[f] || (compareId && model.profile(compareId)!.fonts[f])), [model, profile, compareId]);
  const providers = useMemo(() => [...new Set((profile.fonts[fontId]?.providers ?? []).map((_, i) => providerLabel(profile.fonts[fontId]!, i)))], [profile, fontId]);

  useEffect(() => {
    if (!fonts.includes(fontId)) setFontId("default");
  }, [fonts, fontId]);
  useEffect(() => {
    if (provider !== "any" && !providers.includes(provider)) setProvider("any");
  }, [providers, provider]);

  // While searching, keep the best match selected so Enter acts on it.
  useEffect(() => {
    if (lastDeferredQuery.current === deferredQuery) return;
    lastDeferredQuery.current = deferredQuery;
    if (deferredQuery && results.cps.length) {
      const first = results.cps[0];
      setSelected(first);
      setSelectedCps([first]);
      setSelectionAnchor(first);
    }
  }, [deferredQuery]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const snapshotJson = useMemo(() => JSON.stringify({
    version: 3,
    versionId,
    compareId,
    fontId,
    selected: selected ?? selectedCps[0] ?? 0x2603,
    selection: selectedCps.length > 0 && selectedCps.length <= 512 ? selectedCps : selected === null ? [] : [selected],
    selectionAnchor: selectedCps.length > 0 && selectedCps.length <= 512 ? selectionAnchor : selected,
    query,
    scope,
    status,
    diff,
    provider,
    ink,
    web,
    overrides,
    width,
    categories,
    hideScripts,
    since,
    sort,
    view,
    clickCopies,
    dark,
    glyphColor,
    appearanceDraft,
    appearanceEffects,
    appearanceLight,
    text: text.slice(0, 20000),
    composer,
    expandedSections,
    sidebarFilter,
    scrollPositions,
    sidebarScroll,
    inspectorScroll,
  } satisfies UiSnapshot), [versionId, compareId, fontId, selected, selectedCps, selectionAnchor, query, scope, status, diff, provider, ink, web, overrides, width, categories, hideScripts, since, sort, view, clickCopies, dark, glyphColor, appearanceDraft, appearanceEffects, appearanceLight, text, composer, expandedSections, sidebarFilter, scrollPositions, sidebarScroll, inspectorScroll]);
  const snapshotRef = useRef(snapshotJson);
  snapshotRef.current = snapshotJson;
  useEffect(() => {
    const timer = window.setTimeout(() => store(UI_STATE_KEY, snapshotJson), 160);
    return () => clearTimeout(timer);
  }, [snapshotJson]);
  useEffect(() => {
    const flush = () => {
      try {
        const snapshot = JSON.parse(snapshotRef.current) as UiSnapshot;
        snapshot.scrollPositions = scrollPositionsRef.current;
        if (pendingPanelScroll.current.sidebar !== undefined) snapshot.sidebarScroll = pendingPanelScroll.current.sidebar;
        if (pendingPanelScroll.current.inspector !== undefined) snapshot.inspectorScroll = pendingPanelScroll.current.inspector;
        store(UI_STATE_KEY, JSON.stringify(snapshot));
      } catch { store(UI_STATE_KEY, snapshotRef.current); }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  useEffect(() => {
    const p = new URLSearchParams({ v: versionId, f: fontId });
    if (compareId) p.set("vs", compareId);
    if (selected !== null) p.set("c", hex(selected));
    try {
      history.replaceState(null, "", "#" + p);
    } catch {
      /* about:srcdoc frames disallow this */
    }
  }, [versionId, fontId, compareId, selected]);

  const toastId = useRef(0);
  const copy = useCallback((value: string, label: string) => {
    void copyText(value).then((ok) => setToast({ id: ++toastId.current, label, value, ok }));
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.ok ? 1600 : 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const context = useMemo(() => ({ model, copy }), [model, copy]);

  const addToString = useCallback((cp: number) => {
    setText((t) => t + charOf(cp));
    setComposer(true);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, [role=combobox], [role=listbox][data-radix-select-viewport]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      } else if (e.key === "Escape" && !typing && !document.querySelector("[role=dialog], [role=listbox][data-state=open]")) {
        setQuery("");
      } else if (!typing && !e.metaKey && !e.ctrlKey && (e.key === "[" || e.key === "]")) {
        const i = model.versions.findIndex((v) => v.id === versionId) + (e.key === "[" ? 1 : -1);
        if (model.versions[i]) setVersionId(model.versions[i].id);
      } else if (!typing && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "f" && selected !== null) {
        const targets = selectedCps.includes(selected) ? selectedCps : [selected];
        favorites.setMany(targets, !targets.every(favorites.has));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [model, versionId, selected, selectedCps, favorites.has, favorites.setMany]);

  const onCopy: BrowserProps["onCopy"] = (cp, kind) => {
    if (kind === "code") copy(uplus(cp), "code point");
    else if (kind === "escape") copy(javaEscape(charOf(cp)), "escape");
    else copy(charOf(cp), uplus(cp) + " character");
  };

  const onMenuAction: BrowserProps["onMenuAction"] = (action, cps) => {
    if (action === "favorite") {
      const allFavorite = cps.length > 0 && cps.every(favorites.has);
      favorites.setMany(cps, !allFavorite);
      return;
    }
    if (action === "add") { setText(value => value + cps.map(charOf).join("")); setComposer(true); return; }
    if (action === "char") { copy(cps.map(charOf).join(""), `${cps.length} ${cps.length === 1 ? "character" : "characters"}`); return; }
    if (action === "code") { copy(cps.map(uplus).join("\n"), `${cps.length} ${cps.length === 1 ? "code point" : "code points"}`); return; }
    copy(cps.map(cp => javaEscape(charOf(cp))).join(""), `${cps.length} Unicode ${cps.length === 1 ? "escape" : "escapes"}`);
  };

  const versionOptions = useMemo(() => model.versions.map((v) => ({ value: v.id, label: v.id, detail: v.date.slice(0, 4) })), [model]);

  // Back to the default view: supported glyphs, nothing narrowed. Sort order and the scope are not filters.
  const clearFilters = () => {
    patchFilters({ ...PANEL_DEFAULTS, status: "supported" });
    setDiff("all");
    setScope({ type: "all" });
  };
  const closeSheet = useCallback(() => setSheet(false), []);
  const closeComposer = useCallback(() => setComposer(false), []);
  const openAbout = useCallback(() => setAbout(true), []);
  const toggleDark = useCallback(() => setDark(value => !value), []);
  const pickScope = useCallback((s: Scope) => {
    setScope(s);
    if (s.type === "favorites") { setStatus("all"); setDiff("all"); }
    if (s.type === "block") setExpandedSections(previous => previous.includes("blocks") ? previous : [...previous, "blocks"]);
    setQuery("");
    setNav(false);
  }, []);

  const sidebar = (
    <Sidebar
      model={model}
      scope={scope}
      versionId={versionId}
      fontId={fontId}
      favoriteCount={favorites.cps.length}
      filter={sidebarFilter}
      onFilter={setSidebarFilter}
      expandedSections={expandedSections}
      onExpandedSections={setExpandedSections}
      onScope={pickScope}
    />
  );

  const inspector = selected !== null && (
    <Inspector cp={selected} versionId={versionId} fontId={fontId} onVersion={setVersionId} onAdd={addToString} onClose={closeSheet} color={glyphColor} onColor={setGlyphColor} appearanceDraft={appearanceDraft} onAppearanceDraft={setAppearanceDraft} appearanceEffects={appearanceEffects} onAppearanceEffects={setAppearanceEffects} appearanceLight={appearanceLight} onAppearanceLight={setAppearanceLight} onSearch={setQuery} />
  );

  return (
    <AppContext.Provider value={context}>
      <div className="flex h-full flex-col">
        {/* toolbar */}
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-panel px-2 py-2 md:flex-nowrap">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setNav(true)} aria-label="Browse collections and blocks">
            <Menu />
          </Button>
          <h1 className="mr-auto whitespace-nowrap px-1 text-[13px] font-semibold tracking-tight md:mr-0 md:w-[188px]">
            Glyphbook <span className="font-normal text-muted-foreground">for Minecraft</span>
          </h1>
          <div className="relative order-3 w-full md:order-none md:max-w-xl md:flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={search}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  browser.current?.focus();
                } else if (e.key === "Enter" && results.cps.length && query === deferredQuery) {
                  e.preventDefault();
                  const cp = selected !== null && results.cps.includes(selected) ? selected : results.cps[0];
                  if (e.shiftKey) addToString(cp);
                  else onCopy(cp, "char");
                } else if (e.key === "Escape") setQuery("");
              }}
              type="text"
              aria-label="Search characters"
              placeholder="Name, character, U+2603, \u2603, 2500-257F…"
              spellCheck={false}
              autoComplete="off"
              className="h-7 w-full rounded-md border border-input bg-background pl-8 pr-8 text-[13px] shadow-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="absolute right-1.5 top-1/2 flex -translate-y-1/2">
              {query ? (
                <button type="button" aria-label="Clear search" className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => (setQuery(""), search.current?.focus())}>
                  <X className="size-3.5" />
                </button>
              ) : (
                <Kbd>/</Kbd>
              )}
            </span>
          </div>
          <HeaderControls
            model={model}
            versionId={versionId}
            fontId={fontId}
            compareId={compareId}
            fonts={fonts}
            versionOptions={versionOptions}
            dark={dark}
            onVersion={setVersionId}
            onFont={setFontId}
            onCompare={setCompareId}
            onOpenAbout={openAbout}
            onToggleDark={toggleDark}
          />
        </header>

        <div className="flex min-h-0 flex-1">
          <aside ref={sidebarScroller} onScroll={e => rememberPanelScroll("sidebar", e.currentTarget.scrollTop)} className="hidden w-[204px] shrink-0 overflow-y-auto border-r bg-panel md:block">{sidebar}</aside>

          <main className="flex min-w-0 flex-1 flex-col">
            {/* results bar */}
            <div className="flex h-10 shrink-0 items-center gap-2 overflow-x-auto border-b px-2">
              <span className="whitespace-nowrap text-xs font-semibold">{deferredQuery ? "Results" : scopeLabel(scope, model)}</span>
              <span className="whitespace-nowrap font-mono text-[11px] text-muted-foreground" aria-live="polite">
                {results.cps.length.toLocaleString("en-US")}
              </span>
              {selectedCps.length > 1 && <button type="button" onClick={collapseSelection} title="Shift-click replaces with a range · Ctrl/⌘-click sets a range anchor · Ctrl/⌘+Shift-click adds a range · Escape keeps only the focused glyph" className="flex shrink-0 items-center gap-1 rounded border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"><span className="font-mono text-foreground">{selectedCps.length.toLocaleString("en-US")}</span> selected <X className="size-3"/></button>}
              {deferredQuery && scope.type !== "all" && !results.exact && (
                <button type="button" onClick={() => setScope({ type: "all" })} className="flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-px text-[11px]">
                  in {scopeLabel(scope, model)} <X className="size-3" />
                </button>
              )}
              {results.hidden > 0 && (
                <button type="button" onClick={() => setStatus("all")} title={`Hidden by the “${status}” support filter. Show every code point in scope.`} className="whitespace-nowrap text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground">
                  +{results.hidden.toLocaleString("en-US")} hidden · show all
                </button>
              )}
              <div className="ml-auto flex items-center gap-2">
                {results.exact && <span className="whitespace-nowrap text-[11px] text-muted-foreground">Direct lookup · filters off</span>}
                <Segmented
                  label="Layout"
                  value={view}
                  onChange={setView}
                  options={[
                    ["grid", <Grid3x3 />, "Grid view"],
                    ["list", <List />, "List view with web font comparison"],
                  ]}
                />
                <Tip label={clickCopies ? "Click copies · Shift extends range · Ctrl/⌘ toggles" : "Double-click copies · Shift extends range · Ctrl/⌘ toggles"}>
                  <Button size="icon" variant={clickCopies ? "default" : "ghost"} aria-pressed={clickCopies} aria-label="Copy on single click" onClick={() => setClickCopies(!clickCopies)}>
                    <MousePointerClick />
                  </Button>
                </Tip>
              </div>
            </div>

            {/* filter bar */}
            {!results.exact && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1.5">
                {compareId ? (
                  <Segmented
                    label="Difference"
                    value={diff}
                    onChange={setDiff}
                    options={[
                      ["differences", "Differences"],
                      ["added", `+ ${results.diffCounts?.added.toLocaleString("en-US") ?? ""}`, `Added since ${compareId}`],
                      ["removed", `− ${results.diffCounts?.removed.toLocaleString("en-US") ?? ""}`, `Removed since ${compareId}`],
                      ["changed", `~ ${results.diffCounts?.changed.toLocaleString("en-US") ?? ""}`, "Looks or measures differently"],
                      ["all", "All"],
                    ]}
                  />
                ) : (
                  <StatusControl value={status} onChange={setStatus} facets={results.facets} />
                )}
                <FilterPanel values={filterValues} onChange={patchFilters} facets={results.facets} versions={model.versions} providers={providers} />
                <ActiveFilters values={filterValues} onChange={patchFilters} />
                <div className="ml-auto flex items-center gap-2">
                  <SortMenu value={sort} onChange={setSort} searching={!!deferredQuery} />
                </div>
              </div>
            )}

            <div className="relative min-h-0 flex-1">
              <Browser
                ref={browser}
                results={results.cps}
                view={view}
                versionId={versionId}
                fontId={fontId}
                compareId={compareId}
                selected={selected}
                selection={selectedCps}
                clickCopies={clickCopies}
                color={glyphColor}
                scrollKey={scrollKey}
                savedScrollTop={scrollPositions[scrollKey]}
                onScrollPosition={rememberScroll}
                onSelect={selectSingle}
                onToggleSelect={toggleSelect}
                onRangeSelect={selectRange}
                onMoveFocus={moveFocus}
                onSelectAll={selectAll}
                onCollapseSelection={collapseSelection}
                onCopy={onCopy}
                onAdd={addToString}
                onMenuAction={onMenuAction}
              />
              {!results.cps.length && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background p-6 text-center" role="status">
                  <p className="text-sm font-semibold">{scope.type === "favorites" && !favorites.ready ? "Loading favorites…" : scope.type === "favorites" && !favorites.cps.length ? (favorites.error ? "Favorites unavailable" : "No favorites yet") : compareId && !deferredQuery && diff !== "all" ? "No differences here" : "No matching characters"}</p>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    {scope.type === "favorites" && !favorites.cps.length ? favorites.error ?? "Use the star on a glyph, in the inspector, or in its right-click menu to save it here." : deferredQuery ? `Nothing matches “${deferredQuery}” with the current filters.` : `Nothing in ${scopeLabel(scope, model)} matches the current filters for ${versionId}.`} {scope.type !== "favorites" && "Paste a character or type U+XXXX to inspect any code point."}
                  </p>
                  <div className="flex gap-2">
                    {scope.type === "favorites" && !favorites.cps.length ? <Button onClick={() => setScope({type:"all"})}>Browse all characters</Button> : <Button onClick={clearFilters}>Clear filters</Button>}
                    {results.hidden > 0 && status !== "all" && <Button variant="ghost" onClick={() => setStatus("all")}>Show {results.hidden.toLocaleString("en-US")} hidden</Button>}
                    {query && (
                      <Button variant="ghost" onClick={() => setQuery("")}>
                        Clear search
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
            {composer && <Composer value={text} onChange={setText} onClose={closeComposer} versionId={versionId} fontId={fontId} />}
            {selected !== null && (
              <div className="flex shrink-0 items-center gap-2 border-t bg-panel px-2 py-1.5 lg:hidden">
                <button type="button" className="min-w-0 flex-1 truncate text-left text-xs" onClick={() => setSheet(true)}>
                  <span className="font-mono">{uplus(selected)}</span> {model.name(selected).name}
                </button>
                <Button size="sm" variant="default" onClick={() => onCopy(selected, "char")}>
                  Copy
                </Button>
                <Button size="sm" onClick={() => setSheet(true)}>
                  Details
                </Button>
              </div>
            )}
          </main>

          <aside ref={inspectorScroller} onScroll={e => rememberPanelScroll("inspector", e.currentTarget.scrollTop)} aria-label="Inspector" className="hidden w-[320px] shrink-0 overflow-y-auto border-l bg-panel lg:block">
            {inspector || <p className="p-6 text-center text-xs text-muted-foreground">Select a character to inspect it.</p>}
          </aside>
        </div>

        <footer className="flex h-7 shrink-0 items-center gap-4 border-t bg-panel px-3 text-[11px] text-muted-foreground">
          <AssetStatus model={model} />
          {favorites.error && <span className="max-w-48 truncate text-bad" title={favorites.error}>Favorites not saved</span>}
          <span className="hidden whitespace-nowrap xl:inline" title="Releases with byte-identical font data share a profile">
            {versionId}
            {profile.assetsFrom !== versionId && ` · same font data as ${profile.assetsFrom}`}
          </span>
          <span className="ml-auto hidden items-center gap-3 lg:flex">
            <span className="flex items-center gap-1">
              <Kbd>Enter</Kbd> copy
            </span>
            <span className="flex items-center gap-1">
              <Kbd>U</Kbd> code
            </span>
            <span className="flex items-center gap-1">
              <Kbd>E</Kbd> escape
            </span>
            <span className="flex items-center gap-1">
              <Kbd>A</Kbd> add
            </span>
            <span className="flex items-center gap-1"><Kbd>F</Kbd> favorite</span>
          </span>
          <button type="button" onClick={() => setComposer(!composer)} aria-pressed={composer} className="ml-auto flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 hover:bg-accent hover:text-foreground lg:ml-0">
            <TextCursorInput className="size-3.5" /> String builder{text && ` (${Array.from(text).length})`}
          </button>
        </footer>

        <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-10 z-[60] flex justify-center px-3">
          {toast && (
            <div key={toast.id} className="pointer-events-auto flex max-w-md items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground shadow-lg">
              {toast.ok ? (
                <>
                  <span>Copied {toast.label}</span>
                  <span className="max-w-52 truncate font-mono opacity-70">{toast.value}</span>
                </>
              ) : (
                <>
                  <span>Clipboard blocked. Select and copy:</span>
                  <input readOnly value={toast.value} onFocus={(e) => e.target.select()} autoFocus className="w-40 rounded bg-background px-1 font-mono text-foreground" />
                </>
              )}
            </div>
          )}
        </div>

        <About model={model} open={about} onOpenChange={setAbout} />
        <Dialog open={nav} onOpenChange={setNav} title="Browse" className="w-72">
          {sidebar}
        </Dialog>
        <Dialog open={sheet} onOpenChange={setSheet} title="Inspector" className="w-[min(380px,calc(100vw-16px))]">
          {inspector}
        </Dialog>
      </div>
    </AppContext.Provider>
  );
}

