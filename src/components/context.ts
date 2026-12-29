import { createContext, useContext, useSyncExternalStore } from "react";
import { assetStore, glyphStateKey } from "@/lib/assets";
import type { CatalogModel } from "@/lib/catalog";
import type { FontId } from "@/lib/types";

export interface AppContextValue {
  model: CatalogModel;
  copy: (value: string, label: string) => void;
}

export const AppContext = createContext<AppContextValue | null>(null);
export const useApp = () => useContext(AppContext)!;
export const useAssets = () => useSyncExternalStore(assetStore.subscribe, assetStore.snapshot);
/** Re-renders only when this glyph's own texture state changes (loading, ready, error, missing). */
export const useGlyphStatus = (model: CatalogModel, versionId: string, fontId: FontId, cp: number) =>
  useSyncExternalStore(assetStore.subscribe, () => glyphStateKey(model, versionId, fontId, cp));
