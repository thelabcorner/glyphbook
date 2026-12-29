import { SlidersHorizontal, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CATEGORY_GROUPS, WIDTH_BINS, WIDTH_PRESETS, isWidthActive, sameWidth, type CategoryGroup, type Choice, type InkChoice, type WidthRange } from "@/lib/filters";
import type { Facets, Sort, StatusFilter } from "@/lib/results";
import { EAST_ASIAN_SCRIPTS, SCRIPT_GROUPS, type ScriptId } from "@/lib/scripts";
import type { VersionInfo } from "@/lib/types";
import { cn } from "@/utils/cn";
import { Button, Checkbox, Popover, PopoverContent, PopoverTrigger, Select, Tip } from "./ui";

export interface FilterValues {
  status: StatusFilter;
  ink: InkChoice;
  web: Choice;
  overrides: Choice;
  width: WidthRange | null;
  categories: CategoryGroup[];
  /** Writing systems to leave out. */
  hideScripts: ScriptId[];
  since: string | null;
  provider: string;
  sort: Sort;
}

/** Every filter the panel and the chips manage. The status control and sort are separate. */
export const PANEL_DEFAULTS = {
  ink: "any",
  web: "any",
  overrides: "any",
  width: null,
  categories: [],
  hideScripts: [],
  since: null,
  provider: "any",
} satisfies Partial<FilterValues>;

const n = (value: number) => value.toLocaleString("en-US");

/** How many filters narrow the list. Sorting and the status control are not counted. */
export function activeFilterCount(v: FilterValues) {
  return (
    (isWidthActive(v.width) ? 1 : 0) +
    v.categories.length +
    (v.hideScripts.length ? 1 : 0) +
    (v.ink !== "any" ? 1 : 0) +
    (v.web !== "any" ? 1 : 0) +
    (v.overrides !== "any" ? 1 : 0) +
    (v.since ? 1 : 0) +
    (v.provider !== "any" ? 1 : 0)
  );
}

const STATUS_OPTIONS: { value: StatusFilter; label: string; title: string; dot?: string }[] = [
  { value: "supported", label: "Supported", title: "A designed glyph from one of the font's providers.", dot: "bg-ok" },
  { value: "fallback", label: "Fallback boxes", title: "Only Unifont's hex-box placeholder exists. The font has no glyph here, so the game draws the code point's hex value in a box.", dot: "bg-warn" },
  { value: "unsupported", label: "Unsupported", title: "No provider in the selected version defines this code point.", dot: "bg-input" },
  { value: "unknown", label: "Unknown", title: "The index for this version is incomplete, so support cannot be decided.", dot: "bg-muted-foreground" },
  { value: "all", label: "Any", title: "Every code point in scope, whatever the font does with it." },
];

/**
 * Segmented control for font support. Each option shows how many characters it would show.
 * An option with no characters is left out unless it is the current choice, so the bar only offers
 * states that can match. "Any" always stays.
 */
export function StatusControl({ value, onChange, facets }: { value: StatusFilter; onChange: (v: StatusFilter) => void; facets: Facets }) {
  return (
    <div role="radiogroup" aria-label="Font support" className="flex h-7 shrink-0 items-center rounded-md bg-muted p-0.5">
      {STATUS_OPTIONS.filter((o) => o.value === "all" || o.value === value || facets.status[o.value] > 0).map((o) => {
        const on = o.value === value;
        return (
          <Tip key={o.value} label={o.title}>
            <button
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "flex h-6 items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o.dot && <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", o.dot)} />}
              {o.label}
              <span className={cn("rounded px-1 font-mono text-[10px] tabular-nums", on ? "bg-muted text-muted-foreground" : "text-muted-foreground/80")}>{n(facets.status[o.value])}</span>
            </button>
          </Tip>
        );
      })}
    </div>
  );
}

/** Mutually exclusive choices, each with its count. */
function Choices<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; count: number; title?: string }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-0.5 rounded-md bg-muted p-0.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-6 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[5px] px-1.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
            <span className={cn("font-mono text-[10px] tabular-nums", on ? "text-muted-foreground" : "opacity-70")}>{n(o.count)}</span>
          </button>
        );
      })}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t px-3 py-2.5 first:border-t-0">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-[11px] font-semibold text-foreground">{title}</h3>
        {hint && <p className="truncate text-[10px] text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const parseBound = (raw: string) => {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(64, Math.max(0, Math.round(value))) : null;
};

export function formatWidth(w: WidthRange) {
  if (w.min !== null && w.max !== null) return w.min === w.max ? `${w.min} px` : `${w.min}–${w.max} px`;
  if (w.min !== null) return `≥ ${w.min} px`;
  return `≤ ${w.max} px`;
}

/** Glyph counts for each whole pixel of advance. Clicking a bar selects exactly that width. */
function WidthHistogram({ widths, width, onChange }: { widths: number[]; width: WidthRange | null; onChange: (w: WidthRange | null) => void }) {
  const max = Math.max(1, ...widths);
  const lo = width?.min ?? 0;
  const hi = width?.max ?? WIDTH_BINS - 1;
  const active = isWidthActive(width);
  return (
    <div>
      <div className="flex h-14 items-end gap-px" role="group" aria-label="Characters by width">
        {widths.map((count, i) => {
          const inside = active && i >= lo && i <= hi;
          const last = i === WIDTH_BINS - 1;
          const label = `${last ? `${i} px or wider` : `${i} px`}: ${n(count)} characters`;
          return (
            <button
              key={i}
              type="button"
              title={label}
              aria-label={label}
              disabled={count === 0}
              onClick={() => onChange(last ? { min: i, max: null } : { min: i, max: i })}
              className="group flex h-full min-w-0 flex-1 items-end disabled:cursor-default"
            >
              <span
                className={cn("w-full rounded-t-[2px] transition-colors", inside ? "bg-primary" : "bg-muted-foreground/25 group-hover:bg-muted-foreground/55")}
                style={{ height: count ? `${Math.max(3, Math.round(Math.sqrt(count / max) * 100))}%` : 0 }}
              />
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[9px] text-muted-foreground">
        {[0, 4, 8, 12, 16, 20, 24].map((tick) => (
          <span key={tick}>{tick === 24 ? "24+" : tick}</span>
        ))}
      </div>
    </div>
  );
}

/** Counts that a preset would show, from the histogram. */
function presetCount(widths: number[], range: WidthRange) {
  let sum = 0;
  for (let i = 0; i < WIDTH_BINS; i++) {
    const last = i === WIDTH_BINS - 1;
    if (last && range.max !== null) continue;
    if ((range.min === null || i >= range.min) && (range.max === null || i <= range.max)) sum += widths[i];
  }
  return sum;
}

export function FilterPanel({ values, onChange, facets, versions, providers }: { values: FilterValues; onChange: (patch: Partial<FilterValues>) => void; facets: Facets; versions: VersionInfo[]; providers: string[] }) {
  const [open, setOpen] = useState(false);
  const count = activeFilterCount(values);
  const { width } = values;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={count ? `Filters, ${count} active` : "Filters"} className={cn("gap-1.5", count > 0 && "border-primary/50")}>
          <SlidersHorizontal />
          Filters
          {count > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">{count}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Filters">
        <Section title="Width" hint="Whole GUI pixels">
          <div className="mb-2 grid grid-cols-4 gap-1">
            {WIDTH_PRESETS.map((p) => {
              const on = sameWidth(width, p.range);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange({ width: on ? null : p.range })}
                  className={cn("flex flex-col items-start rounded-md border px-2 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-primary bg-selection" : "hover:bg-accent")}
                >
                  <span className="text-[11px] font-medium">{p.label}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{n(presetCount(facets.widths, p.range))}</span>
                </button>
              );
            })}
          </div>
          <WidthHistogram widths={facets.widths} width={width} onChange={(w) => onChange({ width: w })} />
          <div className="mt-2 flex items-center gap-1.5 text-[11px]">
            <label className="flex items-center gap-1 text-muted-foreground">
              From
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={64}
                aria-label="Minimum width in pixels"
                value={width?.min ?? ""}
                placeholder="any"
                onChange={(e) => onChange({ width: { min: parseBound(e.target.value), max: width?.max ?? null } })}
                className="h-6 w-14 rounded-md border border-input bg-background px-1.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <label className="flex items-center gap-1 text-muted-foreground">
              to
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={64}
                aria-label="Maximum width in pixels"
                value={width?.max ?? ""}
                placeholder="any"
                onChange={(e) => onChange({ width: { min: width?.min ?? null, max: parseBound(e.target.value) } })}
                className="h-6 w-14 rounded-md border border-input bg-background px-1.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            {isWidthActive(width) && (
              <button type="button" onClick={() => onChange({ width: null })} className="ml-auto text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                Any width
              </button>
            )}
          </div>
        </Section>

        <Section title="Character class" hint="Unicode general category">
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
            {CATEGORY_GROUPS.map((g) => {
              const on = values.categories.includes(g.id);
              const total = facets.categories[g.id];
              return (
                <li key={g.id}>
                  <label className={cn("flex h-7 cursor-pointer items-center gap-2 rounded-md px-1.5 text-xs hover:bg-accent", total === 0 && !on && "text-muted-foreground")}>
                    <Checkbox
                      checked={on}
                      onCheckedChange={(checked) => onChange({ categories: checked === true ? [...values.categories, g.id] : values.categories.filter((x) => x !== g.id) })}
                    />
                    <span className="font-medium">{g.label}</span>
                    <span className="hidden min-w-0 flex-1 truncate font-mono text-[10px] text-muted-foreground sm:block">{g.hint}</span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">{n(total)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section title="Writing systems" hint="Checked = hidden">
          <div className="mb-1 flex justify-end">
            <button
              type="button"
              onClick={() => {
                const east = EAST_ASIAN_SCRIPTS.every((id) => values.hideScripts.includes(id));
                onChange({ hideScripts: east ? values.hideScripts.filter((id) => !EAST_ASIAN_SCRIPTS.includes(id)) : [...new Set([...values.hideScripts, ...EAST_ASIAN_SCRIPTS])] });
              }}
              className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {EAST_ASIAN_SCRIPTS.every((id) => values.hideScripts.includes(id)) ? "Show East Asian" : "Hide East Asian"}
            </button>
          </div>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
            {SCRIPT_GROUPS.map((g) => {
              const hidden = values.hideScripts.includes(g.id);
              const total = facets.scripts[g.id];
              return (
                <li key={g.id}>
                  <label className={cn("flex h-7 cursor-pointer items-center gap-2 rounded-md px-1.5 text-xs hover:bg-accent", hidden && "text-muted-foreground")}>
                    <Checkbox
                      checked={hidden}
                      onCheckedChange={(checked) => onChange({ hideScripts: checked === true ? [...values.hideScripts, g.id] : values.hideScripts.filter((x) => x !== g.id) })}
                    />
                    <span className={cn("font-medium", hidden && "line-through decoration-muted-foreground/60")}>{g.label}</span>
                    <span className="hidden min-w-0 flex-1 truncate font-mono text-[10px] text-muted-foreground sm:block">{g.hint}</span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">{n(total)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section title="Ink" hint="Blank = spacing only">
          <Choices
            label="Ink"
            value={values.ink}
            onChange={(v) => onChange({ ink: v })}
            options={[
              { value: "any", label: "Any", count: facets.ink.any },
              { value: "ink", label: "Has ink", count: facets.ink.ink, title: "The glyph draws pixels" },
              { value: "blank", label: "Blank", count: facets.ink.blank, title: "Spacing only: no pixels are drawn" },
            ]}
          />
        </Section>

        <Section title="Web fonts" hint="Covered by the site's Noto fonts">
          <Choices
            label="Web fonts"
            value={values.web}
            onChange={(v) => onChange({ web: v })}
            options={[
              { value: "any", label: "Any", count: facets.web.any },
              { value: "yes", label: "Covered", count: facets.web.yes, title: "A Noto web font the site can load covers this code point" },
              { value: "no", label: "Not covered", count: facets.web.no },
            ]}
          />
        </Section>

        <Section title="Providers" hint="Font definitions that claim it">
          <Choices
            label="Multiple providers"
            value={values.overrides}
            onChange={(v) => onChange({ overrides: v })}
            options={[
              { value: "any", label: "Any", count: facets.overrides.any },
              { value: "yes", label: "Multiple", count: facets.overrides.yes, title: "Two or more providers define it. The first one listed wins." },
              { value: "no", label: "Single", count: facets.overrides.no, title: "Only one provider defines it." },
            ]}
          />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Select label="Source" value={values.provider} onChange={(v) => onChange({ provider: v })} options={[{ value: "any", label: "All sources" }, ...providers.map((p) => ({ value: p, label: p }))]} className="w-full min-w-0" />
            <Select
              label="Introduced"
              value={values.since ?? "any"}
              onChange={(v) => onChange({ since: v === "any" ? null : v })}
              options={[{ value: "any", label: "Any time" }, ...versions.map((v) => ({ value: v.id, label: `Since ${v.id}`, detail: v.date.slice(0, 4) }))]}
              className="w-full min-w-0"
            />
          </div>
        </Section>

        <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t bg-popover px-3 py-2">
          <span className="font-mono text-[10px] text-muted-foreground">{count ? `${count} active` : "No filters"}</span>
          <div className="flex gap-1.5">
            <Button variant="ghost" size="sm" disabled={!count} onClick={() => onChange(PANEL_DEFAULTS)}>
              Reset
            </Button>
            <Button variant="default" size="sm" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Removable badges for every active filter. Renders nothing when nothing narrows the list. */
export function ActiveFilters({ values, onChange }: { values: FilterValues; onChange: (patch: Partial<FilterValues>) => void }) {
  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (isWidthActive(values.width)) chips.push({ key: "width", label: formatWidth(values.width), remove: () => onChange({ width: null }) });
  for (const id of values.categories) {
    const group = CATEGORY_GROUPS.find((g) => g.id === id)!;
    chips.push({ key: `cat:${id}`, label: group.label, remove: () => onChange({ categories: values.categories.filter((x) => x !== id) }) });
  }
  for (const id of values.hideScripts) {
    const group = SCRIPT_GROUPS.find((g) => g.id === id)!;
    chips.push({ key: `script:${id}`, label: `Hide ${group.label}`, remove: () => onChange({ hideScripts: values.hideScripts.filter((x) => x !== id) }) });
  }
  if (values.ink !== "any") chips.push({ key: "ink", label: values.ink === "blank" ? "Blank" : "Has ink", remove: () => onChange({ ink: "any" }) });
  if (values.web !== "any") chips.push({ key: "web", label: values.web === "yes" ? "Covered by web font" : "Not on web font", remove: () => onChange({ web: "any" }) });
  if (values.overrides !== "any") chips.push({ key: "overrides", label: values.overrides === "yes" ? "Multiple providers" : "Single provider", remove: () => onChange({ overrides: "any" }) });
  if (values.provider !== "any") chips.push({ key: "provider", label: `Source: ${values.provider}`, remove: () => onChange({ provider: "any" }) });
  if (values.since) chips.push({ key: "since", label: `Since ${values.since}`, remove: () => onChange({ since: null }) });
  if (!chips.length) return null;
  return (
    <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto" role="group" aria-label="Active filters">
      {chips.map((c) => (
        <span key={c.key} className="inline-flex h-5 max-w-44 shrink-0 items-center gap-0.5 rounded-md border bg-background pl-1.5 pr-0.5 text-[11px] font-medium text-foreground shadow-xs">
          <span className="truncate">{c.label}</span>
          <button type="button" aria-label={`Remove ${c.label}`} onClick={c.remove} className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <button type="button" onClick={() => onChange(PANEL_DEFAULTS)} className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
        Clear filters
      </button>
    </div>
  );
}

export const SORT_OPTIONS: { value: Sort; label: string }[] = [
  { value: "relevance", label: "Default order" },
  { value: "code-asc", label: "Code point ↑" },
  { value: "code-desc", label: "Code point ↓" },
  { value: "name-asc", label: "Name A–Z" },
  { value: "name-desc", label: "Name Z–A" },
  { value: "width-asc", label: "Narrowest first" },
  { value: "width-desc", label: "Widest first" },
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "category", label: "Unicode category" },
];

export function SortMenu({ value, onChange, searching }: { value: Sort; onChange: (v: Sort) => void; searching: boolean }) {
  return (
    <Select
      label="Sort order"
      prefix="Sort"
      value={value}
      onChange={(v) => onChange(v as Sort)}
      options={SORT_OPTIONS.map((o) => (o.value === "relevance" && searching ? { ...o, label: "Best match" } : o))}
      className="min-w-0 max-w-44"
    />
  );
}
