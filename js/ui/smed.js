import { getMachine, getMachineFormSections, getMachineCapabilities } from "../config.js";
import {
  loadHmiRow,
  strOrNull,
  toNum,
  setEnProduccionLocal,
  applyEnProduccionMap
} from "../datos.js";
import { getGuiasPlanta } from "../data/guias-planta.js";
import { $, esc, num, toast } from "./bloques.js";
import { openModal, closeModal } from "./modal.js";
import { setEnProduccionInSheets, fetchEnProduccionLive } from "./nuevo-sku/sku-api.js";

const ACTIVE_SKU_KEY = "fp-active-sku-by-layout";
const SMED_CHECK_PREFIX = "fp-smed-check-v1-";
const SMED_LAST_TIME_PREFIX = "fp-smed-last-v1-";

// ---------------- SKU activo por máquina ----------------
function readJson(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

function normLayout(layout) {
  return String(layout || "").trim().toLowerCase();
}

function dispatchProductionChanged(detail = {}) {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent("fp:production-changed", { detail }));
    } catch (e) {}
  }
}

function writeActiveMirrorFromMap(activeByLayout, fichas = []) {
  const next = {};
  const byId = new Map((Array.isArray(fichas) ? fichas : []).filter(Boolean).map((f) => [String(f.id), f]));
  const ts = Date.now();
  for (const [rawLay, info] of Object.entries(activeByLayout || {})) {
    const lay = normLayout(rawLay);
    if (!lay || !info || !info.id) continue;
    const enriched = byId.get(String(info.id));
    next[lay] = {
      id: String(info.id),
      sku: String(info.sku || enriched?.sku || ""),
      desc: String(info.desc || enriched?.desc || ""),
      maquina: String(info.maquina || enriched?.maquina || ""),
      ts
    };
  }
  const prevRaw = JSON.stringify(readJson(ACTIVE_SKU_KEY, {}) || {});
  const nextMapCmp = Object.fromEntries(
    Object.entries(next).map(([k, v]) => [k, v.id])
  );
  const prevObj = readJson(ACTIVE_SKU_KEY, {}) || {};
  const prevMapCmp = Object.fromEntries(
    Object.entries(prevObj).map(([k, v]) => [k, v && v.id ? String(v.id) : ""])
  );
  const mirrorChanged = JSON.stringify(prevMapCmp) !== JSON.stringify(nextMapCmp);
  if (mirrorChanged || prevRaw === "{}") {
    writeJson(ACTIVE_SKU_KEY, next);
  }
  return mirrorChanged;
}

export function getActiveSkuForMachine(layout, fichas) {
  const key = normLayout(layout);
  if (!key) return null;
  if (Array.isArray(fichas) && fichas.length > 0) {
    const fromFichas = fichas.find(
      (f) => f && normLayout(f.layout) === key && f.enProduccion === true && f.activo !== false
    );
    if (fromFichas) {
      return {
        id: String(fromFichas.id),
        sku: String(fromFichas.sku || ""),
        desc: String(fromFichas.desc || ""),
        maquina: String(fromFichas.maquina || ""),
        layout: key,
        ficha: fromFichas
      };
    }
  }
  const map = readJson(ACTIVE_SKU_KEY, {}) || {};
  const entry = map[key] || null;
  if (!entry || !entry.id) return null;
  const enriched = Array.isArray(fichas)
    ? fichas.find((f) => f && String(f.id) === String(entry.id))
    : null;
  return {
    ...entry,
    layout: key,
    ...(enriched ? { ficha: enriched } : {})
  };
}

export function setActiveSkuForMachine(layout, ficha) {
  const key = normLayout(layout || ficha?.layout);
  if (!key) return null;
  const map = readJson(ACTIVE_SKU_KEY, {}) || {};
  if (!ficha || !ficha.id) {
    delete map[key];
    writeJson(ACTIVE_SKU_KEY, map);
    setEnProduccionLocal(key, null);
    dispatchProductionChanged({ layout: key, id: null, sku: "", enProduccion: false, replaced: null });
    return null;
  }
  const entry = {
    id: String(ficha.id),
    sku: String(ficha.sku || ""),
    desc: String(ficha.desc || ""),
    maquina: String(ficha.maquina || ""),
    ts: Date.now()
  };
  map[key] = entry;
  writeJson(ACTIVE_SKU_KEY, map);
  const { replaced } = setEnProduccionLocal(key, ficha);
  dispatchProductionChanged({
    layout: key,
    id: entry.id,
    sku: entry.sku,
    enProduccion: true,
    replaced
  });
  return entry;
}

export function isActiveSku(ficha) {
  if (!ficha || !ficha.id) return false;
  if (ficha.enProduccion === true) return true;
  const active = getActiveSkuForMachine(ficha.layout);
  return Boolean(active && String(active.id) === String(ficha.id));
}

export function getAllActiveSkus(fichas = []) {
  const byLayout = new Map();
  const list = Array.isArray(fichas) ? fichas : [];

  for (const f of list) {
    if (!f || !f.id || f.activo === false) continue;
    const key = normLayout(f.layout);
    if (!key) continue;
    if (f.enProduccion === true && !byLayout.has(key)) {
      byLayout.set(key, {
        id: String(f.id),
        sku: String(f.sku || ""),
        desc: String(f.desc || ""),
        maquina: String(f.maquina || ""),
        layout: key,
        ficha: f
      });
    }
  }

  const mirror = readJson(ACTIVE_SKU_KEY, {}) || {};
  for (const [rawKey, entry] of Object.entries(mirror)) {
    const key = normLayout(rawKey);
    if (!key || byLayout.has(key) || !entry || !entry.id) continue;
    const enriched = list.find((f) => f && String(f.id) === String(entry.id));
    if (enriched && enriched.activo === false) continue;
    byLayout.set(key, {
      id: String(entry.id),
      sku: String(entry.sku || enriched?.sku || ""),
      desc: String(entry.desc || enriched?.desc || ""),
      maquina: String(entry.maquina || enriched?.maquina || ""),
      layout: key,
      ...(enriched ? { ficha: enriched } : {})
    });
  }

  return Array.from(byLayout.values());
}

export async function toggleEnProduccion(ficha, fichas = []) {
  if (!ficha || !ficha.id) {
    return { ok: false, enProduccion: false, replaced: null, synced: false, error: "Ficha inválida" };
  }

  const key = normLayout(ficha.layout);
  const currentlyActive = isActiveSku(ficha);
  const nextFlag = !currentlyActive;

  // 1) Actualización optimista local (recetasCache + IndexedDB pending + localStorage mirror)
  const { replaced } = setEnProduccionLocal(key, nextFlag ? ficha : null);
  const mirror = readJson(ACTIVE_SKU_KEY, {}) || {};
  if (nextFlag) {
    mirror[key] = {
      id: String(ficha.id),
      sku: String(ficha.sku || ""),
      desc: String(ficha.desc || ""),
      maquina: String(ficha.maquina || ""),
      ts: Date.now()
    };
  } else if (mirror[key] && String(mirror[key].id) === String(ficha.id)) {
    delete mirror[key];
  }
  writeJson(ACTIVE_SKU_KEY, mirror);

  dispatchProductionChanged({
    layout: key,
    id: String(ficha.id),
    sku: String(ficha.sku || ""),
    enProduccion: nextFlag,
    replaced,
    synced: false
  });

  // 2) Sincronizar con Apps Script sin PIN
  try {
    const res = await setEnProduccionInSheets({
      id: ficha.id,
      sku: ficha.sku,
      layout: key,
      en_produccion: nextFlag
    });
    const finalReplaced = res && res.replaced !== undefined ? res.replaced : replaced;
    if (res && res.activeByLayout && typeof res.activeByLayout === "object") {
      applyEnProduccionMap(res.activeByLayout);
      writeActiveMirrorFromMap(res.activeByLayout, fichas);
    }
    dispatchProductionChanged({
      layout: key,
      id: String(ficha.id),
      sku: String(ficha.sku || ""),
      enProduccion: nextFlag,
      replaced: finalReplaced,
      synced: true
    });
    return { ok: true, enProduccion: nextFlag, replaced: finalReplaced, synced: true };
  } catch (err) {
    return {
      ok: true,
      enProduccion: nextFlag,
      replaced,
      synced: false,
      error: err?.message || "Sin conexión con el servidor"
    };
  }
}

export async function syncEnProduccionLive(fichas = []) {
  const live = await fetchEnProduccionLive();
  if (!live || !live.activeByLayout) return false;
  const cacheChanged = applyEnProduccionMap(live.activeByLayout);
  const mirrorChanged = writeActiveMirrorFromMap(live.activeByLayout, fichas);
  const changed = Boolean(cacheChanged || mirrorChanged);
  if (changed) {
    dispatchProductionChanged({
      synced: true,
      source: "live",
      activeByLayout: live.activeByLayout,
      updatedAt: live.updatedAt || null
    });
  }
  return changed;
}

// ---------------- Helpers de diff SMED ----------------
function normalizeComparable(v) {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  if (!s || s === "." || s === "-" || s === "—" || s.toLowerCase() === "n/a") return "";
  return s;
}

function parseNumericMaybe(v) {
  const s = normalizeComparable(v);
  if (!s) return null;
  const clean = s.replace(/\s+/g, "").replace(",", ".");
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function valuesDiffer(a, b) {
  const sa = normalizeComparable(a);
  const sb = normalizeComparable(b);
  if (sa === "" && sb === "") return false;
  if (sa === "" || sb === "") return true;
  const na = parseNumericMaybe(sa);
  const nb = parseNumericMaybe(sb);
  if (na !== null && nb !== null) {
    return Math.abs(na - nb) > 1e-9;
  }
  return sa.toLowerCase() !== sb.toLowerCase();
}

function fmtDelta(a, b, unit = "") {
  const na = parseNumericMaybe(a);
  const nb = parseNumericMaybe(b);
  if (na === null || nb === null) return "";
  const diff = nb - na;
  if (Math.abs(diff) <= 1e-9) return "";
  const rounded = Math.abs(diff) < 1 ? +diff.toFixed(2) : +diff.toFixed(1);
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${num(rounded)}${unit ? ` ${unit}` : ""}`;
}

function fmtVal(v, unit = "") {
  const s = normalizeComparable(v);
  if (!s) return "—";
  const n = parseNumericMaybe(s);
  const txt = n !== null ? num(n) : esc(s);
  return unit ? `${txt} ${esc(unit)}` : txt;
}

function readRowVal(row, key) {
  if (!row || !key) return null;
  if (Object.prototype.hasOwnProperty.call(row, key)) return row[key];
  const lower = String(key).toLowerCase();
  const foundKey = Object.keys(row).find((k) => k.trim().toLowerCase() === lower);
  return foundKey ? row[foundKey] : null;
}

const DARK_COLOR_RE = /\b(negro|black|azul|blue|rojo|red|verde\s*oscuro|caf[eé]|marr[oó]n|brown|plomo|gris\s*oscuro|morado|violeta|oscuro|dark|naranja\s*oscuro)\b/i;
const LIGHT_COLOR_RE = /\b(natural|nat\b|transp|cristal|blanco|white|beige|crema|claro|light|amarillo|yellow|transparente|sin\s*color)\b/i;

function describeColor(ficha) {
  const parts = [
    ficha?.preparada?.master?.nombre || "",
    ficha?.preparada?.master?.codigo || "",
    ficha?.preparada?.mp1?.nombre || ""
  ].join(" ").trim();
  const hasMaster = Boolean(
    strOrNull(ficha?.preparada?.master?.nombre) ||
    strOrNull(ficha?.preparada?.master?.codigo) ||
    (ficha?.preparada?.master?.gr !== null && ficha?.preparada?.master?.gr > 0)
  );
  if (!parts && !hasMaster) return { isDark: false, isLight: true, text: "Natural / sin master" };
  const isDark = DARK_COLOR_RE.test(parts);
  const isLight = !isDark && (LIGHT_COLOR_RE.test(parts) || !hasMaster);
  return {
    isDark,
    isLight,
    text: strOrNull(ficha?.preparada?.master?.nombre) || strOrNull(ficha?.preparada?.master?.codigo) || "Natural"
  };
}

function isToolingSection(sec) {
  const id = String(sec.id || "").toLowerCase();
  const title = String(sec.title || "").toLowerCase();
  return id.includes("tool") || id.includes("herr") || title.includes("herramient") || title.includes("cabezal");
}

function computeSmedDiff(skuA, hmiA, skuB, hmiB) {
  // 1. Receta y Empaque
  const receta = [];
  const mcA = skuA.moldes && skuA.cavidades ? `${skuA.moldes}×${skuA.cavidades}` : "";
  const mcB = skuB.moldes && skuB.cavidades ? `${skuB.moldes}×${skuB.cavidades}` : "";
  if (valuesDiffer(mcA, mcB)) {
    receta.push({ label: "Moldes × Cavidades", a: mcA || "—", b: mcB || "—", delta: "" });
  }
  if (valuesDiffer(skuA.pesoG, skuB.pesoG)) {
    receta.push({ label: "Peso envase", a: fmtVal(skuA.pesoG, "g"), b: fmtVal(skuB.pesoG, "g"), delta: fmtDelta(skuA.pesoG, skuB.pesoG, "g") });
  }
  if (valuesDiffer(skuA.ciclo, skuB.ciclo)) {
    receta.push({ label: "Ciclo estándar", a: fmtVal(skuA.ciclo, "s"), b: fmtVal(skuB.ciclo, "s"), delta: fmtDelta(skuA.ciclo, skuB.ciclo, "s") });
  }
  if (valuesDiffer(skuA.envasesPorBolsa, skuB.envasesPorBolsa)) {
    receta.push({ label: "Envases / bolsa", a: fmtVal(skuA.envasesPorBolsa, "uds"), b: fmtVal(skuB.envasesPorBolsa, "uds"), delta: fmtDelta(skuA.envasesPorBolsa, skuB.envasesPorBolsa) });
  }
  if (valuesDiffer(skuA.bolsas, skuB.bolsas)) {
    receta.push({ label: "Meta bolsas", a: fmtVal(skuA.bolsas), b: fmtVal(skuB.bolsas), delta: fmtDelta(skuA.bolsas, skuB.bolsas) });
  }

  // 2. Resina y Color — Alerta de purga
  const resina = [];
  const mp1A = [skuA.preparada?.mp1?.codigo, skuA.preparada?.mp1?.nombre].filter(Boolean).join(" · ");
  const mp1B = [skuB.preparada?.mp1?.codigo, skuB.preparada?.mp1?.nombre].filter(Boolean).join(" · ");
  if (valuesDiffer(mp1A, mp1B) || valuesDiffer(skuA.preparada?.mp1?.kg, skuB.preparada?.mp1?.kg)) {
    resina.push({
      label: "Resina MP1",
      a: `${mp1A || "—"} (${fmtVal(skuA.preparada?.mp1?.kg, "kg")})`,
      b: `${mp1B || "—"} (${fmtVal(skuB.preparada?.mp1?.kg, "kg")})`,
      delta: fmtDelta(skuA.preparada?.mp1?.kg, skuB.preparada?.mp1?.kg, "kg")
    });
  }

  const mp2A = [skuA.preparada?.mp2?.codigo, skuA.preparada?.mp2?.nombre].filter(Boolean).join(" · ");
  const mp2B = [skuB.preparada?.mp2?.codigo, skuB.preparada?.mp2?.nombre].filter(Boolean).join(" · ");
  if (valuesDiffer(mp2A, mp2B) || valuesDiffer(skuA.preparada?.mp2?.kg, skuB.preparada?.mp2?.kg)) {
    resina.push({
      label: "Resina MP2",
      a: `${mp2A || "—"} (${fmtVal(skuA.preparada?.mp2?.kg, "kg")})`,
      b: `${mp2B || "—"} (${fmtVal(skuB.preparada?.mp2?.kg, "kg")})`,
      delta: fmtDelta(skuA.preparada?.mp2?.kg, skuB.preparada?.mp2?.kg, "kg")
    });
  }

  const mA = [skuA.preparada?.master?.codigo, skuA.preparada?.master?.nombre].filter(Boolean).join(" · ");
  const mB = [skuB.preparada?.master?.codigo, skuB.preparada?.master?.nombre].filter(Boolean).join(" · ");
  const masterChanged = valuesDiffer(mA, mB) || valuesDiffer(skuA.preparada?.master?.gr, skuB.preparada?.master?.gr);
  if (masterChanged) {
    resina.push({
      label: "Masterbatch / Color",
      a: `${mA || "Natural"} (${fmtVal(skuA.preparada?.master?.gr, "g")})`,
      b: `${mB || "Natural"} (${fmtVal(skuB.preparada?.master?.gr, "g")})`,
      delta: fmtDelta(skuA.preparada?.master?.gr, skuB.preparada?.master?.gr, "g")
    });
  }

  const colorA = describeColor(skuA);
  const colorB = describeColor(skuB);
  const darkToLight = colorA.isDark && colorB.isLight;
  const requiresPurge = resina.length > 0 && (
    valuesDiffer(mp1A, mp1B) || valuesDiffer(mp2A, mp2B) || valuesDiffer(mA, mB)
  );

  // 3. Herramientas & 4. Parámetros HMI desde esquema de máquina
  const herramientas = [];
  const hmiParams = [];
  const sections = getMachineFormSections(skuB.layout) || [];

  for (const sec of sections) {
    const isTool = isToolingSection(sec);
    for (const field of sec.fields || []) {
      const va = readRowVal(hmiA, field.key);
      const vb = readRowVal(hmiB, field.key);
      if (!valuesDiffer(va, vb)) continue;
      const item = {
        section: sec.tag || sec.title || "HMI",
        label: field.label,
        a: fmtVal(va),
        b: fmtVal(vb),
        delta: field.type === "num" ? fmtDelta(va, vb) : ""
      };
      if (isTool) herramientas.push(item);
      else hmiParams.push(item);
    }
  }

  return {
    receta,
    resina,
    requiresPurge,
    darkToLight,
    colorA: colorA.text,
    colorB: colorB.text,
    herramientas,
    hmiParams
  };
}

// ---------------- Checklist SMED ----------------
const CHECKLIST_GROUPS = [
  {
    id: "externo",
    titulo: "Externo · Antes de parar la máquina",
    items: [
      { id: "ext-moldes", label: "Moldes destino listos, limpios y revisados junto a la máquina" },
      { id: "ext-herr", label: "Herramientas, cono/funda, casquillos o boquillas limpias y medidas" },
      { id: "ext-mp", label: "Sacos de resina y masterbatch pesados para el primer lote" },
      { id: "ext-emp", label: "Bolsas, etiquetas y trazabilidad listas en puesto de empaque" }
    ]
  },
  {
    id: "interno",
    titulo: "Interno · Máquina parada (SMED)",
    items: [
      { id: "int-loto", label: "Aplicar bloqueo y etiquetado (LOTO) y verificar energía cero" },
      { id: "int-montaje", label: "Desmontar molde/herramientas A y montar molde/herramientas B" },
      { id: "int-hmi", label: "Cargar parámetros HMI destino (tiempos, presiones, temperaturas)" },
      { id: "int-purga", label: "Ejecutar purga de cabezal / verificación de horno sin contaminación" }
    ]
  },
  {
    id: "liberacion",
    titulo: "Liberación · 1.ª pieza buena",
    items: [
      { id: "lib-vis", label: "Verificación visual (sin rebaba excesiva, manchas, haze ni deformación)" },
      { id: "lib-peso", label: "Peso de envase dentro de estándar / tolerancia" },
      { id: "lib-cuello", label: "Prueba de cuello, cierre / tapa y hermeticidad conforme" },
      { id: "lib-reg", label: "Registro de arranque y marcar SKU destino como activo en máquina" }
    ]
  }
];

function checkStorageKey(idA, idB) {
  return `${SMED_CHECK_PREFIX}${idA || "none"}__${idB || "none"}`;
}

function lastTimeStorageKey(layout, idA, idB) {
  return `${SMED_LAST_TIME_PREFIX}${normLayout(layout)}_${idA || "none"}__${idB || "none"}`;
}

function fmtStopwatch(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function renderDiffRows(items) {
  return items
    .map(
      (it) => `
      <div class="smed-diff-row">
        <div class="smed-diff-lbl">
          ${it.section ? `<span class="smed-sec-tag">${esc(it.section)}</span>` : ""}
          <span>${esc(it.label)}</span>
        </div>
        <div class="smed-diff-vals">
          <span class="smed-val-a">${esc(it.a)}</span>
          <span class="smed-arrow" aria-hidden="true">→</span>
          <span class="smed-val-b">${esc(it.b)}</span>
          ${it.delta ? `<span class="smed-delta">${esc(it.delta)}</span>` : ""}
        </div>
      </div>`
    )
    .join("");
}

function renderChecklistHtml(state) {
  return CHECKLIST_GROUPS.map(
    (g) => `
    <div class="smed-check-group">
      <h4>${esc(g.titulo)}</h4>
      ${g.items
        .map((it) => {
          const checked = Boolean(state[it.id]);
          return `
          <label class="smed-check-item${checked ? " is-done" : ""}">
            <input type="checkbox" data-smed-chk="${esc(it.id)}"${checked ? " checked" : ""}>
            <span>${esc(it.label)}</span>
          </label>`;
        })
        .join("")}
    </div>`
  ).join("");
}

// ---------------- Modal Comparador SMED ----------------
export function openSmedModal(fichaDestino, hmiDestino = {}, allFichas = []) {
  const layout = normLayout(fichaDestino?.layout);
  const machine = getMachine(layout);
  const sameMachine = (allFichas || []).filter(
    (x) => normLayout(x.layout) === layout && x.id !== fichaDestino.id
  );
  const active = getActiveSkuForMachine(layout);
  let selectedA =
    (active && sameMachine.find((x) => x.id === active.id)) || sameMachine[0] || null;

  let timerId = null;
  let startedAt = null;
  let elapsedMs = 0;

  const stopTimerInterval = () => {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const optionsHtml = sameMachine.length
    ? sameMachine
        .map(
          (x) =>
            `<option value="${esc(x.id)}"${selectedA && x.id === selectedA.id ? " selected" : ""}>${esc(x.sku)} · ${esc(x.desc || "Sin descripción")}${active && active.id === x.id ? " (EN PRODUCCIÓN)" : ""}</option>`
        )
        .join("")
    : `<option value="">Sin otros SKUs en esta máquina</option>`;

  const ov = openModal({
    id: "smed-modal",
    container: "#ovbox",
    backdropSelector: "#smed-ov",
    initialFocus: "#smed-select-a",
    onClose: () => stopTimerInterval(),
    html: `
      <div class="ov smed-ov" id="smed-ov" role="dialog" aria-modal="true" aria-labelledby="smed-title">
        <div class="smed-modal">
          <div class="smed-header">
            <div>
              <span class="sk-tag">${esc(fichaDestino.maquina || machine?.label || layout.toUpperCase())} · SMED</span>
              <h2 id="smed-title">Cambio de formato → ${esc(fichaDestino.sku)}</h2>
              <p class="smed-sub">${esc(fichaDestino.desc || "Envase destino")}</p>
            </div>
            <button class="btn ghost crono-close" id="smed-close" type="button" aria-label="Cerrar comparador SMED">✕</button>
          </div>

          <div class="smed-picker">
            <label for="smed-select-a">SKU actual en máquina (A)</label>
            <div class="smed-picker-row">
              <select id="smed-select-a"${sameMachine.length ? "" : " disabled"}>${optionsHtml}</select>
              <span class="smed-dest-pill">B: <b>${esc(fichaDestino.sku)}</b></span>
            </div>
          </div>

          <div class="smed-timer-bar" id="smed-timer-bar">
            <div class="smed-timer-readout">
              <small>Cronómetro SMED</small>
              <strong id="smed-clock">00:00</strong>
              <span id="smed-last-time" class="smed-last-time"></span>
            </div>
            <div class="smed-timer-actions">
              <button class="btn solid" id="smed-btn-start" type="button">Iniciar cambio</button>
              <button class="btn" id="smed-btn-done" type="button" disabled>1.ª pieza buena</button>
              <button class="btn ghost" id="smed-btn-reset" type="button">Reiniciar</button>
            </div>
          </div>

          <div id="smed-diff-body" class="smed-diff-body">
            <p class="smed-loading">Calculando diferencias...</p>
          </div>

          <div class="smed-checklist" id="smed-checklist"></div>
        </div>
      </div>`
  });
  if (!ov) return;

  $("#smed-close", ov)?.addEventListener("click", () => closeModal("smed-modal"));

  const diffBody = $("#smed-diff-body", ov);
  const checklistEl = $("#smed-checklist", ov);
  const clockEl = $("#smed-clock", ov);
  const lastTimeEl = $("#smed-last-time", ov);
  const btnStart = $("#smed-btn-start", ov);
  const btnDone = $("#smed-btn-done", ov);
  const btnReset = $("#smed-btn-reset", ov);

  const renderLastTime = () => {
    const saved = readJson(lastTimeStorageKey(layout, selectedA?.id, fichaDestino.id), null);
    if (saved && typeof saved.ms === "number") {
      const when = saved.ts ? new Date(saved.ts).toLocaleString("es-BO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
      lastTimeEl.textContent = `Último: ${fmtStopwatch(saved.ms)}${when ? ` (${when})` : ""}`;
    } else {
      lastTimeEl.textContent = "Sin registro previo para este par";
    }
  };

  const renderChecklist = () => {
    const key = checkStorageKey(selectedA?.id, fichaDestino.id);
    const state = readJson(key, {}) || {};
    const total = CHECKLIST_GROUPS.reduce((acc, g) => acc + g.items.length, 0);
    const done = Object.values(state).filter(Boolean).length;
    checklistEl.innerHTML = `
      <div class="smed-check-head">
        <h3>Checklist SMED</h3>
        <span class="smed-check-count" id="smed-check-count">${done}/${total} listos</span>
      </div>
      ${renderChecklistHtml(state)}`;

    checklistEl.querySelectorAll("[data-smed-chk]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const next = readJson(key, {}) || {};
        next[chk.dataset.smedChk] = chk.checked;
        writeJson(key, next);
        chk.closest(".smed-check-item")?.classList.toggle("is-done", chk.checked);
        const count = Object.values(next).filter(Boolean).length;
        const cntEl = $("#smed-check-count", ov);
        if (cntEl) cntEl.textContent = `${count}/${total} listos`;
      });
    });
  };

  const loadAndRenderDiff = async () => {
    renderLastTime();
    renderChecklist();

    if (!selectedA) {
      diffBody.innerHTML = `<p class="smed-empty">No hay otro SKU registrado en esta máquina para comparar. Puedes usar igualmente el checklist y el cronómetro de cambio de formato.</p>`;
      return;
    }

    diffBody.innerHTML = `<p class="smed-loading">Cargando parámetros HMI de ${esc(selectedA.sku)}…</p>`;
    let hmiA = {};
    try {
      hmiA = (await loadHmiRow(layout, selectedA.id)) || {};
    } catch (e) {
      hmiA = {};
    }

    const diff = computeSmedDiff(selectedA, hmiA, fichaDestino, hmiDestino || {});
    const totalChanges =
      diff.receta.length + diff.resina.length + diff.herramientas.length + diff.hmiParams.length;

    const purgeHtml = diff.requiresPurge
      ? `<div class="smed-purge-alert${diff.darkToLight ? " is-critical" : ""}" role="alert">
           <strong>${diff.darkToLight ? "⚠ ALERTA DE PURGA CRÍTICA: COLOR OSCURO → CLARO/NATURAL" : "⚠ ALERTA DE PURGA: CAMBIO DE RESINA / MASTERBATCH"}</strong>
           <span>De <b>${esc(diff.colorA)}</b> a <b>${esc(diff.colorB)}</b>. ${diff.darkToLight ? "Se recomienda purga extendida con resina natural y limpieza completa de tolva/boquilla antes de liberar la 1.ª pieza." : "Verificar purga de cabezal/tolva para evitar contaminación de color o mezcla de resinas."}</span>
         </div>`
      : "";

    const sectionHtml = (title, items, extraCls = "") =>
      items.length
        ? `<div class="smed-diff-group ${extraCls}">
             <h3>${esc(title)} <span class="smed-count-pill">${items.length}</span></h3>
             <div class="smed-diff-list">${renderDiffRows(items)}</div>
           </div>`
        : "";

    if (totalChanges === 0) {
      diffBody.innerHTML = `${purgeHtml}<div class="smed-empty">Sin diferencias detectadas entre <b>${esc(selectedA.sku)}</b> y <b>${esc(fichaDestino.sku)}</b> en los datos cargados.</div>`;
      return;
    }

    diffBody.innerHTML = `
      ${purgeHtml}
      <div class="smed-summary-bar">Mostrando solo lo que cambia: <b>${totalChanges}</b> diferencia${totalChanges === 1 ? "" : "s"}</div>
      ${sectionHtml("1. Receta y Empaque", diff.receta)}
      ${sectionHtml("2. Resina y Color", diff.resina, diff.requiresPurge ? "is-purge" : "")}
      ${sectionHtml("3. Herramientas de Cabezal y Agujas L/R", diff.herramientas)}
      ${sectionHtml("4. Parámetros HMI", diff.hmiParams)}`;
  };

  $("#smed-select-a", ov)?.addEventListener("change", (e) => {
    const id = e.target.value;
    selectedA = sameMachine.find((x) => x.id === id) || null;
    loadAndRenderDiff();
  });

  // Cronómetro SMED
  btnStart?.addEventListener("click", () => {
    if (timerId) return;
    startedAt = Date.now() - elapsedMs;
    btnStart.disabled = true;
    btnDone.disabled = false;
    timerId = setInterval(() => {
      elapsedMs = Date.now() - startedAt;
      clockEl.textContent = fmtStopwatch(elapsedMs);
    }, 250);
  });

  btnDone?.addEventListener("click", () => {
    if (startedAt) {
      elapsedMs = Date.now() - startedAt;
      clockEl.textContent = fmtStopwatch(elapsedMs);
    }
    stopTimerInterval();
    btnStart.disabled = false;
    btnDone.disabled = true;
    writeJson(lastTimeStorageKey(layout, selectedA?.id, fichaDestino.id), {
      ms: elapsedMs,
      ts: Date.now(),
      from: selectedA?.sku || "",
      to: fichaDestino.sku || ""
    });
    renderLastTime();
    toast(`Cambio SMED registrado: ${fmtStopwatch(elapsedMs)}`);
  });

  btnReset?.addEventListener("click", () => {
    stopTimerInterval();
    startedAt = null;
    elapsedMs = 0;
    clockEl.textContent = "00:00";
    btnStart.disabled = false;
    btnDone.disabled = true;
  });

  loadAndRenderDiff();
}

function resolveProceso(f, procesoOrCaps) {
  if (typeof procesoOrCaps === "string" && procesoOrCaps.trim()) {
    return procesoOrCaps.trim().toLowerCase();
  }
  if (procesoOrCaps && typeof procesoOrCaps === "object" && procesoOrCaps.processType) {
    return String(procesoOrCaps.processType).trim().toLowerCase();
  }
  if (procesoOrCaps === true) return "pet";
  return getMachineCapabilities(f?.layout).processType || "pead";
}

// ---------------- Panel Seguridad (EPP / LOTO) y Troubleshooting ----------------
export function renderSafetyAndTroubleshooting(f, procesoOrCaps) {
  const proceso = resolveProceso(f, procesoOrCaps);
  const guias = getGuiasPlanta(proceso);

  const eppHtml = guias.epp
    .map(
      (item) =>
        `<span class="epp-chip"><span aria-hidden="true">${esc(item.icon)}</span> ${esc(item.label)}</span>`
    )
    .join("");

  const pasosHtml = guias.loto.pasos.map((p) => `<li>${esc(p)}</li>`).join("");

  const troubleHtml = guias.troubleshooting
    .map(
      (t) => `
      <div class="trouble-item">
        <div class="trouble-title">${esc(t.defecto)}</div>
        <div class="trouble-row"><b>Causa:</b> ${esc(t.causa)}</div>
        <div class="trouble-row"><b>HMI:</b> <span>${esc(t.parametroHmi)}</span></div>
        <div class="trouble-row"><b>Acción:</b> ${esc(t.accion)}</div>
      </div>`
    )
    .join("");

  return `
    <details class="safety-panel" data-no-export="true">
      <summary>
        <span>🛡️ ${esc(guias.titulo)}</span>
        <span class="safety-hint">EPP · LOTO · Diagnóstico rápido</span>
      </summary>
      <div class="safety-body">
        <div class="epp-section">
          <h3>EPP obligatorio</h3>
          <div class="epp-row">${eppHtml}</div>
        </div>

        <div class="loto-banner" role="note">
          <strong>⚠ ${esc(guias.loto.titulo)}</strong>
          <p>${esc(guias.loto.advertencia)}</p>
          <ol>${pasosHtml}</ol>
        </div>

        <div class="trouble-section">
          <h3>Diagnóstico rápido de defectos</h3>
          <div class="trouble-grid">${troubleHtml}</div>
        </div>
      </div>
    </details>`;
}
