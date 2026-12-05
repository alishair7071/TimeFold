import { describe, expect, it } from "vitest";
import { localMidnight } from "../src/local-time";
import {
  atClock,
  clockValue,
  momentRange,
  parseClock,
  spanRange,
  type Clock,
} from "../src/moment-range";

const day = localMidnight(new Date(2026, 11, 5, 9, 30).getTime());
const clock = (hours: number, minutes: number, seconds = 0): Clock => ({
  hours,
  minutes,
  seconds,
});

describe("parseClock", () => {
  it("reads hours, minutes and seconds", () => {
    expect(parseClock("14:22:08")).toEqual(clock(14, 22, 8));
  });

  it("reads a time without seconds", () => {
    expect(parseClock("09:05")).toEqual(clock(9, 5));
  });

  it("reads a single-digit hour, as a one-character field gives it", () => {
    expect(parseClock("7:05:01")).toEqual(clock(7, 5, 1));
  });

  it("refuses an empty field", () => {
    expect(parseClock("")).toBeNull();
  });

  it("refuses times that do not exist", () => {
    expect(parseClock("24:00:00")).toBeNull();
    expect(parseClock("12:60:00")).toBeNull();
    expect(parseClock("12:00:60")).toBeNull();
  });

  it("refuses anything that is not a time", () => {
    expect(parseClock("half past two")).toBeNull();
  });
});

describe("atClock", () => {
  it("puts the clock time on the day asked for", () => {
    const at = atClock(day, clock(14, 22, 8));
    const date = new Date(at);
    expect([date.getHours(), date.getMinutes(), date.getSeconds()]).toEqual([14, 22, 8]);
    expect(localMidnight(at)).toBe(day);
  });

  it("midnight is the day itself", () => {
    expect(atClock(day, clock(0, 0, 0))).toBe(day);
  });
});

describe("momentRange", () => {
  it("is the one millisecond holding the instant", () => {
    const at = atClock(day, clock(14, 22, 8));
    expect(momentRange(at)).toEqual({ from: at, to: at + 1 });
  });

  it("is a range core accepts: `to` after `from`", () => {
    const { from, to } = momentRange(day);
    expect(to).toBeGreaterThan(from);
  });
});

describe("spanRange", () => {
  it("runs from the first time to the second", () => {
    expect(spanRange(day, clock(14, 22), clock(15, 40))).toEqual({
      from: atClock(day, clock(14, 22)),
      to: atClock(day, clock(15, 40)),
    });
  });

  it("is null when the second time is before the first", () => {
    expect(spanRange(day, clock(15, 40), clock(14, 22))).toBeNull();
  });

  it("is null when both times are the same: that is a moment, not a span", () => {
    expect(spanRange(day, clock(14, 22, 8), clock(14, 22, 8))).toBeNull();
  });

  it("counts a single second", () => {
    const range = spanRange(day, clock(14, 22, 8), clock(14, 22, 9));
    expect(range).not.toBeNull();
    expect((range?.to ?? 0) - (range?.from ?? 0)).toBe(1000);
  });
});

describe("clockValue", () => {
  it("pads every part, as the time field wants it", () => {
    expect(clockValue(new Date(2026, 11, 5, 9, 5, 1).getTime())).toBe("09:05:01");
  });

  it("is the 24-hour clock", () => {
    expect(clockValue(new Date(2026, 11, 5, 23, 59, 59).getTime())).toBe("23:59:59");
  });

  it("round-trips through parseClock", () => {
    const at = atClock(day, clock(18, 14, 36));
    expect(parseClock(clockValue(at))).toEqual(clock(18, 14, 36));
  });
});
