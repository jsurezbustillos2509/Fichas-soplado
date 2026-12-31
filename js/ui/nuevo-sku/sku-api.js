// Cliente HTTP para Google Apps Script v3.0 (sesiones efímeras RBAC + CRUD + OEE turnos)
import { URL_GUARDAR_SKU } from "../../config.js";

const SESSION_STORAGE_KEY = "fp-auth-session-v3";
const REQUEST_TIMEOUT_MS = 15000;
const LEGACY_SESSION_TTL_MS = 30 * 60 * 1000;

// Fallback v2.1 estrictamente en memoria (jamás en localStorage/sessionStorage)
let legacyPin = "";
let legacySession = null;
let memorySession = null;

function readStoredSession() {
  try {
    if (typeof sessionStorage !== "undefined") {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.token) {
          return parsed;
        }
      }
    }
  } catch (e) {}
  return memorySession;
}

function writeStoredSession(session) {
  memorySession = session;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch (e) {}
}

function removeStoredSession() {
  memorySession = null;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch (e) {}
}

export function getAuthSession() {
  const now = Date.now();
  const stored = readStoredSession();
  if (stored && stored.token) {
    if (Number(stored.expiresAt) > now) {
      return {
        token: stored.token,
        role: stored.role || "supervisor",
        expiresAt: Number(stored.expiresAt),
        legacyMode: false
      };
    }
    removeStoredSession();
  }

  if (legacySession && legacyPin) {
    if (Number(legacySession.expiresAt) > now) {
      return {
        role: legacySession.role || "admin",
        expiresAt: Number(legacySession.expiresAt),
        legacyMode: true
      };
    }
    legacyPin = "";
    legacySession = null;
  }

  return null;
}

export function isAuthenticated() {
  return Boolean(getAuthSession());
}

export function clearAuthSession() {
  removeStoredSession();
  legacyPin = "";
  legacySession = null;
}

function makeCodedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function assertConfiguredUrl() {
  if (!URL_GUARDAR_SKU || URL_GUARDAR_SKU.includes("PEGA_AQUI")) {
    throw makeCodedError("NOT_CONFIGURED", "Falta configurar URL_GUARDAR_SKU en js/config.js.");
  }
}

async function postAppsScript(payload) {
  assertConfiguredUrl();

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

  let res;
  try {
    // Sin Content-Type application/json para evitar preflight CORS en Apps Script Web Apps
    res = await fetch(URL_GUARDAR_SKU, {
      method: "POST",
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {})
    });
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw makeCodedError("TIMEOUT", "Tiempo de espera agotado al conectar con el servidor (15 s).");
    }
    throw makeCodedError("NETWORK_ERROR", err && err.message ? err.message : "Error de conexión.");
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!res || !res.ok) {
    const status = res ? `${res.status} ${res.statusText || ""}`.trim() : "sin respuesta";
    throw makeCodedError("HTTP_ERROR", `Error HTTP del servidor (${status}).`);
  }

  let data;
  try {
    data = await res.json();
  } catch (err) {
    throw makeCodedError("INVALID_RESPONSE", "La respuesta del servidor no tiene formato JSON válido.");
  }

  return data;
}

function buildAuthPayload(body) {
  const session = getAuthSession();
  if (!session) {
    throw makeCodedError("UNAUTHORIZED", "Tu sesión expiró. Vuelve a ingresar tu PIN.");
  }
  if (session.legacyMode && legacyPin) {
    return { ...body, pin: legacyPin };
  }
  return { ...body, token: session.token };
}

function toBackendError(data) {
  const code = data && data.error ? data.error : "SERVER_ERROR";
  if (code === "INVALID_TOKEN" || code === "UNAUTHORIZED") {
    clearAuthSession();
  }
  return makeCodedError(
    code,
    (data && data.message) || "El servidor rechazó la operación."
  );
}

export async function authenticatePin(pin) {
  const cleanPin = String(pin ?? "").trim();
  if (!cleanPin) {
    return { ok: false, error: "INVALID_PIN", message: "Ingresa tu PIN." };
  }

  try {
    const data = await postAppsScript({ action: "auth", pin: cleanPin });
    if (data && data.ok && data.token) {
      legacyPin = "";
      legacySession = null;
      const role = String(data.role || "supervisor").trim().toLowerCase();
      const expiresAt = Number(data.expiresAt) || Date.now() + LEGACY_SESSION_TTL_MS;
      writeStoredSession({ token: data.token, role, expiresAt });
      return { ok: true, token: data.token, role, expiresAt };
    }

    // Compatibilidad temporal si el backend desplegado aún es v2.1
    if (data && data.error === "INVALID_ACTION") {
      removeStoredSession();
      legacyPin = cleanPin;
      const expiresAt = Date.now() + LEGACY_SESSION_TTL_MS;
      legacySession = { role: "admin", legacyMode: true, expiresAt };
      return { ok: true, role: "admin", legacyMode: true, expiresAt };
    }

    return {
      ok: false,
      error: (data && data.error) || "INVALID_PIN",
      message: (data && data.message) || "PIN incorrecto.",
      ...(data && data.retryAfterSec !== undefined ? { retryAfterSec: data.retryAfterSec } : {}),
      ...(data && data.remainingAttempts !== undefined ? { remainingAttempts: data.remainingAttempts } : {})
    };
  } catch (err) {
    return {
      ok: false,
      error: (err && err.code) || "NETWORK_ERROR",
      message: (err && err.message) || "No se pudo validar el PIN."
    };
  }
}

export async function saveSkuToSheets({ action, receta, hmi }) {
  const normalizedAction = String(action || "create").trim().toLowerCase();
  const payload = buildAuthPayload({
    action: normalizedAction,
    receta: receta || {},
    hmi: hmi || {}
  });
  const data = await postAppsScript(payload);
  if (!data || !data.ok) {
    throw toBackendError(data);
  }
  return data;
}

export async function archiveSkuInSheets({ id, sku, layout }) {
  const payload = buildAuthPayload({
    action: "archive",
    id: String(id || "").trim(),
    sku: String(sku || "").trim(),
    layout: String(layout || "").trim().toLowerCase(),
    receta: {
      id: String(id || "").trim(),
      sku: String(sku || "").trim(),
      layout: String(layout || "").trim().toLowerCase()
    }
  });
  const data = await postAppsScript(payload);
  if (!data || !data.ok) {
    throw toBackendError(data);
  }
  return data;
}

export async function logTurnoOee(turnoPayload) {
  const payload = buildAuthPayload({
    action: "log_turno",
    turno: turnoPayload || {}
  });
  const data = await postAppsScript(payload);
  if (!data || !data.ok) {
    throw toBackendError(data);
  }
  return data;
}

export async function setEnProduccionInSheets({ id, sku, layout, en_produccion }) {
  const cleanId = String(id || "").trim();
  const cleanSku = String(sku || "").trim();
  const cleanLayout = String(layout || "").trim().toLowerCase();
  const flag = Boolean(en_produccion);

  // Sin buildAuthPayload: los operarios pueden marcar/desmarcar sin PIN
  const data = await postAppsScript({
    action: "set_en_produccion",
    id: cleanId,
    sku: cleanSku,
    layout: cleanLayout,
    en_produccion: flag
  });
  if (!data || !data.ok) {
    throw toBackendError(data);
  }
  return data;
}

export async function fetchEnProduccionLive() {
  if (!URL_GUARDAR_SKU || URL_GUARDAR_SKU.includes("PEGA_AQUI")) {
    return null;
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;

  try {
    const sep = URL_GUARDAR_SKU.includes("?") ? "&" : "?";
    const res = await fetch(`${URL_GUARDAR_SKU}${sep}action=en_produccion`, {
      method: "GET",
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!res || !res.ok) return null;
    const data = await res.json();
    if (!data || !data.ok || !data.activeByLayout || typeof data.activeByLayout !== "object") {
      return null;
    }
    return {
      activeByLayout: data.activeByLayout,
      updatedAt: data.updatedAt || null
    };
  } catch (err) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function saveCicloMedidoInSheets({ id, layout, maquina, sku, ciclo_medido, vueltas, descartadas }) {
  // Sin buildAuthPayload: cualquier operario puede medir y guardar sin PIN
  const data = await postAppsScript({
    action: "save_ciclo_medido",
    id: String(id || "").trim(),
    layout: String(layout || "").trim().toLowerCase(),
    maquina: String(maquina || "").trim(),
    sku: String(sku || "").trim(),
    ciclo_medido: Number(ciclo_medido),
    vueltas: vueltas !== undefined && vueltas !== null ? Number(vueltas) : 1,
    descartadas: descartadas !== undefined && descartadas !== null ? Number(descartadas) : 0
  });
  if (!data || !data.ok) {
    throw toBackendError(data);
  }
  return data;
}

export async function clearCicloMedidoInSheets({ id, layout, sku }) {
  // Sin buildAuthPayload: limpieza pública sin PIN
  const data = await postAppsScript({
    action: "clear_ciclo_medido",
    id: String(id || "").trim(),
    layout: String(layout || "").trim().toLowerCase(),
    sku: String(sku || "").trim()
  });
  if (!data || !data.ok) {
    throw toBackendError(data);
  }
  return data;
}

export async function fetchCiclosMedidosLive() {
  if (!URL_GUARDAR_SKU || URL_GUARDAR_SKU.includes("PEGA_AQUI")) {
    return null;
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;

  try {
    const sep = URL_GUARDAR_SKU.includes("?") ? "&" : "?";
    const res = await fetch(`${URL_GUARDAR_SKU}${sep}action=ciclos_medidos`, {
      method: "GET",
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!res || !res.ok) return null;
    const data = await res.json();
    if (!data || !data.ok) return null;
    return {
      ciclosByKey: data.ciclosByKey && typeof data.ciclosByKey === "object" ? data.ciclosByKey : {},
      ciclosById: data.ciclosById && typeof data.ciclosById === "object" ? data.ciclosById : {},
      updatedAt: data.updatedAt || null
    };
  } catch (err) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchTurnosLive() {
  if (!URL_GUARDAR_SKU || URL_GUARDAR_SKU.includes("PEGA_AQUI")) {
    return null;
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;

  try {
    const sep = URL_GUARDAR_SKU.includes("?") ? "&" : "?";
    const res = await fetch(`${URL_GUARDAR_SKU}${sep}action=turnos`, {
      method: "GET",
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!res || !res.ok) return null;
    const data = await res.json();
    if (!data || !data.ok || !Array.isArray(data.turnos)) {
      return null;
    }
    return {
      turnos: data.turnos,
      updatedAt: data.updatedAt || null
    };
  } catch (err) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function saveSupervisorProduccionBatch(turnosArray) {
  const payload = buildAuthPayload({
    action: "log_turno",
    turnos: Array.isArray(turnosArray) ? turnosArray : []
  });
  const data = await postAppsScript(payload);
  if (!data || !data.ok) {
    throw toBackendError(data);
  }
  return data;
}
