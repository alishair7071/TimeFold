import { Menu, Tray } from "electron";
import type { TextReadingControl } from "./text-reading-control";

/** Tray icon: click toggles the window; the menu also pauses reading text, and quits. */
export function createAppTray(options: {
  icon: string;
  textReading: TextReadingControl;
  onToggle: () => void;
  onQuit: () => void;
}): Tray {
  const { textReading } = options;
  const tray = new Tray(options.icon);

  const update = (): void => {
    tray.setToolTip(
      textReading.paused ? "TimeFold — recording, not reading text" : "TimeFold — recording",
    );
    // Rebuilt with every change: on Windows a menu doesn't follow its items.
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Show / Hide", click: options.onToggle },
        { type: "separator" },
        {
          label: "Pause reading text",
          type: "checkbox",
          checked: textReading.paused,
          click: () => void textReading.set(!textReading.paused).then(update),
        },
        { type: "separator" },
        { label: "Quit TimeFold", click: options.onQuit },
      ]),
    );
  };
  update();
  tray.on("click", options.onToggle);
  return tray;
}
