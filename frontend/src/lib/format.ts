const USER_TIMEZONE =
  (typeof Intl !== "undefined" && Intl.DateTimeFormat().resolvedOptions().timeZone) || "UTC";

let preferredTimeFormat: "auto" | "24h" | "12h" = "auto";

export function setPreferredTimeFormat(mode: "auto" | "24h" | "12h"): void {
  preferredTimeFormat = mode;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(
  locale: string,
  variant: string,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const key = `${locale}|${variant}|${preferredTimeFormat}`;
  let fmt = formatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, options);
    formatterCache.set(key, fmt);
  }
  return fmt;
}

function getDateKey(date: Date): string {
  return getFormatter("sv-SE", "datekey", {
    timeZone: USER_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function formatDateTime(iso: string | null | undefined, locale = "en-US"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hour12 =
    preferredTimeFormat === "24h" ? false : preferredTimeFormat === "12h" ? true : undefined;
  return getFormatter(locale, "dt", {
    timeZone: USER_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(hour12 !== undefined ? { hour12 } : {}),
  }).format(d);
}

export function formatDate(iso: string | null | undefined, locale = "en-US"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return getFormatter(locale, "d", {
    timeZone: USER_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatTime(iso: string | null | undefined, locale = "en-US"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hour12 =
    preferredTimeFormat === "24h" ? false : preferredTimeFormat === "12h" ? true : undefined;
  return getFormatter(locale, "t", {
    timeZone: USER_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    ...(hour12 !== undefined ? { hour12 } : {}),
  }).format(d);
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds && seconds !== 0) return "—";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatUsd(usd: number | null | undefined): string {
  const val = usd ?? 0;
  if (val > 0 && val < 0.01) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(3)}`;
}

export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDatetimeLocalValue(val: string): string {
  if (!val) return "";
  const d = new Date(val);
  return d.toISOString();
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return getDateKey(d);
}

export function fromDateInputValue(val: string): string | null {
  const cleaned = val.trim();
  if (!cleaned) return null;
  const d = new Date(`${cleaned}T23:59:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export type TaskDueTone = "overdue" | "soon" | "upcoming" | "muted";

export interface TaskDueLabels {
  dueToday: (timeSuffix: string) => string;
  dueTomorrow: (timeSuffix: string) => string;
  dueByDate: (shortDate: string, timeSuffix: string) => string;
  overdueDate: (shortDate: string, timeSuffix: string) => string;
}

const DEFAULT_TASK_DUE_LABELS: TaskDueLabels = {
  dueToday: (timeSuffix) => `Due today${timeSuffix}`,
  dueTomorrow: (timeSuffix) => `Due tomorrow${timeSuffix}`,
  dueByDate: (shortDate, timeSuffix) => `Due ${shortDate}${timeSuffix}`,
  overdueDate: (shortDate, timeSuffix) => `Overdue · ${shortDate}${timeSuffix}`,
};

export function formatTaskDue(
  iso: string | null | undefined,
  isCompleted = false,
  locale = "en-US",
  labels: TaskDueLabels = DEFAULT_TASK_DUE_LABELS
): { label: string; tone: TaskDueTone } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;

  const dueDateStr = getDateKey(d);
  const now = new Date();
  const todayStr = getDateKey(now);
  const [y, m, day] = todayStr.split("-").map(Number);
  const tomorrowStr = getDateKey(new Date(Date.UTC(y, m - 1, day + 1, 12, 0, 0)));

  const shortDate = getFormatter(locale, "shortd", {
    timeZone: USER_TIMEZONE,
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(d);
  const timeStr = formatTime(iso, locale);
  const isEndOrStartOfDay =
    (d.getHours() === 23 && d.getMinutes() === 59) ||
    (d.getHours() === 0 && d.getMinutes() === 0);
  const timeSuffix = !isEndOrStartOfDay ? ` · ${timeStr}` : "";

  if (isCompleted) {
    return { label: labels.dueByDate(shortDate, timeSuffix), tone: "muted" };
  }

  if (dueDateStr < todayStr || (dueDateStr === todayStr && d.getTime() < now.getTime())) {
    return { label: labels.overdueDate(shortDate, timeSuffix), tone: "overdue" };
  }

  if (dueDateStr === todayStr) {
    return { label: labels.dueToday(timeSuffix), tone: "soon" };
  }

  if (dueDateStr === tomorrowStr) {
    return { label: labels.dueTomorrow(timeSuffix), tone: "soon" };
  }

  const diffMs = d.getTime() - now.getTime();
  return {
    label: labels.dueByDate(shortDate, timeSuffix),
    tone: diffMs <= 3 * 24 * 60 * 60 * 1000 ? "soon" : "upcoming",
  };
}

export interface AgendaDayGroup {
  key: string;
  heading: string;
  isToday: boolean;
  isPastDay: boolean;
}

export interface AgendaDayLabels {
  today: string;
  tomorrow: string;
  yesterday: string;
}

export function formatAgendaDayGroup(
  iso: string,
  locale = "en-US",
  labels: AgendaDayLabels = { today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday" }
): AgendaDayGroup {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return {
      key: iso || "invalid",
      heading: iso || "—",
      isToday: false,
      isPastDay: false,
    };
  }

  const key = getDateKey(d);
  const todayStr = getDateKey(new Date());
  const [y, m, day] = todayStr.split("-").map(Number);
  const tomorrowStr = getDateKey(new Date(Date.UTC(y, m - 1, day + 1, 12, 0, 0)));
  const yesterdayStr = getDateKey(new Date(Date.UTC(y, m - 1, day - 1, 12, 0, 0)));

  const isToday = key === todayStr;
  const isPastDay = key < todayStr;

  let heading: string;
  if (isToday) {
    heading = labels.today;
  } else if (key === tomorrowStr) {
    heading = labels.tomorrow;
  } else if (key === yesterdayStr) {
    heading = labels.yesterday;
  } else {
    const raw = getFormatter(locale, "shortd", {
      timeZone: USER_TIMEZONE,
      weekday: "short",
      day: "2-digit",
      month: "short",
    }).format(d);
    heading = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : key;
  }

  return { key, heading, isToday, isPastDay };
}
