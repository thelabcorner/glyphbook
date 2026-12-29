import { hex, isPrivateUse, uplus } from "./catalog";

const unit = (u: number) => "\\u" + u.toString(16).toUpperCase().padStart(4, "0");

/** Java / JSON escape; supplementary characters become a surrogate pair. */
export function javaEscape(text: string) {
  let out = "";
  for (let i = 0; i < text.length; i++) out += unit(text.charCodeAt(i));
  return out;
}

export const charOf = (cp: number) => String.fromCodePoint(cp);

export interface Format {
  id: string;
  label: string;
  value: string;
  hint?: string;
}

export function formats(cp: number): Format[] {
  const c = charOf(cp);
  const esc = javaEscape(c);
  const out: Format[] = [
    { id: "char", label: "Character", value: c },
    { id: "code", label: "Code point", value: uplus(cp) },
    { id: "java", label: "Java / JSON", value: esc, hint: "UTF-16 escape for JSON, lang files, Java and data packs" },
    { id: "js", label: "ES / Rust", value: `\\u{${hex(cp)}}` },
    { id: "python", label: "Python / YAML", value: cp > 0xffff ? "\\U" + hex(cp).padStart(8, "0") : unit(cp) },
    { id: "html", label: "HTML", value: `&#x${hex(cp)};` },
    { id: "tellraw", label: "/tellraw", value: `/tellraw @a {"text":"${esc}"}`, hint: "Escaped text component, accepted across versions since 1.7" },
    { id: "utf8", label: "UTF-8 bytes", value: Array.from(new TextEncoder().encode(c), (b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ") },
  ];
  if (isPrivateUse(cp))
    out.push({
      id: "provider",
      label: "Font provider",
      value: JSON.stringify({ type: "bitmap", file: "namespace:font/glyph.png", ascent: 7, height: 8, chars: ["_"] }).replace('"_"', `"${esc}"`),
      hint: "Resource-pack provider mapping an image to this private-use character",
    });
  return out;
}

export function isCombining(category: string) {
  return category === "Mn" || category === "Mc" || category === "Me";
}

export function isInvisibleCategory(category: string) {
  return category === "Cc" || category === "Cf" || category === "Zs" || category === "Zl" || category === "Zp";
}

/** Practical caveats a server owner or mapmaker needs before pasting. */
export function warnings(cp: number, category: string): string[] {
  const out: string[] = [];
  if (cp === 0xa7) out.push("§ starts a formatting code. The game consumes it and the next character instead of drawing it.");
  if (category === "Cc") out.push("Control character: chat, signs and commands reject or strip it, even though a font may map it.");
  if (isCombining(category)) out.push("Combining mark: Minecraft draws it as a separate glyph; it does not stack on the previous one as web text does.");
  if (category === "Cf") out.push("Invisible format character. Easy to paste without noticing.");
  if (category === "Zs" && cp !== 32) out.push("Looks like a space but is a different character.");
  if (isPrivateUse(cp)) out.push("Private use: appearance depends entirely on the font or resource pack in use.");
  if (cp >= 0x10000) out.push("Outside the BMP: two UTF-16 units in Java, and not renderable before 1.16.");
  if ((cp >= 0x590 && cp <= 0x8ff) || (cp >= 0xfb1d && cp <= 0xfefc)) out.push("Right-to-left script: in-game reordering and shaping are not assessed here.");
  return out;
}
