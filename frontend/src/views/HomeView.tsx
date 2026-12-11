import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  History,
  Inbox,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import { formatBytes, formatDateTime, formatDuration, formatUsd } from "../lib/format";
import type { QueuedAudioItem } from "../lib/offlineQueue";
import type { AutoAppliedRef, RecordingItem } from "../types/api";

interface HomeViewProps {
  isOnline: boolean;
  queuedItems: QueuedAudioItem[];
  isSyncingQueue: boolean;
  syncError: string | null;
  onSyncNow: () => Promise<void>;
  onEnqueueLocal: (blob: Blob, name: string, sourceDevice: string) => Promise<unknown>;
  onRemoveQueued: (id: string) => Promise<void>;
  onOpenInbox: () => void;
  autoStartRec?: boolean;
  onConsumeAutoStartRec?: () => void;
}

interface RecordingCardProps {
  rec: RecordingItem;
  isTranscriptExpanded: boolean;
  onToggleTranscript: () => void;
  onOpenInbox: () => void;
  onReprocess: (id: string) => void;
  isReprocessing: boolean;
  onUndo: (args: {
    recordingId: string;
    target?: { target_table: string; target_id: string };
  }) => void;
  isUndoing: boolean;
}

function RecordingCard({
  rec,
  isTranscriptExpanded,
  onToggleTranscript,
  onOpenInbox,
  onReprocess,
  isReprocessing,
  onUndo,
  isUndoing,
}: RecordingCardProps) {
  const { locale, t, recordingTableLabel } = useI18n();

  const statusMeta = (() => {
    switch (rec.status) {
      case "queued":
        return {
          label: t("home_statusQueued"),
          dotCls: "bg-[var(--mimir-muted)]",
          textCls: "text-[var(--mimir-muted)]",
        };
      case "processing":
        return {
          label: t("home_statusProcessing"),
          dotCls: "bg-[var(--mimir-accent)] animate-pulse",
          textCls: "text-[var(--mimir-accent)]",
        };
      case "partial_auto":
        return {
          label: t("home_statusPartialAuto"),
          dotCls: "bg-[var(--mimir-warning)]",
          textCls: "text-[var(--mimir-warning)]",
        };
      case "pending_review":
        return {
          label: t("home_statusPendingReview"),
          dotCls: "bg-[var(--mimir-warning)]",
          textCls: "text-[var(--mimir-warning)]",
        };
      case "completed":
        return {
          label: t("home_statusCompleted"),
          dotCls: "bg-[var(--mimir-success)]",
          textCls: "text-[var(--mimir-success)]",
        };
      case "failed":
        return {
          label: t("home_statusFailed"),
          dotCls: "bg-[var(--mimir-danger)]",
          textCls: "text-[var(--mimir-danger)]",
        };
    }
  })();

  const activeRefs = (rec.auto_applied_refs || []).filter((r) => !r.undone);

  return (
    <article className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusMeta.textCls}`}>
              {rec.status === "processing" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${statusMeta.dotCls}`} />
              )}
              <span>{statusMeta.label}</span>
            </span>
            <span className="font-tabular text-xs text-[var(--mimir-muted)]">
              {formatDateTime(rec.recorded_at, locale)}
            </span>
            {rec.duration_sec ? (
              <span className="font-tabular text-xs text-[var(--mimir-muted)]">
                · {formatDuration(rec.duration_sec)}
              </span>
            ) : null}
            {rec.token_usage?.cost_usd_est !== undefined ? (
              <span className="font-tabular text-xs text-[var(--mimir-muted)]">
                · {formatUsd(rec.token_usage.cost_usd_est)}
              </span>
            ) : null}
          </div>
          {rec.summary ? (
            <p className="text-sm leading-relaxed text-[var(--mimir-text)]">{rec.summary}</p>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {(rec.status === "partial_auto" || rec.status === "pending_review") && (
            <button
              type="button"
              onClick={onOpenInbox}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-well)] px-3 text-xs font-semibold text-[var(--mimir-accent)] transition hover:border-[var(--mimir-accent)]"
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>{t("home_openInbox")}</span>
            </button>
          )}
          {rec.status === "failed" && (
            <button
              type="button"
              onClick={() => onReprocess(rec.id)}
              disabled={isReprocessing}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-xs font-semibold text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t("common_retry")}</span>
            </button>
          )}
        </div>
      </div>

      {rec.error_message ? (
        <p className="mt-2.5 border-l-2 border-[var(--mimir-danger)] bg-[var(--mimir-danger-soft)] px-3 py-2 text-xs text-[var(--mimir-danger)]">
          {rec.error_message}
        </p>
      ) : null}

      {rec.audio_path ? (
        <div className="mt-3">
          <audio
            controls
            preload="none"
            src={`/api/recordings/${rec.id}/audio`}
            className="h-10 w-full max-w-md"
          />
        </div>
      ) : null}

      {rec.transcript ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={onToggleTranscript}
            className="text-xs font-semibold text-[var(--mimir-accent)] hover:underline"
          >
            {isTranscriptExpanded ? t("home_hideTranscript") : t("home_showTranscript")}
          </button>
          {isTranscriptExpanded ? (
            <p className="mt-2 rounded-xl bg-[var(--mimir-well)] p-3.5 text-xs leading-relaxed text-[var(--mimir-muted)]">
              {rec.transcript}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Auto-commits with 1-tap Undo */}
      {rec.auto_applied_refs && rec.auto_applied_refs.length > 0 ? (
        <div className="mt-4 border-t border-[var(--mimir-border)] pt-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
              {t("home_autoSaved")}
            </span>
            {activeRefs.length > 1 ? (
              <button
                type="button"
                onClick={() => onUndo({ recordingId: rec.id })}
                disabled={isUndoing}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[var(--mimir-danger)] transition hover:bg-[var(--mimir-danger-soft)] disabled:opacity-50"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>{t("common_undoAll")}</span>
              </button>
            ) : null}
          </div>

          <div className="divide-y divide-[var(--mimir-border-subtle)] overflow-hidden rounded-xl border border-[var(--mimir-border-subtle)] bg-[var(--mimir-well)]">
            {rec.auto_applied_refs.map((refItem: AutoAppliedRef) => (
              <div
                key={`${refItem.table}-${refItem.id}`}
                className={`flex items-center justify-between gap-2 px-3 py-2 text-sm ${
                  refItem.undone ? "opacity-50 line-through" : ""
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="font-tabular shrink-0 text-xs uppercase tracking-wider text-[var(--mimir-muted)]">
                    {recordingTableLabel(refItem.table)}
                  </span>
                  <span
                    title={refItem.title || refItem.id}
                    className="min-w-0 flex-1 truncate font-medium text-[var(--mimir-text)]"
                  >
                    {refItem.title || refItem.id}
                  </span>
                </div>
                {!refItem.undone ? (
                  <button
                    type="button"
                    onClick={() =>
                      onUndo({
                        recordingId: rec.id,
                        target: {
                          target_table: refItem.table,
                          target_id: refItem.id,
                        },
                      })
                    }
                    disabled={isUndoing}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[var(--mimir-danger)] transition hover:bg-[var(--mimir-danger-soft)] disabled:opacity-50"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>{t("common_undo")}</span>
                  </button>
                ) : (
                  <span className="text-xs text-[var(--mimir-muted)]">{t("common_undone")}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function HomeView({
  isOnline,
  queuedItems,
  isSyncingQueue,
  syncError,
  onSyncNow,
  onEnqueueLocal,
  onRemoveQueued,
  onOpenInbox,
  autoStartRec = false,
  onConsumeAutoStartRec,
}: HomeViewProps) {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const [recState, setRecState] = useState<"idle" | "recording" | "paused">("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [captureMsg, setCaptureMsg] = useState<string | null>(null);
  const [captureErr, setCaptureErr] = useState<string | null>(null);
  const [expandedTranscripts, setExpandedTranscripts] = useState<Record<string, boolean>>({});
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    if (recState !== "recording") return;
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recState]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((tTrack) => tTrack.stop());
    };
  }, []);

  const recordingsQuery = useQuery({
    queryKey: ["recordings"],
    queryFn: () => api.listRecordings(30),
    refetchInterval: (query) => {
      const items = query.state.data;
      if (!items) return false;
      return items.some((r) => r.status === "queued" || r.status === "processing") ? 4000 : false;
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async ({
      blob,
      filename,
      sourceDevice,
    }: {
      blob: Blob;
      filename: string;
      sourceDevice: string;
    }) => {
      if (!isOnline) {
        await onEnqueueLocal(blob, filename, sourceDevice);
        return null;
      }
      try {
        return await api.uploadRecording(blob, filename, sourceDevice);
      } catch {
        await onEnqueueLocal(blob, filename, sourceDevice);
        return null;
      }
    },
    onSuccess: async (res) => {
      if (res) {
        setCaptureMsg(t("home_msgSentToServer"));
        await queryClient.invalidateQueries({ queryKey: ["recordings"] });
      } else {
        setCaptureMsg(t("home_msgSavedOffline"));
      }
    },
  });

  const undoMutation = useMutation({
    mutationFn: ({
      recordingId,
      target,
    }: {
      recordingId: string;
      target?: { target_table: string; target_id: string };
    }) => api.undoRecording(recordingId, target),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["recordings"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["ideas"] }),
        queryClient.invalidateQueries({ queryKey: ["records"] }),
      ]);
    },
  });

  const reprocessMutation = useMutation({
    mutationFn: (id: string) => api.reprocessRecording(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["recordings"] });
    },
  });

  const startRecording = async () => {
    setCaptureErr(null);
    setCaptureMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCaptureErr(t("home_errMicUnsupported"));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || "audio/webm";
        const ext = finalType.includes("mp4") ? "m4a" : "webm";
        const blob = new Blob(chunksRef.current, { type: finalType });
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecState("idle");
        setElapsedSec(0);
        if (blob.size > 0) {
          void uploadMutation.mutateAsync({
            blob,
            filename: `rec-web-${Date.now()}.${ext}`,
            sourceDevice: "web_mobile",
          });
        }
      };

      recorderRef.current = recorder;
      recorder.start(1000);
      setElapsedSec(0);
      setRecState("recording");
    } catch {
      setCaptureErr(t("home_errMicDenied"));
    }
  };

  useEffect(() => {
    if (!autoStartRec) return;
    onConsumeAutoStartRec?.();
    if (recState === "idle") {
      void startRecording();
    }
  }, [autoStartRec]);

  const togglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (recState === "recording" && rec.state === "recording") {
      rec.pause();
      setRecState("paused");
    } else if (recState === "paused" && rec.state === "paused") {
      rec.resume();
      setRecState("recording");
    }
  };

  const stopRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setCaptureErr(null);
    setCaptureMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    void uploadMutation.mutateAsync({
      blob: file,
      filename: file.name,
      sourceDevice: "web_mobile",
    });
    e.target.value = "";
  };

  const recordings = recordingsQuery.data ?? [];
  const oneDayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
  let promotedLatestCompleted = false;

  const activeRecentRecordings: RecordingItem[] = [];
  const historyRecordings: RecordingItem[] = [];

  for (const rec of recordings) {
    if (rec.status !== "completed") {
      activeRecentRecordings.push(rec);
      continue;
    }
    const createdMs = new Date(rec.created_at).getTime();
    if (!promotedLatestCompleted && createdMs >= oneDayAgoMs) {
      promotedLatestCompleted = true;
      activeRecentRecordings.push(rec);
    } else {
      historyRecordings.push(rec);
    }
  }

  return (
    <div className="space-y-6 pb-32 md:pb-6">
      {/* Calm Editorial Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl tracking-tight text-[var(--mimir-text)] sm:text-3xl">
            {t("home_title")}
          </h1>
          <p className="text-sm text-[var(--mimir-muted)]">{t("home_subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => void recordingsQuery.refetch()}
          aria-label={t("home_refreshAria")}
          title={t("common_refresh")}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
        >
          <RefreshCw className={`h-4 w-4 ${recordingsQuery.isFetching ? "animate-spin" : ""}`} />
        </button>
      </header>

      {/* Thumb-First Capture Dock (fixed bottom on mobile, inline bar on md:) */}
      <div className="mimir-dock fixed inset-x-0 bottom-0 z-20 px-3.5 pt-2.5 md:static md:z-auto md:rounded-2xl md:border md:border-[var(--mimir-border)] md:bg-[var(--mimir-surface)] md:p-4 md:backdrop-blur-none">
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.m4a,.mp3,.ogg,.opus,.wav,.aac,.flac,.webm,.3gp,video/mp4"
          onChange={handleFileChange}
          className="visually-hidden"
          id="mimir-audio-upload"
        />
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
          <div className="hidden md:block">
            <p className="text-sm font-medium text-[var(--mimir-text)]">{t("home_captureTitle")}</p>
            <p className="text-xs text-[var(--mimir-muted)]">{t("home_captureSubtitle")}</p>
          </div>

          <div className="flex w-full items-center gap-2.5 md:w-auto">
            {recState === "idle" ? (
              <>
                <button
                  type="button"
                  onClick={startRecording}
                  disabled={uploadMutation.isPending}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-2.5 rounded-full bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50 md:flex-none"
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-full bg-[var(--mimir-danger)]"
                  />
                  <span>{t("home_recordNote")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadMutation.isPending}
                  aria-label={t("home_uploadAudio")}
                  title={t("home_uploadAudio")}
                  className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-4 text-sm font-semibold text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] disabled:opacity-50"
                >
                  {uploadMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  <span className="hidden md:inline">{t("home_uploadAudio")}</span>
                </button>
              </>
            ) : (
              <div className="flex w-full items-center gap-2 md:w-auto">
                <span className="font-tabular inline-flex min-h-12 items-center gap-2 rounded-full border border-[var(--mimir-danger)]/40 bg-[var(--mimir-danger-soft)] px-3.5 text-sm font-bold text-[var(--mimir-danger)]">
                  <span
                    aria-hidden="true"
                    className={`h-2.5 w-2.5 rounded-full bg-[var(--mimir-danger)] ${
                      recState === "recording" ? "animate-ping" : ""
                    }`}
                  />
                  {formatDuration(elapsedSec)}
                </span>
                <button
                  type="button"
                  onClick={togglePause}
                  aria-label={recState === "paused" ? t("home_resumeRec") : t("home_pauseRec")}
                  className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)]"
                >
                  {recState === "paused" ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] md:flex-none"
                >
                  <Square className="h-4 w-4 fill-current" />
                  <span>{t("home_stopAndSend")}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline Capture Feedback */}
      {captureMsg ? (
        <p
          role="status"
          className="rounded-xl border-l-2 border-[var(--mimir-success)] bg-[var(--mimir-well)] px-3.5 py-2.5 text-sm text-[var(--mimir-success)]"
        >
          {captureMsg}
        </p>
      ) : null}
      {captureErr ? (
        <p
          role="alert"
          className="rounded-xl border-l-2 border-[var(--mimir-danger)] bg-[var(--mimir-well)] px-3.5 py-2.5 text-sm text-[var(--mimir-danger)]"
        >
          {captureErr}
        </p>
      ) : null}

      {/* Local Offline Queue */}
      {queuedItems.length > 0 ? (
        <section className="rounded-2xl border border-[var(--mimir-border)] border-l-2 border-l-[var(--mimir-warning)] bg-[var(--mimir-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--mimir-warning)]">
                {t("home_offlineQueueTitle")} (<span className="font-tabular">{queuedItems.length}</span>)
              </h2>
              <p className="text-xs text-[var(--mimir-muted)]">{t("home_offlineQueueSubtitle")}</p>
            </div>
            <button
              type="button"
              onClick={() => void onSyncNow()}
              disabled={!isOnline || isSyncingQueue}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--mimir-accent)] px-4 text-xs font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
            >
              {isSyncingQueue ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{t("home_sendNow")}</span>
            </button>
          </div>

          {syncError ? (
            <p className="mt-2 text-xs text-[var(--mimir-danger)]">
              {syncError === "Queue sync failed" ? t("home_errQueueSync") : syncError}
            </p>
          ) : null}

          <ul className="mt-3 divide-y divide-[var(--mimir-border-subtle)] overflow-hidden rounded-xl border border-[var(--mimir-border-subtle)] bg-[var(--mimir-well)]">
            {queuedItems.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--mimir-text)]">{q.name}</p>
                  <p className="font-tabular text-xs text-[var(--mimir-muted)]">
                    {formatBytes(q.size)} · {formatDateTime(q.created_at, locale)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onRemoveQueued(q.id)}
                  aria-label={t("home_deleteQueueAria", { name: q.name })}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--mimir-muted)] transition hover:text-[var(--mimir-danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Active & Recent */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl tracking-tight text-[var(--mimir-text)]">
            {t("home_activeRecentTitle")}
          </h2>
        </div>

        {recordingsQuery.isLoading ? (
          <div className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-6 text-sm text-[var(--mimir-muted)]">
            {t("home_loadingRecordings")}
          </div>
        ) : recordings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
            {t("home_emptyNoRecordings")}
          </div>
        ) : activeRecentRecordings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-6 text-center text-sm text-[var(--mimir-muted)]">
            {t("home_emptyNoRecent")}
          </div>
        ) : (
          <div className="space-y-4">
            {activeRecentRecordings.map((rec) => {
              const isExpanded = Boolean(expandedTranscripts[rec.id]);
              return (
                <RecordingCard
                  key={rec.id}
                  rec={rec}
                  isTranscriptExpanded={isExpanded}
                  onToggleTranscript={() =>
                    setExpandedTranscripts((prev) => ({ ...prev, [rec.id]: !isExpanded }))
                  }
                  onOpenInbox={onOpenInbox}
                  onReprocess={(id) => reprocessMutation.mutate(id)}
                  isReprocessing={reprocessMutation.isPending}
                  onUndo={(args) => undoMutation.mutate(args)}
                  isUndoing={undoMutation.isPending}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* Voice History */}
      {historyRecordings.length > 0 ? (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setHistoryOpen((open) => !open)}
            aria-expanded={historyOpen}
            className="flex min-h-12 w-full items-center justify-between rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-4 py-3 text-left text-sm font-semibold text-[var(--mimir-text)] transition hover:bg-[var(--mimir-surface-2)]"
          >
            <span className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--mimir-muted)]" />
              <span>
                {t("home_historyTitle")} (
                <span className="font-tabular">{historyRecordings.length}</span>)
              </span>
            </span>
            {historyOpen ? (
              <ChevronUp className="h-4 w-4 text-[var(--mimir-muted)]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--mimir-muted)]" />
            )}
          </button>

          {historyOpen ? (
            <div className="space-y-4">
              {historyRecordings.map((rec) => {
                const isExpanded = Boolean(expandedTranscripts[rec.id]);
                return (
                  <RecordingCard
                    key={rec.id}
                    rec={rec}
                    isTranscriptExpanded={isExpanded}
                    onToggleTranscript={() =>
                      setExpandedTranscripts((prev) => ({ ...prev, [rec.id]: !isExpanded }))
                    }
                    onOpenInbox={onOpenInbox}
                    onReprocess={(id) => reprocessMutation.mutate(id)}
                    isReprocessing={reprocessMutation.isPending}
                    onUndo={(args) => undoMutation.mutate(args)}
                    isUndoing={undoMutation.isPending}
                  />
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
