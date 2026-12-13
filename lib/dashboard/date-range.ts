export type DateRange = {
  from: Date;
  to: Date;
  preset: string;
};

export type DateRangeSearchParams = {
  from?: string | string[];
  to?: string | string[];
  preset?: string | string[];
};

export const HISTORY_START = "2026-01-01";
export const DAY_MS = 86_400_000;

export const DATE_RANGE_PRESETS = [
  { key: "since2026", label: "С начала 2026", days: null },
  { key: "today", label: "Сегодня", days: 0 },
  { key: "7d", label: "7 дней", days: 6 },
  { key: "14d", label: "14 дней", days: 13 },
  { key: "30d", label: "30 дней", days: 29 },
];

const almatyDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Almaty",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatDateInput(date: Date): string {
  return almatyDate.format(date);
}

export function parseAlmatyDate(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00+05:00`);
  return Number.isFinite(date.getTime()) && formatDateInput(date) === value
    ? date
    : null;
}

export function resolveDateRange(
  params: DateRangeSearchParams,
  now = new Date(),
): DateRange {
  const from = parseAlmatyDate(params.from);
  const to = parseAlmatyDate(params.to);

  if (from && to) {
    const start = from <= to ? from : to;
    const end = from <= to ? to : from;
    return { from: start, to: new Date(end.getTime() + DAY_MS - 1), preset: "custom" };
  }

  const preset = DATE_RANGE_PRESETS.find((item) => item.key === params.preset)
    ?? DATE_RANGE_PRESETS[0];
  const today = parseAlmatyDate(formatDateInput(now))!;
  return {
    from: preset.days === null
      ? parseAlmatyDate(HISTORY_START)!
      : new Date(today.getTime() - preset.days * DAY_MS),
    to: new Date(today.getTime() + DAY_MS - 1),
    preset: preset.key,
  };
}

export function ordersHref(
  range: Pick<DateRange, "from" | "to"> | null,
  filters: Record<string, string> = {},
) {
  const params = new URLSearchParams(filters);
  if (range) {
    params.set("from", formatDateInput(range.from));
    params.set("to", formatDateInput(range.to));
  }
  return params.size ? `/orders?${params}` : "/orders";
}
