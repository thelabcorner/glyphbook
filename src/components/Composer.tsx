/** String builder with a pixel preview using the selected version's glyphs and widths. */
import { Copy, Trash2, X } from "lucide-react";
import { memo, useMemo } from "react";
import { getGlyph } from "@/lib/assets";
import { uplus, type CatalogModel } from "@/lib/catalog";
import { javaEscape } from "@/lib/formats";
import type { FontId } from "@/lib/types";
import { useApp, useAssets } from "./context";
import { BASELINE, rasterPath } from "./Glyph";
import { Button, Tip } from "./ui";

interface StringPart {
  d: string;
  shadow: string;
  x: number;
  box?: boolean;
}

/** Lays the string out with the given version's advances. Glyphs still loading are counted as pending. */
function layoutString(model: CatalogModel, value: string, versionId: string, fontId: FontId, legacy: boolean | undefined) {
  let x = 0;
  let pending = 0;
  const missing: number[] = [];
  const parts: StringPart[] = [];
  for (const ch of value) {
    const cp = ch.codePointAt(0)!;
    const g = getGlyph(model, versionId, fontId, cp);
    if (g.status === "ready") {
      const r = g.raster;
      const offset = r.scale < 1 ? 0.5 : 1;
      parts.push({ d: rasterPath(r, x), shadow: rasterPath(r, x + offset, BASELINE - r.ascent + offset), x });
      x += r.advance;
    } else if (g.status === "missing") {
      missing.push(cp);
      // 1.13+ draws a 5×8 box; older renderers draw nothing.
      if (!legacy) {
        parts.push({ d: `M${x} 3h5v8h-5zM${x + 1} 4v6h3v-6z`, shadow: "", x, box: true });
        x += 6;
      }
    } else pending++;
  }
  return { x, pending, missing, parts };
}

function ComposerView({ value, onChange, onClose, versionId, fontId }: { value: string; onChange: (v: string) => void; onClose: () => void; versionId: string; fontId: FontId }) {
  const { model, copy } = useApp();
  // Textures arriving change the layout, so the layout follows the asset revision.
  const { revision } = useAssets();
  const legacy = model.font(versionId, "default")?.providers.some((p) => p.type === "bitmap" && p.hardcoded);
  const { x, pending, missing, parts } = useMemo(() => layoutString(model, value, versionId, fontId, legacy), [model, value, versionId, fontId, legacy, revision]);
  const view = Math.max(x + 4, 200);

  return (
    <div className="border-t bg-panel px-3 py-2">
      <div className="flex items-center gap-2">
        <label htmlFor="composer" className="text-xs font-semibold">
          String
        </label>
        <input
          id="composer"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type, paste, or add characters with A"
          spellCheck={false}
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button size="sm" disabled={!value} onClick={() => copy(value, "string")}>
          <Copy /> Text
        </Button>
        <Button size="sm" disabled={!value} onClick={() => copy(javaEscape(value), "escaped string")}>
          <Copy /> <span className="hidden sm:inline">Escaped</span>
          <span className="sm:hidden">\u</span>
        </Button>
        <Tip label="Clear">
          <Button size="icon" variant="ghost" disabled={!value} onClick={() => onChange("")} aria-label="Clear string">
            <Trash2 />
          </Button>
        </Tip>
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close string builder">
          <X />
        </Button>
      </div>
      <div className="mt-2 overflow-x-auto rounded-md bg-[#1c1c1f]">
        <svg height={48} width={view * 3} viewBox={`-2 -1 ${view} 16`} preserveAspectRatio="xMinYMid meet" shapeRendering="crispEdges" role="img" aria-label="Minecraft preview of the string">
          {parts.map((p, i) => (
            <g key={i}>
              <path d={p.shadow} fill="#3f3f3f" />
              <path d={p.d} fill={p.box ? "#f87171" : "#ffffff"} fillRule="evenodd" />
            </g>
          ))}
        </svg>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground" aria-live="polite">
        {Array.from(value).length} characters · {value.length} UTF-16 units · {pending ? "measuring…" : `${x} px wide`}
        {!pending && x > 90 && " · exceeds a 90 px sign line"}
        {value.includes("§") && " · § codes are drawn literally here"}
        {missing.length > 0 && <span className="text-bad"> · {missing.slice(0, 5).map(uplus).join(", ")} unsupported</span>}
      </p>
    </div>
  );
}

/** Memoized: the string builder re-renders only when its own text, version or font changes, or textures arrive. */
export const Composer = memo(ComposerView);
