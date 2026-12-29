/** Virtualised, keyboard-navigable grid and list of code points. */
import { ArrowUp, Copy, Star } from "lucide-react";
import { forwardRef, memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { providerLabel, uplus, type CatalogModel, type Difference } from "@/lib/catalog";
import { charOf, isCombining } from "@/lib/formats";
import type { FontId } from "@/lib/types";
import { cn } from "@/utils/cn";
import { useApp } from "./context";
import { Glyph, WebGlyph } from "./Glyph";
import { GlyphMenu } from "./GlyphMenu";
import { GlyphStatesPopover } from "./GlyphStatesPopover";
import { useFavorites } from "./Favorites";
import { Button, Tip } from "./ui";
import type { GlyphMenuAction } from "./GlyphMenu";

export interface BrowserProps {
  results: number[];
  view: "grid" | "list";
  versionId: string;
  fontId: FontId;
  compareId: string | null;
  selected: number | null;
  selection: number[];
  clickCopies: boolean;
  onSelect: (cp: number) => void;
  onToggleSelect: (cp: number) => void;
  onRangeSelect: (cp: number, additive: boolean) => void;
  onMoveFocus: (cp: number) => void;
  onSelectAll: () => void;
  onCollapseSelection: () => void;
  onCopy: (cp: number, kind: "char" | "code" | "escape") => void;
  onAdd: (cp: number) => void;
  onMenuAction: (action: Exclude<GlyphMenuAction, "select-all" | "clear-selection">, cps: number[]) => void;
  color: string;
  scrollKey: string;
  savedScrollTop?: number;
  onScrollPosition: (key: string, top: number) => void;
}

export interface BrowserHandle {
  focus: () => void;
}

const DIFF_STYLE: Record<Difference, [string, string]> = {
  added: ["+", "text-ok"],
  removed: ["−", "text-bad"],
  changed: ["~", "text-warn"],
  unknown: ["?", "text-muted-foreground"],
  same: ["", ""],
};

const LIST_ROW_HEIGHT = 40;

/** Event handlers shared by every cell. They read the latest props, so a cell only re-renders when its own data changes. */
interface CellActions {
  click: (cp: number, e: React.MouseEvent<HTMLElement>) => void;
  doubleClick: (cp: number, e: React.MouseEvent<HTMLElement>) => void;
  copy: (cp: number) => void;
  favorite: (cp: number) => void;
}

interface CellProps {
  cp: number;
  /** Position in the results, for aria-posinset. */
  index: number;
  /** Result count, for aria-setsize. */
  total: number;
  selected: boolean;
  focused: boolean;
  expanded: boolean;
  versionId: string;
  fontId: FontId;
  compareId: string | null;
  favorite: boolean;
  favoritesReady: boolean;
  actions: CellActions;
}

function diffMark(model: CatalogModel, cp: number, versionId: string, compareId: string | null, fontId: FontId) {
  if (!compareId) return null;
  const [mark, color] = DIFF_STYLE[model.diff(cp, versionId, compareId, fontId)];
  return <span className={cn("font-mono text-xs font-bold", color)}>{mark}</span>;
}

function cellGlyphs(cp: number, size: number, versionId: string, fontId: FontId, compareId: string | null) {
  return compareId ? (
    <span className="flex items-center">
      <Glyph versionId={compareId} fontId={fontId} cp={cp} size={size} className="opacity-60" />
      <span className="h-5 w-px bg-border" />
      <Glyph versionId={versionId} fontId={fontId} cp={cp} size={size} />
    </span>
  ) : (
    <Glyph versionId={versionId} fontId={fontId} cp={cp} size={size} />
  );
}

function FavoriteButton({ cp, active, ready, className, onToggle }: { cp: number; active: boolean; ready: boolean; className: string; onToggle: (cp: number) => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={active ? `Remove ${uplus(cp)} from favorites` : `Add ${uplus(cp)} to favorites`}
      aria-pressed={active}
      title={active ? "Remove from favorites" : "Add to favorites"}
      disabled={!ready}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(cp);
      }}
      className={cn("pointer-events-none rounded border bg-background p-0.5 text-muted-foreground opacity-0 shadow-sm hover:text-foreground group-hover:pointer-events-auto group-hover:opacity-100 disabled:cursor-wait", active && "pointer-events-auto opacity-100 text-foreground", className)}
    >
      <Star className="size-3" fill={active ? "currentColor" : "none"} />
    </button>
  );
}

function CopyButton({ cp, className, onCopy }: { cp: number; className: string; onCopy: (cp: number) => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`Copy ${uplus(cp)}`}
      title="Copy character"
      onClick={(e) => {
        e.stopPropagation();
        onCopy(cp);
      }}
      className={cn("pointer-events-none rounded border bg-background p-0.5 text-muted-foreground opacity-0 shadow-sm hover:text-foreground group-hover:pointer-events-auto group-hover:opacity-100", className)}
    >
      <Copy className="size-3" />
    </button>
  );
}

const GridCell = memo(function GridCell(p: CellProps) {
  const { cp, selected, focused, expanded, versionId, fontId, compareId, favorite, favoritesReady, actions } = p;
  const { model } = useApp();
  return (
    <div
      id={`cp-${cp}`}
      role="option"
      aria-selected={selected}
      aria-expanded={expanded}
      aria-controls={expanded ? "glyph-decoration-popover" : undefined}
      aria-label={`${model.name(cp).name}, ${uplus(cp)}`}
      aria-setsize={p.total}
      aria-posinset={p.index + 1}
      onClick={(e) => actions.click(cp, e)}
      onDoubleClick={(e) => actions.doubleClick(cp, e)}
      className={cn(
        "group relative flex select-none flex-col items-center justify-center gap-0.5 border-b border-r",
        selected ? cn("bg-selection", focused && "shadow-[inset_0_0_0_1.5px_var(--ring)]") : focused ? "bg-muted shadow-[inset_0_0_0_1px_var(--ring)]" : "hover:bg-accent",
      )}
    >
      {cellGlyphs(cp, 48, versionId, fontId, compareId)}
      <span className="font-mono text-[9.5px] leading-none text-muted-foreground">{uplus(cp).slice(2)}</span>
      <span className="absolute left-1 top-0.5">{diffMark(model, cp, versionId, compareId, fontId)}</span>
      {model.support(cp, versionId, fontId).state === "fallback" && (
        <span role="img" aria-label="Fallback box" title="Fallback box: Unifont's placeholder, not a designed glyph" className="absolute bottom-1 left-1 size-1.5 rounded-full bg-warn" />
      )}
      <FavoriteButton cp={cp} active={favorite} ready={favoritesReady} onToggle={actions.favorite} className="absolute right-1 top-1 transition-[right] duration-150 group-hover:right-7" />
      <CopyButton cp={cp} onCopy={actions.copy} className="absolute right-1 top-1" />
    </div>
  );
});

const ListRow = memo(function ListRow(p: CellProps & { top: number }) {
  const { cp, selected, focused, expanded, versionId, fontId, compareId, favorite, favoritesReady, actions, top } = p;
  const { model } = useApp();
  const n = model.name(cp);
  const s = model.support(cp, versionId, fontId);
  return (
    <div
      id={`cp-${cp}`}
      role="option"
      aria-selected={selected}
      aria-expanded={expanded}
      aria-controls={expanded ? "glyph-decoration-popover" : undefined}
      aria-label={`${n.name}, ${uplus(cp)}`}
      aria-setsize={p.total}
      aria-posinset={p.index + 1}
      onClick={(e) => actions.click(cp, e)}
      onDoubleClick={(e) => actions.doubleClick(cp, e)}
      className={cn(
        "group absolute inset-x-0 flex select-none items-center border-b pr-2",
        selected ? cn("bg-selection", focused && "shadow-[inset_2px_0_0_var(--ring)]") : focused ? "bg-muted shadow-[inset_2px_0_0_var(--ring)]" : "hover:bg-accent",
      )}
      style={{ top, height: LIST_ROW_HEIGHT }}
    >
      <span className="flex w-24 shrink-0 justify-center">{cellGlyphs(cp, 36, versionId, fontId, compareId)}</span>
      <span className="flex w-12 shrink-0 justify-center text-[15px]">
        <WebGlyph cp={cp} size={32} />
      </span>
      <span className="w-20 shrink-0 font-mono text-xs">{uplus(cp)}</span>
      <span className="min-w-0 flex-1 truncate text-xs" title={n.name}>
        {n.name}
        {isCombining(n.category) && <span className="ml-2 text-muted-foreground">combining</span>}
        {s.mapping?.blank && <span className="ml-2 text-muted-foreground">blank</span>}
        {s.state === "fallback" && <span className="ml-2 text-warn">fallback box</span>}
      </span>
      <span className="hidden w-36 shrink-0 truncate text-xs text-muted-foreground md:block">
        {s.state === "fallback" ? "Unifont placeholder" : s.mapping ? providerLabel(model.font(versionId, fontId)!, s.mapping.provider) : s.state}
      </span>
      <span className="hidden w-10 shrink-0 text-right font-mono text-xs text-muted-foreground sm:block">{s.mapping?.advance ?? "–"}</span>
      <span className="relative flex h-7 w-11 shrink-0 items-center justify-end">
        {diffMark(model, cp, versionId, compareId, fontId)}
        <FavoriteButton cp={cp} active={favorite} ready={favoritesReady} onToggle={actions.favorite} className="absolute right-1 transition-[right] duration-150 group-hover:right-6" />
        <CopyButton cp={cp} onCopy={actions.copy} className="absolute right-1" />
      </span>
    </div>
  );
});

export const Browser = forwardRef<BrowserHandle, BrowserProps>(function Browser(props, ref) {
  const { results, view, versionId, fontId, compareId, selected, selection, color, scrollKey, savedScrollTop } = props;
  const favorites = useFavorites();
  const scroller = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 800, height: 600 });
  const [scrollTop, setScrollTop] = useState(0);
  const [menu, setMenu] = useState<{cp:number;x:number;y:number}|null>(null);
  const [decorationPopover, setDecorationPopover] = useState<{cp:number;x:number;y:number}|null>(null);
  const scrollTimer = useRef<number | undefined>(undefined);
  const pendingScroll = useRef<{key:string;top:number}|null>(null);
  const restoredKey = useRef<string | null>(null);
  const scrollKeyRef = useRef(scrollKey);
  const reportScrollRef = useRef(props.onScrollPosition);
  reportScrollRef.current = props.onScrollPosition;
  scrollKeyRef.current = scrollKey;
  // Cells call these through refs, so a changed prop never invalidates every cell.
  const latest = useRef(props);
  latest.current = props;
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;

  useImperativeHandle(ref, () => ({ focus: () => scroller.current?.focus() }), []);

  useEffect(() => {
    if (!decorationPopover) return;
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[role="option"]')) return;
      setDecorationPopover(null);
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDecorationPopover(null);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    window.addEventListener("keydown", dismissEscape, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      window.removeEventListener("keydown", dismissEscape, true);
    };
  }, [decorationPopover]);

  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const grid = view === "grid";
  const minCell = compareId ? 104 : 68;
  const cols = grid ? Math.max(1, Math.floor(width / minCell)) : 1;
  const rowH = grid ? 76 : 40;
  const headerH = grid ? 0 : 28;
  const rows = Math.ceil(results.length / cols);
  const first = Math.max(0, Math.floor((scrollTop - headerH) / rowH) - 3);
  const last = Math.min(rows, Math.ceil((scrollTop + height) / rowH) + 3);

  const selectedIndex = useMemo(() => (selected === null ? -1 : results.indexOf(selected)), [results, selected]);
  const selectedSet = useMemo(() => new Set(selection), [selection]);

  // Save the exact position and restore it when returning to the same result context.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (pendingScroll.current && pendingScroll.current.key !== scrollKeyRef.current) {
      if (scrollTimer.current) clearTimeout(scrollTimer.current);
      reportScrollRef.current(pendingScroll.current.key, pendingScroll.current.top);
      pendingScroll.current = null;
    }
    const keyChanged = restoredKey.current !== scrollKey;
    if (keyChanged) {
      const next = selectedIndex < 0 ? 0 : Math.max(0, Math.floor(selectedIndex / cols) * rowH - el.clientHeight / 3);
      const target = savedScrollTop === undefined ? next : savedScrollTop;
      el.scrollTop = Math.max(0, Math.min(target, el.scrollHeight - el.clientHeight));
      restoredKey.current = scrollKey;
    } else {
      el.scrollTop = Math.max(0, Math.min(el.scrollTop, el.scrollHeight - el.clientHeight));
    }
    setScrollTop(Math.floor(el.scrollTop / rowH) * rowH);
    // Moving the selection alone does not change the scroll position, so it is not a dependency.
    // A key change reads the selection from the same render, so the restore still uses the current index.
  }, [scrollKey, results.length, cols, rowH, height, savedScrollTop]);

  useEffect(() => {
    const flush = () => {
      if (scrollTimer.current) clearTimeout(scrollTimer.current);
      if (pendingScroll.current) reportScrollRef.current(pendingScroll.current.key, pendingScroll.current.top);
      pendingScroll.current = null;
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const reveal = (i: number) => {
    const el = scroller.current!;
    const y = Math.floor(i / cols) * rowH;
    if (y < el.scrollTop) el.scrollTop = y;
    else if (y + rowH + headerH > el.scrollTop + el.clientHeight) el.scrollTop = y + rowH + headerH - el.clientHeight;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!results.length || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); props.onSelectAll(); return; }
    if (e.key === "Escape" && selection.length > 1) { e.preventDefault(); e.stopPropagation(); props.onCollapseSelection(); return; }
    if (mod && e.key === " ") { e.preventDefault(); if (selected !== null) props.onToggleSelect(selected); return; }
    if ((e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) && selected !== null) { e.preventDefault(); const r=document.getElementById(`cp-${selected}`)?.getBoundingClientRect(); if(r) { setDecorationPopover(null); setMenu({cp:selected,x:r.left,y:r.bottom}); } return; }
    const cur = selectedIndex;
    const page = Math.max(1, Math.floor(height / rowH) - 1) * cols;
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols, PageUp: -page, PageDown: page };
    let next: number | undefined;
    if (e.key in moves) next = cur < 0 ? 0 : Math.min(results.length - 1, Math.max(0, cur + moves[e.key]));
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = results.length - 1;
    if (next !== undefined) {
      e.preventDefault();
      if (e.shiftKey) props.onRangeSelect(results[next], mod);
      else if (mod) props.onMoveFocus(results[next]);
      else props.onSelect(results[next]);
      reveal(next);
      return;
    }
    const cp = results[cur];
    if (cp === undefined) return;
    const k = e.key.toLowerCase();
    const selectedInOrder = selection.length > 1 ? results.filter(value => selectedSet.has(value)) : [cp];
    if ((e.key === "Enter" && e.shiftKey) || (k === "a" && !mod)) props.onMenuAction("add", selectedInOrder);
    else if (e.key === "Enter" || (k === "c" && !e.shiftKey)) props.onMenuAction("char", selectedInOrder);
    else if (k === "u" && !mod) props.onMenuAction("code", selectedInOrder);
    else if (k === "e" && !mod) props.onMenuAction("escape", selectedInOrder);
    else return;
    e.preventDefault();
  };

  const actions = useMemo<CellActions>(() => ({
    click(cp, e) {
      const p = latest.current;
      const additive = e.ctrlKey || e.metaKey;
      if (e.shiftKey) p.onRangeSelect(cp, additive);
      else if (additive) p.onToggleSelect(cp);
      else p.onSelect(cp);
      const rect = e.currentTarget.getBoundingClientRect();
      setDecorationPopover(current => current?.cp === cp ? null : { cp, x: rect.right, y: rect.top });
      scroller.current!.focus({ preventScroll: true });
      if (p.clickCopies && !e.shiftKey && !additive) p.onCopy(cp, "char");
    },
    doubleClick(cp, e) {
      const p = latest.current;
      if (!p.clickCopies && !e.shiftKey && !e.ctrlKey && !e.metaKey) p.onCopy(cp, "char");
    },
    copy(cp) {
      const p = latest.current;
      p.onSelect(cp);
      p.onCopy(cp, "char");
    },
    favorite(cp) {
      latest.current.onSelect(cp);
      favoritesRef.current.toggle(cp);
    },
  }), []);

  const cellState = (cp: number, index: number): CellProps => ({
    cp,
    index,
    total: results.length,
    selected: selectedSet.has(cp),
    focused: cp === selected,
    expanded: decorationPopover?.cp === cp,
    versionId,
    fontId,
    compareId,
    favorite: favorites.has(cp),
    favoritesReady: favorites.ready,
    actions,
  });

  const items: React.ReactNode[] = [];
  for (let row = first; row < last; row++) {
    if (grid) {
      items.push(
        <div key={row} className="absolute inset-x-0 grid" style={{ top: row * rowH, height: rowH, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {results.slice(row * cols, row * cols + cols).map((cp, c) => (
            <GridCell key={cp} {...cellState(cp, row * cols + c)} />
          ))}
        </div>,
      );
    } else {
      const cp = results[row];
      items.push(<ListRow key={row} top={headerH + row * rowH} {...cellState(cp, row)} />);
    }
  }

  const menuSelection = menu ? results.filter(cp => selectedSet.has(cp)) : [];
  const menuCps = menu && menuSelection.includes(menu.cp) ? menuSelection : menu ? [menu.cp] : [];

  return (
    <div className="relative h-full min-h-0">
    <div
      ref={scroller}
      tabIndex={0}
      role="listbox"
      aria-multiselectable="true"
      aria-label={`Characters, ${results.length} results`}
      aria-activedescendant={selected !== null ? `cp-${selected}` : undefined}
      onKeyDown={onKeyDown}
      onScroll={(e) => {
        const top = e.currentTarget.scrollTop;
        setScrollTop(Math.floor(top / rowH) * rowH);
        pendingScroll.current = { key: scrollKey, top };
        if (scrollTimer.current) clearTimeout(scrollTimer.current);
        scrollTimer.current = window.setTimeout(() => {
          if (pendingScroll.current) props.onScrollPosition(pendingScroll.current.key, pendingScroll.current.top);
          pendingScroll.current = null;
          scrollTimer.current = undefined;
        }, 180);
      }}
      onContextMenu={(e) => { const item=(e.target as HTMLElement).closest<HTMLElement>("[role=option]"); if(!item)return; const cp=Number(item.id.slice(3)); if(!Number.isInteger(cp))return; e.preventDefault(); if(!selectedSet.has(cp))props.onSelect(cp); setDecorationPopover(null); setMenu({cp,x:e.clientX,y:e.clientY}); }}
      onFocus={() => {
        if (selectedIndex < 0 && results.length) props.onSelect(results[0]);
      }}
      data-first={results[0] !== undefined ? charOf(results[0]) : undefined}
      style={{ color }}
      className="relative h-full overflow-y-auto overflow-x-hidden outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--ring)]"
    >
      {menu && <GlyphMenu x={menu.x} y={menu.y} selectionCount={menuCps.length} favoriteCount={menuCps.filter(cp => favorites.has(cp)).length} resultCount={results.length} favoritesReady={favorites.ready} onClose={() => { setMenu(null); scroller.current?.focus({preventScroll:true}); }} onAction={(action) => {
        if (action === "select-all") props.onSelectAll();
        else if (action === "clear-selection") props.onCollapseSelection();
        else props.onMenuAction(action, menuCps);
      }} />}
      {decorationPopover && <GlyphStatesPopover id="glyph-decoration-popover" x={decorationPopover.x} y={decorationPopover.y} cp={decorationPopover.cp} color={color} versionId={versionId} fontId={fontId} />}
      {!grid && (
        <div role="presentation" className="sticky top-0 z-10 flex h-7 items-center border-b bg-panel pr-2 text-[11px] font-medium text-muted-foreground">
          <span className="w-24 text-center">{compareId ? "Before · after" : "In game"}</span>
          <span className="w-12 text-center">Web</span>
          <span className="w-20">Code</span>
          <span className="flex-1">Name</span>
          <span className="hidden w-36 md:block">Provider</span>
          <span className="hidden w-10 text-right sm:block" title="Advance width in GUI pixels">
            Adv
          </span>
          <span className="w-10" />
        </div>
      )}
      <div role="presentation" style={{ height: rows * rowH }} className={grid ? "relative" : ""}>
        {items}
      </div>
    </div>
    {scrollTop > rowH * 2 && <div className="pointer-events-none absolute bottom-3 right-3 z-30"><Tip label="Back to top · Home"><Button variant="outline" size="sm" aria-label="Scroll to top" onClick={() => scroller.current?.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })} className="pointer-events-auto h-8 gap-1.5 rounded-full bg-background/95 px-3 shadow-md backdrop-blur"><ArrowUp className="size-3.5"/>Top</Button></Tip></div>}
    </div>
  );
});
