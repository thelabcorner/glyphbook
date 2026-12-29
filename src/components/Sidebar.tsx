import { memo, useMemo } from "react";
import { Grid3X3, ArrowRight, MoveUpRight, ArrowLeftRight, CornerUpRight, Workflow, Blocks, Shapes, Triangle, Circle, Diamond, Star, Heart, Sparkles, CloudSun, Music2, Sigma, Coins, Pickaxe, AlertTriangle, ChessKing, Club, Dices, GalleryVerticalEnd, Hash, Space, KeyRound, Type, Combine, Quote, Braces, LayoutGrid, ChevronRight, type LucideIcon } from "lucide-react";
import type { CatalogModel } from "@/lib/catalog";
import { CATEGORIES, COLLECTIONS, COLLECTION_GROUPS, type Scope } from "@/lib/scopes";
import type { FontId } from "@/lib/types";
import { cn } from "@/utils/cn";

const ICONS: Record<string, LucideIcon> = { all: LayoutGrid, favorites: Star, pixel: Grid3X3, arrows: ArrowRight, "arrows-basic": MoveUpRight, "arrows-double": ArrowLeftRight, "arrows-hooked": CornerUpRight, "arrows-math": Workflow, box: Blocks, blocks: Blocks, braille: Hash, shapes: Shapes, squares: Blocks, triangles: Triangle, circles: Circle, diamonds: Diamond, stars: Star, hearts: Heart, weather: CloudSun, music: Music2, math: Sigma, currency: Coins, tools: Pickaxe, warning: AlertTriangle, zodiac: Sparkles, chess: ChessKing, cards: Club, dice: Dices, dominoes: GalleryVerticalEnd, enclosed: Hash, fractions: Sigma, spaces: Space, pua: KeyRound, L: Type, M: Combine, N: Hash, P: Quote, S: Shapes, Z: Space, C: Braces };

/** Designed (supported) code points per Unicode block, from run lengths. Fallback boxes are not glyphs the font has, so they are not counted. */
function blockCounts(model: CatalogModel, versionId: string, fontId: FontId) {
  const counts = new Array<number>(model.data.blocks.length).fill(0);
  const profile = model.version(versionId)?.profile;
  const t = profile === undefined ? undefined : model.table(profile, fontId);
  if (!t) return counts;
  let b = 0;
  const blocks = model.data.blocks;
  for (let i = 0; i < t.starts.length; i++) {
    if (t.values[i].fallback) continue;
    let from = t.starts[i];
    const to = t.ends[i];
    while (from < to && b < blocks.length) {
      if (from > blocks[b][1]) b++;
      else {
        const end = Math.min(to, blocks[b][1] + 1);
        counts[b] += Math.max(0, end - Math.max(from, blocks[b][0]));
        from = end;
      }
    }
  }
  return counts;
}

function SidebarView({ model, scope, onScope, versionId, fontId, favoriteCount, filter, onFilter, expandedSections, onExpandedSections }:{ model: CatalogModel; scope: Scope; onScope: (s: Scope) => void; versionId: string; fontId: FontId; favoriteCount: number; filter: string; onFilter: (value: string) => void; expandedSections: string[]; onExpandedSections: (value: string[]) => void }) {
  const counts = useMemo(() => blockCounts(model, versionId, fontId), [model, versionId, fontId]);
  const f = filter.trim().toLowerCase();
  const section = (key: string) => ({ open: expandedSections.includes(key), onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => onExpandedSections(e.currentTarget.open ? [...new Set([...expandedSections, key])] : expandedSections.filter(value => value !== key)) });

  const item = (label: string, value: Scope, count?: number) => {
    const Icon = ICONS[value.type === "all" ? "all" : value.type === "favorites" ? "favorites" : value.type === "block" ? "" : value.id];
    const active = JSON.stringify(scope) === JSON.stringify(value);
    return (
      <li key={label}>
        <button
          type="button"
          aria-current={active || undefined}
          onClick={() => onScope(value)}
          className={cn(
            "flex h-[26px] w-full items-center gap-2 rounded-md px-2 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active ? "bg-selection font-medium" : "hover:bg-accent",
            count === 0 && !active && "text-muted-foreground",
          )}
        >
          {Icon && <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {count !== undefined && <span className="font-mono text-[10px] text-muted-foreground">{count.toLocaleString("en-US")}</span>}
        </button>
      </li>
    );
  };

  return (
    <nav aria-label="Browse" className="px-2 pb-3">
      <ul className="pt-2">{item("All characters", { type: "all" })}</ul>
      <ul className="pt-0.5">{item("Favorites", { type: "favorites" }, favoriteCount)}</ul>
      {COLLECTION_GROUPS.map(group => <details key={group.label} {...section(`group:${group.label}`)}><summary className="flex cursor-pointer items-center gap-1 px-2 pb-1 pt-3 text-[11px] font-semibold text-muted-foreground"><ChevronRight className="size-3 details-chevron"/>{group.label}</summary><ul>{group.ids.map(id => { const c=COLLECTIONS.find(x=>x.id===id)!; return item(c.label,{type:"collection",id:c.id}); })}</ul></details>)}
      <details {...section("categories")}><summary className="flex cursor-pointer items-center gap-1 px-2 pb-1 pt-3 text-[11px] font-semibold text-muted-foreground"><ChevronRight className="size-3 details-chevron"/>Unicode categories</summary>
      <ul>{CATEGORIES.map(([id, label]) => item(label, { type: "category", id }))}</ul></details>
      <details {...section("blocks")}><summary className="flex cursor-pointer items-center gap-1 px-2 pb-1 pt-3 text-[11px] font-semibold text-muted-foreground"><ChevronRight className="size-3 details-chevron"/>Unicode blocks</summary>
      <input
        value={filter}
        onChange={(e) => onFilter(e.target.value)}
        placeholder="Filter blocks"
        aria-label="Filter Unicode blocks"
        className="mb-1 h-7 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <ul>
        {model.data.blocks.map((b, i) => (counts[i] > 0 || f ? (!f || b[2].toLowerCase().includes(f) ? item(b[2], { type: "block", id: i }, counts[i]) : null) : null))}
      </ul></details>
    </nav>
  );
}

/** Memoized: the sidebar does not change when a glyph is selected. */
export const Sidebar = memo(SidebarView);
