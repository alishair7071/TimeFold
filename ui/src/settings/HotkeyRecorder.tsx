import type { Hotkey, HotkeyChange, HotkeyStatus } from "@timefold/contracts";
import { useState } from "react";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Keycaps } from "../components/Keycaps";
import { SettingRow } from "../components/SettingRow";
import { HOTKEY_KEYS, hotkeyFromKeys, toHotkey } from "../hotkey-from-keys";
import { knownUse } from "../known-shortcuts";

interface HotkeyRecorderProps {
  saved: Hotkey;
  /** Absent in a plain browser, where there is no hotkey. */
  status: HotkeyStatus | undefined;
  register: ((hotkey: Hotkey) => Promise<HotkeyChange>) | undefined;
  save: (hotkey: Hotkey) => Promise<boolean>;
  onChange: (status: HotkeyStatus) => void;
}

export function HotkeyRecorder({ saved, status, register, save, onChange }: HotkeyRecorderProps) {
  const [open, setOpen] = useState(false);
  const hint =
    register === undefined
      ? "Only in the TimeFold app"
      : status?.registered === false
        ? "Not working: another app is using it"
        : "Works from any app";

  return (
    <SettingRow label="Open TimeFold" hint={hint}>
      <span className="flex items-center gap-3">
        <Keycaps hotkey={saved} />
        {register !== undefined && <Button onClick={() => setOpen(true)}>Change</Button>}
      </span>
      {open && register !== undefined && (
        <ChangeHotkey
          current={saved}
          onClose={() => setOpen(false)}
          apply={async (hotkey) => {
            const { result } = await register(hotkey);
            if (result === "in-use") return "in-use";
            if (await save(hotkey)) {
              onChange({ hotkey, registered: true });
              return "done";
            }
            // Not saved, so after a restart the old one would be back: go back now.
            await register(saved);
            return "not-saved";
          }}
        />
      )}
    </SettingRow>
  );
}

type Outcome = "done" | "in-use" | "not-saved";

const PROBLEM: Record<Exclude<Outcome, "done">, string> = {
  "in-use": "In use: another app has already taken this one. Your hotkey is unchanged.",
  "not-saved": "It could not be saved. Your hotkey is unchanged.",
};

function ChangeHotkey({
  current,
  apply,
  onClose,
}: {
  current: Hotkey;
  apply: (hotkey: Hotkey) => Promise<Outcome>;
  onClose: () => void;
}) {
  const [hotkey, setHotkey] = useState<Hotkey>(current);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const warning = hotkey === current ? null : knownUse(hotkey);

  const choose = (next: Hotkey): void => {
    setProblem(null);
    setHotkey(next);
  };
  const submit = (): void => {
    setBusy(true);
    apply(hotkey)
      .then((outcome) => {
        if (outcome === "done") onClose();
        else setProblem(PROBLEM[outcome]);
      })
      .catch((cause: unknown) => setProblem(String(cause)))
      .finally(() => setBusy(false));
  };

  return (
    <Dialog title="Change the hotkey" onClose={onClose}>
      <div
        tabIndex={0}
        role="group"
        aria-label="Press the new keys"
        onKeyDown={(event) => {
          const pressed = hotkeyFromKeys(event);
          // Tab, Escape and Enter keep doing what they do.
          if (pressed === null) return;
          event.preventDefault();
          choose(pressed);
        }}
        className="flex flex-col items-center gap-3 rounded-control border border-dashed border-accent/50 bg-accent-soft/40 px-4 py-6 focus-visible:outline-2 focus-visible:outline-accent"
        ref={(element) => element?.focus()}
      >
        <Keycaps hotkey={hotkey} />
        <p className="text-meta text-ink-muted">Press the keys you want</p>
      </div>
      <KeyChoice hotkey={hotkey} onChange={choose} />

      {problem !== null ? (
        <p role="alert" className="mt-4 text-danger-ink">
          {problem}
        </p>
      ) : (
        warning !== null && (
          <p role="status" className="mt-4 text-danger-ink">
            {`${warning.charAt(0).toUpperCase()}${warning.slice(1)}. It would stop working there.`}
          </p>
        )
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          tone={warning === null ? "primary" : "danger"}
          disabled={busy || (hotkey === current && problem === null)}
          onClick={submit}
        >
          {warning === null ? "Use this hotkey" : "Use anyway"}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * The same, chosen instead of pressed. Keys another app has taken as a global
 * hotkey never reach this window, so they couldn't be pressed here.
 */
function KeyChoice({ hotkey, onChange }: { hotkey: Hotkey; onChange: (hotkey: Hotkey) => void }) {
  const parts = hotkey.split("+");
  const key = parts.at(-1) ?? "";
  const [ctrl, alt, shift] = ["Ctrl", "Alt", "Shift"].map((name) => parts.includes(name));
  const set = (next: { ctrl?: boolean; alt?: boolean; shift?: boolean; key?: string }): void => {
    const changed = toHotkey(
      next.ctrl ?? ctrl ?? false,
      next.alt ?? alt ?? false,
      next.shift ?? shift ?? false,
      next.key ?? key,
    );
    // Without Ctrl and Alt there is no valid hotkey: the box simply stays ticked.
    if (changed !== null) onChange(changed);
  };
  return (
    <div className="mt-4 flex items-center gap-4 text-ink-secondary">
      <span>or choose</span>
      {(
        [
          ["Ctrl", ctrl, (checked: boolean) => set({ ctrl: checked })],
          ["Alt", alt, (checked: boolean) => set({ alt: checked })],
          ["Shift", shift, (checked: boolean) => set({ shift: checked })],
        ] as const
      ).map(([name, checked, toggle]) => (
        <label key={name} className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={checked ?? false}
            onChange={(event) => toggle(event.target.checked)}
            className="size-4 accent-accent"
          />
          {name}
        </label>
      ))}
      <select
        aria-label="Key"
        value={key}
        onChange={(event) => set({ key: event.target.value })}
        className="rounded-[9px] border border-border bg-surface px-2.5 py-1.5 text-body focus-visible:outline-2 focus-visible:outline-accent"
      >
        {HOTKEY_KEYS.includes(key) || <option>{key}</option>}
        {HOTKEY_KEYS.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
    </div>
  );
}
