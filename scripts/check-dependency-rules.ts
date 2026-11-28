/**
 * Enforces the layer rules that pnpm alone can't.
 *
 * pnpm makes an *undeclared* import fail, since the package isn't linked into
 * that package's node_modules. It can't stop someone from declaring a forbidden
 * dependency, or from reaching into a sibling folder with a relative path. This
 * script catches both, and runs as part of `pnpm lint`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { REPO_ROOT } from "./dev-paths.js";

/** Which workspace packages each package may depend on. One direction only. */
const ALLOWED: Record<string, readonly string[]> = {
  contracts: [],
  storage: ["contracts"],
  core: ["contracts", "storage"],
  ui: ["contracts"],
  shell: ["contracts"],
};

const violations: string[] = [];

for (const [pkg, allowed] of Object.entries(ALLOWED)) {
  const manifest = JSON.parse(readFileSync(join(REPO_ROOT, pkg, "package.json"), "utf8")) as Record<
    string,
    Record<string, string> | undefined
  >;
  for (const field of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (!name.startsWith("@timefold/")) continue;
      const target = name.slice("@timefold/".length);
      if (!allowed.includes(target))
        violations.push(`${pkg}/package.json: ${field} may not include ${name}`);
    }
  }

  const pkgRoot = join(REPO_ROOT, pkg);
  for (const file of sourceFiles(pkgRoot)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const specifier = match[1];
      if (specifier === undefined) continue;
      const target = resolve(dirname(file), specifier);
      if (!target.startsWith(pkgRoot + sep)) {
        violations.push(
          `${relative(REPO_ROOT, file)}: relative import "${specifier}" leaves ${pkg}/`,
        );
      }
    }
  }
}

if (violations.length > 0) {
  process.stderr.write(
    `Dependency rule violations:\n${violations.map((v) => `  ${v}`).join("\n")}\n`,
  );
  process.exit(1);
}
process.stdout.write("Dependency rules OK.\n");

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (["node_modules", "dist", "bundle", "release", ".venv", "py"].includes(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.(ts|tsx)$/.test(entry)) yield path;
  }
}
