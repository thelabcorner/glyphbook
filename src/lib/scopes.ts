/** Curated, task-oriented subsets of the Unicode and Minecraft glyph repertoire. */
import { isPrivateUse, type CatalogModel } from "./catalog";
import type { FontId } from "./types";

export type Scope = { type: "all" } | { type: "favorites" } | { type: "collection"; id: string } | { type: "category"; id: string } | { type: "block"; id: number };
type Test = (cp: number, ctx: { model: CatalogModel; versionId: string; fontId: FontId }) => boolean;
const ranges = (...r: [number, number][]): Test => cp => r.some(([a,b]) => cp >= a && cp <= b);
const nameHas = (...words: string[]): Test => (cp, {model}) => { const n=model.name(cp).name.toLowerCase(); return words.some(w => n.includes(w)); };
const both = (a: Test,b: Test): Test => (cp,ctx) => a(cp,ctx)&&b(cp,ctx);
const any = (...tests: Test[]): Test => (cp,ctx) => tests.some(t=>t(cp,ctx));
const has = (...words: string[]) => nameHas(...words);
const inRanges = (...r: [number,number][]) => ranges(...r);

export const COLLECTIONS: { id: string; label: string; test: Test }[] = [
  {id:"pixel",label:"Minecraft pixel glyphs",test:(cp,{model,versionId,fontId})=>{const m=model.support(cp,versionId,fontId).mapping;return !!m&&model.font(versionId,fontId)!.providers[m.provider].type==="bitmap";}},
  {id:"arrows",label:"All arrows",test:any(inRanges([0x2190,0x21ff],[0x27f0,0x27ff],[0x2900,0x297f],[0x2b00,0x2b11],[0x1f800,0x1f8ff]),has("arrow"))},
  {id:"arrows-basic",label:"Cardinal & diagonal arrows",test:inRanges([0x2190,0x2199],[0x2b00,0x2b0d])},
  {id:"arrows-double",label:"Double & paired arrows",test:inRanges([0x21d0,0x21ff],[0x2900,0x290f])},
  {id:"arrows-hooked",label:"Hooked, curved & harpoon arrows",test:both(inRanges([0x21a0,0x21cf],[0x2934,0x297f]),has("arrow","harpoon"))},
  {id:"arrows-math",label:"Arrow operators & relations",test:inRanges([0x21a6,0x21ff],[0x2a00,0x2aff])},
  {id:"box",label:"Box drawing & frames",test:inRanges([0x2500,0x257f])},
  {id:"blocks",label:"Blocks, shades & fills",test:inRanges([0x2580,0x259f])},
  {id:"braille",label:"Braille patterns",test:inRanges([0x2800,0x28ff])},
  {id:"shapes",label:"Geometric shapes",test:inRanges([0x25a0,0x25ff],[0x2b12,0x2b2f],[0x1f780,0x1f7ff])},
  {id:"squares",label:"Squares & rectangles",test:inRanges([0x25a0,0x25a1],[0x25a3,0x25a9],[0x25ab,0x25ad],[0x25ae,0x25b3],[0x25fb,0x25fe])},
  {id:"triangles",label:"Triangles & pointers",test:inRanges([0x25b2,0x25c5],[0x25e2,0x25e5],[0x25b6,0x25b9],[0x25c0,0x25c3])},
  {id:"circles",label:"Circles & targets",test:inRanges([0x25cb,0x25d3],[0x25d6,0x25e1],[0x25ef,0x25ff],[0x2299,0x229a])},
  {id:"diamonds",label:"Diamonds & lozenges",test:inRanges([0x25c6,0x25c8],[0x2662,0x2662],[0x27d0,0x27d0],[0x1f536,0x1f539])},
  {id:"stars",label:"Stars & sparkles",test:any(inRanges([0x2726,0x2734],[0x274b,0x274c],[0x1f31f,0x1f320]),has("star","asterisk","sparkle"))},
  {id:"hearts",label:"Hearts & love",test:any(inRanges([0x2661,0x2665],[0x2763,0x2765],[0x1f490,0x1f49f]),has("heart","love"))},
  {id:"weather",label:"Weather, sky & nature",test:any(inRanges([0x2600,0x2614],[0x1f300,0x1f32f]),has("sun","cloud","rain","snow","weather","comet","umbrella","flower","plant","leaf"))},
  {id:"music",label:"Music & audio",test:any(inRanges([0x2669,0x266f],[0x1f3a7,0x1f3b5]),has("music","musical","note","treble","bass clef"))},
  {id:"math",label:"Math & technical",test:any(inRanges([0x2200,0x22ff],[0x2a00,0x2aff]),has("mathematical","integral","summation","infinity","root","approximately","not equal"))},
  {id:"currency",label:"Currency & prices",test:any(inRanges([0x20a0,0x20cf]),has("currency","dollar sign","euro sign","yen sign","pound sign","rupee","bitcoin"))},
  {id:"tools",label:"Tools, weapons & armor",test:any(inRanges([0x2692,0x269f],[0x1f6e0,0x1f6e7]),has("sword","dagger","pick","hammer","axe","shield","weapon","armor","tools"))},
  {id:"warning",label:"Warnings & markers",test:any(inRanges([0x26a0,0x26a1],[0x2757,0x2757],[0x1f534,0x1f53e]),has("warning","caution","hazard","exclamation","prohibited","radioactive","biohazard"))},
  {id:"zodiac",label:"Zodiac & astrology",test:any(inRanges([0x2648,0x2653]),has("zodiac","aries","taurus","gemini","cancer","leo","virgo","libra","scorpius","sagittarius","capricorn","aquarius","pisces"))},
  {id:"chess",label:"Chess pieces",test:any(inRanges([0x2654,0x265f]),has("chess"))},
  {id:"cards",label:"Playing cards & suits",test:any(inRanges([0x2660,0x2667],[0x1f0a0,0x1f0ff]),has("playing card","card suit","black spade","white spade","black heart suit","black club"))},
  {id:"dice",label:"Dice & game pieces",test:any(inRanges([0x2680,0x2689],[0x1f3b2,0x1f3b2]),has("die face","dice","game die"))},
  {id:"dominoes",label:"Dominoes & tiles",test:any(inRanges([0x1f030,0x1f09f],[0x1f000,0x1f02f]),has("domino","mahjong","playing tile"))},
  {id:"enclosed",label:"Enclosed letters & numbers",test:inRanges([0x2460,0x24ff],[0x3200,0x32ff],[0x1f100,0x1f1ff])},
  {id:"fractions",label:"Fractions & numeral forms",test:inRanges([0x00bc,0x00be],[0x2070,0x209f],[0x2150,0x218f])},
  {id:"spaces",label:"Spaces & invisible text",test:(cp,{model})=>/^(Zs|Cf|Zl|Zp)$/.test(model.category(cp))},
  {id:"pua",label:"Private use glyphs",test:cp=>isPrivateUse(cp)},
];

export const COLLECTION_GROUPS: { label:string; ids:string[] }[] = [
  {label:"Minecraft & layout",ids:["pixel","box","blocks","braille"]},
  {label:"Arrows & direction",ids:["arrows","arrows-basic","arrows-double","arrows-hooked","arrows-math"]},
  {label:"Shapes",ids:["shapes","squares","triangles","circles","diamonds","stars"]},
  {label:"Symbols & signs",ids:["hearts","weather","music","math","currency","tools","warning","zodiac"]},
  {label:"Games",ids:["chess","cards","dice","dominoes"]},
  {label:"Text & special",ids:["enclosed","fractions","spaces","pua"]},
];

export const CATEGORIES: [string, string][] = [["L","Letters"],["M","Combining marks"],["N","Numbers"],["P","Punctuation"],["S","Symbols"],["Z","Separators"],["C","Control & private"]];

type ScopeContext = { model: CatalogModel; versionId: string; fontId: FontId; favorites?: ReadonlySet<number> };

/** The membership test for a scope, resolved once so loops over many code points do no per-call lookups. */
export function scopeMatcher(scope: Scope, ctx: ScopeContext): (cp: number) => boolean {
  if(scope.type==="all") return () => true;
  if(scope.type==="favorites") { const favorites = ctx.favorites; return cp => favorites?.has(cp) ?? false; }
  if(scope.type==="collection") {
    const test = COLLECTIONS.find(c=>c.id===scope.id)?.test;
    return test ? cp => test(cp, ctx) : () => false;
  }
  if(scope.type==="category") { const id = scope.id; return cp => ctx.model.category(cp).startsWith(id); }
  const b=ctx.model.data.blocks[scope.id];
  return cp => !!b && cp>=b[0] && cp<=b[1];
}

export function inScope(scope: Scope, cp: number, ctx: ScopeContext) {
  return scopeMatcher(scope, ctx)(cp);
}
export function scopeLabel(scope:Scope,model:CatalogModel) {
  if(scope.type==="all") return "All characters";
  if(scope.type==="favorites") return "Favorites";
  if(scope.type==="collection") return COLLECTIONS.find(c=>c.id===scope.id)?.label ?? "Collection";
  if(scope.type==="category") return CATEGORIES.find(c=>c[0]===scope.id)?.[1] ?? "Category";
  return model.data.blocks[scope.id]?.[2] ?? "Unicode block";
}
