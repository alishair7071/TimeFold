/** IPC channel the preload script uses to fetch the UI bridge from main. */
export const BRIDGE_CHANNEL = "timefold:get-bridge";

/** Main to preload: show Search, ready to type. No payload. */
export const OPEN_SEARCH_CHANNEL = "timefold:open-search";

/** Preload to main: hide the window. No payload. */
export const HIDE_WINDOW_CHANNEL = "timefold:hide-window";

/** Preload to main, answered: register this hotkey. */
export const SET_HOTKEY_CHANNEL = "timefold:set-hotkey";

/** Preload to main, answered: does Windows start TimeFold? */
export const GET_LOGIN_ITEM_CHANNEL = "timefold:get-login-item";

/** Preload to main, answered: whether Windows should start TimeFold. */
export const SET_LOGIN_ITEM_CHANNEL = "timefold:set-login-item";
