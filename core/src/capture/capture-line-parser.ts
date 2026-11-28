import { CaptureEvent, PROTOCOL_VERSION } from "@timefold/contracts";

export type ParsedLine =
  | { kind: "event"; event: CaptureEvent }
  | { kind: "blank" }
  | { kind: "rejected"; reason: string };

/**
 * Validates one line of capture output against the contract. Never throws.
 *
 * A protocol-version mismatch is reported separately from other rejections so
 * the log says plainly "capture binary and core disagree on the protocol"
 * instead of a field-level validation error.
 */
export function parseCaptureLine(line: string): ParsedLine {
  if (line.trim() === "") return { kind: "blank" };

  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch (error) {
    // Invalid JSON is an expected input here, so it becomes a rejection value.
    return { kind: "rejected", reason: `invalid JSON: ${(error as SyntaxError).message}` };
  }

  if (typeof json === "object" && json !== null && "v" in json && json.v !== PROTOCOL_VERSION) {
    return {
      kind: "rejected",
      reason: `protocol mismatch: line has v=${JSON.stringify(json.v)}, core speaks v=${String(PROTOCOL_VERSION)}`,
    };
  }

  const result = CaptureEvent.safeParse(json);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return { kind: "rejected", reason: `contract violation: ${issues}` };
  }
  return { kind: "event", event: result.data };
}
