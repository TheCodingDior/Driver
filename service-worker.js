// ============================================
// DriverGuard - Service Worker
// Handles push notifications from Firebase FCM
// ============================================

importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

// ⚠️ REPLACE WITH YOUR FIREBASE CONFIG
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// Initialize Firebase in service worker only if configured
let messaging = null;
try {
  if (firebaseConfig.apiKey !== "YOUR_API_KEY") {
    firebase.initializeApp(firebaseConfig);
    messaging = firebase.messaging();

    messaging.onBackgroundMessage((payload) => {
      const title = payload.notification?.title || '🚨 DriverGuard Alert';
      const options = {
        body: payload.notification?.body || 'Drowsiness detected. Pull over safely.',
        icon: '/icon.png',
        badge: '/icon.png',
        tag: 'drowsiness-alert',
        requireInteraction: true,
        vibrate: [300, 100, 300, 100, 600],
        actions: [
          { action: 'pullover', title: '🛑 Pull Over' },
          { action: 'ok',       title: "✓ I'm Alert" }
        ]
      };
      return self.registration.showNotification(title, options);
    });
  }
} catch (e) {
  console.warn('Firebase SW init skipped:', e.message);
}

// -----------------------------------------------
// Handle direct messages from the main thread
// (used as fallback when FCM is not configured)
// -----------------------------------------------
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SHOW_NOTIFICATION') {
    const { title, body } = event.data;
    self.registration.showNotification(title, {
      body,
      icon: '/icon.png',
      tag: 'drowsiness-alert',
      requireInteraction: true,
      vibrate: [300, 100, 300, 100, 600],
      actions: [
        { action: 'pullover', title: '🛑 Pull Over' },
        { action: 'ok',       title: "✓ I'm Alert" }
      ]
    });
  }
});

// -----------------------------------------------
// Notification click handling
// -----------------------------------------------
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      if (clientList.length > 0) {
        return clientList[0].focus();
      }
      return clients.openWindow('/');
    })
  );
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(clients.claim()));
