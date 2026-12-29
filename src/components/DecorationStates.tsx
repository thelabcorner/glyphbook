import type { FontId } from "@/lib/types";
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

const GLYPH_SIZE = 36;

/**
 * Bold, italic, underline and strikethrough combinations for one code point, drawn in the current colour.
 * Each cell's § code is in its tooltip. Cells keep the preview backdrop, so light colours stay visible.
 * Gaps come from cell padding rather than border-spacing, so the outer edges line up with the sidebar.
 */
export function DecorationStates({ cp, versionId, fontId, color, light }: { cp: number; versionId: string; fontId: FontId; color: string; light: boolean }) {
  const backdrop = light ? "#f4f4f5" : "#1c1c1f";
  return (
    <table className="-mx-0.5 w-[calc(100%+0.25rem)] table-fixed border-separate border-spacing-0" aria-label="Rows combine bold and italic; columns combine underline and strikethrough">
      <colgroup>
        <col className="w-16" />
        {LINES.map((line) => (
          <col key={line.key} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className="p-0.5">
            <span className="sr-only">Style</span>
          </th>
          {LINES.map((line) => (
            <th scope="col" key={line.key} className="truncate p-0.5 text-center text-[10px] font-medium text-muted-foreground">
              {line.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {MATRIX.map((row) => (
          <tr key={row.style.key}>
            <th scope="row" className="truncate p-0.5 text-left text-[10px] font-medium text-foreground">
              {row.style.label}
            </th>
            {row.cells.map((cell) => (
              <td key={cell.line.key} title={`${cell.label} · ${cell.codes}`} aria-label={`${cell.label}, ${cell.codes}`} className="p-0.5">
                <div className="flex h-12 items-center justify-center rounded-md border border-border transition-colors hover:border-ring" style={{ color, background: backdrop }}>
                  <Glyph versionId={versionId} fontId={fontId} cp={cp} size={GLYPH_SIZE} appearance={cell.appearance} />
                </div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
