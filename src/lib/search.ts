import type { CatalogModel } from "./catalog";

export type Query =
  | { kind: "empty" }
  /** Explicit code points (pasted characters or code notation): shown even when filtered out. */
  | { kind: "exact"; cps: number[]; alsoText?: string }
  | { kind: "range"; from: number; to: number }
  | { kind: "text"; text: string };

const valid = (n: number) => Number.isInteger(n) && n >= 0 && n <= 0x10ffff;

export function parseQuery(raw: string): Query {
  // A lone space is a legitimate character to look up.
  if (raw && Array.from(raw).length === 1) return { kind: "exact", cps: [raw.codePointAt(0)!] };
  const q = raw.trim();
  if (!q) return { kind: "empty" };
  if (Array.from(q).length === 1) return { kind: "exact", cps: [q.codePointAt(0)!] };

  const range = /^(?:u\+|0x)?([0-9a-f]{2,6})\s*(?:\.\.|-|–)\s*(?:u\+|0x)?([0-9a-f]{2,6})$/i.exec(q);
  if (range) {
    const from = parseInt(range[1], 16);
    const to = parseInt(range[2], 16);
    if (valid(from) && valid(to) && from <= to) return { kind: "range", from, to };
  }

  // One or more code notations: U+2603, 0x2603, \u2603, \u{1F600}, \U0001F600, &#9731; &#x2603;
  const token = /u\+([0-9a-f]{1,6})|0x([0-9a-f]{1,6})|\\u\{([0-9a-f]{1,6})\}|\\U([0-9a-f]{8})|\\u([0-9a-f]{4})|&#x([0-9a-f]{1,6});|&#(\d{1,7});/gi;
  const found = [...q.matchAll(token)];
  if (found.length && !q.replace(token, "").replace(/[\s,]+/g, "")) {
    const units = found.map((m) => (m[7] ? parseInt(m[7], 10) : parseInt(m.slice(1, 7).find(Boolean)!, 16)));
    // Join UTF-16 surrogate pairs written as two \u escapes.
    const cps: number[] = [];
    for (let i = 0; i < units.length; i++) {
      const a = units[i];
      const b = units[i + 1];
      if (a >= 0xd800 && a <= 0xdbff && b >= 0xdc00 && b <= 0xdfff) {
        cps.push(0x10000 + ((a - 0xd800) << 10) + (b - 0xdc00));
        i++;
      } else if (valid(a)) cps.push(a);
    }
    return { kind: "exact", cps };
  }

  // Bare hex ("2603"): a code point, but could also be a word such as "face" or "bead".
  if (/^[0-9a-f]{4,6}$/i.test(q) && valid(parseInt(q, 16))) {
    return { kind: "exact", cps: [parseInt(q, 16)], alsoText: /\d/.test(q) ? undefined : q.toLowerCase() };
  }

  // Pasted symbols (no ASCII letters or digits): look up each one.
  if (!/[a-z0-9]/i.test(q)) return { kind: "exact", cps: [...new Set(Array.from(q.replace(/\s/g, ""), (c) => c.codePointAt(0)!))] };

  return { kind: "text", text: q.toLowerCase() };
}

/** Search vocabulary for common names players use instead of Unicode's formal names. */
const SYNONYMS: Record<string, string[]> = {
  tick: ["check mark", "checkmark", "done", "success"], checkmark: ["check mark", "tick", "done"], checkbox: ["ballot box", "check mark", "check box"],
  cross: ["multiplication x", "ballot x", "cross mark", "cancel", "close"], x: ["multiplication x", "ballot x"], box: ["box drawings", "ballot box", "square", "frame"],
  bullet: ["bullet", "black small circle", "list marker"], circle: ["circle", "ring", "target", "round"], dot: ["full stop", "middle dot", "bullet", "period"],
  dash: ["dash", "hyphen", "minus", "line"], quote: ["quotation mark", "apostrophe", "speech mark"], triangle: ["triangle", "pointer", "play"],
  arrow: ["arrow", "direction", "pointer", "navigation"], left: ["leftwards", "west", "back"], right: ["rightwards", "east", "forward"], up: ["upwards", "north"], down: ["downwards", "south"],
  swords: ["crossed swords", "dagger", "weapon", "battle"], sword: ["dagger", "swords", "weapon", "blade"], pickaxe: ["pick", "mining", "tool"], axe: ["hatchet", "tool"],
  potion: ["alembic", "test tube", "bottle", "chemistry"], money: ["currency", "dollar sign", "euro sign", "coin", "price"], coin: ["currency", "money", "price"],
  degrees: ["degree sign", "temperature"], nbsp: ["no-break space", "nonbreaking space"], zwsp: ["zero width space", "invisible"],
  zwnj: ["zero width non-joiner", "invisible"], zwj: ["zero width joiner", "invisible"], section: ["section sign", "formatting code"],
  mail: ["envelope", "email", "message", "letter"], music: ["note", "musical", "sound"], gear: ["gear", "cog", "settings"],
  warning: ["warning sign", "caution", "alert", "hazard"], lightning: ["high voltage", "lightning", "electricity", "thunder"],
  emoji: ["face", "heart", "hand", "pictograph"], face: ["face", "emoji", "smile"], weather: ["sun", "cloud", "rain", "snow", "weather"],
  heart: ["heart", "love", "health", "life"], star: ["star", "favorite", "rating", "sparkle"], diamond: ["diamond", "gem", "lozenge"],
  square: ["square", "rectangle", "box", "block"], shade: ["shade", "fill", "block", "texture"], braille: ["braille", "dots", "pattern"],
  chess: ["chess", "king", "queen", "rook", "bishop", "knight", "pawn"], cards: ["playing card", "card suit", "spade", "club", "diamond", "heart"],
  dice: ["die face", "game die", "random"], zodiac: ["zodiac", "astrology", "horoscope"], fraction: ["fraction", "vulgar fraction", "half", "quarter"],
  invisible: ["format", "zero width", "blank", "space"], blank: ["invisible", "empty", "space"], private: ["private use", "resource pack", "custom glyph"],
  controller: ["gamepad", "joystick", "video game"], game: ["chess", "cards", "dice", "mahjong", "domino"], bold: ["bold", "heavy", "thick"], italic: ["italic", "slanted"], underline: ["underline", "underlined"], strike: ["strikethrough", "crossed out"],
};

const CURATED_KEYWORDS: Record<number, string> = {
  0x00a7:"minecraft formatting section sign style code", 0x00a9:"copyright legal", 0x00ae:"registered trademark legal",
  0x00b0:"degree temperature", 0x00d7:"multiply times", 0x00f7:"divide", 0x2022:"bullet list marker dot",
  0x2042:"asterism star divider", 0x20ac:"euro money currency price", 0x2122:"trademark legal", 0x2139:"information help",
  0x2190:"left west back previous direction navigation",0x2191:"up north previous direction navigation",0x2192:"right east next forward direction navigation",0x2193:"down south next direction navigation",
  0x2194:"left right horizontal bidirectional swap",0x2195:"up down vertical bidirectional resize",0x21a9:"return enter back left arrow",0x21aa:"return enter forward right arrow",
  0x21b5:"return enter newline",0x21bb:"refresh reload rotate",0x21c4:"exchange swap arrows",0x21d0:"left double arrow",0x21d2:"right double arrow implies",0x21d4:"left right double iff equivalent",
  0x2212:"minus subtract",0x221e:"infinity endless forever",0x2248:"approximately about almost",0x2260:"not equal unequal",0x2264:"less than or equal",0x2265:"greater than or equal",
  0x2302:"home house",0x2318:"command key shortcut",0x2328:"keyboard input",0x23cf:"eject media",0x23f5:"play media",0x23f8:"pause media",0x23f9:"stop media",0x23fa:"record media",
  0x25a0:"black square block",0x25a1:"white square outline checkbox",0x25b2:"up triangle play",0x25bc:"down triangle play",0x25c0:"left triangle play previous",0x25b6:"right triangle play next",
  0x25cb:"white circle ring radio button",0x25cf:"black circle dot bullet",0x25c6:"black diamond gem",0x25c7:"white diamond gem",0x2605:"black star favorite rating",0x2606:"white star outline favorite",
  0x260e:"telephone phone call",0x2601:"cloud weather",0x2602:"umbrella rain weather",0x2603:"snowman winter snow",0x2611:"ballot box checked checkbox done",
  0x2612:"ballot box x checkbox close",0x2615:"hot beverage coffee tea",0x2620:"skull death danger",0x2622:"radioactive radiation hazard",0x2623:"biohazard danger",
  0x2639:"frowning face sad",0x263a:"smiling face happy",0x2640:"female gender venus",0x2642:"male gender mars",0x2648:"aries zodiac astrology",0x2654:"white chess king game",
  0x2660:"spade card suit",0x2663:"club card suit",0x2665:"heart card suit love",0x2666:"diamond card suit gem",0x266a:"music note audio",0x266b:"music notes audio",
  0x267b:"recycle recycling",0x2694:"crossed swords weapons battle",0x2699:"gear cog settings",0x26a0:"warning caution alert",0x26a1:"lightning electricity thunder",
  0x26aa:"white circle marker",0x26ab:"black circle marker",0x26bd:"soccer football ball",0x26c5:"sun cloud weather",0x26cf:"pick mining tool",0x26d4:"no entry prohibited",
  0x2705:"check mark done success",0x2708:"airplane flight travel",0x2709:"envelope mail email",0x270a:"raised fist hand",0x270b:"raised hand stop",0x270f:"pencil edit write",
  0x2713:"check mark tick done",0x2714:"heavy check mark tick success",0x2715:"multiplication x cross",0x2716:"heavy multiplication x close",0x2717:"ballot x cross cancel",0x2718:"heavy ballot x cross cancel",
  0x2728:"sparkles star magic",0x274c:"cross mark x cancel",0x274e:"cross mark x cancel",0x2753:"question mark help",0x2757:"exclamation mark warning alert",0x2764:"heavy black heart love health",
  0x2765:"rotated heavy black heart love",0x2795:"plus add increase",0x2796:"minus subtract decrease",0x2797:"divide math",0x279c:"arrow pointer",0x27a1:"right arrow next forward",
  0x27b0:"curly loop infinity",0x27bf:"double curly loop infinity",0x2b50:"star favorite rating",0x2b55:"heavy circle mark",0x1f5e1:"dagger sword weapon",0x1f6e1:"shield armor defense",
  0x1f4a1:"light bulb idea",0x1f4a7:"water droplet",0x1f48e:"gem diamond jewel",0x1f52e:"crystal ball magic",0x1f531:"trident emblem",0x1f9ea:"test tube potion science",
  0x1f680:"rocket launch space",0x1f6a8:"police light emergency",0x1f4cc:"pushpin pin marker",0x1f4ce:"paperclip attachment",0x1f4be:"floppy disk save",0x1f5d1:"wastebasket trash delete",
};

const RANGE_KEYWORDS: [number, number, string][] = [
  [0x2190,0x21ff,"arrow direction navigation pointer"],[0x27f0,0x27ff,"arrow direction navigation"],[0x2900,0x297f,"arrow direction math relation"],[0x2b00,0x2bff,"arrow shape geometric marker"],
  [0x2200,0x22ff,"mathematics math operator logic set theory"],[0x2500,0x257f,"box drawing border frame line table grid"],[0x2580,0x259f,"block shade fill pattern"],[0x2800,0x28ff,"braille dots pattern accessibility"],
  [0x2460,0x24ff,"enclosed number circled digit list marker"],[0x2150,0x218f,"fraction numeral number roman"],[0x1f0a0,0x1f0ff,"playing card suit game deck"],[0x2654,0x265f,"chess game piece"],[0x2680,0x2689,"dice die game piece"],
  [0x2700,0x27bf,"dingbat ornament marker"],[0x1f300,0x1faff,"emoji pictograph"],[0xe000,0xf8ff,"private use custom resource pack glyph"],
];
// Each rule's literal words are checked first: a whole-word regex match implies one of them is present, so skipping the regex is exact.
const SEMANTIC_RULES: [string[], RegExp, string][] = [
  [["ARROW", "HARPOON"], /\b(ARROW|HARPOON)\b/, "arrow direction navigation pointer"],
  [["STAR", "ASTERISK", "SPARKLE"], /\b(STAR|ASTERISK|SPARKLE)\b/, "star favorite sparkle rating"],
  [["HEART", "LOVE"], /\b(HEART|LOVE)\b/, "heart love health life"],
  [["CLOUD", "SUN", "RAIN", "SNOW", "WEATHER", "UMBRELLA", "FLOWER", "LEAF", "PLANT"], /\b(CLOUD|SUN|RAIN|SNOW|WEATHER|UMBRELLA|FLOWER|LEAF|PLANT)\b/, "weather sky nature"],
  [["MUSIC", "MUSICAL", "NOTE", "CLEF"], /\b(MUSIC|MUSICAL|NOTE|CLEF)\b/, "music audio note"],
  [["CHESS", "PLAYING CARD", "DIE FACE", "DOMINO", "MAHJONG"], /\b(CHESS|PLAYING CARD|DIE FACE|DOMINO|MAHJONG)\b/, "game piece"],
  [["WARNING", "CAUTION", "RADIOACTIVE", "BIOHAZARD", "PROHIBITED", "NO ENTRY"], /\b(WARNING|CAUTION|RADIOACTIVE|BIOHAZARD|PROHIBITED|NO ENTRY)\b/, "warning alert hazard safety"],
  [["CURRENCY", "DOLLAR", "EURO", "YEN", "POUND", "RUPEE", "BITCOIN"], /\b(CURRENCY|DOLLAR|EURO|YEN|POUND|RUPEE|BITCOIN)\b/, "money currency price"],
  [["SWORD", "DAGGER", "PICK", "HAMMER", "AXE", "SHIELD", "WEAPON"], /\b(SWORD|DAGGER|PICK|HAMMER|AXE|SHIELD|WEAPON)\b/, "tool weapon combat"],
];
// Every word any rule above can match; a name without one of them cannot match any rule, so most names skip the rules entirely.
const SEMANTIC_TRIGGER = /ARROW|HARPOON|STAR|ASTERISK|SPARKLE|HEART|LOVE|CLOUD|SUN|RAIN|SNOW|WEATHER|UMBRELLA|FLOWER|LEAF|PLANT|MUSIC|NOTE|CLEF|CHESS|PLAYING CARD|DIE FACE|DOMINO|MAHJONG|WARNING|CAUTION|RADIOACTIVE|BIOHAZARD|PROHIBITED|NO ENTRY|CURRENCY|DOLLAR|EURO|YEN|POUND|RUPEE|BITCOIN|SWORD|DAGGER|PICK|HAMMER|AXE|SHIELD|WEAPON/;
function extraKeywords(cp:number,name:string) {
  const upper=name.toUpperCase();
  const semantic:string[]=[];
  if (SEMANTIC_TRIGGER.test(upper))
    for (const [words, pattern, keywords] of SEMANTIC_RULES) if (words.some((w) => upper.includes(w)) && pattern.test(upper)) semantic.push(keywords);
  const ranges:string[]=[];
  for (const [a,b,keywords] of RANGE_KEYWORDS) if (cp>=a&&cp<=b) ranges.push(keywords);
  return [CURATED_KEYWORDS[cp] ?? "", ...ranges, ...semantic].join(" ");
}

/** Compact, clickable search tags for a selected glyph. */
export function glyphKeywords(model: CatalogModel, cp: number) {
  const stop = new Set(["symbol", "sign", "white", "black", "small", "large", "letter", "number", "mathematical", "miscellaneous"]);
  return [...new Set(`${extraKeywords(cp, model.name(cp).name)} ${model.block(cp)}`.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 2 && !stop.has(word)))].slice(0, 10);
}

/** The symbol people usually mean by a short everyday word, listed first. */
const FEATURED: Record<string, number[]> = {
  heart: [0x2665, 0x2764, 0x2661],
  star: [0x2605, 0x2606],
  arrow: [0x2192, 0x2190, 0x2191, 0x2193],
  check: [0x2714, 0x2713],
  tick: [0x2714, 0x2713],
  cross: [0x2718, 0x2717, 0x2716],
  circle: [0x25cf, 0x25cb],
  square: [0x25a0, 0x25a1],
  sword: [0x1f5e1, 0x2694],
  skull: [0x2620],
  bullet: [0x2022],
  dot: [0x2022, 0x00b7],
  sun: [0x2600],
  music: [0x266a, 0x266b],
};

interface SearchIndex {
  model: CatalogModel;
  /** Universe code points in ascending order: row i is cps[i]. */
  cps: Int32Array;
  /** Row i occupies corpus[starts[i], starts[i + 1]): " name", a NUL, then " aliases and keywords". */
  starts: Int32Array;
  /** Length of row i's name part, which begins at starts[i]. */
  nameLens: Int32Array;
  corpus: string;
}

let index: SearchIndex | undefined;

/** Every code point's lowercased name and search text, joined into one string so each query word can be located with a single indexOf. */
function indexFor(model: CatalogModel): SearchIndex {
  if (index?.model !== model) {
    const cps = model.universe();
    const n = cps.length;
    const starts = new Int32Array(n + 1);
    const nameLens = new Int32Array(n);
    const parts: string[] = [];
    let offset = 0;
    for (let i = 0; i < n; i++) {
      const cp = cps[i];
      const found = model.name(cp);
      const name = " " + found.name.toLowerCase();
      const extra = " " + [...found.aliases, extraKeywords(cp, found.name)].join(" | ").toLowerCase();
      starts[i] = offset;
      nameLens[i] = name.length;
      parts.push(name, "\u0000", extra);
      offset += name.length + 1 + extra.length;
    }
    starts[n] = offset;
    index = { model, cps: Int32Array.from(cps), starts, nameLens, corpus: parts.join("") };
  }
  return index;
}

/** First position in an ascending array whose value is at least x. */
function lowerBound(sorted: Int32Array, x: number) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const hasOwn = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);

const recentSearches = new WeakMap<CatalogModel, Map<string, number[]>>();
const RECENT_SEARCHES = 8;

/**
 * Ranked text search over names, aliases and block names. Results are kept for
 * the last few queries, so changing a filter or the version does not rescan the
 * whole repertoire. Callers only read the returned array.
 */
export function textSearch(model: CatalogModel, text: string): number[] {
  let recent = recentSearches.get(model);
  if (!recent) recentSearches.set(model, (recent = new Map()));
  const hit = recent.get(text);
  if (hit) return hit;
  const found = rankedTextSearch(model, text);
  if (recent.size >= RECENT_SEARCHES) recent.delete(recent.keys().next().value!);
  recent.set(text, found);
  return found;
}

function rankedTextSearch(model: CatalogModel, text: string): number[] {
  const { cps, starts, nameLens, corpus } = indexFor(model);
  const n = cps.length;
  // Own keys only: a query such as "constructor" would otherwise pick up Object.prototype members.
  const phrases = [text, ...(hasOwn(SYNONYMS, text) ? SYNONYMS[text] : [])].map((p) => p.split(/\s+/).map((w) => " " + w));
  const direct = " " + text;
  const blocks = model.data.blocks.filter((b) => text.length > 3 && b[2].toLowerCase().includes(text));

  // Only rows that can score need visiting; every other row would score 99 and be dropped. A row scores only if a phrase's words
  // all occur in it, or it lies in a matching block. Plain spaces and no NUL make "word occurs in the row" a single substring test.
  const candidates: number[] = [];
  if (/[^\S ]|\u0000/.test(text)) for (let i = 0; i < n; i++) candidates.push(i);
  else {
    const seen = new Uint8Array(n);
    const take = (i: number) => {
      if (!seen[i]) {
        seen[i] = 1;
        candidates.push(i);
      }
    };
    for (const words of phrases) {
      // Probe with the longest word: every phrase word must occur in a scoring row, so any one of them finds all candidates.
      const probe = words.reduce((a, b) => (b.length > a.length ? b : a));
      let row = 0;
      for (let at = corpus.indexOf(probe); at !== -1; at = corpus.indexOf(probe, at + 1)) {
        while (starts[row + 1] <= at) row++;
        take(row);
      }
    }
    for (const b of blocks) for (let i = lowerBound(cps, b[0]), end = lowerBound(cps, b[1] + 1); i < end; i++) take(i);
  }

  const scored: [number, number, number][] = [];
  for (const i of candidates) {
    const cp = cps[i];
    const nameLen = nameLens[i];
    const name = corpus.slice(starts[i], starts[i] + nameLen);
    const extra = corpus.slice(starts[i] + nameLen + 1, starts[i + 1]);
    let score = 99;
    if (name === direct) score = 0;
    else
      for (let k = 0; k < phrases.length; k++) {
        const words = phrases[k];
        const synonym = k > 0 ? 3 : 0;
        if (words.every((w) => name.includes(w))) score = Math.min(score, (words.every((w) => (name + " ").includes(w + " ")) ? 1 : 2) + synonym);
        else if (words.every((w) => name.includes(w) || extra.includes(w))) score = Math.min(score, 6 + synonym);
      }
    if (score === 99 && blocks.some((b) => cp >= b[0] && cp <= b[1])) score = 9;
    if (score < 99) scored.push([score, cp, nameLen]);
  }
  // Within a tier BMP symbols then plainer names win: "heart" should surface ♥ before emoji and decorated variants.
  const astral = (cp: number) => (cp > 0xffff ? 1 : 0);
  const featured = hasOwn(FEATURED, text) ? FEATURED[text] : [];
  for (const s of scored) {
    const i = featured.indexOf(s[1]);
    if (i >= 0) s[0] = i - featured.length;
  }
  // The comparator is a total order (distinct code points), so the candidate visiting order does not affect the result.
  return scored.sort((a, b) => a[0] - b[0] || astral(a[1]) - astral(b[1]) || a[2] - b[2] || a[1] - b[1]).map((s) => s[1]);
}
