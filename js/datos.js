import { URL_RECETAS, HMI_URLS, GITHUB_RAW_BASE, IMG_ENVASES_DIR } from "./config.js";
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
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function writeStorageJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

function readFlag(key) {
  try {
    return localStorage.getItem(key) === "1";
  } catch (e) {
    return false;
  }
}

function writeFlag(key) {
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

function mapRecetaRow(r) {
  const fotoMeta = resolveFotoUrl(r.foto);
  return {
    id: String(r.id || "").trim(),
    layout: String(r.layout || "").trim().toLowerCase(),
    sku: String(r.sku || "").trim(),
    desc: strOrNull(r.desc) || "",
    maquina: String(r.maquina || "").trim(),
    hmi: String(r.hmi || "").trim(),
    ciclo: numOrNull(r.ciclo),
    cicloTipo: String(r.cicloTipo || "Ciclo real").trim(),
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

function getCachedHmiState(layout, id) {
  if (id && localHmiRows.has(id)) {
    return { loaded: true, row: localHmiRows.get(id) };
  }
  const key = String(layout || "").trim().toLowerCase();
  if (!key) return { loaded: false, row: null };
  if (hmiCache.has(key)) {
    return { loaded: true, row: hmiCache.get(key).get(id) || null };
  }
  const stored = readStorageJson(CACHE_HMI_PREFIX + key);
  if (stored && Array.isArray(stored.rows)) {
    const map = new Map(stored.rows.map((r) => [String(r.id).trim(), r]));
    hmiCache.set(key, map);
    return { loaded: true, row: map.get(id) || null };
  }
  return { loaded: false, row: null };
}

export function getMissingFields(f, hmiRow) {
  const esPet = String(f.layout || "").trim().toLowerCase().startsWith("pet");
  const missing = [];
  if (!f.maquina) missing.push("Máquina");
  if (!f.desc) missing.push("Descripción");
  if (!esPet && (f.ciclo === null || f.ciclo <= 0)) missing.push("Ciclo");
  if (f.moldes === null || f.moldes <= 0) missing.push("Moldes");
  if (f.cavidades === null || f.cavidades <= 0) missing.push("Cavidades");
  if (f.pesoG === null || f.pesoG <= 0) missing.push("Peso");
  if (f.envasesPorBolsa === null || f.envasesPorBolsa <= 0) missing.push("Env/bolsa");
  if (!f.foto) missing.push("Foto");
  if (!esPet && (f.preparada?.mp1?.kg === null || f.preparada?.mp1?.kg <= 0)) missing.push("MP1");

  if (hmiRow !== undefined) {
    if (countHmiParams(hmiRow) === 0) missing.push("Parámetros HMI");
  } else {
    const cached = getCachedHmiState(f.layout, f.id);
    if (cached.loaded && countHmiParams(cached.row) === 0) {
      missing.push("Parámetros HMI");
    }
  }
  return missing;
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
    localRecetaRows.set(mapped.id, { row: { ...rawReceta, id: mapped.id }, pendingSyncUntil: until });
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
    localRecetaRows.set(mapped.id, { row: { ...rawReceta, id: mapped.id }, pendingSyncUntil: until });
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