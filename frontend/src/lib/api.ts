import type {
  AuthMeResponse,
  CalendarStatus,
  CalendarSyncResult,
  DashboardUsage,
  EventItem,
  GlobalSearchResult,
  HealthResponse,
  IdeaItem,
  Person,
  PreferencesResponse,
  PreferencesUpdate,
  PushStatus,
  PushSubscriptionItem,
  PushTestResult,
  RecordItem,
  RecordingItem,
  StagingProposal,
  TaskItem,
} from "../types/api";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  if (!response.ok) {
    let detail = `HTTP error ${response.status}`;
    try {
      const data = (await response.json()) as { detail?: string };
      if (data?.detail) detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
    } catch {
      // ignore parse failure
    }
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const api = {
  health: async (): Promise<HealthResponse> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch("/health", {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new ApiError(res.status, "Backend degraded");
      return (await res.json()) as HealthResponse;
    } finally {
      clearTimeout(timer);
    }
  },

  login: (password: string) =>
    apiFetch<{ access_token: string; expires_in: number }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),

  logout: () =>
    apiFetch<{ detail: string }>("/api/auth/logout", {
      method: "POST",
    }),

  me: () => apiFetch<AuthMeResponse>("/api/auth/me"),

  // Recordings
  listRecordings: (limit = 30) =>
    apiFetch<RecordingItem[]>(`/api/recordings?limit=${limit}`),

  uploadRecording: (file: Blob, filename: string, sourceDevice: string) => {
    const fd = new FormData();
    fd.append("file", file, filename);
    fd.append("source_device", sourceDevice);
    return apiFetch<RecordingItem>("/api/recordings/upload", {
      method: "POST",
      body: fd,
    });
  },

  reprocessRecording: (id: string) =>
    apiFetch<RecordingItem>(`/api/recordings/${id}/reprocess`, { method: "POST" }),

  undoRecording: (id: string, target?: { target_table: string; target_id: string }) =>
    apiFetch<{ recording_id: string; undone_count: number }>(`/api/recordings/${id}/undo`, {
      method: "POST",
      body: target ? JSON.stringify(target) : undefined,
    }),

  // Staging Inbox
  listStaging: (status = "pending") =>
    apiFetch<StagingProposal[]>(`/api/staging?status=${encodeURIComponent(status)}&limit=100`),

  approveProposal: (id: string, overrides?: Record<string, unknown>) =>
    apiFetch<{ proposal: StagingProposal; applied_table: string; applied_id: string }>(
      `/api/staging/${id}/approve`,
      {
        method: "POST",
        body: overrides ? JSON.stringify({ overrides }) : undefined,
      }
    ),

  rejectProposal: (id: string) =>
    apiFetch<StagingProposal>(`/api/staging/${id}/reject`, { method: "POST" }),

  approveAllProposals: (recordingId?: string) =>
    apiFetch<Array<{ proposal: StagingProposal; applied_table: string; applied_id: string }>>(
      recordingId
        ? `/api/staging/approve-all?recording_id=${encodeURIComponent(recordingId)}`
        : "/api/staging/approve-all",
      { method: "POST" }
    ),

  // People
  listPeople: (params?: { q?: string; sentiment_max?: number; sentiment?: number }) => {
    const sp = new URLSearchParams({ limit: "200" });
    if (params?.q) sp.set("q", params.q);
    if (params?.sentiment_max !== undefined) sp.set("sentiment_max", String(params.sentiment_max));
    if (params?.sentiment !== undefined) sp.set("sentiment", String(params.sentiment));
    return apiFetch<Person[]>(`/api/people?${sp.toString()}`);
  },

  createPerson: (payload: Partial<Person> & { display_name: string }) =>
    apiFetch<Person>("/api/people", { method: "POST", body: JSON.stringify(payload) }),

  updatePerson: (id: string, payload: Partial<Person>) =>
    apiFetch<Person>(`/api/people/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  archivePerson: (id: string) =>
    apiFetch<void>(`/api/people/${id}`, { method: "DELETE" }),

  // Events
  listEvents: (params?: {
    person_id?: string;
    from_at?: string;
    to_at?: string;
    status?: string;
  }) => {
    const sp = new URLSearchParams({ limit: "200" });
    if (params?.person_id) sp.set("person_id", params.person_id);
    if (params?.from_at) sp.set("from_at", params.from_at);
    if (params?.to_at) sp.set("to_at", params.to_at);
    if (params?.status) sp.set("status", params.status);
    return apiFetch<EventItem[]>(`/api/events?${sp.toString()}`);
  },

  createEvent: (payload: Record<string, unknown>) =>
    apiFetch<EventItem>("/api/events", { method: "POST", body: JSON.stringify(payload) }),

  updateEvent: (id: string, payload: Record<string, unknown>) =>
    apiFetch<EventItem>(`/api/events/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  deleteEvent: (id: string) =>
    apiFetch<void>(`/api/events/${id}`, { method: "DELETE" }),

  // Tasks
  listTasks: (params?: { list_group?: string; is_completed?: boolean; person_id?: string }) => {
    const sp = new URLSearchParams({ limit: "200" });
    if (params?.list_group) sp.set("list_group", params.list_group);
    if (params?.is_completed !== undefined) sp.set("is_completed", String(params.is_completed));
    if (params?.person_id) sp.set("person_id", params.person_id);
    return apiFetch<TaskItem[]>(`/api/tasks?${sp.toString()}`);
  },

  createTask: (payload: Record<string, unknown>) =>
    apiFetch<TaskItem>("/api/tasks", { method: "POST", body: JSON.stringify(payload) }),

  updateTask: (id: string, payload: Record<string, unknown>) =>
    apiFetch<TaskItem>(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  deleteTask: (id: string) =>
    apiFetch<void>(`/api/tasks/${id}`, { method: "DELETE" }),

  // Ideas
  listIdeas: (params?: { status?: string; q?: string; tag?: string }) => {
    const sp = new URLSearchParams({ limit: "200" });
    if (params?.status) sp.set("status", params.status);
    if (params?.q) sp.set("q", params.q);
    if (params?.tag) sp.set("tag", params.tag);
    return apiFetch<IdeaItem[]>(`/api/ideas?${sp.toString()}`);
  },

  createIdea: (payload: Record<string, unknown>) =>
    apiFetch<IdeaItem>("/api/ideas", { method: "POST", body: JSON.stringify(payload) }),

  updateIdea: (id: string, payload: Record<string, unknown>) =>
    apiFetch<IdeaItem>(`/api/ideas/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  deleteIdea: (id: string) =>
    apiFetch<void>(`/api/ideas/${id}`, { method: "DELETE" }),

  // Records
  listRecords: (params?: { person_id?: string; kind?: string; q?: string }) => {
    const sp = new URLSearchParams({ limit: "200" });
    if (params?.person_id) sp.set("person_id", params.person_id);
    if (params?.kind) sp.set("kind", params.kind);
    if (params?.q) sp.set("q", params.q);
    return apiFetch<RecordItem[]>(`/api/records?${sp.toString()}`);
  },

  createRecord: (payload: Record<string, unknown>) =>
    apiFetch<RecordItem>("/api/records", { method: "POST", body: JSON.stringify(payload) }),

  updateRecord: (id: string, payload: Record<string, unknown>) =>
    apiFetch<RecordItem>(`/api/records/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  deleteRecord: (id: string) =>
    apiFetch<void>(`/api/records/${id}`, { method: "DELETE" }),

  // Dashboard
  usage: () => apiFetch<DashboardUsage>("/api/dashboard/usage"),

  globalSearch: (q: string) =>
    apiFetch<GlobalSearchResult>(`/api/dashboard/search?q=${encodeURIComponent(q)}`),

  // Google Calendar Sync
  calendarStatus: () => apiFetch<CalendarStatus>("/api/calendar/status"),

  triggerCalendarSync: () =>
    apiFetch<CalendarSyncResult>("/api/calendar/sync", { method: "POST" }),

  // Web Push Notifications
  notificationsStatus: () => apiFetch<PushStatus>("/api/notifications/status"),

  subscribePush: (payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    device_label?: string;
  }) =>
    apiFetch<PushSubscriptionItem>("/api/notifications/subscribe", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  unsubscribePush: (endpoint: string) =>
    apiFetch<void>("/api/notifications/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    }),

  sendTestPush: () =>
    apiFetch<PushTestResult>("/api/notifications/test", { method: "POST" }),

  // Settings & Personalization
  getSettings: () => apiFetch<PreferencesResponse>("/api/settings"),

  updateSettings: (payload: PreferencesUpdate) =>
    apiFetch<PreferencesResponse>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
