// ============================================
// DriverGuard - Core Application (ES Module)
// Eye Tracking via MediaPipe Face Landmarker
// + EAR Algorithm for Drowsiness Detection
// ============================================

import {
  FilesetResolver,
  FaceLandmarker
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/+esm";

import {
  requestNotificationPermission,
  sendNotification
} from './firebase-config.js';

// ============================================
// Eye Landmark Indices (MediaPipe 478-point)
// Order: [outer, upper-outer, upper-inner, inner, lower-inner, lower-outer]
// ============================================
const LEFT_EYE  = [362, 385, 387, 263, 373, 380];
const RIGHT_EYE = [33,  160, 158, 133, 153, 144];

// Face oval for outline drawing
const FACE_OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,
                   397,365,379,378,400,377,152,148,176,149,150,136,
                   172,58,132,93,234,127,162,21,54,103,67,109,10];

// ============================================
// Sensitivity Presets  [EAR threshold, drowsy ms, warning ms]
// ============================================
const SENSITIVITIES = {
  LOW:  { ear: 0.18, drowsy: 3000, warn: 2000 },
  MED:  { ear: 0.21, drowsy: 2500, warn: 1500 },
  HIGH: { ear: 0.25, drowsy: 2000, warn: 1200 }
};
const SENS_ORDER = ['LOW', 'MED', 'HIGH'];

// ============================================
// Application State
// ============================================
let faceLandmarker   = null;
let isRunning        = false;
let alarmEnabled     = true;
let notifsEnabled    = false;
let sensitivity      = 'MED';
let { ear: EAR_THRESHOLD, drowsy: DROWSY_MS, warn: WARN_MS } = SENSITIVITIES[sensitivity];

let alertCount       = 0;
let blinkCount       = 0;
let earHistory       = [];
let sessionStart     = null;

let eyesClosedSince  = null;
let prevEarState     = 'open';   // 'open' | 'closed' (for blink counting)
let drowsyState      = 'ALERT';  // ALERT | WARNING | DROWSY | CRITICAL
let criticalFired    = false;

// ============================================
// DOM
// ============================================
const video          = document.getElementById('video');
const canvas         = document.getElementById('canvas');
const ctx            = canvas.getContext('2d');
const loadingOverlay = document.getElementById('loadingOverlay');
const loadingText    = document.getElementById('loadingText');
const cameraOverlay  = document.getElementById('cameraOverlay');
const alertBanner    = document.getElementById('alertBanner');
const alertMessage   = document.getElementById('alertMessage');
const systemStatus   = document.getElementById('systemStatus');

// ============================================
// Utilities
// ============================================
function dist2D(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// ============================================
// EAR Calculation
// ============================================
function calcEAR(landmarks, pts) {
  const p = pts.map(i => landmarks[i]);
  // Vertical distances: (p1,p5) and (p2,p4) — using 0-indexed array
  const v1 = dist2D(p[1], p[5]);
  const v2 = dist2D(p[2], p[4]);
  const h  = dist2D(p[0], p[3]);
  return h > 0 ? (v1 + v2) / (2 * h) : 0;
}

// ============================================
// Initialize MediaPipe
// ============================================
async function init() {
  try {
    setLoadingText('Loading AI vision models…');
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
    );

    setLoadingText('Loading face landmark model…');
    faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        delegate: "GPU"
      },
      outputFaceBlendshapes: false,
      runningMode: "VIDEO",
      numFaces: 1
    });

    setLoadingText('Starting camera…');
    await startCamera();

    // Hide overlays
    loadingOverlay.classList.add('hidden');
    cameraOverlay.classList.add('hidden');

    setStatus('monitoring', 'MONITORING');
    sessionStart = Date.now();
    startSessionTimer();
    isRunning = true;
    detectLoop();
    addLog('info', '🚀 Session started — drive safe!');

  } catch (err) {
    console.error(err);
    setLoadingText(`Error: ${err.message}. Refresh and allow camera access.`);
  }
}

function setLoadingText(msg) {
  if (loadingText) loadingText.textContent = msg;
}

// ============================================
// Camera
// ============================================
async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
    audio: false
  });
  video.srcObject = stream;
  return new Promise(resolve => {
    video.onloadedmetadata = () => {
      canvas.width  = video.videoWidth;
      canvas.height = video.videoHeight;
      resolve();
    };
  });
}

// ============================================
// Detection Loop
// ============================================
let lastVideoTime = -1;

function detectLoop() {
  if (!isRunning) return;

  if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    const results = faceLandmarker.detectForVideo(video, performance.now());
    processFrame(results);
  }

  requestAnimationFrame(detectLoop);
}

// ============================================
// Frame Processing
// ============================================
function processFrame(results) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!results.faceLandmarks?.length) {
    onNoFace();
    return;
  }

  const lm = results.faceLandmarks[0];
  const lEAR = calcEAR(lm, LEFT_EYE);
  const rEAR = calcEAR(lm, RIGHT_EYE);
  const avgEAR = (lEAR + rEAR) / 2;

  // Running history
  earHistory.push(avgEAR);
  if (earHistory.length > 60) earHistory.shift();

  drawOverlay(lm, avgEAR);
  updateEARUI(lEAR, rEAR, avgEAR);
  updateGauge(avgEAR);
  processDrowsiness(avgEAR);
  processBlink(avgEAR);
}

function onNoFace() {
  eyesClosedSince = null;
  criticalFired = false;
  stopAlarmSafe();
  hideBanner();
  transitionState('ALERT');
  resetTimerBar();

  document.getElementById('earValue').textContent      = '—';
  document.getElementById('leftEyeState').textContent  = 'NO FACE';
  document.getElementById('rightEyeState').textContent = 'NO FACE';
  document.getElementById('leftEarFill').style.width   = '0%';
  document.getElementById('rightEarFill').style.width  = '0%';
}

// ============================================
// Draw Canvas Overlay
// ============================================
function drawOverlay(lm, ear) {
  const W = canvas.width, H = canvas.height;
  const stateColor = ear < EAR_THRESHOLD ? '#ff3355'
                   : ear < EAR_THRESHOLD + 0.05 ? '#ffaa00'
                   : '#4db8ff';

  // Mirror (selfie view)
  ctx.save();
  ctx.translate(W, 0);
  ctx.scale(-1, 1);

  // Face oval
  ctx.beginPath();
  FACE_OVAL.forEach((idx, i) => {
    const p = lm[idx];
    i === 0 ? ctx.moveTo(p.x * W, p.y * H) : ctx.lineTo(p.x * W, p.y * H);
  });
  ctx.strokeStyle = 'rgba(77,184,255,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Eyes
  drawEye(lm, LEFT_EYE,  W, H, stateColor);
  drawEye(lm, RIGHT_EYE, W, H, stateColor);

  // Nose bridge
  const nosePts = [6, 168, 195, 4];
  ctx.beginPath();
  nosePts.forEach((idx, i) => {
    const p = lm[idx];
    i === 0 ? ctx.moveTo(p.x * W, p.y * H) : ctx.lineTo(p.x * W, p.y * H);
  });
  ctx.strokeStyle = 'rgba(77,184,255,0.15)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore(); // End mirror

  // HUD text (not mirrored)
  ctx.fillStyle = stateColor;
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`EAR ${ear.toFixed(3)}`, 14, 28);

  if (ear < EAR_THRESHOLD) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,51,85,0.85)';
    ctx.fillRect(0, 0, W, 46);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚠  EYES CLOSED', W / 2, 28);
    ctx.restore();
  }
}

function drawEye(lm, pts, W, H, color) {
  const coords = pts.map(i => ({ x: lm[i].x * W, y: lm[i].y * H }));
  ctx.save();
  ctx.shadowBlur   = 10;
  ctx.shadowColor  = color;
  ctx.strokeStyle  = color;
  ctx.lineWidth    = 2;
  ctx.beginPath();
  ctx.moveTo(coords[0].x, coords[0].y);
  coords.forEach(c => ctx.lineTo(c.x, c.y));
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = color;
  coords.forEach(c => {
    ctx.beginPath();
    ctx.arc(c.x, c.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

// ============================================
// Drowsiness Logic
// ============================================
function processDrowsiness(ear) {
  const now = Date.now();

  if (ear < EAR_THRESHOLD) {
    if (!eyesClosedSince) eyesClosedSince = now;

    const closed = now - eyesClosedSince;
    const pct    = clamp(closed / DROWSY_MS, 0, 1);

    // Timer bar
    document.getElementById('timerFill').style.width      = `${pct * 100}%`;
    document.getElementById('timerFill').style.background = closed > WARN_MS ? (closed > DROWSY_MS ? '#ff3355' : '#ffaa00') : '#00ff88';
    document.getElementById('timerValue').textContent     = `${(closed / 1000).toFixed(1)}s`;

    if (closed >= DROWSY_MS && drowsyState !== 'DROWSY' && drowsyState !== 'CRITICAL') {
      transitionState('DROWSY');
      triggerDrowsy(closed);
    }

    if (closed >= DROWSY_MS + 1500 && !criticalFired) {
      criticalFired = true;
      transitionState('CRITICAL');
      triggerCritical();
    }

    if (closed >= WARN_MS && drowsyState === 'ALERT') {
      transitionState('WARNING');
    }

  } else {
    if (eyesClosedSince) {
      stopAlarmSafe();
      hideBanner();
      eyesClosedSince  = null;
      criticalFired    = false;
      transitionState('ALERT');
      resetTimerBar();
    }
  }
}

function processBlink(ear) {
  if (ear < EAR_THRESHOLD && prevEarState === 'open') {
    prevEarState = 'closed';
  } else if (ear >= EAR_THRESHOLD && prevEarState === 'closed') {
    prevEarState = 'open';
    blinkCount++;
    document.getElementById('blinkCount').textContent = blinkCount;
  }
}

function resetTimerBar() {
  document.getElementById('timerFill').style.width      = '0%';
  document.getElementById('timerFill').style.background = '#00ff88';
  document.getElementById('timerValue').textContent     = '0.0s';
}

// ============================================
// Alert Triggers
// ============================================
function triggerDrowsy(closedMs) {
  alertCount++;
  document.getElementById('alertCount').textContent = alertCount;

  if (alarmEnabled) window.playAlarm('warning');

  showBanner('⚠️  DROWSINESS DETECTED — PLEASE TAKE A BREAK!', 'warning');
  addLog('warning', `⚠️ Alert #${alertCount} — eyes closed ${(closedMs / 1000).toFixed(1)}s`);
  flashBody();
}

function triggerCritical() {
  if (alarmEnabled) window.playAlarm('critical');

  showBanner('🚨  CRITICAL — PULL OVER IMMEDIATELY!', 'critical');
  addLog('danger', '🚨 CRITICAL alert — immediate action required!');

  if (notifsEnabled) {
    sendNotification('🚨 DriverGuard: CRITICAL', 'Eyes closed for 4+ seconds — pull over now!');
  }
}

// ============================================
// State Machine
// ============================================
const GAUGE_TOTAL_DASH = 251;

function transitionState(state) {
  if (drowsyState === state) return;
  drowsyState = state;

  const levelEl  = document.getElementById('drowsyLevel');
  const gaugeFill = document.getElementById('gaugeFill');
  const gaugeText = document.getElementById('gaugeText');

  const configs = {
    ALERT:    { cls: '',        label: 'ALERT',     offset: 200,  color: '#00ff88', status: ['monitoring', 'MONITORING'] },
    WARNING:  { cls: 'warning', label: 'WARNING',   offset: 125,  color: '#ffaa00', status: ['warning',    'WARNING']    },
    DROWSY:   { cls: 'danger',  label: 'DROWSY',    offset: 40,   color: '#ff3355', status: ['danger',     'DROWSY!']    },
    CRITICAL: { cls: 'danger',  label: 'CRITICAL!', offset: 0,    color: '#ff3355', status: ['danger',     'CRITICAL!']  }
  };

  const c = configs[state];
  levelEl.className = `drowsy-level ${c.cls}`;
  levelEl.querySelector('span').textContent = c.label;
  gaugeFill.style.strokeDashoffset = c.offset;
  gaugeFill.style.stroke = c.color;
  gaugeText.textContent  = c.label;
  setStatus(...c.status);
}

function updateGauge(ear) {
  // Live EAR → gauge offset (smoother than state steps)
  const pct    = clamp(1 - ear / 0.40, 0, 1);
  const offset = GAUGE_TOTAL_DASH * (1 - pct);
  const fill   = document.getElementById('gaugeFill');
  if (drowsyState === 'ALERT' || drowsyState === 'WARNING') {
    fill.style.strokeDashoffset = offset;
    fill.style.stroke = ear < EAR_THRESHOLD ? '#ff3355' : ear < EAR_THRESHOLD + 0.05 ? '#ffaa00' : '#00ff88';
  }
}

// ============================================
// EAR UI Update
// ============================================
function updateEARUI(lEAR, rEAR, avg) {
  document.getElementById('earValue').textContent = avg.toFixed(2);

  const avgHistEAR = earHistory.reduce((s, v) => s + v, 0) / earHistory.length;
  document.getElementById('avgEAR').textContent = avgHistEAR.toFixed(2);

  updateEyeCard('left',  lEAR);
  updateEyeCard('right', rEAR);
}

function updateEyeCard(side, ear) {
  const open   = ear >= EAR_THRESHOLD;
  const stEl   = document.getElementById(`${side}EyeState`);
  const fillEl = document.getElementById(`${side}EarFill`);
  const cardEl = document.getElementById(`${side}EyeCard`);

  stEl.textContent       = open ? 'OPEN' : 'CLOSED';
  stEl.className         = `eye-state${open ? '' : ' closed'}`;
  fillEl.style.width     = `${clamp(ear / 0.40, 0, 1) * 100}%`;
  fillEl.style.background = open ? '#00ff88' : '#ff3355';
  cardEl.style.borderColor = open ? 'rgba(0,255,136,0.2)' : 'rgba(255,51,85,0.35)';
}

// ============================================
// Alert Banner
// ============================================
function showBanner(msg, level) {
  alertMessage.textContent = msg;
  alertBanner.style.background = level === 'critical'
    ? 'linear-gradient(90deg,rgba(180,0,30,.97),rgba(255,0,50,.97))'
    : 'linear-gradient(90deg,rgba(255,51,85,.95),rgba(200,20,50,.95))';
  alertBanner.classList.remove('hidden');
}

function hideBanner() {
  alertBanner.classList.add('hidden');
}

function flashBody() {
  document.body.classList.add('danger-flash');
  setTimeout(() => document.body.classList.remove('danger-flash'), 600);
}

// ============================================
// Status Pill
// ============================================
function setStatus(type, text) {
  systemStatus.className = `status-pill ${type}`;
  systemStatus.querySelector('span').textContent = text;
}

// ============================================
// Session Timer
// ============================================
function startSessionTimer() {
  setInterval(() => {
    if (sessionStart) {
      document.getElementById('sessionTime').textContent = formatTime(Date.now() - sessionStart);
    }
  }, 1000);
}

// ============================================
// Event Log
// ============================================
function addLog(type, msg) {
  const list  = document.getElementById('logList');
  const empty = list.querySelector('.empty-log');
  if (empty) empty.remove();

  const t   = new Date().toLocaleTimeString();
  const div = document.createElement('div');
  div.className   = `log-entry ${type}-log`;
  div.textContent = `[${t}] ${msg}`;
  list.insertBefore(div, list.firstChild);

  while (list.children.length > 20) list.removeChild(list.lastChild);
}

// ============================================
// Safe alarm stop (handles undefined gracefully)
// ============================================
function stopAlarmSafe() {
  if (typeof window.stopAlarm === 'function') window.stopAlarm();
}

// ============================================
// Control Buttons
// ============================================
document.getElementById('alarmToggle').addEventListener('click', () => {
  alarmEnabled = !alarmEnabled;
  stopAlarmSafe();
  const btn  = document.getElementById('alarmToggle');
  const icon = btn.querySelector('.btn-icon');
  const text = btn.querySelector('.btn-text');
  if (alarmEnabled) {
    icon.textContent = '🔊'; text.textContent = 'Alarm ON';
    btn.classList.add('active');
    addLog('info', '🔊 Alarm enabled');
  } else {
    icon.textContent = '🔇'; text.textContent = 'Alarm OFF';
    btn.classList.remove('active');
    addLog('info', '🔇 Alarm disabled');
  }
});

document.getElementById('notifToggle').addEventListener('click', async () => {
  const btn = document.getElementById('notifToggle');
  if (!notifsEnabled) {
    btn.querySelector('.btn-text').textContent = 'Requesting…';
    const ok = await requestNotificationPermission();
    if (ok) {
      notifsEnabled = true;
      btn.classList.add('active', 'notif-active');
      btn.querySelector('.btn-icon').textContent = '🔔';
      btn.querySelector('.btn-text').textContent = 'Notifs ON';
      addLog('info', '🔔 Push notifications enabled');
    } else {
      btn.querySelector('.btn-text').textContent = 'Enable Notifs';
      addLog('warning', '🚫 Notification permission denied');
    }
  } else {
    notifsEnabled = false;
    btn.classList.remove('active', 'notif-active');
    btn.querySelector('.btn-icon').textContent = '🔔';
    btn.querySelector('.btn-text').textContent = 'Enable Notifs';
    addLog('info', '🔕 Notifications disabled');
  }
});

let paused = false;
document.getElementById('sessionToggle').addEventListener('click', () => {
  const btn = document.getElementById('sessionToggle');
  paused = !paused;
  if (paused) {
    isRunning = false;
    stopAlarmSafe();
    hideBanner();
    btn.querySelector('.btn-icon').textContent = '▶';
    btn.querySelector('.btn-text').textContent = 'Resume';
    setStatus('', 'PAUSED');
    addLog('info', '⏸ Session paused');
  } else {
    isRunning = true;
    btn.querySelector('.btn-icon').textContent = '⏹';
    btn.querySelector('.btn-text').textContent = 'Stop Session';
    setStatus('monitoring', 'MONITORING');
    addLog('info', '▶ Session resumed');
    detectLoop();
  }
});

let sensIdx = 1; // MED
document.getElementById('sensitivityToggle').addEventListener('click', () => {
  sensIdx = (sensIdx + 1) % SENS_ORDER.length;
  sensitivity = SENS_ORDER[sensIdx];
  const cfg = SENSITIVITIES[sensitivity];
  EAR_THRESHOLD = cfg.ear;
  DROWSY_MS     = cfg.drowsy;
  WARN_MS       = cfg.warn;
  document.getElementById('sensitivityToggle').querySelector('.btn-text').textContent = `Sens: ${sensitivity}`;
  addLog('info', `🎚 Sensitivity → ${sensitivity} (EAR ≤ ${cfg.ear})`);
});

document.getElementById('dismissAlert').addEventListener('click', hideBanner);

// ============================================
// Boot
// ============================================
init();
