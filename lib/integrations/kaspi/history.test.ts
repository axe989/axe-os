import { describe, expect, it } from "vitest";
import { resolveDateRange } from "../../dashboard/date-range";
import { kaspiHistoryWindows, parseKaspiHistoryWindow } from "./history";

const now = new Date("2026-12-12T21:07:00Z");

describe("Kaspi order history dates in Almaty", () => {
  it("uses Jan 1 at Almaty midnight and includes the current calendar day", () => {
    const range = resolveDateRange({}, now);
    expect(range.from.toISOString()).toBe("2025-12-31T19:00:00.000Z");
    expect(range.to.toISOString()).toBe("2026-12-13T18:59:59.999Z");
  });

  it("covers the full requested period with consecutive API windows", () => {
    const windows = kaspiHistoryWindows(now).map(({ from, to }) => parseKaspiHistoryWindow(from, to, now)!);
    expect(windows[0].dateFrom.toISOString()).toBe("2025-12-31T19:00:00.000Z");
    for (let index = 1; index < windows.length; index += 1) {
      expect(windows[index].dateFrom.getTime()).toBe(windows[index - 1].dateTo.getTime() + 1);
    }
    expect(windows.at(-1)?.dateTo).toEqual(now);
  });

  it("resumes at a partially processed period in batches of at most seven days", () => {
    const windows = kaspiHistoryWindows(now, "2026-06-04");
    expect(windows[0]).toEqual({ from: "2026-06-04", to: "2026-06-10" });
    expect(windows[1]).toEqual({ from: "2026-06-11", to: "2026-06-17" });
    expect(windows.at(-1)?.to).toBe("2026-12-13");
  });

  it("rejects invalid dates and ranges outside the supported history", () => {
    expect(parseKaspiHistoryWindow("2026-01-01", "2026-01-15", now)).toBeNull();
    expect(parseKaspiHistoryWindow("2026-02-30", "2026-03-05", now)).toBeNull();
    expect(parseKaspiHistoryWindow("2025-12-31", "2026-01-04", now)).toBeNull();
    expect(parseKaspiHistoryWindow("2026-12-13", "2026-12-14", now)).toBeNull();
  });
});
