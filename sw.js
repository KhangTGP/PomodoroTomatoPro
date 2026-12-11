let bgTimer = null;

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Receive exact end-time from script.js so background throttling can't delay Break or Focus
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data) return;

  if (data.type === "SCHEDULE_ALARM") {
    clearTimeout(bgTimer);
    const delay = Math.max(0, data.endAt - Date.now());

    bgTimer = setTimeout(() => {
      // 1. Fire the OS notification immediately
      self.registration.showNotification(data.title, {
        body: data.body,
        requireInteraction: true,
        silent: false,
        tag: "pomo-alert",
        renotify: true,
      });

      // 2. Tell the open tab to trigger its ringtone and alarm state right now
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        clients.forEach((client) => client.postMessage({ type: "BG_ALARM_FIRED" }));
      });
    }, delay);
  } else if (data.type === "CANCEL_ALARM") {
    clearTimeout(bgTimer);
    bgTimer = null;
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow("./");
      }
    })
  );
});