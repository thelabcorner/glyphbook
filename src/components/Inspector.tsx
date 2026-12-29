import { Check, Copy, Plus, Star, X } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { getGlyph } from "@/lib/assets";
import { hex, providerLabel, type SupportState, uplus } from "@/lib/catalog";
import { charOf, formats, isCombining, warnings } from "@/lib/formats";
import { glyphKeywords } from "@/lib/search";
import { bitmapGrid } from "@/lib/raster";
import type { FontId, ProfileFont } from "@/lib/types";
import { cn } from "@/utils/cn";
import { useApp, useGlyphStatus } from "./context";
import { BASELINE, Glyph, LINE, rasterPath, WebGlyph } from "./Glyph";
import { Badge, Button, Tip } from "./ui";
import { Appearance, type AppearanceEffect } from "./Appearance";
import { useFavorites } from "./Favorites";

export const CATEGORY_NAMES: Record<string, string> = {
  L: "Letter",
  M: "Mark",
  N: "Number",
  P: "Punctuation",
  S: "Symbol",
  Z: "Separator",
  C: "Control, format, private",
};

const STATE_LABEL: Record<SupportState, string> = { supported: "Supported", fallback: "Fallback box", unsupported: "Unsupported", unknown: "Unknown" };
const STATE_TONE: Record<SupportState, string> = { supported: "text-ok", fallback: "text-warn", unsupported: "text-bad", unknown: "text-warn" };
const STATE_DOT: Record<SupportState, string> = { supported: "bg-ok", fallback: "bg-warn", unsupported: "bg-input", unknown: "bg-warn" };

function PixelPreview({ versionId, fontId, cp }: { versionId: string; fontId: FontId; cp: number }) {
  const { model } = useApp();
  useGlyphStatus(model, versionId, fontId, cp);
  const g = getGlyph(model, versionId, fontId, cp);
  if (g.status !== "ready")
    return (
      <div className="flex h-40 items-center justify-center bg-[#1c1c1f] px-4 text-center text-xs text-zinc-400" role="status">
        {g.status === "loading" ? (
          <span className="animate-pulse">Loading texture from Mojang…</span>
        ) : g.status === "error" ? (
          g.message
        ) : model.support(cp, versionId, fontId).state === "unknown" ? (
          "Support unknown for this version"
        ) : model.support(cp, versionId, fontId).state === "fallback" ? (
          "The font draws its hex-box placeholder here. No glyph is designed for this code point."
        ) : model.font(versionId, "default")?.providers.some((p) => p.type === "bitmap" && p.hardcoded) ? (
          "Not supported. This version draws nothing."
        ) : (
          "Not supported. The game draws its missing-glyph box."
        )}
      </div>
    );
  const r = g.raster;
  const inkWidth = r.w * r.scale;
  const width = Math.max(r.advance, inkWidth);
  const vw = Math.max(20, width + 4);
  const x0 = Math.floor((vw - width) / 2);
  const step = r.scale;
  const lines: string[] = [];
  for (let x = x0 % 1; x <= vw; x += step) lines.push(`M${x} 0V${LINE + 2}`);
  for (let y = 0; y <= LINE + 2; y += step) lines.push(`M0 ${y}H${vw}`);
  return (
    <svg viewBox={`0 -1 ${vw} ${LINE + 2}`} className="block h-40 w-full bg-[#1c1c1f]" role="img" aria-label={`Pixel view, advance width ${r.advance}`}>
      <path d={lines.join("")} stroke="#ffffff" strokeOpacity={0.06} strokeWidth={0.04} fill="none" />
      {/* advance box */}
      <rect x={x0} y={BASELINE - 8} width={r.advance} height={10} fill="#60a5fa" fillOpacity={0.09} />
      <path d={`M${x0} 0V${LINE}M${x0 + r.advance} 0V${LINE}`} stroke="#60a5fa" strokeOpacity={0.8} strokeWidth={0.08} strokeDasharray=".4 .3" />
      <path d={`M0 ${BASELINE}H${vw}`} stroke="#f87171" strokeOpacity={0.7} strokeWidth={0.08} />
      <path d={rasterPath(r, x0)} fill="#fafafa" shapeRendering="crispEdges" />
    </svg>
  );
}

function sourceDetail(font: ProfileFont, provider: number, cp: number) {
  const p = font.providers[provider];
  if (p.type === "space") return p.builtin ? "Hardcoded in the renderer" : "Space provider (advance only)";
  if (p.type === "bitmap") {
    const row = bitmapGrid(p.chars).rows.findIndex((r) => r.includes(cp));
    const col = bitmapGrid(p.chars).rows[row]?.indexOf(cp);
    return `${p.file.replace("assets/minecraft/", "")} · row ${row + 1}, column ${col + 1}`;
  }
  if (p.type === "legacy_unicode") return `textures/font/unicode_page_${hex(cp).padStart(4, "0").slice(0, 2).toLowerCase()}.png, widths from glyph_sizes.bin`;
  return `${p.file.replace("assets/minecraft/", "")} (bundled Unifont)`;
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="border-t px-3 py-2.5">
    <h3 className="mb-1.5 text-[11px] font-semibold text-muted-foreground">{title}</h3>
    {children}
  </section>
);

export interface InspectorProps {
  cp: number;
  versionId: string;
  fontId: FontId;
  onVersion: (id: string) => void;
  onAdd: (cp: number) => void;
  onClose: () => void;
  color: string;
  onColor: (value: string) => void;
  appearanceDraft: string;
  onAppearanceDraft: (value: string) => void;
  appearanceEffects: AppearanceEffect[];
  onAppearanceEffects: (value: AppearanceEffect[]) => void;
  appearanceLight: boolean;
  onAppearanceLight: (value: boolean) => void;
  onSearch: (value: string) => void;
}

function InspectorView({ cp, versionId, fontId, onVersion, onAdd, onClose, color, onColor, appearanceDraft, onAppearanceDraft, appearanceEffects, onAppearanceEffects, appearanceLight, onAppearanceLight, onSearch }: InspectorProps) {
  const { model, copy } = useApp();
  const favorites = useFavorites();
  const isFavorite = favorites.has(cp);
  const name = model.name(cp);
  const keywords = useMemo(() => glyphKeywords(model, cp), [model, cp]);
  const copyFormats = useMemo(() => formats(cp).slice(1), [cp]);
  const support = model.support(cp, versionId, fontId);
  const font = model.font(versionId, fontId);
  const [copied, setCopied] = useState("");
  useEffect(() => setCopied(""), [cp]);

  const doCopy = (id: string, value: string, label: string) => {
    copy(value, label);
    setCopied(id);
    setTimeout(() => setCopied((c) => (c === id ? "" : c)), 1200);
  };

  const timeline = useMemo(() => model.timeline(cp, fontId).reverse(), [model, cp, fontId]);
  const notes = warnings(cp, name.category);
  const since = model.since(cp, fontId);
  const m = support.mapping;
  const shadowed = m && font ? font.providers.map((_, i) => i).filter((i) => m.shadowed & (1 << i)) : [];

  return (
    <div className="pb-4">
      <header className="flex items-start gap-2 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="select-text break-words text-[13px] font-semibold leading-snug">{name.name}</h2>
          <p className="mt-0.5 select-text font-mono text-xs text-muted-foreground">
            {uplus(cp)} <span className="font-sans">· {model.block(cp)}</span>
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close inspector" className="lg:hidden">
          <X />
        </Button>
      </header>

      <div className="border-y">
        <PixelPreview versionId={versionId} fontId={fontId} cp={cp} />
      </div>
      {keywords.length > 0 && <div className="flex flex-wrap gap-1 px-3 pt-2" aria-label="Search keywords">{keywords.map(word => <button key={word} type="button" title={`Search ${word}`} onClick={() => onSearch(word)} className="rounded border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground">{word}</button>)}</div>}
      <div className="flex items-center gap-3 px-3 py-2">
        <div className="rounded-md border" title="Web font rendering (Noto)">
          <WebGlyph cp={cp} size={52} />
        </div>
        <div className="min-w-0 flex-1 text-[11px] leading-relaxed text-muted-foreground">
          <p>{model.inWebFont(cp) ? "Web font: Noto" : "Not in the Noto web fonts"}</p>
          {!model.inWebFont(cp) && (
            <p>
              System fallback: <span className="select-text text-base text-foreground">{isCombining(name.category) ? "◌" : ""}{charOf(cp)}</span> (varies by device)
            </p>
          )}
          <p className="flex flex-wrap items-center gap-1">
            <Badge className={STATE_TONE[support.state]}>
              {STATE_LABEL[support.state]} · {versionId}
            </Badge>
            <Badge>{CATEGORY_NAMES[name.category[0]]?.split(",")[0] ?? name.category} · {name.category}</Badge>
            {m?.blank && <Badge className="text-warn">Blank</Badge>}
            {isCombining(name.category) && <Badge>Combining</Badge>}
          </p>
          {support.state === "fallback" && (
            <p>Unifont’s placeholder box. No glyph is designed here, so it is hidden by default and not counted as supported.</p>
          )}
        </div>
      </div>
      <div className="flex gap-1.5 px-3 pb-2.5">
        <Button variant="default" className="flex-1" onClick={() => doCopy("char", charOf(cp), uplus(cp) + " character")}>
          {copied === "char" ? <Check /> : <Copy />}
          {copied === "char" ? "Copied" : "Copy character"}
        </Button>
        <Tip label="Add to string (A)">
          <Button onClick={() => onAdd(cp)}>
            <Plus /> String
          </Button>
        </Tip>
        <Tip label={isFavorite ? "Remove from favorites (F)" : "Save to favorites (F)"}>
          <Button variant={isFavorite ? "default" : "outline"} size="icon" disabled={!favorites.ready} aria-label={isFavorite ? "Remove from favorites" : "Save to favorites"} aria-pressed={isFavorite} onClick={() => favorites.toggle(cp)}>
            <Star fill={isFavorite ? "currentColor" : "none"} />
          </Button>
        </Tip>
      </div>

      <Appearance cp={cp} versionId={versionId} fontId={fontId} color={color} onColor={onColor} draft={appearanceDraft} onDraft={onAppearanceDraft} effects={appearanceEffects} onEffects={onAppearanceEffects} light={appearanceLight} onLight={onAppearanceLight} />

      <Section title="Copy as">
        <ul className="-mx-1.5">
          {copyFormats
            .map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  title={f.hint}
                  onClick={() => doCopy(f.id, f.value, f.label)}
                  className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <span className="w-24 shrink-0 text-xs text-muted-foreground">{f.label}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{f.value}</span>
                  {copied === f.id ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />}
                </button>
              </li>
            ))}
        </ul>
      </Section>

      {notes.length > 0 && (
        <Section title="Before you paste">
          <ul className="space-y-1 text-xs leading-relaxed">
            {notes.map((n) => (
              <li key={n} className="border-l-2 border-warn pl-2">
                {n}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={`Source in ${versionId}`}>
        {m && font ? (
          <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-y-1 text-xs">
            <dt className="text-muted-foreground">Provider</dt>
            <dd>{providerLabel(font, m.provider)}</dd>
            <dt className="text-muted-foreground">Location</dt>
            <dd className="min-w-0 select-text break-all font-mono text-[11px]">{sourceDetail(font, m.provider, cp)}</dd>
            <dt className="text-muted-foreground">Advance</dt>
            <dd>{m.advance} GUI px</dd>
            {shadowed.length > 0 && (
              <>
                <dt className="text-muted-foreground" title="Later providers that also define it; the first one wins">
                  Shadows
                </dt>
                <dd>{shadowed.map((i) => providerLabel(font, i)).join(", ")}</dd>
              </>
            )}
          </dl>
        ) : (
          <p className="text-xs text-muted-foreground">{support.reason ?? "No provider in this font defines it."}</p>
        )}
        {font?.derived && <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{font.derived}</p>}
      </Section>

      <Section title={`Versions · ${fontId} font${since ? ` · since ${since.id}` : ""}`}>
        <ul className="-mx-1.5">
          {timeline.map((t) => {
            const active = model.versions.findIndex((v) => v.id === versionId);
            const hi = model.versions.indexOf(t.to);
            const lo = model.versions.indexOf(t.from);
            return (
              <li key={t.from.id}>
                <button
                  type="button"
                  onClick={() => onVersion(t.to.id)}
                  title={`Switch to ${t.to.id}`}
                  className={cn("flex w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-accent", active >= hi && active <= lo && "bg-muted")}
                >
                  <Glyph versionId={t.to.id} fontId={fontId} cp={cp} size={30} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-[11.5px]">
                      {t.from.id}
                      {t.to.id !== t.from.id && ` – ${t.to.id}`}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {t.state === "supported" ? `${t.provider} · adv ${t.advance}` : STATE_LABEL[t.state]}
                    </span>
                  </span>
                  <span aria-label={STATE_LABEL[t.state]} className={cn("size-1.5 rounded-full", STATE_DOT[t.state])} />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-1.5 text-[11px] text-muted-foreground">Releases that are not indexed are unknown.</p>
      </Section>

      {name.aliases.length > 0 && (
        <Section title="Also known as">
          <p className="select-text text-xs leading-relaxed">{name.aliases.join(" · ")}</p>
        </Section>
      )}
    </div>
  );
}

/** Memoized: the inspector only re-renders when the glyph, version, font or appearance state it shows changes. */
export const Inspector = memo(InspectorView);
