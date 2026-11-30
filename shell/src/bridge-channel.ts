/** IPC channel the preload script uses to fetch the UI bridge from main. */
export const BRIDGE_CHANNEL = "timefold:get-bridge";

/** Main to preload: show Search, ready to type. No payload. */
export const OPEN_SEARCH_CHANNEL = "timefold:open-search";

/** Preload to main: hide the window. No payload. */
export const HIDE_WINDOW_CHANNEL = "timefold:hide-window";
