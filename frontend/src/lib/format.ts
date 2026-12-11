const dtFormatter = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const dateFormatter = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  hour: "2-digit",
  minute: "2-digit",
});

const romeDateKeyFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const shortDateFormatter = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  weekday: "short",
  day: "2-digit",
  month: "short",
});

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return dtFormatter.format(d);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return dateFormatter.format(d);
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return timeFormatter.format(d);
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
  return romeDateKeyFormatter.format(d);
}

export function fromDateInputValue(val: string): string | null {
  const cleaned = val.trim();
  if (!cleaned) return null;
  const d = new Date(`${cleaned}T23:59:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export type TaskDueTone = "overdue" | "soon" | "upcoming" | "muted";

export function formatTaskDue(
  iso: string | null | undefined,
  isCompleted = false
): { label: string; tone: TaskDueTone } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;

  const dueDateStr = romeDateKeyFormatter.format(d);
  const now = new Date();
  const todayStr = romeDateKeyFormatter.format(now);
  const [y, m, day] = todayStr.split("-").map(Number);
  const tomorrowStr = romeDateKeyFormatter.format(new Date(Date.UTC(y, m - 1, day + 1, 12, 0, 0)));

  const shortDate = shortDateFormatter.format(d);
  const timeStr = timeFormatter.format(d);
  const timeSuffix = timeStr !== "23:59" && timeStr !== "00:00" ? ` · ${timeStr}` : "";

  if (isCompleted) {
    return { label: `Entro ${shortDate}${timeSuffix}`, tone: "muted" };
  }

  if (dueDateStr < todayStr || (dueDateStr === todayStr && d.getTime() < now.getTime())) {
    return { label: `Scaduto · ${shortDate}${timeSuffix}`, tone: "overdue" };
  }

  if (dueDateStr === todayStr) {
    return { label: `Entro oggi${timeSuffix}`, tone: "soon" };
  }

  if (dueDateStr === tomorrowStr) {
    return { label: `Entro domani${timeSuffix}`, tone: "soon" };
  }

  const diffMs = d.getTime() - now.getTime();
  return {
    label: `Entro ${shortDate}${timeSuffix}`,
    tone: diffMs <= 3 * 24 * 60 * 60 * 1000 ? "soon" : "upcoming",
  };
}

export interface AgendaDayGroup {
  key: string;
  heading: string;
  isToday: boolean;
  isPastDay: boolean;
}

export function formatAgendaDayGroup(iso: string): AgendaDayGroup {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return {
      key: iso || "invalid",
      heading: iso || "—",
      isToday: false,
      isPastDay: false,
    };
  }

  const key = romeDateKeyFormatter.format(d);
  const todayStr = romeDateKeyFormatter.format(new Date());
  const [y, m, day] = todayStr.split("-").map(Number);
  const tomorrowStr = romeDateKeyFormatter.format(new Date(Date.UTC(y, m - 1, day + 1, 12, 0, 0)));
  const yesterdayStr = romeDateKeyFormatter.format(new Date(Date.UTC(y, m - 1, day - 1, 12, 0, 0)));

  const isToday = key === todayStr;
  const isPastDay = key < todayStr;

  let heading: string;
  if (isToday) {
    heading = "Oggi";
  } else if (key === tomorrowStr) {
    heading = "Domani";
  } else if (key === yesterdayStr) {
    heading = "Ieri";
  } else {
    const raw = shortDateFormatter.format(d);
    heading = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : key;
  }

  return { key, heading, isToday, isPastDay };
}
