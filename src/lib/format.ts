/** Format ISO date (YYYY-MM-DD) to DD/MM/YYYY */
export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const [year, month, day] = dateStr.split("-");
  return `${day}/${month}/${year}`;
}

/** Format YYYY-MM-DD string from a Date object */
export function toISODate(date: Date): string {
  return date.toISOString().split("T")[0];
}

/** Parse DD/MM/YYYY to YYYY-MM-DD */
export function fromDisplayDate(display: string): string {
  const [d, m, y] = display.split("/");
  return `${y}-${m}-${d}`;
}

/** Format TND amount with 3 decimal places */
export function formatTND(amount: number): string {
  return amount.toFixed(3) + " TND";
}

/** Format time HH:MM from "HH:MM:SS" or "HH:MM" */
export function formatTime(timeStr: string | null | undefined): string {
  if (!timeStr) return "—";
  return timeStr.slice(0, 5);
}

/** Get start of week (Monday) for a given date */
export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return d;
}

/** Add days to a date */
export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** Format a date to French display e.g. "lundi 23 février 2026" */
export function formatDateLong(date: Date): string {
  return date.toLocaleDateString("fr-TN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Format a date to short display e.g. "lun. 23" */
export function formatDateShort(date: Date): string {
  return date.toLocaleDateString("fr-TN", {
    weekday: "short",
    day: "numeric",
  });
}
