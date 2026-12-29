import { useEffect, useState } from "react";
import { Explorer } from "@/components/Explorer";
import { FavoritesProvider } from "@/components/Favorites";
import { TooltipProvider } from "@/components/ui";
import { CatalogModel } from "@/lib/catalog";
import type { Catalog } from "@/lib/types";

export default function App() {
  const [model, setModel] = useState<CatalogModel | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    // Separate chunk in dev; inlined by the single-file build.
    import("@/data/catalog.json")
      .then(async (m) => {
        await new Promise((r) => setTimeout(r, 0)); // let the skeleton paint before decoding
        const next = new CatalogModel(m.default as unknown as Catalog);
        next.universe();
        if (alive) setModel(next);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  if (error)
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="text-sm font-semibold">The character index could not be loaded</h1>
        <p className="text-xs text-muted-foreground">{error}</p>
        <p className="text-xs text-muted-foreground">
          Rebuild it with <code className="font-mono">npm run index</code>, then reload.
        </p>
      </div>
    );

  if (!model)
    return (
      <div role="status" aria-label="Loading character index" className="flex h-full flex-col">
        <div className="h-11 border-b bg-panel" />
        <div className="grid flex-1 auto-rows-[76px] grid-cols-[repeat(auto-fill,minmax(68px,1fr))] content-start overflow-hidden">
          {Array.from({ length: 160 }, (_, i) => (
            <div key={i} className="flex items-center justify-center border-b border-r">
              <span className="size-6 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
        <div className="flex h-7 items-center border-t bg-panel px-3 text-[11px] text-muted-foreground">Loading character index…</div>
      </div>
    );

  return (
    <TooltipProvider delayDuration={350}>
      <FavoritesProvider><Explorer model={model} /></FavoritesProvider>
    </TooltipProvider>
  );
}
