// ============================================
// DriverGuard - Alarm System (Web Audio API)
// ============================================

let audioCtx = null;
let alarmInterval = null;
let isAlarmPlaying = false;

function getAudioCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playTone(frequency, duration, type = 'sine', volume = 0.4, delay = 0) {
  const ctx = getAudioCtx();
  const oscillator = ctx.createOscillator();
  const gainNode = ctx.createGain();
  const startTime = ctx.currentTime + delay;

  oscillator.connect(gainNode);
  gainNode.connect(ctx.destination);

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startTime);

  // Envelope
  gainNode.gain.setValueAtTime(0, startTime);
  gainNode.gain.linearRampToValueAtTime(volume, startTime + 0.02);
  gainNode.gain.setValueAtTime(volume, startTime + duration - 0.04);
  gainNode.gain.linearRampToValueAtTime(0, startTime + duration);

  oscillator.start(startTime);
  oscillator.stop(startTime + duration);
}

function playWarningAlarm() {
  // Double-beep pattern: 880Hz beeps, 3 bursts
  let burst = 0;
  isAlarmPlaying = true;

  function burst_fn() {
    if (!isAlarmPlaying || burst >= 4) {
      clearInterval(alarmInterval);
      alarmInterval = null;
      return;
    }
    playTone(880, 0.12, 'square', 0.3, 0);
    playTone(880, 0.12, 'square', 0.3, 0.20);
    burst++;
  }

  burst_fn();
  alarmInterval = setInterval(burst_fn, 700);
}

function playCriticalAlarm() {
  // Continuous alternating siren: 440 ↔ 880 Hz
  let high = false;
  isAlarmPlaying = true;

  function siren() {
    if (!isAlarmPlaying) {
      clearInterval(alarmInterval);
      alarmInterval = null;
      return;
    }
    playTone(high ? 880 : 440, 0.35, 'sawtooth', 0.45, 0);
    high = !high;
  }

  siren();
  alarmInterval = setInterval(siren, 400);
}

function playAlarm(type) {
  stopAlarm();
  if (type === 'warning') {
    playWarningAlarm();
  } else if (type === 'critical') {
    playCriticalAlarm();
  }
}

function stopAlarm() {
  isAlarmPlaying = false;
  if (alarmInterval) {
    clearInterval(alarmInterval);
    alarmInterval = null;
  }
}

// Expose globally so app.js (module) can call them
window.playAlarm = playAlarm;
window.stopAlarm = stopAlarm;
