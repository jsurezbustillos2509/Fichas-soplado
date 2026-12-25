import { URL_RECETAS, HMI_URLS, GITHUB_RAW_BASE, IMG_ENVASES_DIR } from "./config.js";

const CACHE_RECETAS_KEY = "fp-cache-recetas-v2";
const CACHE_HMI_PREFIX = "fp-cache-hmi-v2-";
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
function fetchCsv(url) {
  if (typeof window === "undefined" || !window.Papa || typeof window.Papa.parse !== "function") {
    return Promise.reject(
      new Error("La librería CSV (PapaParse) no se cargó correctamente. Recarga la página o verifica tu conexión.")
    );
  }
  const cacheBusted = url + (url.includes("?") ? "&" : "?") + "_t=" + Date.now();
  return new Promise((resolve, reject) => {
    window.Papa.parse(cacheBusted, {
      download: true,
      header: true,
      skipEmptyLines: true,
      complete: (res) => resolve(res.data || []),
      error: (err) => reject(err)
    });
  });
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

let recetasCache = null;
let recetasRawSig = "";
const hmiCache = new Map();
const localHmiRows = new Map();
let syncMeta = { source: "idle", updatedAt: null, syncing: false };
const syncListeners = new Set();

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
  const stored = readStorageJson(CACHE_RECETAS_KEY);
  return Boolean(stored && Array.isArray(stored.rows) && stored.rows.length > 0);
}

export function hasHmiCache(layout, id) {
  if (id && localHmiRows.has(id)) return true;
  const key = String(layout || "").trim().toLowerCase();
  if (!key) return false;
  if (hmiCache.has(key)) return true;
  const stored = readStorageJson(CACHE_HMI_PREFIX + key);
  return Boolean(stored && Array.isArray(stored.rows));
}

// ---------------- Mutaciones locales inmediatas ----------------
export function addRecetaLocal(rawReceta, rawHmi) {
  const mapped = mapRecetaRow(rawReceta);
  if (recetasCache) {
    const existingIdx = recetasCache.findIndex((x) => x.id === mapped.id);
    if (existingIdx !== -1) recetasCache[existingIdx] = mapped;
    else recetasCache.push(mapped);
  }
  if (rawHmi && mapped.id) {
    localHmiRows.set(mapped.id, rawHmi);
  }
  return mapped;
}

export function updateRecetaLocal(rawReceta, rawHmi) {
  const mapped = mapRecetaRow(rawReceta);
  if (recetasCache) {
    const idx = recetasCache.findIndex((x) => x.id === mapped.id);
    if (idx !== -1) recetasCache[idx] = mapped;
  }
  if (rawHmi && mapped.id) {
    localHmiRows.set(mapped.id, rawHmi);
  }
  return mapped;
}

// ---------------- Carga RECETAS (stale-while-revalidate) ----------------
async function fetchAndStoreRecetas() {
  syncMeta.syncing = true;
  emitSync(false);
  try {
    const rows = await fetchCsv(URL_RECETAS);
    const validRows = rows.filter((r) => r.id && String(r.id).trim() !== "");
    const nextSig = JSON.stringify(validRows);
    const changed = Boolean(recetasCache && nextSig !== recetasRawSig);
    recetasRawSig = nextSig;
    recetasCache = validRows.map(mapRecetaRow);
    const now = Date.now();
    writeStorageJson(CACHE_RECETAS_KEY, { rows: validRows, updatedAt: now });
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
  if (!force && recetasCache) return recetasCache;

  if (!force) {
    const stored = readStorageJson(CACHE_RECETAS_KEY);
    if (stored && Array.isArray(stored.rows) && stored.rows.length > 0) {
      recetasRawSig = JSON.stringify(stored.rows);
      recetasCache = stored.rows.map(mapRecetaRow);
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
  const rows = await fetchCsv(url);
  const validRows = rows.filter((r) => r.id && String(r.id).trim() !== "");
  const map = new Map(validRows.map((r) => [String(r.id).trim(), r]));
  hmiCache.set(layoutKey, map);
  writeStorageJson(CACHE_HMI_PREFIX + layoutKey, { rows: validRows, updatedAt: Date.now() });
  return map;
}

export async function loadHmiRow(layout, id, { force = false } = {}) {
  if (!force && localHmiRows.has(id)) return localHmiRows.get(id);

  const key = String(layout || "").trim().toLowerCase();
  const url = HMI_URLS[key];
  if (!url) return null;

  if (!force && hmiCache.has(key)) {
    return hmiCache.get(key).get(id) || {};
  }

  if (!force) {
    const stored = readStorageJson(CACHE_HMI_PREFIX + key);
    if (stored && Array.isArray(stored.rows)) {
      const map = new Map(stored.rows.map((r) => [String(r.id).trim(), r]));
      hmiCache.set(key, map);
      // Refresco silencioso en segundo plano para mantener datos al día sin bloquear
      fetchAndStoreHmi(key, url).catch(() => {});
      return map.get(id) || {};
    }
  }

  try {
    const map = await fetchAndStoreHmi(key, url);
    return map.get(id) || {};
  } catch (err) {
    const stored = readStorageJson(CACHE_HMI_PREFIX + key);
    if (stored && Array.isArray(stored.rows)) {
      const map = new Map(stored.rows.map((r) => [String(r.id).trim(), r]));
      hmiCache.set(key, map);
      return map.get(id) || {};
    }
    throw err;
  }
}

export async function refreshAllData() {
  hmiCache.clear();
  localHmiRows.clear();
  return loadRecetas({ force: true });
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