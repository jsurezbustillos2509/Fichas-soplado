import {
  URL_RECETAS,
  HMI_URLS,
  GITHUB_RAW_BASE,
  IMG_ENVASES_DIR,
  getMachineCapabilities
} from "./config.js";
import { idbGet, idbSet } from "./storage-idb.js";

const CACHE_RECETAS_KEY = "fp-cache-recetas-v2";
const CACHE_HMI_PREFIX = "fp-cache-hmi-v2-";
const FLAG_RECETAS_KEY = "fp-flag-recetas-v2";
const FLAG_HMI_PREFIX = "fp-flag-hmi-v2-";
const PENDING_MUTATIONS_KEY = "fp-pending-mutations-v2";
const PENDING_SYNC_TTL_MS = 6 * 60 * 1000;
const FETCH_TIMEOUT_MS = 9000;
const HMI_STALE_MS = 10 * 60 * 1000;

const RECENT_KEY = "fp-recent-v2";
const MAX_RECENT = 6;

const EMPTY_PLACEHOLDERS = new Set([".", "-", "—", "n/a", "na", "sin dato"]);

// Conversores seguros de texto / número / booleano
function normalizeNumericStr(v) {
  const s = String(v ?? "").trim().replace(/\s+/g, "");
  if (!s) return "";
  if (s.includes(",") && s.includes(".")) {
    return s.lastIndexOf(",") > s.lastIndexOf(".")
      ? s.replace(/\./g, "").replace(/,/g, ".")
      : s.replace(/,/g, "");
  }
  if (s.includes(",")) {
    const parts = s.split(",");
    if (parts.length === 2) return `${parts[0]}.${parts[1]}`;
    const last = parts.pop();
    return `${parts.join("")}.${last}`;
  }
  return s;
}

export const toNum = (v, def = 0) => {
  if (v === null || v === undefined || String(v).trim() === "") return def;
  const parsed = Number(normalizeNumericStr(v));
  return Number.isFinite(parsed) ? parsed : def;
};

export const numOrNull = (v) => {
  if (v === null || v === undefined) return null;
  const raw = String(v).trim();
  if (!raw || EMPTY_PLACEHOLDERS.has(raw.toLowerCase())) return null;
  const parsed = Number(normalizeNumericStr(raw));
  return Number.isFinite(parsed) ? parsed : null;
};

export const strOrNull = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || EMPTY_PLACEHOLDERS.has(s.toLowerCase())) return null;
  return s;
};

export const toBool = (v) => {
  const s = String(v ?? "").trim().toUpperCase();
  return s === "TRUE" || s === "VERDADERO" || s === "1" || s === "SI" || s === "SÍ";
};

export function normalizeSearchText(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function buildLegacyId(sku) {
  const clean = String(sku || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean ? `sku-${clean}` : "";
}

export function buildCompositeId(sku, layout) {
  const legacy = buildLegacyId(sku);
  const lay = String(layout || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!legacy) return "";
  return lay ? `${legacy}--${lay}` : legacy;
}

export function normalizeCicloTipo(raw) {
  return /real/i.test(String(raw || "")) ? "Ciclo real" : "Ciclo estándar";
}

// ---------------- Normalización inteligente de fotos (Opción 1) ----------------
// Traduce automáticamente URLs antiguas de la raíz del repo y nombres sueltos
// a img/envases/<archivo> sin necesidad de editar BD_Fichas_Soplado.
const REPO_RAW_RE =
  /^https?:\/\/raw\.githubusercontent\.com\/jsurezbustillos2509\/Fichas-soplado\/[^/]+\/(?:img\/envases\/)?([^/?#]+)$/i;

export function extractFotoFilename(raw) {
  const s = strOrNull(raw);
  if (!s) return "";
  const match = s.match(REPO_RAW_RE);
  if (match) return decodeURIComponent(match[1]);
  if (/^https?:\/\//i.test(s)) return s;
  return s.replace(/^\/+/, "").replace(/^img\/envases\//i, "");
}

export function buildCanonicalFotoUrl(raw) {
  const file = extractFotoFilename(raw);
  if (!file) return "";
  if (/^https?:\/\//i.test(file)) return file;
  return GITHUB_RAW_BASE + file;
}

export function resolveFotoUrl(raw) {
  const s = strOrNull(raw);
  if (!s) return { src: "", fallback: "", filename: "", isRepo: false };

  const match = s.match(REPO_RAW_RE);
  if (match) {
    const file = decodeURIComponent(match[1]);
    return {
      src: `${IMG_ENVASES_DIR}${file}`,
      fallback: `${GITHUB_RAW_BASE}${file}`,
      filename: file,
      isRepo: true
    };
  }

  if (/^https?:\/\//i.test(s)) {
    return { src: s, fallback: "", filename: s, isRepo: false };
  }

  const file = s.replace(/^\/+/, "").replace(/^img\/envases\//i, "");
  if (!file) return { src: "", fallback: "", filename: "", isRepo: false };

  return {
    src: `${IMG_ENVASES_DIR}${file}`,
    fallback: `${GITHUB_RAW_BASE}${file}`,
    filename: file,
    isRepo: true
  };
}

// ---------------- Descarga CSV & Caché resiliente ----------------
async function fetchCsv(url) {
  if (typeof window === "undefined" || !window.Papa || typeof window.Papa.parse !== "function") {
    throw new Error("La librería CSV (PapaParse) no se cargó correctamente. Recarga la página o verifica tu conexión.");
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;

  let res;
  try {
    res = await fetch(url, controller ? { signal: controller.signal } : undefined);
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error("Tiempo de espera agotado al descargar datos (9 s).");
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!res || !res.ok) {
    const status = res ? `${res.status} ${res.statusText || ""}`.trim() : "sin respuesta";
    throw new Error(`Error al descargar CSV (${status}).`);
  }

  const csvText = await res.text();
  const parsed = window.Papa.parse(csvText, {
    header: true,
    skipEmptyLines: true
  });

  const errors = Array.isArray(parsed && parsed.errors) ? parsed.errors : [];
  const data = Array.isArray(parsed && parsed.data) ? parsed.data : [];

  if (errors.length > 0 && data.length === 0) {
    const first = errors[0];
    throw new Error(`Error al procesar CSV: ${first.message || first.code || "formato inválido"}`);
  }

  return data;
}

function readStorageJson(key) {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function writeStorageJson(key, value) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

function readFlag(key) {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(key) === "1";
  } catch (e) {
    return false;
  }
}

function writeFlag(key) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, "1");
  } catch (e) {}
}

async function readTableCache(key, flagKey) {
  try {
    const idbVal = await idbGet(key);
    if (idbVal && Array.isArray(idbVal.rows)) {
      if (flagKey && idbVal.rows.length > 0) writeFlag(flagKey);
      return idbVal;
    }
  } catch (e) {}

  // Fallback de lectura desde localStorage legacy + migración silenciosa a IDB
  const legacy = readStorageJson(key);
  if (legacy && Array.isArray(legacy.rows)) {
    if (flagKey && legacy.rows.length > 0) writeFlag(flagKey);
    idbSet(key, legacy).catch(() => {});
    return legacy;
  }

  return null;
}

async function writeTableCache(key, flagKey, payload) {
  if (flagKey && Array.isArray(payload.rows) && payload.rows.length > 0) {
    writeFlag(flagKey);
  }
  await idbSet(key, payload);
}

let recetasCache = null;
let recetasRawSig = "";
let recetasRawById = new Map();
const hmiCache = new Map();
const hmiUpdatedAt = new Map();
const localHmiRows = new Map();
const localHmiMeta = new Map(); // id -> { layout, pendingSyncUntil }
const localRecetaRows = new Map(); // id -> { row, pendingSyncUntil }
let pendingHydratedPromise = null;
let syncMeta = { source: "idle", updatedAt: null, syncing: false };
const syncListeners = new Set();

function pruneExpiredPending(now = Date.now()) {
  let changed = false;
  for (const [id, entry] of localRecetaRows.entries()) {
    if (!entry || entry.pendingSyncUntil <= now) {
      localRecetaRows.delete(id);
      changed = true;
    }
  }
  for (const [id, meta] of localHmiMeta.entries()) {
    if (!meta || meta.pendingSyncUntil <= now) {
      localHmiMeta.delete(id);
      localHmiRows.delete(id);
      changed = true;
    }
  }
  return changed;
}

function hydratePendingMutations() {
  if (pendingHydratedPromise) return pendingHydratedPromise;
  pendingHydratedPromise = (async () => {
    try {
      const stored = await idbGet(PENDING_MUTATIONS_KEY);
      const now = Date.now();
      if (!stored || typeof stored !== "object") return;

      if (stored.recetas && typeof stored.recetas === "object") {
        for (const [id, entry] of Object.entries(stored.recetas)) {
          if (entry && entry.row && entry.pendingSyncUntil > now && !localRecetaRows.has(id)) {
            localRecetaRows.set(id, entry);
          }
        }
      }
      if (stored.hmi && typeof stored.hmi === "object") {
        for (const [id, entry] of Object.entries(stored.hmi)) {
          if (entry && entry.row && entry.pendingSyncUntil > now && !localHmiRows.has(id)) {
            localHmiRows.set(id, entry.row);
            localHmiMeta.set(id, {
              layout: String(entry.layout || "").trim().toLowerCase(),
              pendingSyncUntil: entry.pendingSyncUntil
            });
          }
        }
      }
    } catch (e) {}
  })();
  return pendingHydratedPromise;
}

function persistPendingMutations() {
  pruneExpiredPending();
  const recetasObj = {};
  for (const [id, entry] of localRecetaRows.entries()) {
    recetasObj[id] = entry;
  }
  const hmiObj = {};
  for (const [id, row] of localHmiRows.entries()) {
    const meta = localHmiMeta.get(id);
    if (meta && meta.pendingSyncUntil > Date.now()) {
      hmiObj[id] = {
        row,
        layout: meta.layout || "",
        pendingSyncUntil: meta.pendingSyncUntil
      };
    }
  }
  return idbSet(PENDING_MUTATIONS_KEY, { recetas: recetasObj, hmi: hmiObj }).catch(() => {});
}

function mergePendingRecetas(rows, now = Date.now()) {
  if (localRecetaRows.size === 0) return rows;
  const result = rows.slice();
  const indexById = new Map(result.map((r, i) => [String(r.id).trim(), i]));
  for (const [id, entry] of localRecetaRows.entries()) {
    if (!entry || !entry.row || entry.pendingSyncUntil <= now) continue;
    const idx = indexById.get(id);
    if (idx !== undefined) {
      result[idx] = entry.row;
    } else {
      indexById.set(id, result.length);
      result.push(entry.row);
    }
  }
  return result;
}

function mergePendingHmi(layoutKey, rows, now = Date.now()) {
  if (localHmiRows.size === 0) return rows;
  const result = rows.slice();
  const indexById = new Map(result.map((r, i) => [String(r.id).trim(), i]));
  for (const [id, row] of localHmiRows.entries()) {
    const meta = localHmiMeta.get(id);
    if (!meta || meta.pendingSyncUntil <= now) continue;
    const matchesLayout = !meta.layout || meta.layout === layoutKey || indexById.has(id);
    if (!matchesLayout) continue;
    const idx = indexById.get(id);
    if (idx !== undefined) {
      result[idx] = row;
    } else if (meta.layout === layoutKey) {
      indexById.set(id, result.length);
      result.push(row);
    }
  }
  return result;
}

export function getSyncMeta() {
  return { ...syncMeta };
}

export function onSyncUpdate(cb) {
  syncListeners.add(cb);
  return () => syncListeners.delete(cb);
}

function emitSync(updatedRecetas = false) {
  syncListeners.forEach((cb) => {
    try { cb({ ...syncMeta, updatedRecetas, fichas: recetasCache }); } catch (e) {}
  });
}

function parseActivo(v) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!s || EMPTY_PLACEHOLDERS.has(s.toLowerCase())) return true;
  if (
    s === "FALSE" ||
    s === "FALSO" ||
    s === "0" ||
    s === "NO" ||
    s === "INACTIVO" ||
    s === "ARCHIVADO" ||
    s === "ARCHIVADA"
  ) {
    return false;
  }
  return true;
}

export function resolveFichaByHash(fichas, hash) {
  const target = String(hash || "").trim();
  if (!target || !Array.isArray(fichas)) return null;

  const exact = fichas.find((f) => f && f.id === target);
  if (exact) return exact;

  const legacyMatches = fichas.filter(
    (f) => f && (f.legacyId === target || buildLegacyId(f.sku) === target)
  );
  if (legacyMatches.length === 0) return null;

  legacyMatches.sort((a, b) => {
    const aAct = a.activo !== false ? 0 : 1;
    const bAct = b.activo !== false ? 0 : 1;
    if (aAct !== bAct) return aAct - bAct;
    const aPri = a.prioridad === "principal" ? 0 : 1;
    const bPri = b.prioridad === "principal" ? 0 : 1;
    return aPri - bPri;
  });
  return legacyMatches[0] || null;
}

function mapRecetaRow(r) {
  const fotoMeta = resolveFotoUrl(r.foto);
  const sku = String(r.sku || "").trim();
  const layout = String(r.layout || "").trim().toLowerCase();
  const legacyId = strOrNull(r.legacy_id) || buildLegacyId(sku);
  const prioridadRaw = String(r.prioridad || "").trim().toLowerCase();
  const prioridad = prioridadRaw === "respaldo" ? "respaldo" : "principal";
  const activo = parseActivo(r.activo);

  const mapped = {
    id: String(r.id || "").trim(),
    legacyId,
    layout,
    sku,
    desc: strOrNull(r.desc) || "",
    maquina: String(r.maquina || "").trim(),
    hmi: String(r.hmi || "").trim(),
    prioridad,
    activo,
    enProduccion: toBool(r.en_produccion),
    ciclo: numOrNull(r.ciclo),
    cicloTipo: normalizeCicloTipo(r.cicloTipo),
    moldes: numOrNull(r.moldes),
    cavidades: numOrNull(r.cavidades),
    pesoG: numOrNull(r.pesoG),
    bolsas: numOrNull(r.bolsas),
    bolsasPeriodo: strOrNull(r.bolsasPeriodo),
    envasesPorBolsa: numOrNull(r.envases_por_bolsa),
    foto: fotoMeta.src,
    fotoFallback: fotoMeta.fallback,
    fotoFilename: fotoMeta.filename,
    fotoRaw: String(r.foto || "").trim(),
    fecha: String(r.fecha || "").trim(),
    version: String(r.version || "1.0").trim(),
    unidad: {
      factor: toNum(r.unidad_factor, 0.1),
      confirmada: toBool(r.unidad_confirmada)
    },
    leyenda: r.leyenda
      ? String(r.leyenda).split("|").map((t) => t.trim()).filter((t) => t && !EMPTY_PLACEHOLDERS.has(t.toLowerCase()))
      : [],
    observaciones: strOrNull(r.observaciones),
    preparada: {
      mp1: {
        nombre: strOrNull(r.mp1_nombre),
        codigo: strOrNull(r.mp1_codigo),
        kg: numOrNull(r.mp1_kg)
      },
      mp2: {
        nombre: strOrNull(r.mp2_nombre),
        codigo: strOrNull(r.mp2_codigo),
        kg: numOrNull(r.mp2_kg)
      },
      master: {
        nombre: strOrNull(r.master_nombre),
        codigo: strOrNull(r.master_codigo),
        gr: numOrNull(r.master_gr)
      },
      molido: {
        minKg: numOrNull(r.molido_min_kg),
        maxKg: numOrNull(r.molido_max_kg)
      }
    },
    tolerancias: {
      pesoMinG: numOrNull(r.peso_min_g),
      pesoMaxG: numOrNull(r.peso_max_g),
      pesoBrutoG: numOrNull(r.peso_bruto_g),
      tempTolC: numOrNull(r.temp_tol_c) ?? 3,
      variadorAMin: numOrNull(r.variador_a_min),
      variadorAMax: numOrNull(r.variador_a_max)
    }
  };

  mapped._search = normalizeSearchText([
    mapped.sku,
    mapped.desc,
    mapped.maquina,
    mapped.layout,
    mapped.observaciones,
    mapped.preparada.mp1.nombre,
    mapped.preparada.mp1.codigo,
    mapped.preparada.mp2.nombre,
    mapped.preparada.mp2.codigo,
    mapped.preparada.master.nombre,
    mapped.preparada.master.codigo
  ].filter(Boolean).join(" "));

  mapped._missing = getMissingFields(mapped);
  return mapped;
}

// ---------------- Completitud y campos faltantes ----------------
const HMI_META_KEYS = new Set(["id", "sku", "maquina", "layout"]);

export function countHmiParams(row) {
  if (!row || typeof row !== "object") return 0;
  let count = 0;
  for (const [k, v] of Object.entries(row)) {
    if (HMI_META_KEYS.has(k.trim().toLowerCase())) continue;
    if (strOrNull(v) !== null) count++;
  }
  return count;
}

function findHmiInMap(map, id, legacyId, sku) {
  if (!map || typeof map.get !== "function") return null;
  const candidates = [id, legacyId, buildLegacyId(sku)].filter(Boolean);
  for (const cand of candidates) {
    if (map.has(cand)) return map.get(cand);
  }
  return null;
}

function getCachedHmiState(layout, id, legacyId, sku) {
  const candidates = [id, legacyId, buildLegacyId(sku)].filter(Boolean);
  for (const cand of candidates) {
    if (localHmiRows.has(cand)) {
      return { loaded: true, nonEmpty: true, row: localHmiRows.get(cand) };
    }
  }
  const key = String(layout || "").trim().toLowerCase();
  if (!key) return { loaded: false, nonEmpty: false, row: null };
  if (hmiCache.has(key)) {
    const map = hmiCache.get(key);
    return {
      loaded: true,
      nonEmpty: map.size > 0,
      row: findHmiInMap(map, id, legacyId, sku)
    };
  }
  const stored = readStorageJson(CACHE_HMI_PREFIX + key);
  if (stored && Array.isArray(stored.rows)) {
    const map = new Map(stored.rows.map((r) => [String(r.id).trim(), r]));
    hmiCache.set(key, map);
    return {
      loaded: true,
      nonEmpty: map.size > 0,
      row: findHmiInMap(map, id, legacyId, sku)
    };
  }
  return { loaded: false, nonEmpty: false, row: null };
}

export function getMissingFields(f, hmiRow) {
  const caps = getMachineCapabilities(f?.layout);
  const hasCiclo = caps ? caps.hasCiclo !== false : true;
  const hasMolinero = caps ? caps.hasMolinero !== false : true;
  const missing = [];
  if (!f.maquina) missing.push("Máquina");
  if (!f.desc) missing.push("Descripción");
  if (hasCiclo && (f.ciclo === null || f.ciclo <= 0)) missing.push("Ciclo");
  if (f.moldes === null || f.moldes <= 0) missing.push("Moldes");
  if (f.cavidades === null || f.cavidades <= 0) missing.push("Cavidades");
  if (f.pesoG === null || f.pesoG <= 0) missing.push("Peso");
  if (f.envasesPorBolsa === null || f.envasesPorBolsa <= 0) missing.push("Env/bolsa");
  if (!f.foto) missing.push("Foto");
  if (hasMolinero && (f.preparada?.mp1?.kg === null || f.preparada?.mp1?.kg <= 0)) missing.push("MP1");

  if (hmiRow !== undefined) {
    if (countHmiParams(hmiRow) === 0) missing.push("Parámetros HMI");
  } else {
    const cached = getCachedHmiState(f.layout, f.id, f.legacyId, f.sku);
    if (cached.loaded && cached.nonEmpty && countHmiParams(cached.row) === 0) {
      missing.push("Parámetros HMI");
    }
  }
  return missing;
}

export function recomputeMissingFields() {
  if (!Array.isArray(recetasCache)) return false;
  let changed = false;
  for (const f of recetasCache) {
    if (!f) continue;
    const prev = Array.isArray(f._missing) ? f._missing.join("|") : "";
    const nextArr = getMissingFields(f);
    const next = nextArr.join("|");
    if (prev !== next) {
      f._missing = nextArr;
      changed = true;
    }
  }
  return changed;
}

export function isFichaIncompleta(f, hmiRow) {
  return getMissingFields(f, hmiRow).length > 0;
}

export function hasRecetasCache() {
  if (recetasCache && recetasCache.length > 0) return true;
  if (readFlag(FLAG_RECETAS_KEY)) return true;
  const stored = readStorageJson(CACHE_RECETAS_KEY);
  return Boolean(stored && Array.isArray(stored.rows) && stored.rows.length > 0);
}

export function hasHmiCache(layout, id) {
  if (id && localHmiRows.has(id)) return true;
  const key = String(layout || "").trim().toLowerCase();
  if (!key) return false;
  if (hmiCache.has(key)) return true;
  if (readFlag(FLAG_HMI_PREFIX + key)) return true;
  const stored = readStorageJson(CACHE_HMI_PREFIX + key);
  return Boolean(stored && Array.isArray(stored.rows));
}

// ---------------- Mutaciones locales inmediatas ----------------
export function addRecetaLocal(rawReceta, rawHmi) {
  const mapped = mapRecetaRow(rawReceta);
  const until = Date.now() + PENDING_SYNC_TTL_MS;

  if (mapped.id) {
    const rawRow = { ...rawReceta, id: mapped.id };
    localRecetaRows.set(mapped.id, { row: rawRow, pendingSyncUntil: until });
    recetasRawById.set(mapped.id, rawRow);
  }
  if (recetasCache) {
    const existingIdx = recetasCache.findIndex((x) => x.id === mapped.id);
    if (existingIdx !== -1) recetasCache[existingIdx] = mapped;
    else recetasCache.push(mapped);
    writeFlag(FLAG_RECETAS_KEY);
  }
  if (rawHmi && mapped.id) {
    localHmiRows.set(mapped.id, rawHmi);
    localHmiMeta.set(mapped.id, { layout: mapped.layout, pendingSyncUntil: until });
    writeFlag(FLAG_HMI_PREFIX + mapped.layout);
  }
  persistPendingMutations();
  return mapped;
}

export function updateRecetaLocal(rawReceta, rawHmi) {
  const mapped = mapRecetaRow(rawReceta);
  const until = Date.now() + PENDING_SYNC_TTL_MS;

  if (mapped.id) {
    const rawRow = { ...rawReceta, id: mapped.id };
    localRecetaRows.set(mapped.id, { row: rawRow, pendingSyncUntil: until });
    recetasRawById.set(mapped.id, rawRow);
  }
  if (recetasCache) {
    const idx = recetasCache.findIndex((x) => x.id === mapped.id);
    if (idx !== -1) recetasCache[idx] = mapped;
    else recetasCache.push(mapped);
  }
  if (rawHmi && mapped.id) {
    localHmiRows.set(mapped.id, rawHmi);
    localHmiMeta.set(mapped.id, { layout: mapped.layout, pendingSyncUntil: until });
  }
  persistPendingMutations();
  return mapped;
}

function mappedToRawRow(m) {
  return {
    id: m.id,
    legacy_id: m.legacyId || buildLegacyId(m.sku),
    layout: m.layout,
    sku: m.sku,
    desc: m.desc,
    maquina: m.maquina,
    hmi: m.hmi,
    ciclo: m.ciclo ?? "",
    cicloTipo: m.cicloTipo,
    moldes: m.moldes ?? "",
    cavidades: m.cavidades ?? "",
    pesoG: m.pesoG ?? "",
    bolsas: m.bolsas ?? "",
    bolsasPeriodo: m.bolsasPeriodo ?? "",
    envases_por_bolsa: m.envasesPorBolsa ?? "",
    foto: m.fotoRaw || m.foto || "",
    fecha: m.fecha,
    version: m.version,
    unidad_factor: m.unidad?.factor ?? 0.1,
    unidad_confirmada: m.unidad?.confirmada ? "TRUE" : "FALSE",
    leyenda: Array.isArray(m.leyenda) ? m.leyenda.join(" | ") : "",
    observaciones: m.observaciones || "",
    mp1_nombre: m.preparada?.mp1?.nombre || "",
    mp1_codigo: m.preparada?.mp1?.codigo || "",
    mp1_kg: m.preparada?.mp1?.kg ?? "",
    mp2_nombre: m.preparada?.mp2?.nombre || "",
    mp2_codigo: m.preparada?.mp2?.codigo || "",
    mp2_kg: m.preparada?.mp2?.kg ?? "",
    master_nombre: m.preparada?.master?.nombre || "",
    master_codigo: m.preparada?.master?.codigo || "",
    master_gr: m.preparada?.master?.gr ?? "",
    molido_min_kg: m.preparada?.molido?.minKg ?? "",
    molido_max_kg: m.preparada?.molido?.maxKg ?? "",
    peso_min_g: m.tolerancias?.pesoMinG ?? "",
    peso_max_g: m.tolerancias?.pesoMaxG ?? "",
    peso_bruto_g: m.tolerancias?.pesoBrutoG ?? "",
    temp_tol_c: m.tolerancias?.tempTolC ?? "",
    variador_a_min: m.tolerancias?.variadorAMin ?? "",
    variador_a_max: m.tolerancias?.variadorAMax ?? "",
    prioridad: m.prioridad || "principal",
    activo: m.activo === false ? "FALSE" : "TRUE",
    en_produccion: m.enProduccion ? "TRUE" : "FALSE"
  };
}

export function archiveRecetaLocal(id) {
  const targetId = String(id || "").trim();
  if (!targetId) return null;

  const until = Date.now() + PENDING_SYNC_TTL_MS;
  const pendingEntry = localRecetaRows.get(targetId);
  const existingRaw = (pendingEntry && pendingEntry.row) || recetasRawById.get(targetId) || null;
  const existingMapped = recetasCache ? recetasCache.find((x) => x.id === targetId) : null;

  let archivedRaw;
  if (existingRaw) {
    archivedRaw = { ...existingRaw, id: targetId, activo: "FALSE" };
  } else if (existingMapped) {
    archivedRaw = { ...mappedToRawRow(existingMapped), activo: "FALSE" };
  } else {
    return null;
  }

  const mapped = mapRecetaRow(archivedRaw);
  localRecetaRows.set(targetId, { row: archivedRaw, pendingSyncUntil: until });
  recetasRawById.set(targetId, archivedRaw);

  if (recetasCache) {
    const idx = recetasCache.findIndex((x) => x.id === targetId);
    if (idx !== -1) recetasCache[idx] = mapped;
    else recetasCache.push(mapped);
  }

  persistPendingMutations();
  return mapped;
}

export function setEnProduccionLocal(layout, fichaOrNull) {
  const layKey = String(layout || fichaOrNull?.layout || "").trim().toLowerCase();
  if (!layKey) return { replaced: null };

  const targetId = fichaOrNull && fichaOrNull.id ? String(fichaOrNull.id).trim() : null;
  const until = Date.now() + PENDING_SYNC_TTL_MS;
  let replaced = null;

  if (Array.isArray(recetasCache)) {
    for (const f of recetasCache) {
      if (!f || String(f.layout || "").trim().toLowerCase() !== layKey) continue;
      const shouldBeActive = Boolean(targetId && f.id === targetId);
      if (f.enProduccion && !shouldBeActive) {
        replaced = { id: f.id, sku: f.sku, layout: layKey };
      }
      if (Boolean(f.enProduccion) !== shouldBeActive) {
        f.enProduccion = shouldBeActive;
        const pendingEntry = localRecetaRows.get(f.id);
        const baseRaw = (pendingEntry && pendingEntry.row) || recetasRawById.get(f.id) || mappedToRawRow(f);
        const nextRaw = { ...baseRaw, id: f.id, en_produccion: shouldBeActive ? "TRUE" : "FALSE" };
        localRecetaRows.set(f.id, { row: nextRaw, pendingSyncUntil: until });
        recetasRawById.set(f.id, nextRaw);
      }
    }
  } else if (targetId) {
    const pendingEntry = localRecetaRows.get(targetId);
    const baseRaw = (pendingEntry && pendingEntry.row) || recetasRawById.get(targetId);
    if (baseRaw) {
      const nextRaw = { ...baseRaw, id: targetId, en_produccion: "TRUE" };
      localRecetaRows.set(targetId, { row: nextRaw, pendingSyncUntil: until });
      recetasRawById.set(targetId, nextRaw);
    }
  }

  persistPendingMutations();
  return { replaced };
}

export function applyEnProduccionMap(activeByLayout) {
  if (!activeByLayout || typeof activeByLayout !== "object") return false;
  if (!Array.isArray(recetasCache)) return false;

  const normalized = {};
  for (const [k, v] of Object.entries(activeByLayout)) {
    const lay = String(k || "").trim().toLowerCase();
    if (!lay) continue;
    normalized[lay] = v && v.id ? String(v.id).trim() : null;
  }

  let changed = false;
  for (const f of recetasCache) {
    if (!f) continue;
    const lay = String(f.layout || "").trim().toLowerCase();
    const activeId = Object.prototype.hasOwnProperty.call(normalized, lay) ? normalized[lay] : null;
    const nextFlag = Boolean(activeId && f.id === activeId);
    if (Boolean(f.enProduccion) !== nextFlag) {
      f.enProduccion = nextFlag;
      changed = true;
    }
  }
  return changed;
}

// ---------------- Carga RECETAS (stale-while-revalidate) ----------------
async function fetchAndStoreRecetas() {
  syncMeta.syncing = true;
  emitSync(false);
  try {
    await hydratePendingMutations();
    const rows = await fetchCsv(URL_RECETAS);
    const now = Date.now();
    const liveRows = rows.filter((r) => r.id && String(r.id).trim() !== "");
    const expiredChanged = pruneExpiredPending(now);
    const validRows = mergePendingRecetas(liveRows, now);
    const nextSig = JSON.stringify(validRows);
    const changed = Boolean(recetasCache && nextSig !== recetasRawSig);
    recetasRawSig = nextSig;
    recetasRawById = new Map(validRows.map((r) => [String(r.id).trim(), r]));
    recetasCache = validRows.map(mapRecetaRow);
    await writeTableCache(CACHE_RECETAS_KEY, FLAG_RECETAS_KEY, { rows: validRows, updatedAt: now });
    if (expiredChanged) persistPendingMutations();
    syncMeta = { source: "live", updatedAt: now, syncing: false };
    emitSync(changed);
    return recetasCache;
  } catch (err) {
    syncMeta = { ...syncMeta, syncing: false };
    emitSync(false);
    throw err;
  }
}

export async function loadRecetas({ force = false } = {}) {
  await hydratePendingMutations();
  if (!force && recetasCache) return recetasCache;

  if (!force) {
    const stored = await readTableCache(CACHE_RECETAS_KEY, FLAG_RECETAS_KEY);
    if (stored && Array.isArray(stored.rows) && stored.rows.length > 0) {
      const merged = mergePendingRecetas(stored.rows, Date.now());
      recetasRawSig = JSON.stringify(merged);
      recetasRawById = new Map(merged.map((r) => [String(r.id).trim(), r]));
      recetasCache = merged.map(mapRecetaRow);
      syncMeta = { source: "cache", updatedAt: stored.updatedAt || null, syncing: false };
      // Refresco silencioso en segundo plano para señal débil en planta
      fetchAndStoreRecetas().catch(() => {});
      return recetasCache;
    }
  }

  return fetchAndStoreRecetas();
}

// ---------------- Carga bajo demanda de hojas HMI ----------------
async function fetchAndStoreHmi(layoutKey, url) {
  await hydratePendingMutations();
  const rows = await fetchCsv(url);
  const now = Date.now();
  const liveRows = rows.filter((r) => r.id && String(r.id).trim() !== "");
  const validRows = mergePendingHmi(layoutKey, liveRows, now);
  const map = new Map(validRows.map((r) => [String(r.id).trim(), r]));
  hmiCache.set(layoutKey, map);
  hmiUpdatedAt.set(layoutKey, now);
  await writeTableCache(CACHE_HMI_PREFIX + layoutKey, FLAG_HMI_PREFIX + layoutKey, {
    rows: validRows,
    updatedAt: now
  });
  return map;
}

export async function loadHmiRow(layout, id, { force = false } = {}) {
  await hydratePendingMutations();
  if (!force && localHmiRows.has(id)) return localHmiRows.get(id);

  const key = String(layout || "").trim().toLowerCase();
  const url = HMI_URLS[key];
  if (!url) return null;

  if (!force && hmiCache.has(key)) {
    return hmiCache.get(key).get(id) || {};
  }

  if (!force) {
    const stored = await readTableCache(CACHE_HMI_PREFIX + key, FLAG_HMI_PREFIX + key);
    if (stored && Array.isArray(stored.rows)) {
      const merged = mergePendingHmi(key, stored.rows, Date.now());
      const map = new Map(merged.map((r) => [String(r.id).trim(), r]));
      hmiCache.set(key, map);
      if (stored.updatedAt) hmiUpdatedAt.set(key, stored.updatedAt);
      // Refresco silencioso en segundo plano para mantener datos al día sin bloquear
      fetchAndStoreHmi(key, url).catch(() => {});
      return map.get(id) || {};
    }
  }

  try {
    const map = await fetchAndStoreHmi(key, url);
    return map.get(id) || {};
  } catch (err) {
    const stored = await readTableCache(CACHE_HMI_PREFIX + key, FLAG_HMI_PREFIX + key);
    if (stored && Array.isArray(stored.rows)) {
      const merged = mergePendingHmi(key, stored.rows, Date.now());
      const map = new Map(merged.map((r) => [String(r.id).trim(), r]));
      hmiCache.set(key, map);
      if (stored.updatedAt) hmiUpdatedAt.set(key, stored.updatedAt);
      return map.get(id) || {};
    }
    throw err;
  }
}

export async function refreshAllData() {
  await hydratePendingMutations();
  const result = await loadRecetas({ force: true });
  hmiCache.clear();
  hmiUpdatedAt.clear();
  // Solo limpia mutaciones HMI ya expiradas; preserva ediciones recientes pendientes de propagar
  const expired = pruneExpiredPending(Date.now());
  if (expired) persistPendingMutations();
  return result;
}

export async function prefetchAllHmi() {
  const entries = Object.entries(HMI_URLS || {});
  const now = Date.now();
  for (const [rawKey, url] of entries) {
    const key = String(rawKey || "").trim().toLowerCase();
    if (!key || !url) continue;
    try {
      let updatedAt = hmiUpdatedAt.get(key) || 0;
      if (!updatedAt) {
        const stored = await readTableCache(CACHE_HMI_PREFIX + key, FLAG_HMI_PREFIX + key);
        if (stored && Array.isArray(stored.rows)) {
          updatedAt = stored.updatedAt || 0;
          if (!hmiCache.has(key)) {
            const merged = mergePendingHmi(key, stored.rows, Date.now());
            hmiCache.set(key, new Map(merged.map((r) => [String(r.id).trim(), r])));
          }
          if (updatedAt) hmiUpdatedAt.set(key, updatedAt);
        }
      }
      if (!updatedAt || now - updatedAt > HMI_STALE_MS) {
        await fetchAndStoreHmi(key, url);
      }
    } catch (e) {
      // Silencioso: prefetch en segundo plano nunca lanza errores al caller
    }
  }
  if (recomputeMissingFields()) {
    emitSync(true);
  }
}

// ---------------- SKUs recientes en este dispositivo ----------------
export function getRecentIds() {
  const list = readStorageJson(RECENT_KEY);
  return Array.isArray(list) ? list : [];
}

export function pushRecentId(id) {
  if (!id) return;
  const list = getRecentIds().filter((x) => x !== id);
  list.unshift(id);
  writeStorageJson(RECENT_KEY, list.slice(0, MAX_RECENT));
}