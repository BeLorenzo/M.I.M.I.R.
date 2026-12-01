const CACHE_NAME = "mimir-shell-v2";
const DB_NAME = "mimir_offline_queue";
const DB_VERSION = 1;
const STORE_NAME = "pending_uploads";

const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

function openQueueDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function enqueueSharedFile(file) {
  const db = await openQueueDb();
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  const arrayBuffer = await file.arrayBuffer();
  const record = {
    id,
    name: file.name || `pixel-share-${Date.now()}.m4a`,
    type: file.type || "audio/mp4",
    size: file.size || arrayBuffer.byteLength,
    source_device: "pixel_share",
    created_at: new Date().toISOString(),
    blob: new Blob([arrayBuffer], { type: file.type || "audio/mp4" }),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Web Share Target POST interception (Pixel Recorder -> Share -> MIMIR)
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const files = formData.getAll("audio");
          for (const item of files) {
            if (item && typeof item.arrayBuffer === "function") {
              await enqueueSharedFile(item);
            }
          }
          return Response.redirect("/?shared=1", 303);
        } catch {
          return Response.redirect("/?shared=error", 303);
        }
      })()
    );
    return;
  }

  if (event.request.method !== "GET") {
    return;
  }

  // Never cache backend API or health endpoint
  if (url.pathname.startsWith("/api/") || url.pathname === "/health") {
    return;
  }

  // Network-first for navigation and static assets, fallback to cache when Casa is offline
  event.respondWith(
    (async () => {
      try {
        const networkResponse = await fetch(event.request);
        if (networkResponse.ok && url.origin === self.location.origin) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(event.request, networkResponse.clone()).catch(() => undefined);
        }
        return networkResponse;
      } catch {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === "navigate") {
          const fallback = await caches.match("/");
          if (fallback) return fallback;
        }
        throw new Error("Offline and not cached");
      }
    })()
  );
});
