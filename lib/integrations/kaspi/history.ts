import { DAY_MS, formatDateInput, HISTORY_START, parseAlmatyDate } from "../../dashboard/date-range";

const WINDOW_DAYS = 14;

export type HistoryWindow = { from: string; to: string };

export function kaspiHistoryWindows(now = new Date()): HistoryWindow[] {
  const today = parseAlmatyDate(formatDateInput(now))!.getTime();
  const start = parseAlmatyDate(HISTORY_START)!.getTime();
  const windows: HistoryWindow[] = [];

  for (let from = start; from <= today; from += WINDOW_DAYS * DAY_MS) {
    const to = Math.min(today, from + (WINDOW_DAYS - 1) * DAY_MS);
    windows.push({ from: formatDateInput(new Date(from)), to: formatDateInput(new Date(to)) });
  }
  return windows;
}

export function parseKaspiHistoryWindow(
  from: string | null,
  to: string | null,
  now = new Date(),
) {
  const dateFrom = parseAlmatyDate(from);
  const lastDay = parseAlmatyDate(to);
  if (
    !dateFrom || !lastDay || dateFrom > lastDay || dateFrom > now ||
    dateFrom < parseAlmatyDate(HISTORY_START)! || formatDateInput(lastDay) > formatDateInput(now) ||
    lastDay.getTime() - dateFrom.getTime() >= WINDOW_DAYS * DAY_MS
  ) {
    return null;
  }

  const dateTo = new Date(Math.min(now.getTime(), lastDay.getTime() + DAY_MS - 1));
  return { dateFrom, dateTo };
}
