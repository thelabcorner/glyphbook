import { charOf } from "@/lib/formats";
import type { FontId } from "@/lib/types";
import { useApp } from "./context";
import { Glyph, type GlyphAppearance } from "./Glyph";

interface Option {
  key: string;
  label: string;
  /** Lower-case name for toasts and labels; empty when the option adds nothing. */
  name: string;
  /** The § codes this option adds. Empty for the plain option, so it never emits a reset. */
  codes: string;
  appearance: GlyphAppearance;
}

const STYLES: Option[] = [
  { key: "regular", label: "Regular", name: "", codes: "", appearance: {} },
  { key: "bold", label: "Bold", name: "bold", codes: "§l", appearance: { bold: true } },
  { key: "italic", label: "Italic", name: "italic", codes: "§o", appearance: { italic: true } },
  { key: "bold-italic", label: "Bold + italic", name: "bold + italic", codes: "§l§o", appearance: { bold: true, italic: true } },
];
const LINES: Option[] = [
  { key: "none", label: "None", name: "", codes: "", appearance: {} },
  { key: "underline", label: "Underline", name: "underline", codes: "§n", appearance: { underlined: true } },
  { key: "strike", label: "Strike", name: "strike", codes: "§m", appearance: { strikethrough: true } },
  { key: "both", label: "Both", name: "underline + strike", codes: "§n§m", appearance: { underlined: true, strikethrough: true } },
];

// Built once: the glyph component's memo only skips a cell when its appearance object is the same.
const MATRIX = STYLES.map((style) => ({
  style,
  cells: LINES.map((line) => ({
    key: line.key,
    name: [style.name, line.name].filter(Boolean).join(", ") || "regular",
    codes: style.codes + line.codes,
    appearance: { ...style.appearance, ...line.appearance } as GlyphAppearance,
  })),
}));

const GLYPH_SIZE = 36;

/**
 * Bold, italic, underline and strikethrough combinations for one code point, drawn in the current colour.
 * Clicking a cell copies the glyph with the colour code and that cell's § codes, in the same format as
 * "Copy § codes". Cells keep the preview backdrop, so light colours stay visible.
 * Gaps come from cell padding rather than border-spacing, so the outer edges line up with the sidebar.
 */
export function DecorationStates({ cp, versionId, fontId, color, colorCode, light }: { cp: number; versionId: string; fontId: FontId; color: string; colorCode: string; light: boolean }) {
  const { copy } = useApp();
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
              <td key={cell.key} className="p-0.5">
                <button
                  type="button"
                  onClick={() => copy(`${colorCode}${cell.codes}${charOf(cp)}§r`, cell.name)}
                  title={`Copy ${cell.name} · ${cell.codes || "no § codes"}`}
                  aria-label={`Copy ${cell.name}`}
                  className="flex h-12 w-full items-center justify-center rounded-md border border-border transition-colors hover:border-ring focus-visible:outline-2 focus-visible:outline-ring"
                  style={{ color, background: backdrop }}
                >
                  <Glyph versionId={versionId} fontId={fontId} cp={cp} size={GLYPH_SIZE} appearance={cell.appearance} />
                </button>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
