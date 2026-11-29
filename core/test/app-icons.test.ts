import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppIcons } from "../src/app-icons.js";

// Node itself stands in for the capture program: it prints the content of the
// file it is asked about, or exits with a code. Real processes, real files.
const PROGRAM = `
const { readFileSync, appendFileSync } = require("node:fs");
const path = process.argv.at(-1);
appendFileSync(process.argv.at(-3), "x");
const text = readFileSync(path, "utf8");
if (text === "no-icon") process.exit(3);
if (text === "crash") process.exit(1);
process.stdout.write("PNG:" + text);
`;

let dir: string;
let exe: string;
let runs: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-icons-"));
  exe = join(dir, "app.exe");
  runs = join(dir, "runs.txt");
  writeFileSync(runs, "");
  writeFileSync(exe, "v1");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const icons = () =>
  new AppIcons({
    store: { latestExePath: (app) => (app === "app.exe" ? exe : null) },
    program: { command: process.execPath, args: ["-e", PROGRAM, runs] },
    dataDir: dir,
    logger: pino({ level: "silent" }),
  });
const runCount = () => readFileSync(runs, "utf8").length;

describe("AppIcons", () => {
  it("extracts once, however often and in whatever run it is asked", async () => {
    const first = icons();
    const [a, b] = await Promise.all([first.get("app.exe"), first.get("app.exe")]);
    expect(a?.toString()).toBe("PNG:v1");
    expect(b?.toString()).toBe("PNG:v1");
    expect((await icons().get("app.exe"))?.toString()).toBe("PNG:v1");
    expect(runCount()).toBe(1);
  });

  it("refreshes when the program is updated, and survives its removal", async () => {
    await icons().get("app.exe");
    writeFileSync(exe, "v2");
    const later = new Date(Date.now() + 60_000);
    utimesSync(exe, later, later);
    expect((await icons().get("app.exe"))?.toString()).toBe("PNG:v2");
    rmSync(exe);
    expect((await icons().get("app.exe"))?.toString()).toBe("PNG:v2");
  });

  it("gives null for an app never seen, and for one without an icon", async () => {
    expect(await icons().get("other.exe")).toBeNull();
    writeFileSync(exe, "no-icon");
    const service = icons();
    expect(await service.get("app.exe")).toBeNull();
    await service.get("app.exe");
    expect(runCount()).toBe(1);
  });

  it("tries again after a failure", async () => {
    writeFileSync(exe, "crash");
    const service = icons();
    expect(await service.get("app.exe")).toBeNull();
    writeFileSync(exe, "v1");
    expect((await service.get("app.exe"))?.toString()).toBe("PNG:v1");
  });
});
