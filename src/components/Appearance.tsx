import { Bold, Italic, Underline, Strikethrough, RotateCcw, Copy, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { getGlyph } from "@/lib/assets";
import { charOf } from "@/lib/formats";
import type { FontId } from "@/lib/types";
import { useApp, useGlyphStatus } from "./context";
import { Glyph, obfuscatedGlyph, useObfuscationTick } from "./Glyph";
import { DecorationStates } from "./DecorationStates";

const COLORS = [["0","Black","#000000"],["1","Dark blue","#0000aa"],["2","Dark green","#00aa00"],["3","Dark aqua","#00aaaa"],["4","Dark red","#aa0000"],["5","Dark purple","#aa00aa"],["6","Gold","#ffaa00"],["7","Gray","#aaaaaa"],["8","Dark gray","#555555"],["9","Blue","#5555ff"],["a","Green","#55ff55"],["b","Aqua","#55ffff"],["c","Red","#ff5555"],["d","Light purple","#ff55ff"],["e","Yellow","#ffff55"],["f","White","#ffffff"]] as const;
const EFFECTS = [["bold","Bold","l",Bold],["italic","Italic","o",Italic],["underlined","Underline","n",Underline],["strikethrough","Strikethrough","m",Strikethrough],["obfuscated","Obfuscated","k",null]] as const;
type Effect = typeof EFFECTS[number][0];
export type AppearanceEffect = Effect;

/**
 * The preview box. Obfuscation ticks 20 times a second, so the tick lives here:
 * only this box re-renders on each tick, not the whole panel.
 */
function AppearancePreview({ cp, versionId, fontId, color, light, effects }: { cp: number; versionId: string; fontId: FontId; color: string; light: boolean; effects: AppearanceEffect[] }) {
  const { model } = useApp();
  useGlyphStatus(model, versionId, fontId, cp);
  const glyph = getGlyph(model, versionId, fontId, cp);
  const obfuscating = effects.includes("obfuscated");
  const obfuscationTick = useObfuscationTick(obfuscating);
  const previewCp = obfuscating ? obfuscatedGlyph(model, versionId, fontId, cp, obfuscationTick) : cp;
  const previewEffects = useMemo(() => ({ bold: effects.includes('bold'), italic: effects.includes('italic'), underlined: effects.includes('underlined'), strikethrough: effects.includes('strikethrough') }), [effects]);
  return (
    <div className="flex h-28 items-center justify-center rounded-md border" style={{background:light?'#f4f4f5':'#1c1c1f',color}}>
      {glyph.status === 'ready' ? <Glyph versionId={versionId} fontId={fontId} cp={previewCp} size={96} appearance={previewEffects}/> : <span className="text-xs text-zinc-400">{glyph.status === 'loading' ? 'Loading texture…' : glyph.status === 'error' ? 'Texture unavailable' : 'No glyph to preview'}</span>}
    </div>
  );
}

export function Appearance({ cp, versionId, fontId, color, onColor, draft, onDraft, effects, onEffects, light, onLight }: { cp: number; versionId: string; fontId: FontId; color: string; onColor: (value:string)=>void; draft: string; onDraft: (value:string)=>void; effects: AppearanceEffect[]; onEffects: (value:AppearanceEffect[])=>void; light: boolean; onLight: (value:boolean)=>void }) {
  const { copy } = useApp();
  const [statesOpen, setStatesOpen] = useState(false);
  const valid = /^#[0-9a-f]{6}$/i.test(draft);
  const selected = COLORS.find(c => c[2] === color.toLowerCase());
  const update = (v:string) => {onDraft(v); if (/^#[0-9a-f]{6}$/i.test(v)) onColor(v.toLowerCase());};
  const reset = () => {onColor('#ffffff');onDraft('#ffffff');onEffects([]);onLight(false);};
  const component = { text: charOf(cp), color, ...Object.fromEntries(effects.map(e => [e,true])) };
  const legacy = selected ? `§${selected[0]}` : `§x${color.slice(1).split('').map(c=>`§${c}`).join('')}`;
  return <section className="border-t px-3 py-2.5" aria-label="Appearance">
    <div className="mb-2 flex items-center justify-between"><h3 className="text-[11px] font-semibold text-muted-foreground">Appearance</h3><button title="Reset appearance" aria-label="Reset appearance" className="rounded p-1 text-muted-foreground hover:bg-accent" onClick={reset}><RotateCcw className="size-3.5" /></button></div>
    <AppearancePreview cp={cp} versionId={versionId} fontId={fontId} color={color} light={light} effects={effects} />
    <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground"><span>Minecraft colors</span><div><button aria-pressed={!light} className="rounded px-1.5 hover:bg-accent" onClick={()=>onLight(false)}>Dark</button><button aria-pressed={light} className="rounded px-1.5 hover:bg-accent" onClick={()=>onLight(true)}>Light</button></div></div>
    <div className="mt-1 grid grid-cols-8 gap-1">{COLORS.map(([code,name,value])=><button key={code} title={`${name} · §${code} · ${value}`} aria-label={`${name}, section ${code}`} aria-pressed={color===value} className="h-6 rounded border border-border p-1 focus-visible:outline-2 focus-visible:outline-ring" onClick={()=>update(value)}><span className="block h-full rounded-[2px]" style={{background:value,outline:color===value?'2px solid var(--foreground)':'1px solid #71717a'}}/></button>)}</div>
    <div className="mt-2 flex items-center gap-2"><label htmlFor="color-hex" className="text-[11px] text-muted-foreground">Hex</label><input id="color-hex" value={draft} onChange={e=>update(e.target.value)} aria-invalid={!valid} spellCheck={false} className="h-7 min-w-0 flex-1 rounded border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"/><input type="color" aria-label="Choose custom color" value={color} onChange={e=>update(e.target.value)} className="h-7 w-8 rounded border bg-background p-0.5"/></div>
    {!valid && <p className="mt-1 text-[11px] text-bad">Use a six-digit hex color, such as #55ff55.</p>}
    <div className="mt-2 flex items-center gap-1"><div className="flex gap-1" role="group" aria-label="Text decorations">{EFFECTS.map(([id,label,code,Icon])=><button key={id} aria-label={`${label}, section ${code}`} title={`${label} · §${code}`} aria-pressed={effects.includes(id)} onClick={()=>onEffects(effects.includes(id)?effects.filter(x=>x!==id):[...effects,id])} className={`grid size-7 place-items-center rounded border hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring ${effects.includes(id)?'bg-accent text-foreground':'text-muted-foreground'}`}>{Icon ? <Icon className="size-3.5"/> : <span className="font-mono text-xs">k</span>}</button>)}</div><button type="button" aria-expanded={statesOpen} aria-controls={statesOpen ? "appearance-decoration-states" : undefined} onClick={() => setStatesOpen(!statesOpen)} className="flex h-7 min-w-0 flex-1 items-center justify-between gap-1 whitespace-nowrap rounded border px-1.5 text-[11px] hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"><span className="truncate">Decoration states</span><ChevronDown className={`size-3.5 shrink-0 transition-transform ${statesOpen ? "rotate-180" : ""}`} /></button></div>{statesOpen && <div id="appearance-decoration-states" role="region" aria-label="Decoration states" className="mt-2"><DecorationStates cp={cp} versionId={versionId} fontId={fontId} color={color} colorCode={legacy} light={light} /></div>}
    <div className="mt-2 flex gap-1"><button className="flex h-7 flex-1 items-center justify-center gap-1 rounded border text-[11px] hover:bg-accent" onClick={()=>copy(JSON.stringify(component),'text component')}><Copy className="size-3"/>Copy JSON</button><button className="flex h-7 flex-1 items-center justify-center gap-1 rounded border text-[11px] hover:bg-accent" onClick={()=>copy(legacy+EFFECTS.filter(e=>effects.includes(e[0])).map(e=>`§${e[2]}`).join('')+charOf(cp)+'§r','formatted text')}><Copy className="size-3"/>Copy § codes</button></div>
    <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">§k cycles same-width glyphs at game-tick speed; reduced motion holds one sample. Hex support varies by version and context.</p>
  </section>;
}
