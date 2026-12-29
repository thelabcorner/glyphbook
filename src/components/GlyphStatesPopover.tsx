import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { uplus } from "@/lib/catalog";
import type { FontId } from "@/lib/types";
import { Badge } from "./ui";
import { Glyph, type GlyphAppearance } from "./Glyph";

const STYLES: { key: string; label: string; code: string; appearance: GlyphAppearance }[] = [
  { key: "regular", label: "Regular", code: "§r", appearance: {} },
  { key: "bold", label: "Bold", code: "§l", appearance: { bold: true } },
  { key: "italic", label: "Italic", code: "§o", appearance: { italic: true } },
  { key: "bold-italic", label: "Bold + italic", code: "§l§o", appearance: { bold: true, italic: true } },
];
const LINES: { key: string; label: string; code: string; appearance: GlyphAppearance }[] = [
  { key: "none", label: "None", code: "—", appearance: {} },
  { key: "underline", label: "Underline", code: "§n", appearance: { underlined: true } },
  { key: "strike", label: "Strike", code: "§m", appearance: { strikethrough: true } },
  { key: "both", label: "Both", code: "§n§m", appearance: { underlined: true, strikethrough: true } },
];

// Built once: the glyph component's memo only skips a cell when its appearance object is the same.
const MATRIX = STYLES.map((style) => ({
  style,
  cells: LINES.map((line) => {
    const codes = [style.code === "§r" ? "" : style.code, line.code === "—" ? "" : line.code].filter(Boolean).join("") || "§r";
    return { line, appearance: { ...style.appearance, ...line.appearance } as GlyphAppearance, codes, label: `${style.label} + ${line.label}` };
  }),
}));

export function GlyphStatesPopover({ id, x, y, cp, color, versionId, fontId }: { id: string; x: number; y: number; cp: number; color: string; versionId: string; fontId: FontId }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 8;
    const left = x + rect.width + gap <= innerWidth - 8 ? x + gap : x - rect.width + 44;
    const top = Math.max(8, Math.min(y - 4, innerHeight - rect.height - 8));
    el.style.left = `${Math.max(8, Math.min(left, innerWidth - rect.width - 8))}px`;
    el.style.top = `${top}px`;
  }, [x, y]);

  return createPortal(
    <div id={id} ref={ref} className="glyph-state-popover" role="region" aria-label="Decoration states" style={{ color, left: x + 8, top: y - 4 }}>
      <header className="glyph-state-head">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold">Decoration states</span>
            <Badge className="h-4 px-1 text-[8px] leading-none">16 STATES</Badge>
          </div>
          <div className="mt-0.5 truncate font-mono text-[9px] text-muted-foreground">{uplus(cp)} · {versionId} · {fontId}</div>
        </div>
        <div className="glyph-state-axis-note"><span>ROWS</span> bold / italic <span>·</span> <span>COLUMNS</span> underline / strike</div>
      </header>

      <div className="glyph-state-matrices">
        <section className="glyph-state-panel" aria-label="Bold, italic, underline and strikethrough combinations">
          <div className="glyph-state-panel-head"><span className="text-[10px] font-medium">Glyph preview</span></div>
          <table className="glyph-state-table" aria-label="Rows combine bold and italic; columns combine underline and strikethrough">
            <colgroup><col className="glyph-state-style-col"/><col/><col/><col/><col/></colgroup>
            <thead>
              <tr>
                <th scope="col" className="glyph-state-corner"><span>STYLE ↓</span><span>LINE →</span></th>
                {LINES.map(line => <th scope="col" key={line.key}><span className="glyph-state-axis-label">{line.label}</span><code>{line.code}</code></th>)}
              </tr>
            </thead>
            <tbody>
              {MATRIX.map(row => <tr key={row.style.key}>
                <th scope="row"><span className="glyph-state-axis-label">{row.style.label}</span><code>{row.style.code}</code></th>
                {row.cells.map(cell => <td key={cell.line.key} title={`${cell.label} · ${cell.codes}`} aria-label={`${cell.label}, ${cell.codes}`}>
                    <div className="glyph-state-cell">
                      <Glyph versionId={versionId} fontId={fontId} cp={cp} size={25} appearance={cell.appearance}/>
                    </div>
                  </td>)}
              </tr>)}
            </tbody>
          </table>
        </section>
      </div>
      <footer className="glyph-state-foot"><span>§l bold</span><span>§o italic</span><span>§n underline</span><span>§m strike</span></footer>
    </div>,
    document.body,
  );
}
