const STORAGE_KEY = "fp-turno-cfg-v1";

export const TURNO_PRESETS = {
  "6h": { id: "6h", horas: 5.5, comidaMin: 30, label: "6 h (5,5 h ef.)" },
  "8h": { id: "8h", horas: 7.2, comidaMin: 48, label: "8 h (7,2 h ef.)" },
  "12h": { id: "12h", horas: 11.2, comidaMin: 48, label: "12 h (11,2 h ef.)" }
};

const DEFAULT_CFG = { ...TURNO_PRESETS["8h"], preset: "8h" };
const listeners = new Set();

function fmtNum(v) {
  return String(v).replace(".", ",");
}

function clamp(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalize(raw) {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_CFG };
  const presetKey = typeof raw.preset === "string" && TURNO_PRESETS[raw.preset]
    ? raw.preset
    : (typeof raw.id === "string" && TURNO_PRESETS[raw.id] ? raw.id : null);

  const base = presetKey ? TURNO_PRESETS[presetKey] : DEFAULT_CFG;
  const horas = +clamp(raw.horas, 0.5, 24, base.horas).toFixed(2);
  const comidaMin = Math.round(clamp(raw.comidaMin, 0, 180, base.comidaMin));

  const matched = Object.values(TURNO_PRESETS).find(
    (p) => Math.abs(p.horas - horas) < 0.01 && p.comidaMin === comidaMin
  );

  return {
    preset: matched ? matched.id : "custom",
    horas,
    comidaMin,
    label: matched ? matched.label : `Custom (${fmtNum(horas)} h ef.)`
  };
}

let cached = null;

export function getTurnoConfig() {
  if (cached) return { ...cached };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cached = normalize(raw ? JSON.parse(raw) : null);
  } catch (e) {
    cached = { ...DEFAULT_CFG };
  }
  return { ...cached };
}

export function setTurnoConfig(partial = {}) {
  const curr = getTurnoConfig();
  let next;
  if (partial.preset && TURNO_PRESETS[partial.preset]) {
    const p = TURNO_PRESETS[partial.preset];
    next = normalize({
      preset: p.id,
      horas: partial.horas ?? p.horas,
      comidaMin: partial.comidaMin ?? p.comidaMin
    });
  } else {
    next = normalize({
      ...curr,
      ...partial,
      preset: partial.preset || "custom"
    });
  }
  cached = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      preset: next.preset,
      horas: next.horas,
      comidaMin: next.comidaMin
    }));
  } catch (e) {}
  listeners.forEach((cb) => {
    try { cb({ ...next }); } catch (e) {}
  });
  return { ...next };
}

export function onTurnoConfigChange(cb) {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function renderTurnoSelector(idPrefix = "turno") {
  const cfg = getTurnoConfig();
  const btns = Object.values(TURNO_PRESETS)
    .map((p) => `<button class="pill-btn${cfg.preset === p.id ? " active" : ""}" type="button" data-turno-preset="${p.id}">${p.label}</button>`)
    .join("");

  return `
    <div class="turno-bar" data-turno-bar="${idPrefix}" data-no-export="true">
      <div class="turno-presets" role="group" aria-label="Duración del turno">
        ${btns}
      </div>
      <div class="turno-manual">
        <label class="calc-inline-lbl" for="${idPrefix}-turno-h">
          Horas ef.:
          <input class="calc-input" id="${idPrefix}-turno-h" data-turno-h type="number" min="0.5" max="24" step="0.1" value="${cfg.horas}">
        </label>
        <label class="calc-inline-lbl" for="${idPrefix}-turno-c">
          Comida (min):
          <input class="calc-input" id="${idPrefix}-turno-c" data-turno-c type="number" min="0" max="180" step="1" inputmode="numeric" value="${cfg.comidaMin}">
        </label>
      </div>
    </div>`;
}

export function bindTurnoSelector(root, onChange) {
  if (!root) return () => {};
  const bar = root.matches?.(".turno-bar") ? root : root.querySelector(".turno-bar");
  if (!bar) return () => {};

  const presetBtns = [...bar.querySelectorAll("[data-turno-preset]")];
  const inH = bar.querySelector("[data-turno-h]");
  const inC = bar.querySelector("[data-turno-c]");

  const syncUI = (cfg, skip = "") => {
    presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.turnoPreset === cfg.preset));
    if (inH && skip !== "h") inH.value = cfg.horas;
    if (inC && skip !== "c") inC.value = cfg.comidaMin;
  };

  let editing = "";
  const off = onTurnoConfigChange((cfg) => {
    if (!bar.isConnected) {
      off();
      return;
    }
    syncUI(cfg, editing);
    if (onChange) onChange(cfg);
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      editing = "";
      setTurnoConfig({ preset: btn.dataset.turnoPreset });
    });
  });

  if (inH) {
    inH.addEventListener("input", () => {
      const val = Number(inH.value);
      if (!Number.isFinite(val) || val < 0.5) return;
      editing = "h";
      setTurnoConfig({ horas: val, preset: "custom" });
      editing = "";
    });
  }

  if (inC) {
    inC.addEventListener("input", () => {
      const val = Number(inC.value);
      if (!Number.isFinite(val) || val < 0) return;
      editing = "c";
      setTurnoConfig({ comidaMin: val, preset: "custom" });
      editing = "";
    });
  }

  syncUI(getTurnoConfig());
  return off;
}
