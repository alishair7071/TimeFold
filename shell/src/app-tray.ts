import type { StatusResponse } from "@timefold/contracts";
import { Menu, Tray, type MenuItemConstructorOptions } from "electron";

const MINUTE = 60_000;

export interface TrayActions {
  open: () => void;
  toggle: () => void;
  /** `null`: until resumed. */
  pause: (durationMs: number | null) => void;
  resume: () => void;
  setTextReading: (enabled: boolean) => void;
  quit: () => void;
}

export interface AppTray {
  /** Null while core doesn't answer. */
  update(status: StatusResponse | null): void;
  destroy(): void;
}

/** Tray icon: click toggles the window; the menu pauses, and quits. */
export function createAppTray(icon: string, actions: TrayActions): AppTray {
  const tray = new Tray(icon);
  tray.on("click", actions.toggle);

  let shown = "";
  const update = (status: StatusResponse | null): void => {
    const tooltip = `TimeFold — ${describe(status)}`;
    // A menu that is open closes when it is replaced, so only when it changed.
    const state = JSON.stringify([tooltip, status?.pause, status?.textReadingEnabled]);
    if (state === shown) return;
    shown = state;
    tray.setToolTip(tooltip);
    // Rebuilt with every change: on Windows a menu doesn't follow its items.
    tray.setContextMenu(Menu.buildFromTemplate(menu(status, actions)));
  };
  update(null);
  return {
    update,
    destroy: () => tray.destroy(),
  };
}

function menu(status: StatusResponse | null, actions: TrayActions): MenuItemConstructorOptions[] {
  const enabled = status !== null;
  const textReading = status?.textReadingEnabled ?? true;
  const pausing: MenuItemConstructorOptions[] = [
    { label: "For 15 minutes", click: () => actions.pause(15 * MINUTE) },
    { label: "For 1 hour", click: () => actions.pause(60 * MINUTE) },
    { label: "Until resumed", click: () => actions.pause(null) },
  ];
  return [
    { label: "Open TimeFold", click: actions.open },
    { type: "separator" },
    status?.pause == null
      ? { label: "Pause", enabled, submenu: pausing }
      : { label: "Resume recording", click: actions.resume },
    {
      label: "Pause reading text",
      type: "checkbox",
      enabled,
      checked: !textReading,
      click: () => actions.setTextReading(!textReading),
    },
    { type: "separator" },
    { label: "Quit TimeFold", click: actions.quit },
  ];
}

function describe(status: StatusResponse | null): string {
  if (status === null) return "connecting";
  if (status.settingsError !== null) return "Not recording: settings can't be read";
  if (status.pause !== null) {
    const { until } = status.pause;
    return until === null ? "Paused" : `Paused until ${clock(until)}`;
  }
  if (!status.captureRunning) return "Not recording";
  return status.textReadingEnabled ? "Recording" : "Not reading text";
}

/** Local time, e.g. "15:30", with the day if it isn't today. */
function clock(epochMs: number): string {
  const at = new Date(epochMs);
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString()
    ? time
    : `${at.toLocaleDateString("en-GB", { weekday: "short" })} ${time}`;
}
