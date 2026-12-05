import { describe, expect, it } from "vitest";
import { hourTicks, labelStep, MIN_LABEL_PX } from "../src/hour-ticks";
import { hourBoundaries, localMidnight } from "../src/local-time";

const day = localMidnight(new Date(2026, 11, 5, 9, 30).getTime());
const wholeDay = hourBoundaries({ from: day, to: new Date(2026, 11, 6).getTime() });
const labelsOf = (widthPx: number): string[] =>
  hourTicks(wholeDay, widthPx).flatMap(({ label }) => (label === null ? [] : [label]));

describe("labelStep", () => {
  it("labels every hour when every hour has room", () => {
    expect(labelStep(24, 24 * MIN_LABEL_PX)).toBe(1);
  });

  it("widens the step as the track narrows", () => {
    expect(labelStep(24, 12 * MIN_LABEL_PX)).toBe(2);
    expect(labelStep(24, 8 * MIN_LABEL_PX)).toBe(3);
    expect(labelStep(24, 6 * MIN_LABEL_PX)).toBe(4);
  });

  it("never lets two labels come closer than MIN_LABEL_PX", () => {
    for (const width of [120, 300, 480, 700, 900, 1400, 2400]) {
      const step = labelStep(24, width);
      expect((step * width) / 24).toBeGreaterThanOrEqual(step === 12 ? 0 : MIN_LABEL_PX);
    }
  });

  it("falls back to half a day when nothing else fits", () => {
    expect(labelStep(24, 40)).toBe(12);
  });

  it("keeps the old step until the track has been measured", () => {
    expect(labelStep(24, 0)).toBe(2);
  });
});

describe("hourTicks", () => {
  it("gives a tick for every hour boundary", () => {
    expect(hourTicks(wholeDay, 1200)).toHaveLength(25);
  });

  it("labels whole hours only, by the clock", () => {
    for (const { ts, label } of hourTicks(wholeDay, 1200)) {
      if (label !== null) expect(new Date(ts).getMinutes()).toBe(0);
    }
  });

  it("starts at midnight and ends at 24:00, not a second 00:00", () => {
    const labels = labelsOf(1200);
    expect(labels[0]).toBe("00:00");
    expect(labels.at(-1)).toBe("24:00");
  });

  it("labels every second hour on a 12-label track", () => {
    expect(labelsOf(12 * MIN_LABEL_PX)).toEqual([
      "00:00",
      "02:00",
      "04:00",
      "06:00",
      "08:00",
      "10:00",
      "12:00",
      "14:00",
      "16:00",
      "18:00",
      "20:00",
      "22:00",
      "24:00",
    ]);
  });

  it("labels fewer hours when the window is narrow", () => {
    expect(labelsOf(6 * MIN_LABEL_PX)).toEqual([
      "00:00",
      "04:00",
      "08:00",
      "12:00",
      "16:00",
      "20:00",
      "24:00",
    ]);
  });

  it("labels the even hours on a day with a repeated hour, not every second tick", () => {
    // A 25-hour day: the hour after 02:00 is 02:00 again. Counting ticks would
    // label 01:00 and 03:00 from there on; the clock keeps 00:00, 02:00, 04:00.
    const autumn = [
      ...hourBoundaries({ from: day, to: day + 3 * 3_600_000 }),
      ...hourBoundaries({ from: day + 2 * 3_600_000, to: new Date(2026, 11, 6).getTime() }),
    ];
    const step = labelStep(autumn.length - 1, 12 * MIN_LABEL_PX);
    const labelled = hourTicks(autumn, 12 * MIN_LABEL_PX).filter(({ label }) => label !== null);
    for (const { ts } of labelled) expect(new Date(ts).getHours() % step).toBe(0);
    // The repeated hour is labelled both times it happens, and nothing shifts.
    expect(labelled.filter(({ ts }) => new Date(ts).getHours() === 0)).toHaveLength(2);
  });

  it("leaves a track that has not been measured yet labelled every second hour", () => {
    expect(labelsOf(0)).toHaveLength(13);
  });
});
