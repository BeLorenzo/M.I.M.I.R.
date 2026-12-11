export type ListGroup = "groceries" | "home" | "work" | "general";
export type IdeaStatus = "active" | "parked" | "done" | "dropped";
export type RecordingStatus =
  | "queued"
  | "processing"
  | "partial_auto"
  | "pending_review"
  | "completed"
  | "failed";

export type LanguageCode = "en" | "it" | "es" | "fr" | "de" | "ja";
export type ColorMode = "system" | "dark" | "light";
export type PaletteId = "obsidian" | "nordic" | "forest" | "ember" | "mono";
export type FontPresetId = "editorial" | "modern" | "geometric" | "mono" | "system";
export type FontSizeId = "sm" | "md" | "lg" | "xl";
export type TimeFormatMode = "auto" | "24h" | "12h";
export type NavTabId =
  | "home"
  | "inbox"
  | "agenda"
  | "tasks"
  | "ideas"
  | "people"
  | "diary"
  | "settings"
  | "personalize";
export type StartTabId = Exclude<NavTabId, "personalize">;
export type HideableTabId = Exclude<NavTabId, "home" | "personalize">;

export interface AppearanceSettings {
  mode: ColorMode;
  palette: PaletteId;
  custom_bg: string | null;
  custom_accent: string | null;
  font_preset: FontPresetId;
  font_size: FontSizeId;
  desktop_topbar: boolean;
  mobile_dock: boolean;
  dock_tabs: NavTabId[];
  start_tab: StartTabId;
  quick_rec: boolean;
  time_format: TimeFormatMode;
  hidden_tabs: HideableTabId[];
}

export interface PreferencesResponse {
  language: LanguageCode;
  appearance: AppearanceSettings;
  supported_languages: LanguageCode[];
}

export interface PreferencesUpdate {
  language?: LanguageCode;
  appearance?: AppearanceSettings;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  db: "ok" | "error";
  version: string;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: string;
}

export interface Person {
  id: string;
  created_at: string;
  updated_at: string;
  display_name: string;
  aliases: string[];
  relation: string | null;
  sentiment: number | null;
  sentiment_note: string | null;
  metadata: Record<string, unknown>;
  notes: string | null;
  has_embedding: boolean;
  archived_at: string | null;
}

export interface EventPersonLink {
  person_id: string;
  role: string;
}

export interface EventItem {
  id: string;
  created_at: string;
  updated_at: string;
  title: string;
  description: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
  status: "confirmed" | "cancelled";
  source: "app" | "google_calendar";
  source_recording_id: string | null;
  people: EventPersonLink[];
  sync_status?: "synced" | "pending_push" | "pending_delete" | "error" | "deleted_remote" | null;
}

export interface CalendarStatus {
  enabled: boolean;
  configured: boolean;
  reason: string | null;
  calendar_id: string | null;
  sync_interval_min: number;
  last_pull_at: string | null;
  last_error: string | null;
  synced_events_count: number;
  synced_tasks_count: number;
  pending_count: number;
  error_count: number;
}

export interface CalendarSyncResult {
  push: { retried: number; succeeded: number; failed: number };
  pull: { created: number; updated: number; deleted: number; skipped: number };
  status: CalendarStatus;
}

export interface PushSubscriptionItem {
  id: string;
  created_at: string;
  endpoint: string;
  device_label: string | null;
  is_active: boolean;
  last_sent_at: string | null;
  last_error: string | null;
}

export interface PushStatus {
  enabled: boolean;
  configured: boolean;
  reason: string | null;
  vapid_public_key: string | null;
  active_subscriptions_count: number;
  subscriptions: PushSubscriptionItem[];
  reminder_lead_minutes: number;
  reminder_task_hour_local: number;
}

export interface PushTestResult {
  sent: number;
  failed: number;
}

export interface TaskItem {
  id: string;
  created_at: string;
  updated_at: string;
  title: string;
  notes: string | null;
  list_group: ListGroup;
  due_at: string | null;
  priority: number;
  is_completed: boolean;
  completed_at: string | null;
  person_id: string | null;
  source_recording_id: string | null;
  has_embedding: boolean;
}

export interface IdeaItem {
  id: string;
  created_at: string;
  updated_at: string;
  title: string;
  summary: string | null;
  details: string | null;
  ai_critique: string | null;
  next_steps: string[];
  tags: string[];
  status: IdeaStatus;
  source_recording_id: string | null;
  has_embedding: boolean;
}

export interface RecordPersonLink {
  person_id: string;
  role: string;
}

export interface RecordItem {
  id: string;
  created_at: string;
  updated_at: string;
  kind: string;
  title: string;
  summary: string | null;
  occurred_on: string | null;
  attributes: Record<string, unknown>;
  tags: string[];
  source_recording_id: string | null;
  has_embedding: boolean;
  people: RecordPersonLink[];
}

export interface AutoAppliedRef {
  table: "tasks" | "ideas" | "records";
  id: string;
  title?: string;
  undone?: boolean;
  undone_at?: string;
}

export interface RecordingItem {
  id: string;
  created_at: string;
  recorded_at: string;
  duration_sec: number | null;
  audio_path: string | null;
  source_device: string | null;
  status: RecordingStatus;
  error_message: string | null;
  transcript: string | null;
  summary: string | null;
  raw_extraction: Record<string, unknown> | null;
  auto_applied_refs: AutoAppliedRef[];
  token_usage: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_thought_tokens?: number;
    cost_usd_est?: number;
  } | null;
}

export interface ProposalAlert {
  severity: "info" | "warning" | "critical";
  type: string;
  message: string;
  related_id?: string | null;
}

export interface StagingProposal {
  id: string;
  created_at: string;
  recording_id: string;
  target_table: "people" | "events" | "tasks" | "ideas" | "records";
  action: "create" | "update" | "merge_person";
  target_id: string | null;
  proposed_data: Record<string, unknown>;
  alerts: ProposalAlert[];
  status: "pending" | "approved" | "edited" | "rejected";
}

export interface UsageTotals {
  recordings_count: number;
  cost_usd_est: number;
  input_tokens: number;
  output_tokens: number;
  thought_tokens: number;
}

export interface RecordingCostItem {
  id: string;
  created_at: string;
  duration_sec: number | null;
  status: string;
  summary: string | null;
  cost_usd_est: number;
  input_tokens: number;
  output_tokens: number;
  thought_tokens: number;
}

export interface DashboardUsage {
  month_label: string;
  monthly_credit_usd: number;
  current_month: UsageTotals;
  all_time: UsageTotals;
  status_counts: Record<string, number>;
  recent_costs: RecordingCostItem[];
}

export interface GlobalSearchResult {
  query: string;
  people: Person[];
  events: EventItem[];
  tasks: TaskItem[];
  ideas: IdeaItem[];
  records: RecordItem[];
}
