/**
 * Fails if the committed generated files differ from what the Zod schemas
 * produce right now. Regenerates into a temp directory and compares bytes, so it
 * never touches the working tree.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONTRACTS_ROOT, GENERATED_FILES, generate } from "./generate.js";

const tempRoot = mkdtempSync(join(tmpdir(), "timefold-contracts-"));
try {
  generate(tempRoot);
  const stale = Object.values(GENERATED_FILES).filter((relative) => {
    const fresh = readFileSync(join(tempRoot, relative));
    let committed: Buffer;
    try {
      committed = readFileSync(join(CONTRACTS_ROOT, relative));
    } catch (error) {
      // A missing committed file is exactly the "stale" condition we report.
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return true;
      throw error;
    }
    return !fresh.equals(committed);
  });

  if (stale.length > 0) {
    process.stderr.write(
      `contracts: generated files are stale:\n${stale.map((f) => `  ${f}`).join("\n")}\n` +
        "Run `pnpm --filter @timefold/contracts generate` and commit the result.\n",
    );
    process.exitCode = 1;
  } else {
    process.stdout.write("contracts: generated files are up to date.\n");
  }
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
