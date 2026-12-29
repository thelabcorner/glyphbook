/** The vocabulary the filter panel and the results engine share. */

/** Unicode general categories, grouped the way people look for them. */
export type CategoryGroup = "L" | "M" | "N" | "P" | "S" | "Z" | "CF" | "CO" | "CN";

export const CATEGORY_GROUPS: readonly { id: CategoryGroup; label: string; hint: string }[] = [
  { id: "L", label: "Letters", hint: "Lu Ll Lt Lm Lo" },
  { id: "M", label: "Marks", hint: "Mn Mc Me" },
  { id: "N", label: "Numbers", hint: "Nd Nl No" },
  { id: "P", label: "Punctuation", hint: "Pc Pd Ps Pe Pi Pf Po" },
  { id: "S", label: "Symbols", hint: "Sm Sc Sk So" },
  { id: "Z", label: "Spaces", hint: "Zs Zl Zp" },
  { id: "CF", label: "Controls & format", hint: "Cc Cf" },
  { id: "CO", label: "Private use", hint: "Co" },
  { id: "CN", label: "Unassigned", hint: "Cn Cs" },
];

export function categoryGroup(category: string): CategoryGroup {
  if (category === "Cc" || category === "Cf") return "CF";
  if (category === "Co") return "CO";
  if (category === "Cn" || category === "Cs") return "CN";
  return category[0] as CategoryGroup;
}

/** Inclusive advance range in GUI pixels. A null side is open. */
export interface WidthRange {
  min: number | null;
  max: number | null;
}

/** Advances 0..WIDTH_BINS-2 each get a bin; the last bin collects everything wider. */
export const WIDTH_BINS = 25;

export const WIDTH_PRESETS: readonly { id: string; label: string; range: WidthRange }[] = [
  { id: "narrow", label: "Narrow", range: { min: null, max: 4 } },
  { id: "standard", label: "Standard", range: { min: 5, max: 8 } },
  { id: "full", label: "Full-width", range: { min: 9, max: 10 } },
  { id: "wide", label: "Wide", range: { min: 11, max: null } },
];

export const sameWidth = (a: WidthRange | null, b: WidthRange | null) => (a?.min ?? null) === (b?.min ?? null) && (a?.max ?? null) === (b?.max ?? null);

export const isWidthActive = (w: WidthRange | null): w is WidthRange => !!w && (w.min !== null || w.max !== null);

export type Choice = "any" | "yes" | "no";
export type InkChoice = "any" | "ink" | "blank";
