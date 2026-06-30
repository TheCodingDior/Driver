# DriverGuard — Working Documentation

> Real-time Driver Drowsiness Detection using AI Eye Tracking, Alarm System & Mobile Push Notifications.

---

## 📁 Project Structure

```
d:\DRIVER\
├── index.html          → Main UI page (camera, dashboard, controls)
├── styles.css          → Premium dark-mode styling & animations
├── app.js              → Core logic (AI eye tracking + drowsiness detection)
├── alarm.js            → Alarm system using Web Audio API
├── firebase-config.js  → Firebase Cloud Messaging (push notifications)
├── service-worker.js   → Background notification receiver
└── working.md          → This file
```

---

## 🚀 How to Run the App

### ✅ Method 1 — Python (No install needed)
Open **Command Prompt** or **PowerShell** and run:

```powershell
python -m http.server 8080 --directory d:\DRIVER
```

Then open your browser and go to:
```
http://localhost:8080
```

---

### ✅ Method 2 — VS Code Live Server (Easiest)
1. Install the **"Live Server"** extension in VS Code
2. Open `index.html` in VS Code
3. Right-click anywhere → click **"Open with Live Server"**
4. Browser opens automatically ✅

---

### ⚠️ Why can't I just open index.html directly?
Because `app.js` uses **ES Modules** (`import/export`) and the camera needs either:
- `http://localhost` (local server), or
- `https://` (secure HTTPS)

Opening as `file://` will **NOT work**.

---

## 🧠 How It Works — Step by Step

### Step 1: Page Load
- Browser loads `index.html`
- `styles.css` applies the dark premium UI
- `alarm.js` loads first (sets `window.playAlarm` and `window.stopAlarm` as global functions)
- `app.js` loads as an ES Module and begins initialization

---

### Step 2: AI Model Loading
`app.js` fetches two things from CDN:

```
MediaPipe WASM Runtime
  → https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm

Face Landmark Model
  → https://storage.googleapis.com/mediapipe-models/face_landmarker/...
```

A loading spinner is shown during this time (~3–8 seconds on first load).

---

### Step 3: Camera Starts
- The browser asks for **camera permission**
- Once granted, the webcam feed appears on the left panel
- A `<canvas>` is overlaid on top of the video to draw the face mesh

---

### Step 4: Face Detection Loop
Every video frame (`requestAnimationFrame`):

1. `faceLandmarker.detectForVideo(video, timestamp)` runs
2. Returns **478 facial landmarks** (x, y, z coordinates)
3. Specific eye landmarks are extracted:

```
Left Eye  → landmarks [362, 385, 387, 263, 373, 380]
Right Eye → landmarks [33,  160, 158, 133, 153, 144]
```

---

### Step 5: EAR (Eye Aspect Ratio) Calculation

The **EAR algorithm** measures how open or closed an eye is:

```
          |p2 - p6| + |p3 - p5|
EAR  =  ─────────────────────────
               2 × |p1 - p4|
```

Where:
- `p1, p4` → horizontal (left & right corners)
- `p2, p3, p5, p6` → vertical (top & bottom eyelid points)

| EAR Value | Eye State |
|-----------|-----------|
| ≈ 0.30    | Eyes wide open |
| ≈ 0.21    | Eyes at threshold |
| < 0.21    | Eyes closing / closed |
| ≈ 0.00    | Eyes fully closed |

Both eyes are averaged:
```
avgEAR = (leftEAR + rightEAR) / 2
```

---

### Step 6: Drowsiness State Machine

The app tracks how long `avgEAR < 0.21` continuously:

```
Eyes open (EAR ≥ 0.21)
        │
        ▼
    [ ALERT ] ← default safe state
        │
        │  EAR < 0.21  for > 1.5 seconds
        ▼
    [ WARNING ] → status pill turns yellow
        │
        │  EAR < 0.21  for > 2.5 seconds
        ▼
    [ DROWSY ] → 🔊 Alarm fires!  Red banner appears
        │
        │  EAR < 0.21  for > 4.0 seconds
        ▼
    [ CRITICAL ] → 📱 Push notification sent!  Siren alarm
        │
        │  Eyes open again
        ▼
    [ ALERT ] ← resets back to safe
```

---

### Step 7: Alarm System (`alarm.js`)

Uses the **Web Audio API** — no sound files needed, tones are generated in real-time.

| State    | Alarm Type | Sound |
|----------|-----------|-------|
| WARNING  | Double-beep | 880 Hz square wave, 2 beeps × 4 bursts |
| CRITICAL | Alternating siren | 440 Hz ↔ 880 Hz sawtooth, every 400ms |

```javascript
// Called from app.js when drowsiness detected:
window.playAlarm('warning');   // double beep
window.playAlarm('critical');  // continuous siren
window.stopAlarm();            // silence
```

---

### Step 8: Mobile Push Notifications (`firebase-config.js` + `service-worker.js`)

**How notifications work:**

1. User clicks **"Enable Notifs"** button
2. Browser asks for **Notification permission**
3. `service-worker.js` is registered in the background
4. When CRITICAL state is reached:
   - `sendNotification()` is called
   - Service worker shows the notification **even if the tab is minimized**

**Two modes:**
| Mode | When |
|------|------|
| Browser Notification API | Always works (no Firebase needed) |
| Firebase Cloud Messaging | Only if Firebase config is set up |

---

### Step 9: Canvas Drawing

Every frame, the face mesh is drawn on the `<canvas>`:
- **Blue outline** → Face oval contour
- **Colored eye contours** → Green (open) / Red (closed) / Yellow (warning)
- **Glowing dots** → Eye landmark points
- **HUD text** → Live EAR value displayed on camera

---

## 🎛️ Controls Explained

| Button | What it does |
|--------|-------------|
| 🔊 **Alarm ON/OFF** | Toggles the audio alarm on/off |
| 🔔 **Enable Notifs** | Requests browser notification permission |
| ⏹ **Stop/Resume Session** | Pauses and resumes detection loop |
| 🎚️ **Sensitivity** | Cycles between LOW / MED / HIGH detection sensitivity |

### Sensitivity Settings

| Level | EAR Threshold | Alarm After | Warn After |
|-------|--------------|-------------|------------|
| LOW   | 0.18         | 3.0 seconds | 2.0 seconds |
| MED   | 0.21         | 2.5 seconds | 1.5 seconds |
| HIGH  | 0.25         | 2.0 seconds | 1.2 seconds |

---

## 🔥 Firebase Setup (For Real Mobile Notifications)

> Skip this if you only want browser notifications — those work without Firebase.

1. Go to → [https://console.firebase.google.com](https://console.firebase.google.com)
2. **Create a project** → Add a **Web App**
3. Copy the `firebaseConfig` object
4. Go to **Project Settings → Cloud Messaging**
5. Under **Web Push Certificates** → click **"Generate Key Pair"**
6. Copy the VAPID key

Now open **`firebase-config.js`** and replace:
```javascript
const FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",           // ← paste your config here
  ...
};
const VAPID_KEY = "YOUR_VAPID_KEY"; // ← paste VAPID key here
```

Also open **`service-worker.js`** and update the same `firebaseConfig` there.

**Then host over HTTPS** (Firebase Hosting is free):
```powershell
npm install -g firebase-tools
firebase login
firebase init hosting
firebase deploy
```

---

## 🧩 Tech Stack

| Technology | Used For |
|-----------|---------|
| **MediaPipe Tasks Vision** | Face landmark detection (478 points) |
| **Eye Aspect Ratio (EAR)** | Drowsiness algorithm |
| **Web Audio API** | Real-time alarm sound generation |
| **Firebase Cloud Messaging** | Mobile push notifications |
| **Service Worker API** | Background notification display |
| **Canvas 2D API** | Drawing face mesh overlay |
| **HTML / CSS / JS** | No frameworks — pure web |

---

## 🐛 Troubleshooting

| Problem | Fix |
|---------|-----|
| Black screen / no camera | Allow camera in browser → Refresh |
| "Loading AI Models" stuck | Check internet — model downloads from Google CDN |
| No alarm sound | Click anywhere on the page first (browser audio policy) |
| Notifications not showing | Click "Enable Notifs" → Allow in browser prompt |
| App not working via file:// | Must use a server: `python -m http.server 8080` |
| Face not detected | Ensure good lighting and face is visible |

---

## 📱 Test on Mobile (Same WiFi)

1. Find your PC's IP address:
   ```powershell
   ipconfig
   ```
   Look for `IPv4 Address` (e.g., `192.168.1.5`)

2. Run the server:
   ```powershell
   python -m http.server 8080 --directory d:\DRIVER
   ```

3. On your phone, open:
   ```
   http://192.168.1.5:8080
   ```

> ⚠️ Push notifications on mobile require HTTPS. Use Firebase Hosting for full mobile support.
