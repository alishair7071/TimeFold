import { z } from "zod";
import { DEFAULT_HOTKEY, Hotkey } from "./hotkey.js";

/** An app never to record. Matched by file name, ignoring case. */
export const ExcludedApp = z.strictObject({
  exe: z
    .string()
    .max(260)
    .regex(/^[^\\/:*?"<>|]+\.exe$/i, "expected a file name ending in .exe"),
  label: z.string().min(1).max(100),
});
export type ExcludedApp = z.infer<typeof ExcludedApp>;

/** Always excluded, and not in the settings, so they can't be removed. */
export const BUILT_IN_EXCLUSIONS: readonly ExcludedApp[] = [
  { exe: "1password.exe", label: "1Password" },
  { exe: "bitwarden.exe", label: "Bitwarden" },
  { exe: "keepass.exe", label: "KeePass" },
  { exe: "keepassxc.exe", label: "KeePassXC" },
];

const days = z.int().min(1).max(3_650);

/**
 * One document. Strict: a field this build doesn't know is an error, so a typo
 * or a newer client is never silently ignored.
 */
export const Settings = z
  .strictObject({
    textRetentionDays: days,
    activityRetentionDays: days,
    storageLimitGb: z.number().min(0.1).max(1_000),
    textReadingEnabled: z.boolean(),
    pauseOnLock: z.boolean(),
    excludedApps: z.array(ExcludedApp).max(500),
    hotkey: Hotkey,
    onboardingComplete: z.boolean(),
  })
  .superRefine(({ textRetentionDays, activityRetentionDays, excludedApps }, ctx) => {
    if (textRetentionDays > activityRetentionDays) {
      ctx.addIssue({
        code: "custom",
        path: ["textRetentionDays"],
        message: "text can't be kept longer than activity",
      });
    }
    const names = excludedApps.map(({ exe }) => exe.toLowerCase());
    if (new Set(names).size !== names.length) {
      ctx.addIssue({ code: "custom", path: ["excludedApps"], message: "the same app twice" });
    }
  });
export type Settings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: Settings = {
  textRetentionDays: 60,
  activityRetentionDays: 365,
  storageLimitGb: 10,
  textReadingEnabled: true,
  pauseOnLock: true,
  excludedApps: [],
  hotkey: DEFAULT_HOTKEY,
  onboardingComplete: false,
};

/**
 * Body of `GET` and `PUT /v1/settings`. A PUT carries the revision it started
 * from and gets 409 if the settings changed meanwhile: the tray and the Settings
 * page can't overwrite each other.
 */
export const SettingsDocument = z.strictObject({
  settings: Settings,
  revision: z.int().nonnegative(),
});
export type SettingsDocument = z.infer<typeof SettingsDocument>;
