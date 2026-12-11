(() => {
  const DEFAULTS = { focus: 25, shortBreak: 5, longBreak: 15 };
  const MIN_TICK = -20;
  const MAX_TICK = 80;
  const DEG_PER_MIN = 7.4;
  const DIAL_RADIUS = 114;
  const PX_PER_MIN = 14;

  const state = {
    mode: "focus",
    totalSec: 25 * 60,
    leftSec: 25 * 60,
    running: false,
    endAt: null,
    cycles: 0,
    locked: true,
    custom: false,
    sound: true,
    notifs: false,
    graceSec: 45,
    inGrace: false,
    alarming: false,
    windingDown: false,
    alarmReason: null, // "focusDone" | "breakDone" | "graceExpired"
    pendingMode: null,
    graceStart: null,
    graceBonus: 0,
  };

  const $ = (id) => document.getElementById(id);
  const tomatoRig = $("tomatoRig");
  const tomato = $("tomato");
  const dialTrack = $("dialTrack");
  const eyesEl = document.querySelector(".eyes");
  const eyeLeft = $("eyeLeft");
  const eyeRight = $("eyeRight");
  const pupilLeft = $("pupilLeft");
  const pupilRight = $("pupilRight");
  const timeText = $("timeText");
  const timeInput = $("timeInput");
  const timeWrap = timeText.parentElement;
  const lockBtn = $("lockBtn");
  const startBtn = $("startBtn");
  const snoozeBtn = $("snoozeBtn");
  const resetBtn = $("resetBtn");
  const notice = $("notice");
  const statusLabel = $("statusLabel");
  const cycleDots = $("cycleDots").children;
  const menuBtn = $("menuBtn");
  const popover = $("popover");
  const notifToggle = $("notifToggle");
  const testAlarmBtn = $("testAlarmBtn");
  const quote = $("quote");
  const modeBtns = document.querySelectorAll(".mode");

  // --- 3D CURVED DIAL SETUP + SPIN ANIMATION ENGINE ---
  const ticks = [];
  const dial = {
    current: 25,
    animating: false,
    queue: [],
    lastClickMin: 25,
    lastClickAt: 0,
  };

  function buildDial() {
    const frag = document.createDocumentFragment();
    for (let m = MIN_TICK; m <= MAX_TICK; m++) {
      const el = document.createElement("div");
      const major = ((m % 5) + 5) % 5 === 0;
      el.className = major ? "tick major" : "tick";

      if (major) {
        const num = document.createElement("span");
        num.className = "tick-num";
        num.textContent = ((m % 60) + 60) % 60;
        el.appendChild(num);
      }

      const line = document.createElement("span");
      line.className = "tick-line";
      el.appendChild(line);
      frag.appendChild(el);
      ticks.push({ m, el });
    }
    dialTrack.appendChild(frag);
  }

  function renderDial(minFloat) {
    const centerX = tomato.clientWidth / 2;
    const clamped = Math.max(-2, Math.min(62, minFloat));

    for (let i = 0; i < ticks.length; i++) {
      const { m, el } = ticks[i];
      const delta = m - clamped;
      const angle = (delta * DEG_PER_MIN * Math.PI) / 180;

      if (Math.abs(angle) >= Math.PI / 2 - 0.04) {
        el.style.opacity = "0";
        continue;
      }

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const x = centerX + sinA * DIAL_RADIUS;
      const y = 111 + cosA * 15 - 30;
      const scaleX = Math.max(0.28, cosA);
      const rotDeg = -sinA * 11;

      el.style.opacity = Math.pow(cosA, 0.55).toFixed(3);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translateX(-50%) scaleX(${scaleX.toFixed(3)}) rotate(${rotDeg.toFixed(1)}deg)`;
    }
  }

  const easings = {
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outBack: (t) => {
      const c1 = 1.15;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    },
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
  };

  function cancelDialAnim() {
    dial.animating = false;
    dial.queue = [];
    state.windingDown = false;
  }

  function queueDialSpin(steps) {
    dial.queue = steps.map((s) => ({
      to: s.to,
      duration: s.duration,
      ease: s.ease || "inOut",
      clicks: s.clicks !== false,
      syncText: Boolean(s.syncText),
      onDone: s.onDone || null,
      start: null,
      from: null,
    }));
    dial.animating = dial.queue.length > 0;
    dial.lastClickMin = Math.round(dial.current);
  }

  function calcSpinDuration(fromMin, toMin, fast = false) {
    const dist = Math.abs(toMin - fromMin);
    if (dist < 0.15) return 0;
    const base = fast ? 240 + dist * 16 : 300 + dist * 20;
    return Math.min(fast ? 760 : 920, base);
  }

  function stepDialAnim(now) {
    if (!dial.animating || dial.queue.length === 0) return;

    const step = dial.queue[0];
    if (step.start === null) {
      step.start = now;
      step.from = dial.current;
    }

    const t = step.duration <= 0 ? 1 : Math.min(1, (now - step.start) / step.duration);
    const easeFn = easings[step.ease] || easings.inOut;
    const prev = dial.current;
    dial.current = step.from + (step.to - step.from) * easeFn(t);

    if (step.clicks) {
      const snapped = Math.round(dial.current);
      if (snapped !== dial.lastClickMin && now - dial.lastClickAt > 28) {
        const dir = dial.current >= prev ? 1 : -1;
        dial.lastClickMin = snapped;
        dial.lastClickAt = now;
        playClick(dir > 0 ? 940 : 720);
        kickEyes(dir * 1.1, 0.25);
      }
    }

    if (step.syncText) {
      const sec = Math.max(0, Math.round(dial.current * 60));
      timeText.textContent = format(sec);
    }

    if (t >= 1) {
      dial.current = step.to;
      if (step.syncText) {
        timeText.textContent = format(Math.max(0, Math.round(step.to * 60)));
      }
      const doneCb = step.onDone;
      dial.queue.shift();
      if (dial.queue.length === 0) dial.animating = false;
      if (doneCb) doneCb();
    }
  }

  // --- SPRINGY WIGGLY EYES + 3D PARALLAX TILT ---
  const pointer = {
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
    active: false,
  };

  const eyePhysics = [
    { eye: eyeLeft, pupil: pupilLeft, x: 0, y: 0, vx: 0, vy: 0 },
    { eye: eyeRight, pupil: pupilRight, x: 0, y: 0, vx: 0, vy: 0 },
  ];

  const tilt = { rx: 0, ry: 0 };
  let dragging = false;

  window.addEventListener("pointermove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  });

  window.addEventListener("pointerleave", () => {
    pointer.active = false;
  });

  function kickEyes(ix, iy) {
    eyePhysics.forEach((ep) => {
      ep.vx += ix + (Math.random() - 0.5) * 1.6;
      ep.vy += iy + (Math.random() - 0.5) * 1.6;
    });
  }

  function squishTomato() {
    tomato.classList.remove("squish");
    void tomato.offsetWidth;
    tomato.classList.add("squish");
    kickEyes(0, 4.5);
  }

  tomato.addEventListener("animationend", (e) => {
    if (e.animationName === "jellySquish") {
      tomato.classList.remove("squish");
    }
  });

  function scheduleBlink() {
    const delay = 2200 + Math.random() * 3600;
    setTimeout(() => {
      if (!state.alarming) {
        eyesEl.classList.add("blink");
        setTimeout(() => {
          eyesEl.classList.remove("blink");
          if (Math.random() < 0.24) {
            setTimeout(() => {
              eyesEl.classList.add("blink");
              setTimeout(() => eyesEl.classList.remove("blink"), 120);
            }, 130);
          }
        }, 125);
      }
      scheduleBlink();
    }, delay);
  }
  scheduleBlink();

  function animateLively(now) {
    // 1. Update 3D dial spin or live countdown glide
    if (dial.animating) {
      stepDialAnim(now);
    } else if (state.running && !dragging) {
      dial.current = Math.max(0, (state.endAt - Date.now()) / 60000);
    }
    renderDial(dial.current);

    // 2. Subtle 3D parallax tilt following cursor
    const rigRect = tomatoRig.getBoundingClientRect();
    const rigCx = rigRect.left + rigRect.width / 2;
    const rigCy = rigRect.top + rigRect.height / 2;

    let targetRx = 0;
    let targetRy = 0;
    if (pointer.active && !dragging && !state.alarming) {
      const nx = Math.max(-1, Math.min(1, (pointer.x - rigCx) / (window.innerWidth * 0.45)));
      const ny = Math.max(-1, Math.min(1, (pointer.y - rigCy) / (window.innerHeight * 0.45)));
      targetRy = nx * 13;
      targetRx = -ny * 10;
    }
    tilt.rx += (targetRx - tilt.rx) * 0.09;
    tilt.ry += (targetRy - tilt.ry) * 0.09;
    tomatoRig.style.transform = `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`;

    // 3. Springy wiggly eyes
    const stiffness = state.alarming ? 0.28 : 0.16;
    const damping = state.alarming ? 0.72 : 0.76;

    eyePhysics.forEach((ep) => {
      const rect = ep.eye.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      let tx = 0;
      let ty = 0;

      if (state.alarming) {
        tx = (Math.random() - 0.5) * 14;
        ty = (Math.random() - 0.5) * 14;
      } else if (pointer.active) {
        const dx = pointer.x - cx;
        const dy = pointer.y - cy;
        const dist = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, dist / 140);
        tx = (dx / dist) * 7.2 * reach;
        ty = (dy / dist) * 7.6 * reach;
      }

      ep.vx = (ep.vx + (tx - ep.x) * stiffness) * damping;
      ep.vy = (ep.vy + (ty - ep.y) * stiffness) * damping;
      ep.x += ep.vx;
      ep.y += ep.vy;

      const mag = Math.hypot(ep.x, ep.y);
      const maxR = 8.4;
      if (mag > maxR) {
        ep.x = (ep.x / mag) * maxR;
        ep.y = (ep.y / mag) * maxR;
      }

      ep.pupil.style.transform = `translate3d(${ep.x.toFixed(2)}px, ${ep.y.toFixed(2)}px, 0)`;
    });

    requestAnimationFrame(animateLively);
  }

  // --- AUDIO (CUSTOM alarm.mp3 + BUILT-IN FALLBACK) ---
  const customRingtone = new Audio("alarm.mp3");
  customRingtone.loop = true;

  let audioCtx = null;
  let alarmLoop = null;
  let blinkLoop = null;
  let testTimeout = null;
  let testingRing = false;

  function wakeAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  }

  function playClick(pitch = 860) {
    if (!state.sound) return;
    wakeAudio();
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.02);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.025);
  }

  function playBellBurst() {
    if (!state.sound) return;
    wakeAudio();
    const t = audioCtx.currentTime;
    for (let i = 0; i < 6; i++) {
      const start = t + i * 0.095;
      const o1 = audioCtx.createOscillator();
      const o2 = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o1.type = "triangle";
      o2.type = "sine";
      o1.frequency.setValueAtTime(1480, start);
      o2.frequency.setValueAtTime(2217, start);
      g.gain.setValueAtTime(0.2, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.085);
      o1.connect(g);
      o2.connect(g);
      g.connect(audioCtx.destination);
      o1.start(start);
      o2.start(start);
      o1.stop(start + 0.09);
      o2.stop(start + 0.09);
    }
  }

  function startRingtone() {
    if (!state.sound) return;
    stopRingtone();
    wakeAudio();
    customRingtone.currentTime = 0;
    const p = customRingtone.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        playBellBurst();
        alarmLoop = setInterval(playBellBurst, 1250);
      });
    }
  }

  function stopRingtone() {
    clearInterval(alarmLoop);
    alarmLoop = null;
    customRingtone.pause();
    customRingtone.currentTime = 0;
  }

  function stopTestRingtone() {
    if (!testingRing) return;
    testingRing = false;
    clearTimeout(testTimeout);
    testTimeout = null;
    stopRingtone();
    testAlarmBtn.textContent = "Test ringtone";
  }

  // --- DESKTOP POPUP NOTIFICATIONS (SERVICE WORKER BACKED) ---
  let swRegistration = null;

  function syncBgAlarm(active, endAt = 0) {
    if (!navigator.serviceWorker || !navigator.serviceWorker.controller) return;
    if (!active) {
      navigator.serviceWorker.controller.postMessage({ type: "CANCEL_ALARM" });
      return;
    }

    const isBreak = state.mode !== "focus";
    navigator.serviceWorker.controller.postMessage({
      type: "SCHEDULE_ALARM",
      endAt,
      title: isBreak ? "Break's Over!" : "Focus Complete!",
      body: isBreak
        ? "Click the tomato to stop the alarm and get back to focus."
        : "Time for a break — click the tomato to stop the alarm.",
    });
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data && event.data.type === "BG_ALARM_FIRED") {
        tick();
      }
    });
  }

  async function initNotifications() {
    if ("serviceWorker" in navigator) {
      try {
        swRegistration = await navigator.serviceWorker.register("./sw.js");
      } catch (err) {
        console.warn("SW registration failed:", err);
      }
    }

    if ("Notification" in window && Notification.permission === "granted") {
      state.notifs = true;
      notifToggle.checked = true;
    }
  }

  async function sendPopup(title, body, sticky = false) {
    if (!state.notifs || !("Notification" in window) || Notification.permission !== "granted") {
      return;
    }

    const options = {
      body,
      requireInteraction: sticky,
      silent: false,
      tag: "pomo-alert",
      renotify: true,
    };

    if (swRegistration && swRegistration.showNotification) {
      await swRegistration.showNotification(title, options);
    } else {
      const n = new Notification(title, options);
      n.onclick = () => {
        window.focus();
        n.close();
      };
    }
  }

  async function handleNotifToggle(checked) {
    if (!checked) {
      state.notifs = false;
      return;
    }
    if (!("Notification" in window)) {
      notifToggle.checked = false;
      notice.textContent = "This browser doesn't support desktop popups.";
      return;
    }

    let perm = Notification.permission;
    if (perm === "default") {
      perm = await Notification.requestPermission();
    }

    if (perm === "granted") {
      state.notifs = true;
      sendPopup("Popups enabled", "You'll get notified when focus or break ends.");
    } else {
      state.notifs = false;
      notifToggle.checked = false;
      notice.textContent = "Popups blocked — allow notifications in browser site settings.";
    }
  }

  // --- ALARM & GRACE CONTROL ---
  function triggerAlarm(reason, statusMsg, noticeMsg, popupTitle, popupBody, tabLabel) {
    stopTestRingtone();
    clearInterval(blinkLoop);
    state.windingDown = false;
    state.inGrace = false;
    state.alarming = true;
    state.alarmReason = reason;

    document.body.classList.remove("state-grace");
    document.body.classList.add("state-alarm");
    snoozeBtn.classList.add("hidden");

    statusLabel.textContent = statusMsg;
    notice.textContent = noticeMsg;

    startRingtone();
    sendPopup(popupTitle, popupBody, true);

    let flip = false;
    blinkLoop = setInterval(() => {
      flip = !flip;
      document.title = flip ? tabLabel : "CLICK TOMATO TO STOP";
    }, 700);

    renderUI();
  }

  function startGracePeriod() {
    state.inGrace = true;
    state.alarming = false;
    state.graceStart = Date.now();
    state.graceBonus = 0;
    document.body.classList.remove("state-alarm");
    document.body.classList.add("state-grace");
    snoozeBtn.classList.remove("hidden");
    renderUI();
    tick();
  }

  function stopAlarmByTomato() {
    const reason = state.alarmReason;
    const nextMode = state.pendingMode;
    clearAlarm();
    playClick();
    squishTomato();

    if (reason === "focusDone" && nextMode) {
      setMode(nextMode, { spin: true });
      const breakLen = nextMode === "longBreak" ? "15m long break" : "5m break";
      notice.textContent = `Alarm stopped — ready for your ${breakLen}.`;
    } else if (reason === "breakDone" && nextMode) {
      setMode(nextMode, { spin: true });
      startGracePeriod();
    } else {
      startGracePeriod();
    }
  }

  function clearAlarm() {
    stopTestRingtone();
    state.windingDown = false;
    state.inGrace = false;
    state.alarming = false;
    state.alarmReason = null;
    state.pendingMode = null;
    state.graceStart = null;
    state.graceBonus = 0;
    document.body.classList.remove("state-grace", "state-alarm");
    stopRingtone();
    syncBgAlarm(false);
    clearInterval(blinkLoop);
    blinkLoop = null;
    snoozeBtn.classList.add("hidden");
    notice.textContent = "";
  }

  function remindClickTomato() {
    kickEyes(0, 5);
    notice.textContent = "Click the tomato to stop the alarm!";
  }

  // --- STATS ---
  const todayKey = () => {
    const d = new Date();
    return `pomo_${d.getFullYear()}_${d.getMonth() + 1}_${d.getDate()}`;
  };

  function loadStats() {
    try {
      return JSON.parse(localStorage.getItem(todayKey())) || { count: 0, mins: 0 };
    } catch {
      return { count: 0, mins: 0 };
    }
  }

  function saveFocusStat(mins) {
    const s = loadStats();
    s.count += 1;
    s.mins += Math.max(1, Math.round(mins));
    localStorage.setItem(todayKey(), JSON.stringify(s));
    renderStats();
  }

  function renderStats() {
    const s = loadStats();
    $("statSessions").textContent = s.count;
    const h = Math.floor(s.mins / 60);
    const m = s.mins % 60;
    $("statFocused").textContent = h ? `${h}h ${m}m` : `${m}m`;
  }

  // --- LOCK / UNLOCK ---
  function setLocked(val) {
    if (state.alarming) {
      remindClickTomato();
      return;
    }
    state.locked = val;
    document.body.classList.toggle("unlocked", !val);
    lockBtn.title = val ? "Unlock to edit time" : "Lock time";
    if (!val && state.running) pauseTimer();
    if (val) closeInlineEdit();
    kickEyes(0, val ? 2 : -3);
    renderUI();
  }

  function bumpLock() {
    lockBtn.classList.remove("bump");
    void lockBtn.offsetWidth;
    lockBtn.classList.add("bump");
    notice.textContent = "Tap the lock button to edit time.";
    setTimeout(() => {
      if (!state.inGrace && !state.alarming && notice.textContent.includes("lock")) {
        notice.textContent = "";
      }
    }, 1800);
  }

  // --- TIMER CORE ---
  function setMode(mode, { spin = false, spinViaZero = false } = {}) {
    clearAlarm();
    cancelDialAnim();

    state.mode = mode;
    state.running = false;
    state.endAt = null;
    state.custom = false;
    state.totalSec = DEFAULTS[mode] * 60;
    state.leftSec = state.totalSec;
    modeBtns.forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));

    const targetMin = DEFAULTS[mode];

    if (spinViaZero && dial.current > 0.15) {
      // Full mechanical unwind to 0, brief beat, then wind smoothly back up
      queueDialSpin([
        {
          to: 0,
          duration: calcSpinDuration(dial.current, 0, true),
          ease: "outBack",
          syncText: true,
          onDone: () => squishTomato(),
        },
        { to: 0, duration: 110, clicks: false, syncText: true },
        {
          to: targetMin,
          duration: calcSpinDuration(0, targetMin, true),
          ease: "outCubic",
          syncText: true,
          onDone: () => renderUI(),
        },
      ]);
    } else if (spin && Math.abs(dial.current - targetMin) > 0.15) {
      queueDialSpin([
        {
          to: targetMin,
          duration: calcSpinDuration(dial.current, targetMin),
          ease: "outCubic",
          syncText: true,
          onDone: () => renderUI(),
        },
      ]);
    } else {
      dial.current = targetMin;
      squishTomato();
    }

    renderUI();
  }

  function setCustomMinutes(mins, animate = false) {
    const clamped = Math.max(1, Math.min(60, Math.round(mins)));
    state.totalSec = clamped * 60;
    state.leftSec = state.totalSec;
    state.custom = clamped !== DEFAULTS[state.mode];

    if (animate && Math.abs(dial.current - clamped) > 0.15) {
      queueDialSpin([
        {
          to: clamped,
          duration: calcSpinDuration(dial.current, clamped, true),
          ease: "outCubic",
          syncText: true,
          onDone: () => renderUI(),
        },
      ]);
    } else {
      cancelDialAnim();
      dial.current = clamped;
    }
    renderUI();
  }

  function startTimer() {
    if (state.alarming) {
      remindClickTomato();
      return;
    }
    if (state.windingDown) return;

    wakeAudio();
    clearAlarm();
    cancelDialAnim();
    if (!state.locked) setLocked(true);
    if (state.leftSec <= 0) {
      state.totalSec = DEFAULTS[state.mode] * 60;
      state.leftSec = state.totalSec;
    }
    dial.current = state.leftSec / 60;
    state.running = true;
    state.endAt = Date.now() + state.leftSec * 1000;
    syncBgAlarm(true, state.endAt);
    squishTomato();
    renderUI();
  }

  function pauseTimer() {
    if (!state.running) return;
    state.leftSec = Math.max(0, Math.ceil((state.endAt - Date.now()) / 1000));
    state.running = false;
    state.endAt = null;
    syncBgAlarm(false);
    dial.current = state.leftSec / 60;
    kickEyes(0, 2.5);
    renderUI();
  }

  function completePhase() {
    if (state.windingDown || state.alarming) return;
    state.running = false;
    state.endAt = null;
    state.leftSec = 0;

    let alarmArgs;
    if (state.mode === "focus") {
      saveFocusStat(state.totalSec / 60);
      state.cycles += 1;

      if (state.cycles >= 4) {
        state.pendingMode = "longBreak";
        alarmArgs = [
          "focusDone",
          "Time's up!",
          "4 rounds done! Click the tomato to stop ringing.",
          "Focus Complete!",
          "4 rounds finished — click the tomato to stop the alarm.",
          "4 ROUNDS DONE",
        ];
      } else {
        state.pendingMode = "shortBreak";
        alarmArgs = [
          "focusDone",
          "Time's up!",
          "Focus done! Click the tomato to stop ringing.",
          "Focus Complete!",
          "Time for a 5m break — click the tomato to stop the alarm.",
          "FOCUS DONE",
        ];
      }
    } else {
      if (state.mode === "longBreak") state.cycles = 0;
      state.pendingMode = "focus";
      alarmArgs = [
        "breakDone",
        "Break over!",
        "Break ended! Click the tomato to stop ringing.",
        "Break's Over!",
        "Click the tomato to stop the alarm and get back to focus.",
        "BREAK OVER",
      ];
    }

    // Spin the dial all the way back to 0 before ringing (or ring immediately if backgrounded)
    if (!document.hidden && dial.current > 0.15) {
      state.windingDown = true;
      statusLabel.textContent = "Unwinding";
      queueDialSpin([
        {
          to: 0,
          duration: calcSpinDuration(dial.current, 0, true),
          ease: "outBack",
          syncText: true,
          onDone: () => {
            squishTomato();
            triggerAlarm(...alarmArgs);
          },
        },
      ]);
    } else {
      dial.current = 0;
      triggerAlarm(...alarmArgs);
    }
  }

  function tick() {
    if (state.windingDown) return;

    if (state.running) {
      const ms = state.endAt - Date.now();
      if (ms <= 0) {
        completePhase();
        return;
      }
      state.leftSec = Math.ceil(ms / 1000);
      renderUI();
    } else if (state.inGrace && !state.alarming) {
      const elapsed = (Date.now() - state.graceStart) / 1000;
      const remain = Math.ceil(state.graceSec + state.graceBonus - elapsed);
      if (remain <= 0) {
        triggerAlarm(
          "graceExpired",
          "Back to work",
          "Still not focusing! Click the tomato to stop ringing.",
          "Back to Focus!",
          "Put the phone down — click the tomato to silence the alarm.",
          "BACK TO FOCUS"
        );
      } else {
        statusLabel.textContent = `Ring in ${remain}s`;
        notice.textContent = `Start focus in ${remain}s or I'll ring again`;
        document.title = `(${remain}s) Start Focus`;
      }
    }
  }

  function format(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function renderUI() {
    const txt = format(state.leftSec);
    if (!dial.animating) {
      timeText.textContent = txt;
    }

    document.body.classList.toggle("is-focusing", state.running && state.mode === "focus");
    document.body.classList.toggle("mode-break", state.mode !== "focus");

    if (state.alarming) {
      startBtn.textContent = "Tap Tomato";
    } else if (state.inGrace) {
      startBtn.textContent = "Start Focus";
    } else {
      startBtn.textContent = state.running ? "Pause" : "Start";
      const labelMap = { focus: "Focus", shortBreak: "Break", longBreak: "Long Break" };
      if (!state.windingDown) {
        statusLabel.textContent = state.running ? labelMap[state.mode] : "Ready";
      }
      document.title = `${txt} — ${labelMap[state.mode]}`;
    }

    if (!state.locked && !state.inGrace && !state.alarming) {
      notice.textContent = "Drag tomato or click time to edit.";
    } else if (notice.textContent === "Drag tomato or click time to edit.") {
      notice.textContent = "";
    }

    resetBtn.classList.toggle("hidden", !state.custom || state.running || state.inGrace || state.alarming);

    for (let i = 0; i < 4; i++) {
      cycleDots[i].classList.toggle("done", i < state.cycles);
      cycleDots[i].classList.toggle("active", i === state.cycles && state.mode === "focus");
    }
  }

  // --- TOMATO CLICK (STOP ALARM), POKE & TWIST ---
  let dragStartX = 0;
  let dragStartMin = 25;
  let lastSnap = 25;
  let movedWhileLocked = false;
  let lockedDown = false;

  tomato.addEventListener("pointerdown", (e) => {
    wakeAudio();

    if (state.alarming) {
      stopAlarmByTomato();
      return;
    }
    if (state.windingDown) return;

    dragStartX = e.clientX;
    if (state.locked) {
      lockedDown = true;
      movedWhileLocked = false;
      squishTomato();
      return;
    }

    cancelDialAnim();
    dragging = true;
    dragStartMin = dial.current;
    lastSnap = Math.round(dragStartMin);
    tomato.setPointerCapture(e.pointerId);
  });

  tomato.addEventListener("pointermove", (e) => {
    if (lockedDown && !movedWhileLocked && Math.abs(e.clientX - dragStartX) > 12) {
      movedWhileLocked = true;
      bumpLock();
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - dragStartX;
    const raw = Math.max(1, Math.min(60, dragStartMin - dx / PX_PER_MIN));
    const snap = Math.round(raw);
    dial.current = raw;

    if (snap !== lastSnap) {
      const dir = snap > lastSnap ? 1 : -1;
      lastSnap = snap;
      playClick();
      kickEyes(dir * 2.2, 0.8);
      state.totalSec = snap * 60;
      state.leftSec = state.totalSec;
      state.custom = snap !== DEFAULTS[state.mode];
      timeText.textContent = format(state.leftSec);
    }
  });

  const stopDrag = () => {
    lockedDown = false;
    if (!dragging) return;
    dragging = false;
    dial.current = state.leftSec / 60;
    renderUI();
  };
  tomato.addEventListener("pointerup", stopDrag);
  tomato.addEventListener("pointercancel", stopDrag);

  tomato.addEventListener("wheel", (e) => {
    if (state.locked || state.alarming || state.windingDown) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 1 : -1;
    playClick();
    kickEyes(step * 2, 0);
    setCustomMinutes(Math.round(state.leftSec / 60) + step, false);
  }, { passive: false });

  // --- CLICK TIME TO TYPE DIRECTLY (WHEN UNLOCKED) ---
  function closeInlineEdit(apply = false) {
    if (!timeWrap.classList.contains("editing")) return;
    if (apply) {
      const val = parseInt(timeInput.value, 10);
      if (!isNaN(val)) setCustomMinutes(val, true);
    }
    timeWrap.classList.remove("editing");
  }

  timeText.addEventListener("click", () => {
    if (state.alarming) {
      remindClickTomato();
      return;
    }
    if (state.locked) {
      bumpLock();
      return;
    }
    timeInput.value = Math.round(state.leftSec / 60);
    timeWrap.classList.add("editing");
    timeInput.focus();
    timeInput.select();
  });

  timeInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") closeInlineEdit(true);
    if (e.key === "Escape") closeInlineEdit(false);
  });
  timeInput.addEventListener("blur", () => closeInlineEdit(true));

  // --- EVENTS ---
  lockBtn.addEventListener("click", () => {
    if (state.alarming) {
      remindClickTomato();
      return;
    }
    playClick();
    setLocked(!state.locked);
  });

  startBtn.addEventListener("click", () => {
    if (state.alarming) {
      remindClickTomato();
      return;
    }
    state.running ? pauseTimer() : startTimer();
  });

  resetBtn.addEventListener("click", () => {
    setMode(state.mode, { spinViaZero: true });
  });

  snoozeBtn.addEventListener("click", () => {
    if (!state.inGrace) return;
    state.graceBonus += 60;
    playClick();
    tick();
  });

  modeBtns.forEach((b) =>
    b.addEventListener("click", () => {
      if (state.alarming) {
        remindClickTomato();
        return;
      }
      setMode(b.dataset.mode, { spin: true });
    })
  );

  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    popover.classList.toggle("open");
  });

  document.addEventListener("click", (e) => {
    if (!popover.contains(e.target) && e.target !== menuBtn) {
      popover.classList.remove("open");
    }
  });

  document.querySelectorAll("#graceSeg button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#graceSeg button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.graceSec = parseInt(btn.dataset.sec, 10);
    });
  });

  $("soundToggle").addEventListener("change", (e) => {
    state.sound = e.target.checked;
    if (!state.sound) {
      stopTestRingtone();
      stopRingtone();
    }
  });

  notifToggle.addEventListener("change", (e) => {
    handleNotifToggle(e.target.checked);
  });

  testAlarmBtn.addEventListener("click", () => {
    if (testingRing) {
      stopTestRingtone();
      return;
    }
    wakeAudio();
    testingRing = true;
    testAlarmBtn.textContent = "Stop test";
    startRingtone();
    testTimeout = setTimeout(stopTestRingtone, 5000);
  });

  $("restartBtn").addEventListener("click", () => {
    setMode(state.mode, { spinViaZero: true });
    popover.classList.remove("open");
  });

  $("skipBtn").addEventListener("click", () => {
    completePhase();
    popover.classList.remove("open");
  });

  document.addEventListener("keydown", (e) => {
    if (document.activeElement === timeInput || document.activeElement.isContentEditable) return;
    if (e.code === "Space") {
      e.preventDefault();
      if (state.alarming) {
        remindClickTomato();
        return;
      }
      state.running ? pauseTimer() : startTimer();
    }
  });

  window.addEventListener("resize", () => renderDial(dial.current));

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      tick();
    }
  });

  const savedQuote = localStorage.getItem("pomo_quote");
  if (savedQuote) quote.textContent = savedQuote;
  quote.addEventListener("input", () => localStorage.setItem("pomo_quote", quote.textContent.trim()));

  // --- INIT ---
  buildDial();
  initNotifications();
  renderStats();
  renderUI();
  requestAnimationFrame(animateLively);
  setInterval(tick, 250);
})();