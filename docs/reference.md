# Glyphbook — Minecraft font character explorer

Search, inspect, compare and copy the characters that Minecraft: Java Edition's fonts support, drawn from the game's own assets.

## Favorites and search

Star a glyph in the browser, inspector, or context menu. Favorites are stored in a versioned IndexedDB database, ordered by save time, synchronized across open tabs, and available as a sidebar collection. The `F` shortcut toggles the selected glyph. If IndexedDB is blocked or unavailable, Glyphbook keeps the current session state and shows a persistence warning.

The sidebar groups smaller collections for arrows, shapes, box drawing, blocks, braille, symbols, games, enclosed text, spaces, and private use. Search combines Unicode names and aliases with curated Minecraft vocabulary such as health, UI controls, tools, weather, game pieces, formatting and navigation terms. Selected glyph keyword chips run those searches directly.

## Saved workspace and selection

Glyphbook opens the string builder by default and restores the selected version/font, comparison, collection, search and filters, layout, theme, color and appearance controls, string contents, expanded sidebar groups, the last focused glyph and small multi-selections, and the last scroll positions for the browser, sidebar, and inspector. Scroll positions are tracked separately for each collection/search/filter context. This state is saved locally in the browser profile; favorite glyphs remain in IndexedDB.

Click-to-copy starts on. A plain click selects and copies one glyph; Shift-click replaces the selection with the anchor-to-glyph range; Ctrl-click / ⌘-click toggles a glyph and sets the next range anchor; Ctrl/⌘+Shift-click adds the anchor-to-glyph range without clearing prior selections. Shift+arrow and Ctrl/⌘+Shift+arrow use the same range behavior; Ctrl+A selects all current results; Ctrl+Space toggles the focused glyph and sets its range anchor. Modified clicks select without copying. Escape keeps only the focused glyph. Right-clicking inside a selection preserves it, while right-clicking outside it selects that glyph; context actions then apply to the current selection.

## Appearance and context actions

The inspector previews the selected glyph in all 16 legacy colors or a custom hex color, with combinable bold, italic, underline, strikethrough and obfuscation. The browser inherits the selected color; decoration states stay in previews. Bold uses Minecraft's one-pixel second draw pass, italic shears bitmap rows, and decoration lines follow the glyph's advance and line-box positions. Click a glyph to open its non-scrolling 16-state bold/italic/underline/strikethrough matrix, organized by bold/italic rows and underline/strikethrough columns. Press Escape or click outside the glyph browser to close it; the matrix never intercepts grid clicks. Obfuscation stays in the inspector preview, cycling through same-advance glyphs at game-tick speed while respecting the reduced-motion preference. Copy a JSON text component or section-sign codes from the panel. Hex colors and section-sign syntax depend on Minecraft version and text context. An invalid hex input leaves the last valid preview in place.

Right-click a glyph or focus the browser and press Shift+F10 / the context-menu key to copy it, copy an encoding, add the selection to the string builder, or update favorites. Use the arrow keys and Escape to navigate the menu. A floating **Top** control appears after scrolling. The virtual scroller updates React state at row boundaries to avoid unnecessary intermediate renders; this change has not been benchmarked.

## Run

```bash
npm install
npm run dev        # local development
npm run build      # single-file site in dist/index.html
npm test           # unit and data tests
LIVE=1 npm test    # also range-fetches from Mojang
npm run typecheck
```

The committed `src/data/catalog.json` is all the site needs. Java and a Minecraft installation are not required.

## Index more versions

```bash
npm run index -- 26.5 25w41a            # add releases or snapshots by manifest id
npm run index -- --releases             # pick up every new release
npm run index -- --only 1.8.9,1.21.4    # rebuild with exactly these
npm run index -- --local my-pack=path/to/client.jar
npm run build
```

- With no arguments it re-indexes what the catalog already has (or every release from 1.7.10 if there is none).
- It needs network access to `piston-meta`, `piston-data` and `resources.download.minecraft.net`, plus `unicode.org` and GitHub (Noto character maps).
- Downloads are SHA-1 checked and cached in `.mc-cache/` (git-ignored). Extraction results are reused, so adding a version is quick.
- `--local` versions are not remembered between runs, so pass them each time. They have no asset index, so Unifont from 1.20+ is reported as *unknown*, not unsupported.
- New provider types are not guessed. The font is marked incomplete and misses show as *unknown*.

## Updates, caching and CORS

- **Live site:** https://thelabcorner.github.io/mcunicodemap/ (GitHub Pages, deployed by `.github/workflows/pages.yml`).
- **New versions appear without code changes.** `.github/workflows/update-data.yml` runs daily, indexes every manifest release the catalog lacks (`npm run index -- --releases`), commits `src/data/catalog.json` only when the data really changes, and redeploys Pages. Re-running the indexer on unchanged upstream data reproduces the committed catalog byte for byte; only the `generated` timestamp can differ, and the indexer now leaves the file alone when that is the only change.
- **Which hosts the browser may read.** `piston-meta`, `piston-data` and `launcher.mojang.com` send `Access-Control-Allow-Origin: *`, so the page reads version metadata and client JARs directly. `resources.download.minecraft.net` (asset objects) and `unicode.org` send no CORS header, so only the indexer, which runs outside the browser, uses them. A service worker cannot change this: its cross-origin fetches obey the same rules.
- **Range requests.** Chromium answers the page's byte-range reads with `206`. The CDN occasionally returns the whole JAR instead; the app keeps that copy and checks each entry's SHA-1 rather than downloading the JAR again. Browsers that preflight `Range` get a rejected preflight and fall back to one full download, which the service worker then keeps.
- **Service worker** (`src/sw.ts`, Workbox via `vite-plugin-pwa`): precaches the app shell, keeps up to eight client JARs (served to later range reads from the cached copy), and serves Mojang JSON metadata stale-while-revalidate. It registers only on `https://` and `localhost`, so `file://` previews run without it. A return visit makes no Mojang JAR requests.
- **Limits.** Only releases are indexed automatically; snapshots still need `npm run index -- <id>`. Unicode names refresh only when the scheduled job pulls a newer UCD.

## How it works

`scripts/index-fonts.ts` resolves each version's fonts, then records for every code point the winning provider, shadowed providers, advance width, blankness and an appearance class. Releases with identical font data share a profile (78 releases → 22 profiles at the time of indexing).

| Era | What is read |
| --- | --- |
| 1.7.10 – 1.12.2 | No font JSON. `ascii.png` / `ascii_sga.png` with the 256-character table extracted from class constant pools; `glyph_sizes.bin` + `unicode_page_xx.png` |
| 1.13 – 1.15.2 | `font/default.json`, `alt.json`: `bitmap`, `legacy_unicode`; 4px space hardcoded |
| 1.16 – 1.19.4 | adds `uniform.json`; `space` provider and `illageralt` in later releases |
| 1.20 – current | `reference`, `unihex` (zips from the asset index), `size_overrides`, `uniform`/`jp` filters |

In the browser, bitmap textures are range-requested from the official client JAR on `piston-data.mojang.com`, verified against the indexed SHA-1 and cached. If the server is unreachable, the status bar offers **Retry** and **Open local JAR** (e.g. `.minecraft/versions/1.21.4/1.21.4.jar`).

## Findings worth knowing

- `include/unifont.json` in the 1.21 – 1.21.5 asset indexes has a trailing comma. The game parses leniently, so the indexer does too.
- In 1.20.x the JAR ships an empty `include/unifont.json`; the real one is in the asset index, which takes precedence.
- Recent versions ship `include/unifont_pua.json`, but no vanilla font references it. It is listed as the separate opt-in "Unifont PUA" font.
- `ascii.png` punctuation differs between 1.12.2 and current releases, so compare mode reports it as changed.
- The `mortuusars` gist's `nonlatin_european` list agrees with the 26.4.1 bitmap provider. The `tomasdev` emoji list is supported in both 1.12.2 and 26.4.1. Neither gist records versions, widths or provider priority.

## Accuracy and limits

**Status meanings.** *Supported*: a provider in that font defines the code point (it may be blank). *Unsupported*: none does. *Unknown*: the version is not indexed, or a provider could not be enumerated.

**Modelled from knowledge of the renderer, not re-verified from each version's bytecode.** Treat these as the least certain parts:

- Before 1.16, text is processed as UTF-16 units, so supplementary characters are treated as unsupported. The cutoff is applied by release date, so early 1.16 snapshots may be misclassified.
- The hardcoded 4px space before the `space` provider, and Force Unicode behaviour before `uniform.json`.
- Advance arithmetic (fractional on Unicode pages before 1.13, integer afterwards). The game's text *measurement* may round differently from its pen movement.
- The missing-glyph box shape in the string preview.

**Not covered.** Bedrock Edition; resource packs and mods (except indexing a modded JAR's `minecraft` namespace); Japanese glyph variants; TrueType providers; bidirectional reordering and Arabic shaping; text shadows; atlas or player sprite components; input filtering by chat, signs, names or plugins. The appearance panel models the bitmap glyph and formatting passes, not the full game GUI, shader, or surrounding text layout.

**Verification.** No screenshots from a running game were compared. Tests cover the decoders, known facts across eras, that every non-empty bitmap cell is mapped, that every Unifont mapping has bundled pixels, differences, search, copy values and clipboard fallback. Browser behaviour was checked manually with headless Chromium only; Firefox, Safari and screen readers were not tested.

**Web font preview** uses Noto. Coverage comes from the upstream TTF character maps, not from browser fallback; the fonts are served by Google Fonts, whose builds can lag upstream slightly.

## Assets and licences

- Mojang textures and JARs are **not** redistributed. `catalog.json` holds derived facts (code points, widths, offsets, hashes, font grid layouts).
- Unifont bitmaps from Mojang's asset downloads **are** bundled. Unifont is © its authors, under the SIL OFL 1.1 and GPL 2+ with the font embedding exception (`public/UNIFONT-LICENSE.txt`).
- Unicode names come from the Unicode Character Database.
- Use of Minecraft assets is subject to Mojang's EULA and usage guidelines. This is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.
