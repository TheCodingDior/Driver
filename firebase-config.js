// ============================================
// DriverGuard - Firebase Cloud Messaging
// ============================================
//
// HOW TO SET UP (5 minutes):
//
// 1. Go to: https://console.firebase.google.com
// 2. Create a project → Add a Web App
// 3. Copy the firebaseConfig object and paste below
// 4. In Firebase Console:
//    → Project Settings → Cloud Messaging
//    → Web Push Certificates → "Generate Key Pair"
//    → Copy the key and paste as VAPID_KEY below
// 5. Also update the same firebaseConfig in service-worker.js
// 6. Host over HTTPS (use Firebase Hosting or localhost)
//
// ============================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getMessaging, getToken, onMessage } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging.js";

// ⚠️ REPLACE THIS WITH YOUR FIREBASE CONFIG
const FIREBASE_CONFIG = {
  apiKey:            "YOUR_API_KEY",
  authDomain:        "YOUR_PROJECT.firebaseapp.com",
  projectId:         "YOUR_PROJECT_ID",
  storageBucket:     "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId:             "YOUR_APP_ID"
};

// ⚠️ REPLACE WITH YOUR VAPID (Web Push) KEY
const VAPID_KEY = "YOUR_VAPID_KEY_HERE";

const IS_CONFIGURED = FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY";

let _messaging = null;
let _fcmToken  = null;

// -----------------------------------------------
// Initialize Firebase
// -----------------------------------------------
async function initFirebase() {
  if (!IS_CONFIGURED) {
    console.info("[DriverGuard] Firebase not configured — push notifications will use browser Notification API.");
    return;
  }
  try {
    const app = initializeApp(FIREBASE_CONFIG);
    _messaging = getMessaging(app);

    // Listen for foreground messages
    onMessage(_messaging, (payload) => {
      console.log("[DriverGuard] FCM foreground message:", payload);
    });
  } catch (err) {
    console.warn("[DriverGuard] Firebase init error:", err);
  }
}

// -----------------------------------------------
// Request notification permission + get FCM token
// -----------------------------------------------
export async function requestNotificationPermission() {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      console.warn("[DriverGuard] Notification permission denied.");
      return false;
    }

    // Register service worker
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.register('/service-worker.js');
        console.info("[DriverGuard] Service worker registered:", reg.scope);

        // Attempt to get FCM token if Firebase is configured
        if (_messaging && IS_CONFIGURED && VAPID_KEY !== "YOUR_VAPID_KEY_HERE") {
          _fcmToken = await getToken(_messaging, {
            vapidKey: VAPID_KEY,
            serviceWorkerRegistration: reg
          });
          console.info("[DriverGuard] FCM Token:", _fcmToken);
        }
      } catch (swErr) {
        console.warn("[DriverGuard] Service worker registration failed:", swErr);
      }
    }

    return true;
  } catch (err) {
    console.error("[DriverGuard] Permission request error:", err);
    return false;
  }
}

// -----------------------------------------------
// Send a push notification
// Uses service worker as primary, direct Notification as fallback
// -----------------------------------------------
export function sendNotification(title, body) {
  if (Notification.permission !== 'granted') return;

  const options = {
    body,
    tag: 'driverguard-drowsy',
    requireInteraction: true,
    vibrate: [300, 100, 300, 100, 600],
    icon: '/icon.png'
  };

  if (navigator.serviceWorker?.controller) {
    // Send via service worker (works when tab is in background)
    navigator.serviceWorker.controller.postMessage({
      type: 'SHOW_NOTIFICATION',
      title,
      body
    });
  } else {
    // Direct fallback
    new Notification(title, options);
  }
}

// Auto-initialize on module load
initFirebase();
