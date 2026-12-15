const STORAGE_KEY = "miffy_time_suite_v1";

const COMMON_ZONES = [
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "UTC",
    "Europe/London",
    "Europe/Amsterdam",
    "Asia/Tokyo",
    "Australia/Sydney"
];

const LOCAL_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const POMODORO_PRESETS = {
    focus: { label: "Focus Session", minutes: 25 },
    shortBreak: { label: "Short Break", minutes: 5 },
    longBreak: { label: "Long Break", minutes: 15 }
};

const DEFAULT_STATE = {
    theme: "day",
    activeMode: "clock",
    use24Hour: false,
    showSeconds: true,
    showDate: true,
    activeZone: LOCAL_ZONE,
    pinnedZones: [LOCAL_ZONE, "America/New_York", "Europe/Amsterdam", "Asia/Tokyo"],
    soundEnabled: true,
    completedSessions: 0
};

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
            return { ...DEFAULT_STATE, pinnedZones: [...DEFAULT_STATE.pinnedZones] };
        }
        const parsed = JSON.parse(raw);
        const pinned = Array.isArray(parsed.pinnedZones) && parsed.pinnedZones.length > 0
            ? [...new Set(parsed.pinnedZones)]
            : [...DEFAULT_STATE.pinnedZones];

        return {
            theme: ["day", "bedtime"].includes(parsed.theme) ? parsed.theme : "day",
            activeMode: ["clock", "pomodoro", "stopwatch"].includes(parsed.activeMode) ? parsed.activeMode : "clock",
            use24Hour: Boolean(parsed.use24Hour),
            showSeconds: parsed.showSeconds !== undefined ? Boolean(parsed.showSeconds) : true,
            showDate: parsed.showDate !== undefined ? Boolean(parsed.showDate) : true,
            activeZone: typeof parsed.activeZone === "string" && parsed.activeZone ? parsed.activeZone : LOCAL_ZONE,
            pinnedZones: pinned,
            soundEnabled: parsed.soundEnabled !== undefined ? Boolean(parsed.soundEnabled) : true,
            completedSessions: Number.isInteger(parsed.completedSessions) && parsed.completedSessions >= 0
                ? parsed.completedSessions
                : 0
        };
    } catch {
        return { ...DEFAULT_STATE, pinnedZones: [...DEFAULT_STATE.pinnedZones] };
    }
}

function saveState(nextState) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    } catch {
        
    }
}

let state = loadState();
let clockTickId = null;

// Pomodoro runtime state 
const pomodoro = {
    phase: "focus",
    durationMs: POMODORO_PRESETS.focus.minutes * 60 * 1000,
    remainingMs: POMODORO_PRESETS.focus.minutes * 60 * 1000,
    running: false,
    endTimeMs: null,
    rafId: null
};

// Stopwatch runtime state 
const stopwatch = {
    running: false,
    accumulatedMs: 0,
    startPerfMs: 0,
    laps: [],
    rafId: null
};

function playChime() {
    if (!state.soundEnabled) return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
        notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = freq;

            const startTime = ctx.currentTime + idx * 0.14;
            gain.gain.setValueAtTime(0.001, startTime);
            gain.gain.exponentialRampToValueAtTime(0.14, startTime + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.35);

            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(startTime);
            osc.stop(startTime + 0.36);
        });
    } catch {
        // Ignore audio errors if blocked by browser autoplay policy
    }
}

/* THEME */

function renderTheme() {
    const isBedtime = state.theme === "bedtime";
    document.documentElement.dataset.theme = state.theme;

    const themeBtn = document.getElementById("theme-toggle");
    const themeIcon = document.getElementById("theme-icon");
    const themeLabel = document.getElementById("theme-label");
    const statusLine = document.getElementById("miffy-status-line");

    themeBtn.setAttribute("aria-pressed", String(isBedtime));
    themeIcon.textContent = isBedtime ? "☀" : "☾";
    themeLabel.textContent = isBedtime ? "Daytime" : "Bedtime";
    statusLine.textContent = isBedtime
        ? "Sleepy bedtime mode · Soft moonlight & cozy timers"
        : "Sunny morning stroll · World clock, focus & stopwatch";
}

/*  WORLD CLOCK  */

function formatZoneLabel(timeZone) {
    return timeZone.replace(/_/g, " ");
}

function formatTimeForZone(date, timeZone, options) {
    return new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        ...(options.showSeconds ? { second: "2-digit" } : {}),
        hour12: !options.use24Hour
    }).format(date);
}

function formatDateForZone(date, timeZone) {
    return new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric"
    }).format(date);
}

function populateZoneSelect() {
    const select = document.getElementById("timezone-select");
    const zones = [...new Set([state.activeZone, ...state.pinnedZones, ...COMMON_ZONES])];

    select.innerHTML = zones
        .map((zone) => `<option value="${zone}">${formatZoneLabel(zone)}</option>`)
        .join("");
    select.value = state.activeZone;
}

function renderPinnedZones(now) {
    const list = document.getElementById("pinned-zones-list");
    list.innerHTML = "";

    state.pinnedZones.forEach((zone) => {
        const li = document.createElement("li");
        li.className = "zone-card";

        const info = document.createElement("div");
        info.className = "zone-card-info";

        const nameEl = document.createElement("span");
        nameEl.className = "zone-card-name";
        nameEl.textContent = formatZoneLabel(zone);

        const subEl = document.createElement("span");
        subEl.className = "zone-card-sub";
        subEl.textContent = formatDateForZone(now, zone);

        info.append(nameEl, subEl);

        const rightSide = document.createElement("div");
        rightSide.className = "zone-card-right";

        const timeEl = document.createElement("span");
        timeEl.className = "zone-card-time";
        timeEl.textContent = formatTimeForZone(now, zone, state);

        const actions = document.createElement("div");
        actions.className = "zone-card-actions";

        const selectBtn = document.createElement("button");
        selectBtn.type = "button";
        selectBtn.className = "btn-small";
        selectBtn.textContent = zone === state.activeZone ? "Active" : "Focus";
        selectBtn.disabled = zone === state.activeZone;
        selectBtn.addEventListener("click", () => {
            updateState({ activeZone: zone });
        });

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "btn-small";
        removeBtn.textContent = "Remove";
        removeBtn.disabled = state.pinnedZones.length <= 1;
        removeBtn.addEventListener("click", () => {
            const remaining = state.pinnedZones.filter((z) => z !== zone);
            const nextActive = state.activeZone === zone ? remaining[0] : state.activeZone;
            updateState({ pinnedZones: remaining, activeZone: nextActive });
        });

        actions.append(selectBtn, removeBtn);
        rightSide.append(timeEl, actions);
        li.append(info, rightSide);
        list.appendChild(li);
    });
}

function renderClock() {
    const now = new Date();
    const clockEl = document.getElementById("clock");
    const zoneLabelEl = document.getElementById("active-zone-label");
    const dateEl = document.getElementById("date-display");

    clockEl.textContent = formatTimeForZone(now, state.activeZone, state);
    clockEl.dateTime = now.toISOString();
    zoneLabelEl.textContent = formatZoneLabel(state.activeZone);

    if (state.showDate) {
        dateEl.textContent = formatDateForZone(now, state.activeZone);
        dateEl.hidden = false;
    } else {
        dateEl.textContent = "";
        dateEl.hidden = true;
    }

    document.getElementById("toggle-format").textContent = state.use24Hour ? "12-Hour" : "24-Hour";
    document.getElementById("toggle-seconds").textContent = state.showSeconds ? "Seconds: On" : "Seconds: Off";
    document.getElementById("toggle-date").textContent = state.showDate ? "Date: On" : "Date: Off";

    populateZoneSelect();
    renderPinnedZones(now);
}

function scheduleNextClockTick() {
    if (clockTickId !== null) {
        clearTimeout(clockTickId);
    }
    const msUntilNextSecond = 1000 - (Date.now() % 1000);
    clockTickId = setTimeout(() => {
        renderClock();
        scheduleNextClockTick();
    }, msUntilNextSecond);
}

/*  POMODORO / FOCUS TIMER  */

function formatCountdown(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");
    return hours > 0 ? `${String(hours).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

function renderPomodoro() {
    const currentRemaining = pomodoro.running
        ? Math.max(0, pomodoro.endTimeMs - Date.now())
        : pomodoro.remainingMs;

    const phaseInfo = POMODORO_PRESETS[pomodoro.phase] || { label: "Custom Focus" };
    const labelEl = document.getElementById("pomo-phase-label");
    labelEl.textContent = phaseInfo.label;
    labelEl.classList.toggle("break-phase", pomodoro.phase !== "focus");

    const formatted = formatCountdown(currentRemaining);
    document.getElementById("pomo-readout").textContent = formatted;
    document.getElementById("pomo-stats").textContent =
        `Completed sessions: ${state.completedSessions} · Shortcuts: Space (Start/Pause), R (Reset)`;

    document.getElementById("pomo-start-pause").textContent = pomodoro.running ? "Pause" : "Start";
    document.getElementById("pomo-sound-toggle").textContent = state.soundEnabled ? "Sound: On" : "Sound: Off";

    document.querySelectorAll(".preset-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.phase === pomodoro.phase);
    });

    if (state.activeMode === "pomodoro" && pomodoro.running) {
        document.title = `${formatted} — ${phaseInfo.label}`;
    } else {
        document.title = "Miffy Time Suite";
    }
}

function completePomodoroPhase() {
    pomodoro.running = false;
    pomodoro.endTimeMs = null;
    if (pomodoro.rafId) {
        cancelAnimationFrame(pomodoro.rafId);
        pomodoro.rafId = null;
    }

    playChime();

    if (pomodoro.phase === "focus") {
        const nextCompleted = state.completedSessions + 1;
        updateState({ completedSessions: nextCompleted });
        const nextPhase = nextCompleted % 4 === 0 ? "longBreak" : "shortBreak";
        setPomodoroPhase(nextPhase);
    } else {
        setPomodoroPhase("focus");
    }
}

function tickPomodoro() {
    if (!pomodoro.running) return;
    const remaining = pomodoro.endTimeMs - Date.now();
    if (remaining <= 0) {
        completePomodoroPhase();
        return;
    }
    pomodoro.remainingMs = remaining;
    renderPomodoro();
    pomodoro.rafId = requestAnimationFrame(tickPomodoro);
}

function togglePomodoro() {
    if (pomodoro.running) {
        pomodoro.remainingMs = Math.max(0, pomodoro.endTimeMs - Date.now());
        pomodoro.running = false;
        pomodoro.endTimeMs = null;
        if (pomodoro.rafId) {
            cancelAnimationFrame(pomodoro.rafId);
            pomodoro.rafId = null;
        }
    } else {
        if (pomodoro.remainingMs <= 0) {
            pomodoro.remainingMs = pomodoro.durationMs;
        }
        pomodoro.running = true;
        pomodoro.endTimeMs = Date.now() + pomodoro.remainingMs;
        pomodoro.rafId = requestAnimationFrame(tickPomodoro);
    }
    renderPomodoro();
}

function resetPomodoro() {
    pomodoro.running = false;
    pomodoro.endTimeMs = null;
    if (pomodoro.rafId) {
        cancelAnimationFrame(pomodoro.rafId);
        pomodoro.rafId = null;
    }
    pomodoro.remainingMs = pomodoro.durationMs;
    renderPomodoro();
}

function setPomodoroPhase(phase, customMinutes = null) {
    pomodoro.running = false;
    pomodoro.endTimeMs = null;
    if (pomodoro.rafId) {
        cancelAnimationFrame(pomodoro.rafId);
        pomodoro.rafId = null;
    }
    pomodoro.phase = phase;
    const mins = customMinutes !== null
        ? customMinutes
        : (POMODORO_PRESETS[phase]?.minutes || 25);
    pomodoro.durationMs = mins * 60 * 1000;
    pomodoro.remainingMs = pomodoro.durationMs;
    document.getElementById("custom-minutes-input").value = mins;
    renderPomodoro();
}

/*  STOPWATCH  */

function getStopwatchElapsedMs() {
    return stopwatch.running
        ? stopwatch.accumulatedMs + (performance.now() - stopwatch.startPerfMs)
        : stopwatch.accumulatedMs;
}

function formatStopwatch(ms) {
    const totalCentiseconds = Math.floor(ms / 10);
    const centiseconds = totalCentiseconds % 100;
    const totalSeconds = Math.floor(totalCentiseconds / 100);
    const seconds = totalSeconds % 60;
    const minutes = Math.floor(totalSeconds / 60) % 60;
    const hours = Math.floor(totalSeconds / 3600);

    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");
    const cs = String(centiseconds).padStart(2, "0");
    return hours > 0 ? `${String(hours).padStart(2, "0")}:${mm}:${ss}.${cs}` : `${mm}:${ss}.${cs}`;
}

function renderLaps() {
    const list = document.getElementById("sw-laps-list");
    document.getElementById("lap-count").textContent = `${stopwatch.laps.length} ${stopwatch.laps.length === 1 ? "lap" : "laps"}`;
    list.innerHTML = "";

    [...stopwatch.laps].reverse().forEach((lap) => {
        const li = document.createElement("li");
        li.className = "lap-item";

        const label = document.createElement("span");
        label.className = "lap-label";
        label.textContent = `Lap ${lap.number}`;

        const split = document.createElement("span");
        split.textContent = `+${formatStopwatch(lap.splitMs)}`;

        const total = document.createElement("span");
        total.textContent = formatStopwatch(lap.totalMs);

        li.append(label, split, total);
        list.appendChild(li);
    });
}

function renderStopwatch() {
    const elapsed = getStopwatchElapsedMs();
    document.getElementById("sw-readout").textContent = formatStopwatch(elapsed);
    document.getElementById("sw-start-pause").textContent = stopwatch.running ? "Pause" : "Start";
    document.getElementById("sw-lap").disabled = !stopwatch.running;
}

function tickStopwatch() {
    if (!stopwatch.running) return;
    renderStopwatch();
    stopwatch.rafId = requestAnimationFrame(tickStopwatch);
}

function toggleStopwatch() {
    if (stopwatch.running) {
        stopwatch.accumulatedMs += performance.now() - stopwatch.startPerfMs;
        stopwatch.running = false;
        if (stopwatch.rafId) {
            cancelAnimationFrame(stopwatch.rafId);
            stopwatch.rafId = null;
        }
    } else {
        stopwatch.running = true;
        stopwatch.startPerfMs = performance.now();
        stopwatch.rafId = requestAnimationFrame(tickStopwatch);
    }
    renderStopwatch();
}

function recordLap() {
    if (!stopwatch.running) return;
    const totalMs = getStopwatchElapsedMs();
    const prevTotal = stopwatch.laps.length > 0 ? stopwatch.laps[stopwatch.laps.length - 1].totalMs : 0;
    stopwatch.laps.push({
        number: stopwatch.laps.length + 1,
        splitMs: totalMs - prevTotal,
        totalMs
    });
    renderLaps();
}

function resetStopwatch() {
    stopwatch.running = false;
    stopwatch.accumulatedMs = 0;
    stopwatch.startPerfMs = 0;
    stopwatch.laps = [];
    if (stopwatch.rafId) {
        cancelAnimationFrame(stopwatch.rafId);
        stopwatch.rafId = null;
    }
    renderStopwatch();
    renderLaps();
}

/*  NAVIGATION, STATE & EVENTS  */

function renderModes() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
        const isActive = btn.dataset.mode === state.activeMode;
        btn.setAttribute("aria-selected", String(isActive));
    });

    document.querySelectorAll(".mode-panel").forEach((panel) => {
        panel.hidden = panel.id !== `panel-${state.activeMode}`;
    });
}

function renderAll() {
    renderTheme();
    renderModes();
    renderClock();
    renderPomodoro();
    renderStopwatch();
    renderLaps();
}

function updateState(partial) {
    state = { ...state, ...partial };
    saveState(state);
    renderAll();
}

function bindEvents() {
    // Day / Bedtime theme toggle
    document.getElementById("theme-toggle").addEventListener("click", () => {
        updateState({ theme: state.theme === "day" ? "bedtime" : "day" });
    });

    // Mode tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            updateState({ activeMode: btn.dataset.mode });
        });
    });

    // World clock controls
    document.getElementById("toggle-format").addEventListener("click", () => {
        updateState({ use24Hour: !state.use24Hour });
    });

    document.getElementById("toggle-seconds").addEventListener("click", () => {
        updateState({ showSeconds: !state.showSeconds });
    });

    document.getElementById("toggle-date").addEventListener("click", () => {
        updateState({ showDate: !state.showDate });
    });

    document.getElementById("timezone-select").addEventListener("change", (event) => {
        updateState({ activeZone: event.target.value });
    });

    document.getElementById("pin-zone").addEventListener("click", () => {
        const selected = document.getElementById("timezone-select").value;
        if (!state.pinnedZones.includes(selected)) {
            updateState({ pinnedZones: [...state.pinnedZones, selected], activeZone: selected });
        } else {
            updateState({ activeZone: selected });
        }
    });

    // Pomodoro controls
    document.querySelectorAll(".preset-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            setPomodoroPhase(btn.dataset.phase);
        });
    });

    document.getElementById("apply-custom-minutes").addEventListener("click", () => {
        const input = document.getElementById("custom-minutes-input");
        const mins = Math.min(180, Math.max(1, Number.parseInt(input.value, 10) || 25));
        setPomodoroPhase("custom", mins);
    });

    document.getElementById("pomo-start-pause").addEventListener("click", togglePomodoro);
    document.getElementById("pomo-reset").addEventListener("click", resetPomodoro);
    document.getElementById("pomo-skip").addEventListener("click", completePomodoroPhase);
    document.getElementById("pomo-sound-toggle").addEventListener("click", () => {
        updateState({ soundEnabled: !state.soundEnabled });
    });

    // Stopwatch controls
    document.getElementById("sw-start-pause").addEventListener("click", toggleStopwatch);
    document.getElementById("sw-lap").addEventListener("click", recordLap);
    document.getElementById("sw-reset").addEventListener("click", resetStopwatch);

    // Keyboard shortcuts (ignored when typing in inputs/selects)
    document.addEventListener("keydown", (event) => {
        const tag = event.target.tagName;
        if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

        if (state.activeMode === "pomodoro") {
            if (event.code === "Space") {
                event.preventDefault();
                togglePomodoro();
            } else if (event.key.toLowerCase() === "r") {
                resetPomodoro();
            }
        } else if (state.activeMode === "stopwatch") {
            if (event.code === "Space") {
                event.preventDefault();
                toggleStopwatch();
            } else if (event.key.toLowerCase() === "l") {
                recordLap();
            } else if (event.key.toLowerCase() === "r") {
                resetStopwatch();
            }
        }
    });
}

document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    renderAll();
    scheduleNextClockTick();
});
