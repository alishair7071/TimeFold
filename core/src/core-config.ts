import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";

/**
 * Core's entire configuration, parsed and validated once at startup from argv.
 *
 * Everything comes in as command-line flags from whoever launched core (the
 * shell, scripts/dev.ts, or you in a terminal). Core never reads environment
 * variables, so its behaviour is fully visible in the process's command line.
 */
const CoreConfig = z.strictObject({
  /** Where the database, logs and lockfile live. The launcher decides; core never guesses. */
  dataDir: z.string().refine(isAbsolute, "--data-dir must be an absolute path"),
  /**
   * Packaged capture executable. Absent in development, where core runs capture
   * from the repo's Python venv instead. See resolve-capture-path.ts.
   */
  captureBin: z.string().refine(isAbsolute, "--capture-bin must be an absolute path").optional(),
  /** Browser origins allowed to call the API (the UI's own origin). curl sends none. */
  allowedOrigins: z.array(z.url()),
  logLevel: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]),
});

export type CoreConfig = z.infer<typeof CoreConfig>;

export function parseCoreConfig(argv: string[]): CoreConfig {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    options: {
      "data-dir": { type: "string" },
      "capture-bin": { type: "string" },
      "allowed-origin": { type: "string", multiple: true },
      "log-level": { type: "string" },
    },
  });

  return CoreConfig.parse({
    dataDir: values["data-dir"],
    ...(values["capture-bin"] === undefined ? {} : { captureBin: values["capture-bin"] }),
    allowedOrigins: values["allowed-origin"] ?? [],
    logLevel: values["log-level"] ?? "info",
  });
}
