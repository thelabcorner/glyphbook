// Build with a separately checked-out PHASOR: node scripts/build-readme-hero.mjs <phasor-directory>
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.argv[2]) throw new Error("Pass the path to a built PHASOR checkout.");
const { compileSvgAnimation } = await import(pathToFileURL(resolve(process.argv[2], "dist/index.js")).href);

const glyphs = [
  ["2665", ["01010","11111","11111","01110","00100"]],
  ["2605", ["00100","10101","01110","11111","01010"]],
  ["2192", ["00100","00010","11111","00010","00100"]],
  ["266A", ["00110","00101","00100","11100","11100"]],
  ["2666", ["00100","01110","11111","01110","00100"]],
  ["271A", ["00100","00100","11111","00100","00100"]],
  ["2191", ["00100","01110","10101","00100","00100"]],
  ["25A0", ["11111","11111","11111","11111","11111"]],
  ["25B2", ["00100","00100","01110","01110","11111"]],
  ["25CF", ["01110","11111","11111","11111","01110"]],
  ["2193", ["00100","00100","10101","01110","00100"]],
  ["2713", ["00001","00010","10100","01000","00000"]],
];
function pixels(rows, x, y, size, color) {
  return rows.flatMap((row, py) => [...row].map((cell, px) => cell === "1"
    ? `<rect x="${x + px * size}" y="${y + py * size}" width="${size}" height="${size}" fill="${color}"/>` : "")).join("");
}
const grid = glyphs.map(([code, rows], i) => {
  const x = 613 + (i % 4) * 33, y = 137 + Math.floor(i / 4) * 34;
  return `<rect x="${x}" y="${y}" width="28" height="29" rx="3" fill="${i === 0 ? "#283329" : "#242428"}" stroke="${i === 0 ? "#8fbc78" : "#3a3a40"}"/>` +
    pixels(rows, x + 6.5, y + 7, 3, i === 0 ? "#b3dc9c" : "#b4b4bc");
}).join("");
const typed = glyphs.slice(0, 4).map(([, rows], i) =>
  `<g id="typed-${i}" opacity="0">${pixels(rows, 832 + i * 52, 280, 5, i === 0 ? "#b3dc9c" : "#eeeeef")}</g>`
).join("");

const base = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400" viewBox="0 0 1200 400" role="img" aria-labelledby="title description">
<title id="title">Glyphbook — Minecraft character explorer</title>
<desc id="description">Pixel-inspired glyphs appear one by one in a string builder beside a dark character browser.</desc>
<rect x=".5" y=".5" width="1199" height="399" rx="16" fill="#09090b" stroke="#303036"/>
<g font-family="Arial,Helvetica,sans-serif">
  <text x="49" y="183" font-size="76" font-weight="700" letter-spacing="-3" fill="#fafafa">Glyphbook</text>
  <text x="52" y="218" font-size="19" fill="#b0b0ba">A field guide to Minecraft characters.</text>
  <rect x="52" y="249" width="8" height="8" fill="#a7d18e"/>
  <text x="70" y="257" font-size="12" letter-spacing=".5" fill="#a1a1aa">JAVA EDITION  /  UNICODE</text>

  <!-- A glyph catalog and details card echo the surrounding app workspace. -->
  <rect x="594" y="84" width="168" height="171" rx="9" fill="#18181b" stroke="#414149"/>
  <rect x="595" y="85" width="166" height="32" rx="8" fill="#27272a"/>
  <text x="609" y="105" font-size="11" font-weight="700" fill="#e4e4e7">GLYPH LIBRARY</text>
  <circle cx="745" cy="101" r="3" fill="#a7d18e"/>
  ${grid}
  <rect x="594" y="266" width="168" height="85" rx="9" fill="#18181b" stroke="#414149"/>
  <text x="609" y="287" font-size="10" fill="#a1a1aa">SELECTED CHARACTER</text>
  ${pixels(glyphs[0][1], 610, 302, 5, "#b3dc9c")}
  <text x="649" y="311" font-size="11" font-weight="700" fill="#eeeeef">BLACK HEART</text>
  <text x="649" y="328" font-family="Consolas,monospace" font-size="10" fill="#a1a1aa">U+2665</text>

  <!-- Main workspace: a pixel specimen and a string being composed. -->
  <rect x="779" y="48" width="374" height="303" rx="11" fill="#18181b" stroke="#414149"/>
  <path d="M780 59Q780 49 790 49H1142Q1152 49 1152 59V79H780Z" fill="#27272a"/>
  <circle cx="797" cy="64" r="3" fill="#71717a"/><circle cx="808" cy="64" r="3" fill="#71717a"/><circle cx="819" cy="64" r="3" fill="#71717a"/>
  <text x="842" y="68" font-size="11" font-weight="700" fill="#d4d4d8">Glyphbook</text>
  <rect x="800" y="98" width="332" height="132" rx="7" fill="#101012" stroke="#35353c"/>
  <text x="817" y="119" font-size="10" fill="#a1a1aa">GLYPH PREVIEW</text>
  ${pixels(glyphs[0][1], 916, 133, 14, "#d4e8c8")}
  <text x="1115" y="214" text-anchor="end" font-family="Consolas,monospace" font-size="10" fill="#a1a1aa">U+2665</text>
  <text x="801" y="253" font-size="11" font-weight="700" fill="#e4e4e7">String builder</text>
  <text x="1130" y="253" text-anchor="end" font-size="10" fill="#a1a1aa">TYPE  /  COPY</text>
  <rect x="800" y="264" width="332" height="58" rx="7" fill="#09090b" stroke="#3f3f46"/>
  ${typed}
  <rect id="caret" x="826" y="278" width="2" height="29" fill="#a7d18e"/>
  <path d="M761 169H778" stroke="#71717a"/>
  <path d="M773 165l5 4-5 4" fill="none" stroke="#a1a1aa" stroke-width="1.2"/>
</g>
</svg>`;

// Each character appears at a keystroke and remains until the loop resets.
const starts = [.13, .26, .39, .52];
const end = .91;
const tracks = starts.map((start, i) => ({
  target: { svgId: `typed-${i}` },
  keyframes: [
    { offset: 0, opacity: 0 }, { offset: start, opacity: 0 },
    { offset: start + .01, opacity: 1 }, { offset: end, opacity: 1 },
    { offset: .94, opacity: 0 }, { offset: 1, opacity: 0 }
  ],
  timing: { duration: 8000, iterations: Infinity }
}));
const caretPositions = [
  [0, 826], [.13, 826], [.14, 877], [.26, 877], [.27, 929],
  [.39, 929], [.40, 981], [.52, 981], [.53, 1033], [.91, 1033], [.94, 826], [1, 826]
];
tracks.push({
  target: { svgId: "caret" },
  keyframes: caretPositions.map(([offset, x]) => ({ offset, x })),
  timing: { duration: 8000, iterations: Infinity }
});
const result = compileSvgAnimation({ svg: base, tracks, options: { profile: "svg-image", mode: "exact-only" } });
if (result.report.status !== "exact") throw new Error(JSON.stringify(result.report));
const still = base.replace(/(id="typed-\d" opacity=")0"/g, '$11"').replace('id="caret" x="826"', 'id="caret" x="1033"');
mkdirSync("assets", { recursive: true });
writeFileSync("assets/glyphbook-hero.svg", result.svg);
writeFileSync("assets/glyphbook-hero-still.svg", still);
console.log(JSON.stringify(result.report, null, 2));
