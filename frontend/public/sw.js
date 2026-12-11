const CACHE_NAME = "mimir-shell-v7";
const DB_NAME = "mimir_offline_queue";
const DB_VERSION = 1;
const STORE_NAME = "pending_uploads";

const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-v2.svg",
  "/icons/icon-v2-192.png",
  "/icons/icon-v2-512.png",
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

self.addEventListener("push", (event) => {
  let data = {
    title: "M.I.M.I.R.",
    body: "New notification",
    url: "/",
    tag: "mimir-notification",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch {
      data.body = event.data.text() || data.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-v2-192.png",
      badge: "/icons/icon-v2-192.png",
      tag: data.tag || "mimir-notification",
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetPath = (event.notification.data && event.notification.data.url) || "/";
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          if ("navigate" in client) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })()
  );
});
