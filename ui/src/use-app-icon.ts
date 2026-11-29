import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import type { AppIcon, AppIconCache } from "./app-icon-cache";

export const AppIconContext = createContext<AppIconCache | null>(null);

/** The app's logo, or null while it loads and for apps that have none. */
export function useAppIcon(app: string | null): AppIcon | null {
  const cache = useContext(AppIconContext);
  if (cache === null) throw new Error("useAppIcon needs an AppIconContext around it");

  useEffect(() => {
    if (app !== null) cache.request(app);
  }, [cache, app]);
  return useSyncExternalStore(cache.subscribe, () => (app === null ? null : cache.peek(app)));
}
