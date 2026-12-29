import { memo } from "react";
import type { CatalogModel } from "@/lib/catalog";
import { Dialog, Kbd } from "./ui";

const KEYS: [string[], string][] = [
  [["/", "⌘K"], "Search"],
  [["↓"], "Move from search into results"],
  [["Click"], "Select and copy (default; toggle from the toolbar)"],
  [["←", "↑", "↓", "→"], "Move selection"],
  [["Shift", "click / arrows"], "Extend a range from the selection anchor"],
  [["Ctrl/⌘", "click"], "Toggle one glyph in the selection"],
  [["Ctrl/⌘", "Shift", "click / arrows"], "Add an anchor-to-glyph range; Ctrl/⌘-click sets the next range anchor"],
  [["Ctrl/⌘A"], "Select all current results"],
  [["Ctrl/⌘Space"], "Toggle the focused glyph"],
  [["Enter", "C"], "Copy character (Enter in search copies the first result)"],
  [["U"], "Copy code point"],
  [["E"], "Copy \\u escape"],
  [["A", "⇧Enter"], "Add to string"],
  [["[", "]"], "Older / newer version"],
  [["Esc"], "Collapse a multi-selection, or clear search"],
];

const H = ({ children }: { children: React.ReactNode }) => <h3 className="mb-1.5 mt-4 text-xs font-semibold first:mt-0">{children}</h3>;

function AboutView({ model, open, onOpenChange }: { model: CatalogModel; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Shortcuts & method">
      <div className="p-4 text-xs leading-relaxed">
        <H>Keyboard</H>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {KEYS.map(([keys, what]) => (
            <div key={what} className="contents">
              <dt className="flex gap-1">
                {keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>

        <H>Saved workspace</H>
        <p>Collection, search, filters, layout, scroll positions, focused glyph and small selections, color and decoration previews, theme, and string builder state are restored on this device. Favorites use IndexedDB.</p>

        <H>How support is determined</H>
        <p>
          Each indexed client JAR’s font definitions are resolved as the game does it: references, option filters, then providers in order, where the first one that has a character wins. Pre-1.13 releases have no font files; their
          character table is read from the client’s bytecode and combined with glyph_sizes.bin and the Unicode pages.
        </p>
        <ul className="mt-1.5 list-disc pl-4">
          <li>
            <b>Supported</b>: a provider defines it. It can still be blank.
          </li>
          <li>
            <b>Fallback box</b>: only Unifont’s hex-box placeholder is defined. It is drawn for code points no glyph covers, so it is not counted as supported and is hidden by default.
          </li>
          <li>
            <b>Unsupported</b>: no provider in an indexed version defines it.
          </li>
          <li>
            <b>Unknown</b>: the version is not indexed, or has a provider that could not be enumerated (such as TrueType).
          </li>
        </ul>

        <H>Limits</H>
        <ul className="list-disc space-y-0.5 pl-4">
          <li>Vanilla resources only. A resource pack can add, replace or remove any glyph.</li>
          <li>“Japanese glyph variants” is assumed off. Java Edition only; Bedrock is not covered.</li>
          <li>Right-to-left reordering and Arabic shaping are not simulated. Bitmap bold, italic, underline and strikethrough are previewed in the glyph panels.</li>
          <li>Font support does not mean every input accepts it: chat, names and signs apply their own filters.</li>
          <li>Glyphs are derived from asset data, not from screenshots of a running game.</li>
          <li>Releases sharing byte-identical font data share one profile.</li>
        </ul>

        <H>Assets & licences</H>
        <p>
          Bitmap textures are not redistributed. Your browser fetches them from Mojang’s download server and checks each file’s SHA-1. Unifont bitmaps (© Unifont authors) are bundled under the SIL OFL 1.1 / GPL 2+ with font
          embedding exception. Licence text: <a className="underline" href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL OFL</a> and UNIFONT-LICENSE.txt alongside this page. Web previews use Noto (OFL). Names are from the Unicode Character Database {model.data.unicodeVersion}.
        </p>
        <p className="mt-2 text-muted-foreground">
          Indexed {model.versions.length} releases ({model.data.profiles.length} distinct font profiles) on {model.data.generated.slice(0, 10)}. Not an official Minecraft product; not approved by or associated with Mojang or
          Microsoft.
        </p>
      </div>
    </Dialog>
  );
}

/** Memoized: the dialog is closed most of the time and does not depend on the selection. */
export const About = memo(AboutView);
