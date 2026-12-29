// The store promises "٣ إلى ٥ أيام عمل" (3 to 5 working days). A shopper cannot turn that
// into a date, so the product page shows the two real dates next to the price. Everything is
// computed on the Cairo calendar and the Egyptian weekend (Friday and Saturday) is skipped:
// a promised working day never lands on a day the courier does not work.

const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

const EN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function arabicDigits(input: number | string): string {
  return String(input).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}

export interface CairoDate {
  y: number;
  m: number;
  d: number;
}

export function cairoDateParts(now: Date = new Date()): CairoDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  return { y: pick("year"), m: pick("month"), d: pick("day") };
}

function addDays(date: CairoDate, days: number): CairoDate {
  const t = new Date(Date.UTC(date.y, date.m - 1, date.d));
  t.setUTCDate(t.getUTCDate() + days);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 0 = Sunday … 5 = Friday, 6 = Saturday */
function weekday(date: CairoDate): number {
  return new Date(Date.UTC(date.y, date.m - 1, date.d)).getUTCDay();
}

function skipWeekend(date: CairoDate): CairoDate {
  let out = date;
  let guard = 0;
  while ((weekday(out) === 5 || weekday(out) === 6) && guard < 5) {
    out = addDays(out, 1);
    guard += 1;
  }
  return out;
}

export function formatCairoDateAr(date: CairoDate): string {
  return `${arabicDigits(date.d)} ${AR_MONTHS[date.m - 1]}`;
}

export function formatCairoDateEn(date: CairoDate): string {
  return `${date.d} ${EN_MONTHS[date.m - 1]}`;
}

export interface DeliveryWindow {
  start: CairoDate;
  end: CairoDate;
  startLabel: string;
  endLabel: string;
  ar: string;
  en: string;
}

export function deliveryWindow(now: Date = new Date()): DeliveryWindow {
  const today = cairoDateParts(now);
  const start = skipWeekend(addDays(today, 3));
  const end = skipWeekend(addDays(today, 5));
  const startLabel = formatCairoDateAr(start);
  const endLabel = formatCairoDateAr(end);
  // Thursday + 3 and Thursday + 5 both land after the Friday/Saturday break, so the two ends
  // collapse onto one day. A range that reads "from 3 January to 3 January" looks broken to a
  // shopper, so a single day is said once.
  const sameDay = start.y === end.y && start.m === end.m && start.d === end.d;
  return {
    start,
    end,
    startLabel,
    endLabel,
    ar: sameDay ? `اطلب اليوم، يوصلك ${startLabel}` : `اطلب اليوم، يوصلك من ${startLabel} إلى ${endLabel}`,
    en: sameDay
      ? `Order today, arrives ${formatCairoDateEn(start)}`
      : `Order today, arrives ${formatCairoDateEn(start)} – ${formatCairoDateEn(end)}`,
  };
}
