import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import {
  deleteQueuedAudio,
  enqueueAudioFile,
  listQueuedAudio,
  type QueuedAudioItem,
} from "../lib/offlineQueue";

export function useOfflineSync(isOnline: boolean, isAuthenticated: boolean) {
  const queryClient = useQueryClient();
  const [queuedItems, setQueuedItems] = useState<QueuedAudioItem[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const refreshQueue = useCallback(async () => {
    try {
      const items = await listQueuedAudio();
      setQueuedItems(items);
      return items;
    } catch {
      return [];
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (syncingRef.current || !isOnline || !isAuthenticated) return;
    syncingRef.current = true;
    setIsSyncing(true);
    setSyncError(null);

    try {
      const items = await listQueuedAudio();
      setQueuedItems(items);
      for (const item of items) {
        await api.uploadRecording(item.blob, item.name, item.source_device);
        await deleteQueuedAudio(item.id);
      }
      if (items.length > 0) {
        await queryClient.invalidateQueries({ queryKey: ["recordings"] });
      }
      await refreshQueue();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Errore sincronizzazione coda");
      await refreshQueue();
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [isAuthenticated, isOnline, queryClient, refreshQueue]);

  const enqueueLocal = useCallback(
    async (blob: Blob, name: string, sourceDevice: string) => {
      const item = await enqueueAudioFile(blob, name, sourceDevice);
      await refreshQueue();
      return item;
    },
    [refreshQueue]
  );

  const removeItem = useCallback(
    async (id: string) => {
      await deleteQueuedAudio(id);
      await refreshQueue();
    },
    [refreshQueue]
  );

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    if (isOnline && isAuthenticated) {
      void syncNow();
    }
  }, [isOnline, isAuthenticated, syncNow]);

  useEffect(() => {
    const onOnline = () => {
      void refreshQueue().then(() => syncNow());
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [refreshQueue, syncNow]);

  return {
    queuedItems,
    isSyncing,
    syncError,
    syncNow,
    enqueueLocal,
    removeItem,
    refreshQueue,
  };
}
