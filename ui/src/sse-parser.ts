export interface SseMessage {
  event: string;
  data: string;
}

/**
 * A Server-Sent Events parser for the part of the format core uses: `event:`
 * and `data:` lines, comments, and a blank line ending each message. Text
 * arrives in arbitrary chunks, so partial lines are kept until they complete.
 */
export function createSseParser(onMessage: (message: SseMessage) => void): (text: string) => void {
  let buffer = "";
  let event = "";
  let data: string[] = [];

  return (text) => {
    buffer += text;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        if (data.length > 0) onMessage({ event, data: data.join("\n") });
        event = "";
        data = [];
      } else if (line.startsWith("event: ")) {
        event = line.slice("event: ".length);
      } else if (line.startsWith("data: ")) {
        data.push(line.slice("data: ".length));
      }
      // Anything else is a comment (":"), such as the keep-alive.
    }
  };
}
