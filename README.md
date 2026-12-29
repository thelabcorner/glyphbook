<p align="center">
  <a href="https://thelabcorner.github.io/mcunicodemap/"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/glyphbook-hero-still.svg" />
    <img src="assets/glyphbook-hero.svg" alt="Glyphbook — a field guide to Minecraft characters. Pixel-inspired glyphs are typed into a string builder." width="100%" />
  </picture></a>
</p>

<p align="center">
  <strong>Every character. In its place.</strong><br/>
  Explore the characters in Minecraft: Java Edition's fonts.
</p>

<p align="center">
  <a href="https://thelabcorner.github.io/mcunicodemap/"><strong>Open Glyphbook →</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#run-locally">Run locally</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="docs/reference.md">Reference</a>
</p>

<br/>

## Find your character

Search by name or Minecraft vocabulary, browse collections, and inspect a glyph's code point, font provider, and appearance. Compare versions, preview colors and formatting, then copy a character or build a string. Save favorites and return to your workspace later.

Glyphbook uses indexed font data from the game's assets. **Supported** means a provider defines the character; it can still be blank. **Unknown** means the available data cannot establish support.

## Run locally

Requires Node.js 20.19+ or 22.12+ and npm. The committed catalog is included; Java and a Minecraft installation are not required.

```sh
git clone https://github.com/thelabcorner/mcunicodemap.git
cd mcunicodemap
npm ci
npm run dev
```

Open the local URL printed by Vite. Run `npm test` and `npm run typecheck` to check the project, or `npm run build` to create a production build.

## Under the surface

The indexer resolves font providers across Java Edition releases. In the browser, glyph textures are fetched from Mojang's servers and verified against the catalog; a local client JAR can be opened if the download is unavailable. The app stores workspace settings locally and favorites in IndexedDB.

Coverage is limited to the indexed vanilla Java Edition fonts. Resource packs, Bedrock Edition, and some rendering behaviors are outside the model; support in a font also does not guarantee that a particular game input accepts the character. See the [reference](docs/reference.md) for indexing, keyboard controls, caching, accuracy limits, and asset licensing.

The hero is an illustration, not a rendering of the game's textures. Its typing animation is compiled with [PHASOR](https://github.com/thelabcorner/Phasor) into a standalone SVG, with a still image for reduced-motion preferences. To rebuild both, check out PHASOR at commit `00c45d604b15c9178000f2b9d264e4b5a2deba2d`, run `npm ci && npm run build` there, then run `node scripts/build-readme-hero.mjs <path-to-phasor>` from this repository.

---

<sub>Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft. Unifont license details are in the [reference](docs/reference.md#assets-and-licences).</sub>
