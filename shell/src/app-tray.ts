import { Menu, Tray } from "electron";

/** Tray icon: click toggles the window; menu has show/hide and quit. */
export function createAppTray(options: {
  icon: string;
  onToggle: () => void;
  onQuit: () => void;
}): Tray {
  const tray = new Tray(options.icon);
  tray.setToolTip("TimeFold — recording");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show / Hide", click: options.onToggle },
      { type: "separator" },
      { label: "Quit TimeFold", click: options.onQuit },
    ]),
  );
  tray.on("click", options.onToggle);
  return tray;
}
