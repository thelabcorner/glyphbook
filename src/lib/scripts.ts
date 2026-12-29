/**
 * Writing systems for the "hide a language" filter. Each group is a set of Unicode
 * blocks; a block that carries no language (symbols, numbers, emoji, marks) belongs
 * to no group and is never hidden by this filter.
 */

export type ScriptId =
  | "han"
  | "kana"
  | "hangul"
  | "cjk-punct"
  | "east-asian-minor"
  | "south-asian"
  | "southeast-asian"
  | "tibet-mongol"
  | "middle-east"
  | "armenian-georgian"
  | "cyrillic"
  | "greek"
  | "latin"
  | "africa-americas"
  | "ancient";

export const SCRIPT_GROUPS: readonly { id: ScriptId; label: string; hint: string; blocks: RegExp }[] = [
  { id: "han", label: "Chinese", hint: "Han ideographs, Bopomofo", blocks: /^CJK Unified|^CJK Compatibility Ideographs|^CJK Radicals|^Kangxi|^Ideographic Description|^CJK Strokes|^Bopomofo/ },
  { id: "kana", label: "Japanese kana", hint: "Hiragana, Katakana", blocks: /^Hiragana|^Katakana|^Kana |^Small Kana/ },
  { id: "hangul", label: "Korean", hint: "Hangul", blocks: /^Hangul/ },
  {
    id: "cjk-punct",
    label: "CJK punctuation & forms",
    hint: "CJK symbols, fullwidth forms",
    blocks: /^CJK Symbols|^Enclosed CJK|^CJK Compatibility$|^CJK Compatibility Forms|^Vertical Forms|^Small Form|^Halfwidth|^Ideographic Symbols|^Kanbun/,
  },
  { id: "east-asian-minor", label: "Other East Asian", hint: "Yi, Lisu, Tangut, Nushu, Miao", blocks: /^Tangut|^Khitan|^Jurchen|^Nushu|^Yi |^Lisu|^Miao|^Pahawh|^Nyiakeng|^Seal$/ },
  {
    id: "south-asian",
    label: "South Asian",
    hint: "Devanagari, Tamil, Bengali",
    blocks: /^Devanagari|^Bengali|^Gurmukhi|^Gujarati|^Oriya|^Tamil|^Telugu|^Kannada|^Malayalam|^Sinhala|^Brahmi|^Kaithi|^Sharada|^Khojki|^Multani|^Khudawadi|^Grantha|^Tulu|^Newa|^Tirhuta|^Siddham|^Modi|^Takri|^Dogra|^Dives|^Nandinagari|^Zanabazar|^Soyombo|^Pau Cin|^Bhaiksuki|^Marchen|^Masaram|^Gunjala|^Tolong|^Mahajani|^Chakma|^Sora|^Syloti|^Kharoshthi|^Lepcha|^Limbu|^Ol Chiki|^Saurashtra|^Meetei|^Sunuwar|^Ahom|^Gurung|^Kirat|^Vedic/,
  },
  {
    id: "southeast-asian",
    label: "Southeast Asian",
    hint: "Thai, Khmer, Myanmar, Javanese",
    blocks: /^Thai|^Lao|^Khmer$|^Myanmar|^Tai |^New Tai Lue|^Buginese|^Balinese|^Javanese|^Cham$|^Kayah|^Rejang|^Buhid|^Tagalog|^Hanunoo|^Tagbanwa|^Batak|^Makasar|^Sundanese|^Mro$|^Tangsa|^Kawi/,
  },
  { id: "tibet-mongol", label: "Tibetan & Mongolian", hint: "Tibetan, Mongolian, Phags-pa", blocks: /^Tibetan|^Mongolian|^Phags-pa$/ },
  {
    id: "middle-east",
    label: "Arabic & Hebrew",
    hint: "Arabic, Hebrew, Syriac, Thaana",
    blocks: /^Hebrew|^Arabic|^Syriac|^Thaana|^NKo$|^Samaritan|^Mandaic|^Yezidi|^Hanifi|^Elymaic|^Manichaean|^Sogdian|^Old Sogdian|^Chorasmian|^Old Uyghur|^Imperial Aramaic|^Palmyrene|^Nabataean|^Hatran|^Old South Arabian|^Old North Arabian|^Inscriptional|^Psalter Pahlavi|^Avestan/,
  },
  { id: "armenian-georgian", label: "Armenian & Georgian", hint: "Armenian, Georgian, Caucasian Albanian", blocks: /^Armenian|^Georgian|^Caucasian Albanian/ },
  { id: "cyrillic", label: "Cyrillic & Glagolitic", hint: "Cyrillic, Glagolitic", blocks: /^Cyrillic|^Glagolitic/ },
  { id: "greek", label: "Greek & Coptic", hint: "Greek, Coptic", blocks: /^Greek and Coptic|^Greek Extended|^Coptic$/ },
  { id: "latin", label: "Latin", hint: "Basic Latin and its extensions", blocks: /^Basic Latin|^Latin|^IPA Extensions|^Phonetic Extensions/ },
  {
    id: "africa-americas",
    label: "Africa & the Americas",
    hint: "Ethiopic, Cherokee, Syllabics, Vai",
    blocks: /^Ethiopic|^Cherokee|^Unified Canadian|^Vai$|^Bamum|^Tifinagh|^Mende|^Adlam|^Toto$|^Wancho|^Nag Mundari|^Ol Onal|^Medefaidrin|^Bassa|^Warang|^Osage|^Beria/,
  },
  {
    id: "ancient",
    label: "Ancient & historic",
    hint: "Cuneiform, Runic, Gothic, Egyptian",
    blocks: /^Linear|^Cuneiform|^Egyptian|^Anatolian|^Ugaritic|^Lycian|^Carian|^Lydian|^Phoenician|^Old Italic|^Gothic|^Runic|^Ogham|^Old Persian|^Cypriot|^Cypro|^Old Permic|^Shavian|^Osmanya|^Duployan|^Deseret|^Sidetic|^Meroitic|^Sutton|^Phaistos|^Old Turkic|^Old Hungarian|^Vithkuqi|^Elbasan|^Todhri/,
  },
];

/** The East Asian groups, for the one-click "hide East Asian" choice. */
export const EAST_ASIAN_SCRIPTS: readonly ScriptId[] = ["han", "kana", "hangul", "cjk-punct", "east-asian-minor"];

/** Blocks that name a writing system but hold numbers, notation or format controls rather than letters. */
const NON_LANGUAGE = /Mathematical|Numbers|Numerals|Format Controls|^Tai Xuan/;

const cache = new WeakMap<readonly (readonly [number, number, string])[], Uint8Array>();

/**
 * For every code point: 1 + its index in SCRIPT_GROUPS, or 0 when no writing system applies.
 * Built once per catalog, so the results loop reads one byte per code point.
 */
export function scriptIndex(blocks: readonly (readonly [number, number, string])[]): Uint8Array {
  let out = cache.get(blocks);
  if (!out) {
    out = new Uint8Array(0x110000);
    for (const [from, to, name] of blocks) {
      if (NON_LANGUAGE.test(name)) continue;
      const g = SCRIPT_GROUPS.findIndex((s) => s.blocks.test(name));
      if (g >= 0) out.fill(g + 1, from, to + 1);
    }
    cache.set(blocks, out);
  }
  return out;
}
