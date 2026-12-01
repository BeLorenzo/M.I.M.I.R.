import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Inbox,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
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
}

function statusBadge(status: RecordingItem["status"]) {
  switch (status) {
    case "queued":
      return { label: "In coda", cls: "bg-slate-500/15 text-slate-400" };
    case "processing":
      return { label: "Analisi Gemini...", cls: "bg-indigo-500/15 text-indigo-400" };
    case "partial_auto":
      return { label: "Auto + Inbox", cls: "bg-amber-500/15 text-amber-500" };
    case "pending_review":
      return { label: "Da approvare in Inbox", cls: "bg-amber-500/15 text-amber-500" };
    case "completed":
      return { label: "Completato", cls: "bg-emerald-500/15 text-emerald-500" };
    case "failed":
      return { label: "Errore", cls: "bg-rose-500/15 text-rose-500" };
  }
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
  const badge = statusBadge(rec.status);
  const activeRefs = (rec.auto_applied_refs || []).filter((r) => !r.undone);

  return (
    <article className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}
            >
              {rec.status === "processing" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : rec.status === "completed" ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : rec.status === "failed" ? (
                <AlertCircle className="h-3 w-3" />
              ) : (
                <Clock className="h-3 w-3" />
              )}
              {badge.label}
            </span>
            <span className="text-xs text-[var(--mimir-muted)]">
              {formatDateTime(rec.recorded_at)}
            </span>
            {rec.duration_sec ? (
              <span className="font-mono text-xs text-[var(--mimir-muted)]">
                {formatDuration(rec.duration_sec)}
              </span>
            ) : null}
            {rec.token_usage?.cost_usd_est !== undefined ? (
              <span className="text-xs text-[var(--mimir-muted)]">
                {formatUsd(rec.token_usage.cost_usd_est)}
              </span>
            ) : null}
          </div>
          {rec.summary ? <p className="text-sm leading-relaxed">{rec.summary}</p> : null}
        </div>

        <div className="flex items-center gap-2">
          {(rec.status === "partial_auto" || rec.status === "pending_review") && (
            <button
              type="button"
              onClick={onOpenInbox}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-amber-500/15 px-3 text-xs font-semibold text-amber-500 hover:bg-amber-500/25"
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Vai in Inbox</span>
            </button>
          )}
          {rec.status === "failed" && (
            <button
              type="button"
              onClick={() => onReprocess(rec.id)}
              disabled={isReprocessing}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--mimir-surface-2)] px-3 text-xs font-semibold hover:opacity-80"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Riprova</span>
            </button>
          )}
        </div>
      </div>

      {rec.error_message ? (
        <p className="mt-2 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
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
            {isTranscriptExpanded ? "Nascondi trascrizione" : "Mostra trascrizione integrale"}
          </button>
          {isTranscriptExpanded ? (
            <p className="mt-2 rounded-xl bg-[var(--mimir-surface-2)] p-3 text-xs leading-relaxed text-[var(--mimir-muted)]">
              {rec.transcript}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Auto-commits with 1-tap Undo */}
      {rec.auto_applied_refs && rec.auto_applied_refs.length > 0 ? (
        <div className="mt-4 border-t border-[var(--mimir-border)] pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--mimir-muted)]">
              Salvati in automatico
            </span>
            {activeRefs.length > 1 ? (
              <button
                type="button"
                onClick={() => onUndo({ recordingId: rec.id })}
                disabled={isUndoing}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Annulla tutto</span>
              </button>
            ) : null}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {rec.auto_applied_refs.map((refItem: AutoAppliedRef) => (
              <div
                key={`${refItem.table}-${refItem.id}`}
                className={`flex items-center justify-between gap-2 overflow-hidden rounded-xl border border-[var(--mimir-border)] px-3 py-2 text-sm ${
                  refItem.undone ? "opacity-50 line-through" : "bg-[var(--mimir-surface-2)]"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="shrink-0 rounded bg-[var(--mimir-surface)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--mimir-muted)]">
                    {refItem.table}
                  </span>
                  <span
                    title={refItem.title || refItem.id}
                    className="min-w-0 flex-1 truncate font-medium"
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
                    className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>Annulla</span>
                  </button>
                ) : (
                  <span className="text-xs text-[var(--mimir-muted)]">Annullato</span>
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
}: HomeViewProps) {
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
      streamRef.current?.getTracks().forEach((t) => t.stop());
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
        setCaptureMsg("Audio inviato al Raspberry: analisi avviata.");
        await queryClient.invalidateQueries({ queryKey: ["recordings"] });
      } else {
        setCaptureMsg("Casa offline: audio salvato nella coda locale e partirà appena torna connessione.");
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
      setCaptureErr("Registrazione audio non supportata su questo browser (richiede HTTPS).");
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
        stream.getTracks().forEach((t) => t.stop());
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
      setCaptureErr("Permesso microfono negato o microfono non disponibile.");
    }
  };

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
    <div className="space-y-6">
      {/* Capture Card */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold">Nuovo Vocale</h1>
            <p className="text-sm text-[var(--mimir-muted)]">
              Registra dal browser, carica un file audio oppure usa{" "}
              <span className="font-medium text-[var(--mimir-text)]">Condividi → MIMIR</span> dal
              Registratore Pixel.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            {recState === "idle" ? (
              <button
                type="button"
                onClick={startRecording}
                disabled={uploadMutation.isPending}
                className="inline-flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl bg-rose-600 px-6 text-base font-semibold text-white shadow-sm hover:bg-rose-500 disabled:opacity-50 sm:min-h-12 sm:w-auto sm:text-sm"
              >
                <Mic className="h-5 w-5" />
                <span>REC Web</span>
              </button>
            ) : (
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <span className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 font-mono text-sm font-bold text-rose-500">
                  <span
                    className={`h-2.5 w-2.5 rounded-full bg-rose-500 ${
                      recState === "recording" ? "animate-ping" : ""
                    }`}
                  />
                  {formatDuration(elapsedSec)}
                </span>
                <button
                  type="button"
                  onClick={togglePause}
                  aria-label={recState === "paused" ? "Riprendi registrazione" : "Pausa registrazione"}
                  className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] hover:opacity-80"
                >
                  {recState === "paused" ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--mimir-accent)] px-4 font-semibold text-white hover:bg-[var(--mimir-accent-hover)] sm:flex-none"
                >
                  <Square className="h-4 w-4 fill-current" />
                  <span>Stop &amp; Invia</span>
                </button>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.m4a,.mp3,.ogg,.opus,.wav,.aac,.flac,.webm,.3gp,video/mp4"
              onChange={handleFileChange}
              className="visually-hidden"
              id="mimir-audio-upload"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadMutation.isPending}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-4 text-sm font-semibold hover:opacity-85 disabled:opacity-50 sm:w-auto"
            >
              {uploadMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>Carica audio</span>
            </button>
          </div>
        </div>

        {captureMsg ? (
          <p
            role="status"
            className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-sm text-emerald-500"
          >
            {captureMsg}
          </p>
        ) : null}
        {captureErr ? (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-sm text-rose-500"
          >
            {captureErr}
          </p>
        ) : null}
      </section>

      {/* Local Offline Queue */}
      {queuedItems.length > 0 ? (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-amber-500">
                Coda Offline Locale ({queuedItems.length})
              </h2>
              <p className="text-xs text-[var(--mimir-muted)]">
                File pronti sul dispositivo: partiranno appena il Raspberry torna online.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onSyncNow()}
              disabled={!isOnline || isSyncingQueue}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50"
            >
              {isSyncingQueue ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Invia ora</span>
            </button>
          </div>

          {syncError ? <p className="mt-2 text-xs text-rose-500">{syncError}</p> : null}

          <ul className="mt-3 space-y-2">
            {queuedItems.map((q) => (
              <li
                key={q.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--mimir-surface)] px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{q.name}</p>
                  <p className="text-xs text-[var(--mimir-muted)]">
                    {formatBytes(q.size)} · {formatDateTime(q.created_at)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onRemoveQueued(q.id)}
                  aria-label={`Elimina ${q.name} dalla coda`}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--mimir-muted)] hover:text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Attivi & Recenti */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Attivi &amp; Recenti</h2>
          <button
            type="button"
            onClick={() => void recordingsQuery.refetch()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${recordingsQuery.isFetching ? "animate-spin" : ""}`} />
            <span>Aggiorna</span>
          </button>
        </div>

        {recordingsQuery.isLoading ? (
          <div className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-6 text-sm text-[var(--mimir-muted)]">
            Caricamento registrazioni...
          </div>
        ) : recordings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
            Nessun vocale ancora elaborato. Premi <strong>REC Web</strong> o carica un audio qui sopra.
          </div>
        ) : activeRecentRecordings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-6 text-center text-sm text-[var(--mimir-muted)]">
            Nessun vocale attivo o delle ultime 24 ore. I vocali già completati sono nella cronologia qui sotto.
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

      {/* Cronologia vocali completati */}
      {historyRecordings.length > 0 ? (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setHistoryOpen((open) => !open)}
            aria-expanded={historyOpen}
            className="flex min-h-12 w-full items-center justify-between rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-4 py-3 text-left text-sm font-semibold hover:bg-[var(--mimir-surface-2)]"
          >
            <span className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--mimir-muted)]" />
              <span>Cronologia vocali ({historyRecordings.length})</span>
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
