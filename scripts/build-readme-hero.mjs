// Build with a separately checked-out PHASOR: node scripts/build-readme-hero.mjs <phasor-directory>
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.argv[2]) throw new Error("Pass the path to a built PHASOR checkout.");
const { compileSvgAnimation } = await import(pathToFileURL(resolve(process.argv[2], "dist/index.js")).href);

const glyphs = [
  ["HEART", "2665", ["01010","11111","11111","01110","00100"]],
  ["STAR", "2605", ["00100","10101","01110","11111","01010"]],
  ["ARROW", "2192", ["00100","00010","11111","00010","00100"]],
  ["NOTE", "266A", ["00110","00101","00100","11100","11100"]],
  ["DIAMOND", "2666", ["00100","01110","11111","01110","00100"]],
  ["CROSS", "271A", ["00100","00100","11111","00100","00100"]],
  ["UP", "2191", ["00100","01110","10101","00100","00100"]],
  ["SQUARE", "25A0", ["11111","11111","11111","11111","11111"]],
  ["TRIANGLE", "25B2", ["00100","00100","01110","01110","11111"]],
  ["CIRCLE", "25CF", ["01110","11111","11111","11111","01110"]],
  ["DOWN", "2193", ["00100","00100","10101","01110","00100"]],
  ["CHECK", "2713", ["00001","00010","10100","01000","00000"]],
  ["LEFT", "2190", ["00100","01000","11111","01000","00100"]],
  ["SPADE", "2660", ["00100","01110","11111","00100","01110"]],
  ["CLUB", "2663", ["00100","01110","11011","00100","01110"]],
  ["SHADE", "2592", ["10101","01010","10101","01010","10101"]],
  ["PLUS", "002B", ["00000","00100","11111","00100","00000"]],
  ["HASH", "0023", ["01010","11111","01010","11111","01010"]],
];
const tiles = glyphs.map(([name, code, rows], i) => {
  const x = 641 + (i % 6) * 76, y = 140 + Math.floor(i / 6) * 63;
  const selected = i === 0;
  const pixels = rows.flatMap((row, py) => [...row].map((value, px) => value === "1"
    ? `<rect x="${x + 19 + px * 6}" y="${y + 10 + py * 6}" width="6" height="6" fill="${selected ? "#a8db8b" : "#c8c8ce"}"/>` : "")).join("");
  return `<g><rect x="${x}" y="${y}" width="68" height="57" rx="7" fill="${selected ? "#202a20" : "#1b1b1f"}" stroke="${selected ? "#84b86b" : "#303036"}"/>${pixels}<text x="${x + 34}" y="${y + 51}" text-anchor="middle" fill="${selected ? "#b9dba8" : "#8c8c96"}" font-size="9" font-family="Consolas,monospace">${code}</text></g>`;
}).join("");
const sparkles = [
  [1120, 64], [583, 400], [1117, 403], [612, 64]
].map(([x,y]) => `<path d="M${x} ${y-5}v10 M${x-5} ${y}h10" stroke="#71717a" stroke-width="1" opacity=".65"/>`).join("");

const base = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="460" viewBox="0 0 1200 460" role="img" aria-labelledby="title description">
<title id="title">Glyphbook — a field guide to Minecraft characters</title>
<desc id="description">A dark zinc character explorer with a softly animated selection and a grid of pixel-inspired symbols.</desc>
<rect x=".5" y=".5" width="1199" height="459" rx="17" fill="#09090b" stroke="#303036"/>
<path d="M22 1H1178" stroke="#4d7345" stroke-width="2"/>
<path d="M565 28V432" stroke="#27272a"/>
${sparkles}
<g font-family="Arial,Helvetica,sans-serif">
  <rect x="52" y="48" width="38" height="38" rx="8" fill="#e4e4e7"/>
  <path d="M61 57h20v5H61zm0 5h5v15h-5zm15 0h5v15h-5zM66 72h10v5H66zm5-10h5v5h-5z" fill="#18181b"/>
  <text x="104" y="65" font-size="16" font-weight="700" fill="#fafafa">GLYPHBOOK</text>
  <text x="104" y="82" font-size="11" letter-spacing=".9" fill="#a1a1aa">MINECRAFT CHARACTER EXPLORER</text>
  <text x="52" y="183" font-size="48" font-weight="700" letter-spacing="-1.5" fill="#fafafa">Every character.</text>
  <text x="52" y="239" font-size="48" font-weight="700" letter-spacing="-1.5" fill="#a1a1aa">In its place.</text>
  <path d="M53 275H105" stroke="#91bd79" stroke-width="3"/>
  <text x="52" y="321" font-size="16" fill="#d4d4d8">Search, compare, and copy</text>
  <text x="52" y="347" font-size="16" fill="#a1a1aa">Minecraft's font characters.</text>
  <rect x="52" y="397" width="121" height="27" rx="6" fill="#18181b" stroke="#3f3f46"/>
  <rect x="64" y="405" width="7" height="7" fill="#a8db8b"/>
  <text x="81" y="415" font-size="11" font-weight="700" fill="#d4d4d8">JAVA EDITION</text>
  <text x="193" y="415" font-size="11" fill="#a1a1aa">A field guide to glyphs</text>
  <rect x="605" y="46" width="547" height="368" rx="12" fill="#111113" stroke="#333339"/>
  <path d="M605 94H1152" stroke="#2b2b30"/>
  <rect x="630" y="63" width="12" height="12" rx="2" fill="#a8db8b"/>
  <text x="654" y="74" fill="#f4f4f5" font-size="14" font-weight="700">Character browser</text>
  <text x="1127" y="74" text-anchor="end" fill="#a1a1aa" font-size="11">UNICODE  /  JAVA</text>
  <text x="641" y="123" fill="#e4e4e7" font-size="12" font-weight="700">Explore the glyphs</text>
  <text x="1095" y="123" text-anchor="end" fill="#a1a1aa" font-size="11">SYMBOLS  ·  SHAPES  ·  MORE</text>
  ${tiles}
  <rect id="selection" x="639" y="138" width="72" height="61" rx="8" fill="none" stroke="#a8db8b" stroke-width="2" opacity="1"/>
  <rect id="cursor" x="827" y="354" width="10" height="10" fill="#a8db8b" opacity="1"/>
  <path d="M630 342H1127" stroke="#2b2b30"/>
  <text x="641" y="369" fill="#d4d4d8" font-size="12" font-weight="700">♥</text>
  <text x="663" y="369" fill="#a1a1aa" font-size="11">BLACK HEART SUIT</text>
  <text x="1104" y="369" text-anchor="end" fill="#a1a1aa" font-family="Consolas,monospace" font-size="11">U+2665</text>
  <text x="641" y="395" fill="#8f8f99" font-size="10">ILLUSTRATIVE GLYPH GRID</text>
</g>
</svg>`;

const tracks = [
  { target: { svgId: "selection" }, keyframes: [
    { offset: 0, opacity: 1, easing: "ease-in-out" }, { offset: .5, opacity: .35, easing: "ease-in-out" }, { offset: 1, opacity: 1 }
  ], timing: { duration: 3600, iterations: Infinity } },
  { target: { svgId: "cursor" }, keyframes: [
    { offset: 0, opacity: .15, easing: "ease-in-out" }, { offset: .5, opacity: .8, easing: "ease-in-out" }, { offset: 1, opacity: .15 }
  ], timing: { duration: 3600, iterations: Infinity } }
];
const result = compileSvgAnimation({ svg: base, tracks, options: { profile: "svg-image", mode: "exact-only" } });
if (result.report.status !== "exact") throw new Error(JSON.stringify(result.report));
mkdirSync("assets", { recursive: true });
writeFileSync("assets/glyphbook-hero.svg", result.svg);
console.log(JSON.stringify(result.report, null, 2));
