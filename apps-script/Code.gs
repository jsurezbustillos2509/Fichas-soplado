/**
 * Backend v3.0 para Fichas de Proceso Soplado (Auth RBAC, Crear, Clonar, Editar, Archivar y OEE Turnos)
 * Respaldo versionado en repositorio: apps-script/Code.gs
 *
 * IMPORTANTE:
 * - No almacenar PINs reales en este archivo ni en el repositorio.
 * - Tras desplegar, ejecuta setupAuthPins(adminPin, supervisorPin, molineroPin) una sola vez
 *   en el editor de Apps Script para guardar AUTH_SALT y los hashes SHA-256 en Script Properties.
 */

const CONFIG = {
  API_VERSION: "3.0",
  HOJA_RECETAS: "Recetas",
  HOJA_HISTORIAL: "HISTORIAL_CAMBIOS",
  HOJA_TURNOS: "TURNOS",
  HOJA_CICLOS: "CICLOS_MEDIDOS",
  HOJAS_HMI: {
    "qcm-75-1": "QCM-75-1",
    "qcm-75":   "QCM-75",
    "bekum":    "BEKUM",
    "pet-1":    "PET-1"
  },
  GITHUB_RAW_ROOT: "https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/main/",
  GITHUB_RAW_BASE: "https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/main/img/envases/",
  BACKUP_FOLDER_ID: "1SIb_B2WtmmmIeBZjz2Te42QUCyASYkRC",
  BACKUP_PREFIX: "BD_Fichas_Soplado_AUTO_",
  BACKUP_KEEP_COUNT: 8,
  SESSION_TTL_SEC: 1800,
  RATE_LIMIT_MAX_FAILS: 5,
  RATE_LIMIT_LOCKOUT_SEC: 900,
  SKU_MAX_LEN: 40,
  MAX_TEXT_LEN: 500,
  MAX_LONG_TEXT_LEN: 1500,
  RECETAS_EXTRA_HEADERS: ["legacy_id", "prioridad", "activo", "en_produccion"],
  HISTORIAL_HEADERS: [
    "timestamp", "actor_rol", "action", "id", "sku", "layout",
    "version_prev", "version_new", "changed_count", "changes_json"
  ],
  TURNOS_HEADERS: [
    "timestamp", "fecha", "turno_horas", "maquina", "layout", "sku",
    "disponibilidad_pct", "rendimiento_pct", "calidad_pct", "oee_pct",
    "paro_min", "merma_unid", "bolsas_ok", "actor_rol", "detalle_json",
    "supervisor", "bolsas_meta", "eficiencia_pct"
  ],
  CICLOS_HEADERS: [
    "key", "id", "layout", "maquina", "sku",
    "ciclo_medido", "vueltas", "descartadas", "timestamp"
  ],
  AUTH_PROPS: {
    salt: "AUTH_SALT",
    admin: "PIN_HASH_ADMIN",
    supervisor: "PIN_HASH_SUPERVISOR",
    molinero: "PIN_HASH_MOLINERO"
  }
};

const CACHE_KEY_FAILS = "auth_fail_count";
const CACHE_KEY_LOCK = "auth_lock_until";
const CACHE_SESS_PREFIX = "sess_";

const PIN_PLACEHOLDERS = new Set(["CAMBIA_ADMIN", "CAMBIA_SUP", "CAMBIA_MOL"]);
const SKU_REGEX = /^[A-Za-z0-9._\-\/]+$/;
const REPO_PHOTO_HTTPS_REGEX =
  /^https:\/\/raw\.githubusercontent\.com\/jsurezbustillos2509\/Fichas-soplado\/[^/?#]+\/(?:img\/envases\/)?([^/?#]+\.(?:jpe?g|png|webp))$/i;
const IMAGE_FILENAME_REGEX = /^[^/\\?#\x00-\x1f]+\.(?:jpe?g|png|webp)$/i;

const LONG_TEXT_FIELDS = new Set(["leyenda", "observaciones", "detalle_json"]);

const CAMPOS_TEXTO = new Set([
  "id", "legacy_id", "key", "layout", "sku", "desc", "maquina", "hmi", "cicloTipo",
  "bolsasPeriodo", "foto", "fecha", "version", "version_prev", "version_new",
  "prioridad", "leyenda", "observaciones", "timestamp", "actor_rol", "action",
  "changes_json", "detalle_json", "supervisor",
  "mp1_nombre", "mp1_codigo", "mp2_nombre", "mp2_codigo",
  "master_nombre", "master_codigo", "manga_estado", "manga_nota",
  "agujas_L_casquillo", "agujas_L_cuchilla", "agujas_L_cuello",
  "agujas_R_casquillo", "agujas_R_cuchilla", "agujas_R_cuello",
  "herramientas_cono", "herramientas_funda", "herramientas_cuello"
]);

const CAMPOS_TEXTO_REGEX = /(_codigo|^agujas_|^herramientas_)/i;

const CAMPOS_BOOL = new Set([
  "unidad_confirmada", "activo", "en_produccion",
  "calef_cuchilla", "calef_turbina_1", "calef_turbina_2", "calef_turbina_3"
]);

const ALLOWED_SUPERVISORS = {
  denar: "Denar",
  fabricio: "Fabricio",
  jaime: "Jaime"
};

function normalizeSupervisor_(raw) {
  const key = String(raw === null || raw === undefined ? "" : raw).trim().toLowerCase();
  return ALLOWED_SUPERVISORS[key] || "";
}

const ALLOWED_ACTIONS = new Set([
  "auth", "set_en_produccion", "save_ciclo_medido", "clear_ciclo_medido",
  "create", "update", "archive", "log_turno"
]);

const ROLE_PERMISSIONS = {
  admin: new Set(["create", "update", "archive", "log_turno"]),
  supervisor: new Set(["create", "update", "archive", "log_turno"]),
  molinero: new Set(["log_turno"])
};

const PLACEHOLDERS_VACIOS = new Set([".", "-", "—", "n/a", "na"]);

function doGet(e) {
  const action = e && e.parameter ? String(e.parameter.action || "").trim().toLowerCase() : "";
  if (action === "en_produccion") {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetRecetas = getSheetByNameInsensitive_(ss, CONFIG.HOJA_RECETAS);
    const activeByLayout = sheetRecetas ? buildActiveByLayout_(sheetRecetas) : {};
    return jsonOut_({
      ok: true,
      activeByLayout: activeByLayout,
      updatedAt: new Date().toISOString()
    });
  }
  if (action === "ciclos_medidos") {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const maps = readCiclosMedidosMaps_(ss);
    return jsonOut_({
      ok: true,
      ciclosByKey: maps.ciclosByKey,
      ciclosById: maps.ciclosById,
      updatedAt: new Date().toISOString()
    });
  }
  if (action === "turnos") {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetTurnos = getSheetByNameInsensitive_(ss, CONFIG.HOJA_TURNOS);
    const turnos = [];
    if (sheetTurnos) {
      const lastRow = sheetTurnos.getLastRow();
      const lastCol = sheetTurnos.getLastColumn();
      if (lastRow >= 2 && lastCol >= 1) {
        const headers = sheetTurnos.getRange(1, 1, 1, lastCol).getValues()[0];
        const totalRows = lastRow - 1;
        const limit = Math.min(totalRows, 60);
        const startRow = lastRow - limit + 1;
        const rows = sheetTurnos.getRange(startRow, 1, limit, lastCol).getValues();
        for (let i = rows.length - 1; i >= 0; i--) {
          turnos.push(rowArrayToObject_(headers, rows[i]));
        }
      }
    }
    return jsonOut_({
      ok: true,
      turnos: turnos,
      updatedAt: new Date().toISOString()
    });
  }
  return jsonOut_({ ok: true, servicio: "Fichas Soplado API", version: CONFIG.API_VERSION });
}

/**
 * Configura los hashes SHA-256 con salt aleatorio en Script Properties.
 * Ejecutar UNA vez desde el editor de Apps Script pasando PINs reales.
 */
function setupAuthPins(adminPin, supervisorPin, molineroPin) {
  const admin = String(adminPin !== undefined && adminPin !== null ? adminPin : "CAMBIA_ADMIN").trim();
  const supervisor = String(supervisorPin !== undefined && supervisorPin !== null ? supervisorPin : "CAMBIA_SUP").trim();
  const molinero = String(molineroPin !== undefined && molineroPin !== null ? molineroPin : "CAMBIA_MOL").trim();

  if (!admin || !supervisor || !molinero) {
    throw makeCodedError_(
      "INVALID_SETUP",
      "Los PINs de admin, supervisor y molinero son obligatorios y no pueden estar vacíos."
    );
  }
  if (PIN_PLACEHOLDERS.has(admin) || PIN_PLACEHOLDERS.has(supervisor) || PIN_PLACEHOLDERS.has(molinero)) {
    throw makeCodedError_(
      "INVALID_SETUP",
      "Reemplaza los placeholders (CAMBIA_ADMIN, CAMBIA_SUP, CAMBIA_MOL) con PINs reales antes de ejecutar setupAuthPins()."
    );
  }

  const salt = Utilities.getUuid();
  const props = PropertiesService.getScriptProperties();
  props.setProperties({
    AUTH_SALT: salt,
    PIN_HASH_ADMIN: hashPin_(salt, admin),
    PIN_HASH_SUPERVISOR: hashPin_(salt, supervisor),
    PIN_HASH_MOLINERO: hashPin_(salt, molinero)
  });

  return { ok: true, roles: ["admin", "supervisor", "molinero"] };
}

function hashPin_(salt, pin) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt || "") + ":" + String(pin || "")
  );
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    hex += (b < 0 ? b + 256 : b).toString(16).padStart(2, "0");
  }
  return hex;
}

function constantTimeEqual_(a, b) {
  const sa = String(a === null || a === undefined ? "" : a);
  const sb = String(b === null || b === undefined ? "" : b);
  const maxLen = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < sa.length ? sa.charCodeAt(i) : 0;
    const cb = i < sb.length ? sb.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function handleAuth_(payload) {
  const cache = CacheService.getScriptCache();
  const lockVal = cache.get(CACHE_KEY_LOCK);
  if (lockVal) {
    const lockUntil = Number(lockVal);
    if (!Number.isFinite(lockUntil) || lockUntil > Date.now()) {
      const retryAfterSec = Number.isFinite(lockUntil)
        ? Math.max(1, Math.ceil((lockUntil - Date.now()) / 1000))
        : CONFIG.RATE_LIMIT_LOCKOUT_SEC;
      return jsonOut_({
        ok: false,
        error: "RATE_LIMITED",
        message: "Demasiados intentos fallidos. Acceso bloqueado temporalmente (15 min).",
        retryAfterSec: retryAfterSec
      });
    }
  }

  const props = PropertiesService.getScriptProperties();
  const salt = props.getProperty(CONFIG.AUTH_PROPS.salt);
  const roleHashes = [
    { role: "admin", hash: props.getProperty(CONFIG.AUTH_PROPS.admin) },
    { role: "supervisor", hash: props.getProperty(CONFIG.AUTH_PROPS.supervisor) },
    { role: "molinero", hash: props.getProperty(CONFIG.AUTH_PROPS.molinero) }
  ];

  const hasAnyHash = roleHashes.some(function(item) { return Boolean(item.hash); });
  if (!salt || !hasAnyHash) {
    return jsonOut_({
      ok: false,
      error: "AUTH_NOT_CONFIGURED",
      message: "La autenticación no está configurada. Ejecuta setupAuthPins() en Apps Script."
    });
  }

  const pin = String(payload.pin === null || payload.pin === undefined ? "" : payload.pin).trim();
  const candidateHash = pin ? hashPin_(salt, pin) : "";

  let matchedRole = null;
  for (let i = 0; i < roleHashes.length; i++) {
    const entry = roleHashes[i];
    if (entry.hash && candidateHash && constantTimeEqual_(candidateHash, entry.hash)) {
      if (!matchedRole) matchedRole = entry.role;
    }
  }

  if (!matchedRole) {
    const fails = (parseInt(cache.get(CACHE_KEY_FAILS) || "0", 10) || 0) + 1;
    if (fails >= CONFIG.RATE_LIMIT_MAX_FAILS) {
      const until = Date.now() + CONFIG.RATE_LIMIT_LOCKOUT_SEC * 1000;
      cache.put(CACHE_KEY_LOCK, String(until), CONFIG.RATE_LIMIT_LOCKOUT_SEC);
      cache.put(CACHE_KEY_FAILS, String(fails), CONFIG.RATE_LIMIT_LOCKOUT_SEC);
      return jsonOut_({
        ok: false,
        error: "RATE_LIMITED",
        message: "Demasiados intentos fallidos. Acceso bloqueado por 15 minutos.",
        retryAfterSec: CONFIG.RATE_LIMIT_LOCKOUT_SEC
      });
    }
    cache.put(CACHE_KEY_FAILS, String(fails), CONFIG.RATE_LIMIT_LOCKOUT_SEC);
    return jsonOut_({
      ok: false,
      error: "INVALID_PIN",
      message: "PIN incorrecto.",
      remainingAttempts: CONFIG.RATE_LIMIT_MAX_FAILS - fails
    });
  }

  cache.remove(CACHE_KEY_FAILS);
  cache.remove(CACHE_KEY_LOCK);

  const token = Utilities.getUuid();
  const issuedAt = Date.now();
  const expiresAt = issuedAt + CONFIG.SESSION_TTL_SEC * 1000;
  cache.put(
    CACHE_SESS_PREFIX + token,
    JSON.stringify({ role: matchedRole, issuedAt: issuedAt }),
    CONFIG.SESSION_TTL_SEC
  );

  return jsonOut_({
    ok: true,
    token: token,
    role: matchedRole,
    expiresAt: expiresAt,
    apiVersion: CONFIG.API_VERSION
  });
}

function verifySession_(payload) {
  const token = String(payload.token || "").trim();
  if (!token) {
    return {
      ok: false,
      error: "UNAUTHORIZED",
      message: "Se requiere una sesión autenticada. Ingresa tu PIN."
    };
  }

  const cache = CacheService.getScriptCache();
  const raw = cache.get(CACHE_SESS_PREFIX + token);
  if (!raw) {
    return {
      ok: false,
      error: "INVALID_TOKEN",
      message: "Sesión inválida o expirada. Vuelve a ingresar tu PIN."
    };
  }

  let session;
  try {
    session = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: "INVALID_TOKEN",
      message: "Sesión corrupta o expirada. Vuelve a ingresar tu PIN."
    };
  }

  const role = String(session && session.role ? session.role : "").trim().toLowerCase();
  if (!role || !ROLE_PERMISSIONS[role]) {
    return {
      ok: false,
      error: "INVALID_TOKEN",
      message: "Rol de sesión no válido. Vuelve a ingresar tu PIN."
    };
  }

  return { ok: true, role: role, issuedAt: session.issuedAt };
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: "EMPTY_BODY", message: "No se recibieron datos." });
    }

    let payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonOut_({ ok: false, error: "INVALID_JSON", message: "El cuerpo JSON no es válido." });
    }

    if (!payload || typeof payload !== "object") {
      return jsonOut_({ ok: false, error: "INVALID_JSON", message: "Payload inválido." });
    }

    const action = String(payload.action || "").trim().toLowerCase();
    if (!ALLOWED_ACTIONS.has(action)) {
      return jsonOut_({
        ok: false,
        error: "INVALID_ACTION",
        message: "Acción no válida: " + (action || "(vacía)")
      });
    }

    if (action === "auth") {
      return handleAuth_(payload);
    }

    if (action === "set_en_produccion") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const hoy = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
      return handleSetEnProduccion_(ss, payload, hoy);
    }

    if (action === "save_ciclo_medido") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      return handleSaveCicloMedido_(ss, payload);
    }

    if (action === "clear_ciclo_medido") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      return handleClearCicloMedido_(ss, payload);
    }

    const auth = verifySession_(payload);
    if (!auth.ok) {
      return jsonOut_({ ok: false, error: auth.error, message: auth.message });
    }

    if (!ROLE_PERMISSIONS[auth.role].has(action)) {
      return jsonOut_({
        ok: false,
        error: "FORBIDDEN",
        message: "El rol '" + auth.role + "' no tiene permiso para ejecutar '" + action + "'."
      });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const hoy = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");

    if (action === "log_turno") {
      return handleLogTurno_(ss, payload, auth.role, hoy);
    }

    if (action === "archive") {
      return handleArchive_(ss, payload, auth.role, hoy);
    }

    return handleCreateOrUpdate_(ss, action, payload, auth.role, hoy);

  } catch (err) {
    return jsonOut_({
      ok: false,
      error: err && err.code ? err.code : "SERVER_ERROR",
      message: err && err.message ? err.message : String(err)
    });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function isTruthyBool_(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val === 1;
  const upper = String(val === null || val === undefined ? "" : val).trim().toUpperCase();
  return upper === "TRUE" || upper === "VERDADERO" || upper === "1" || upper === "SI" || upper === "SÍ";
}

function isActivoValue_(val) {
  const upper = String(val === null || val === undefined ? "" : val).trim().toUpperCase();
  if (!upper || PLACEHOLDERS_VACIOS.has(upper.toLowerCase())) return true;
  if (
    upper === "FALSE" ||
    upper === "FALSO" ||
    upper === "0" ||
    upper === "NO" ||
    upper === "INACTIVO" ||
    upper === "ARCHIVADO" ||
    upper === "ARCHIVADA"
  ) {
    return false;
  }
  return true;
}

function buildActiveByLayout_(sheetRecetas) {
  const activeByLayout = {};
  const lastRow = sheetRecetas.getLastRow();
  const lastCol = sheetRecetas.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return activeByLayout;

  const headers = sheetRecetas.getRange(1, 1, 1, lastCol).getValues()[0];
  const rows = sheetRecetas.getRange(2, 1, lastRow - 1, lastCol).getValues();
  for (let i = 0; i < rows.length; i++) {
    const obj = rowArrayToObject_(headers, rows[i]);
    if (!isTruthyBool_(obj.en_produccion)) continue;
    if (!isActivoValue_(obj.activo)) continue;
    const lay = String(obj.layout || "").trim().toLowerCase();
    if (!lay) continue;
    activeByLayout[lay] = {
      id: String(obj.id || "").trim(),
      sku: String(obj.sku || "").trim(),
      desc: String(obj.desc || "").trim(),
      maquina: String(obj.maquina || "").trim()
    };
  }
  return activeByLayout;
}

function handleSetEnProduccion_(ss, payload, hoy) {
  const src = payload && payload.receta && typeof payload.receta === "object" ? payload.receta : (payload || {});
  const requestedId = String(payload.id || src.id || "").trim();
  const skuRaw = String(payload.sku || src.sku || "").trim();
  const layoutRaw = String(payload.layout || src.layout || "").trim().toLowerCase();
  const rawFlag = Object.prototype.hasOwnProperty.call(payload, "en_produccion")
    ? payload.en_produccion
    : src.en_produccion;
  const nextFlag = isTruthyBool_(rawFlag);

  const sheetRecetas = getSheetByNameInsensitive_(ss, CONFIG.HOJA_RECETAS);
  if (!sheetRecetas) {
    return jsonOut_({
      ok: false,
      error: "SHEET_NOT_FOUND",
      message: "No se encontró la pestaña " + CONFIG.HOJA_RECETAS
    });
  }

  const headers = ensureHeaders_(sheetRecetas, CONFIG.RECETAS_EXTRA_HEADERS);
  const rowIndex = locateRecetaRow_(sheetRecetas, requestedId, skuRaw, layoutRaw);
  if (rowIndex === -1) {
    return jsonOut_({
      ok: false,
      error: "NOT_FOUND",
      message: "No se encontró la ficha " + (requestedId || skuRaw) + " para actualizar en_produccion."
    });
  }

  const enProdIdx = headers.findIndex(function(h) {
    return String(h || "").trim().toLowerCase() === "en_produccion";
  });
  const enProdCol = enProdIdx + 1;

  const existingReceta = getRowValues_(sheetRecetas, rowIndex);
  const existingObj = rowArrayToObject_(headers, existingReceta);
  const resolvedId = String(existingObj.id || requestedId).trim();
  const resolvedSku = String(existingObj.sku || skuRaw).trim();
  const resolvedLayout = String(existingObj.layout || layoutRaw).trim().toLowerCase();

  let replaced = null;

  if (nextFlag === true) {
    const lastRow = sheetRecetas.getLastRow();
    const lastCol = sheetRecetas.getLastColumn();
    if (lastRow >= 2 && lastCol >= 1 && enProdCol >= 1) {
      const allRows = sheetRecetas.getRange(2, 1, lastRow - 1, lastCol).getValues();
      for (let i = 0; i < allRows.length; i++) {
        const curRowIndex = i + 2;
        if (curRowIndex === rowIndex) continue;
        const rowObj = rowArrayToObject_(headers, allRows[i]);
        const rowLay = String(rowObj.layout || "").trim().toLowerCase();
        if (rowLay === resolvedLayout && isTruthyBool_(rowObj.en_produccion)) {
          sheetRecetas.getRange(curRowIndex, enProdCol, 1, 1).setValues([[false]]);
          replaced = {
            id: String(rowObj.id || "").trim(),
            sku: String(rowObj.sku || "").trim(),
            layout: rowLay
          };
        }
      }
    }
    sheetRecetas.getRange(rowIndex, enProdCol, 1, 1).setValues([[true]]);
  } else {
    sheetRecetas.getRange(rowIndex, enProdCol, 1, 1).setValues([[false]]);
  }

  const activeByLayout = buildActiveByLayout_(sheetRecetas);

  return jsonOut_({
    ok: true,
    mode: "set_en_produccion",
    id: resolvedId,
    sku: resolvedSku,
    layout: resolvedLayout,
    en_produccion: nextFlag,
    replaced: replaced,
    activeByLayout: activeByLayout
  });
}

function buildCicloKey_(layout, sku) {
  return String(layout || "").trim().toLowerCase() + "::" + String(sku || "").trim().toLowerCase();
}

function readCiclosMedidosMaps_(ss) {
  const ciclosByKey = {};
  const ciclosById = {};
  const sheet = getSheetByNameInsensitive_(ss, CONFIG.HOJA_CICLOS);
  if (!sheet) {
    return { ciclosByKey: ciclosByKey, ciclosById: ciclosById };
  }
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    return { ciclosByKey: ciclosByKey, ciclosById: ciclosById };
  }

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  for (let i = 0; i < rows.length; i++) {
    const obj = rowArrayToObject_(headers, rows[i]);
    const layout = String(obj.layout || "").trim().toLowerCase();
    const sku = String(obj.sku || "").trim();
    const key = String(obj.key || "").trim().toLowerCase() || (layout && sku ? buildCicloKey_(layout, sku) : "");
    const id = String(obj.id || "").trim();
    const rawCiclo = Number(obj.ciclo_medido);
    if (!key || !Number.isFinite(rawCiclo) || rawCiclo <= 0) continue;
    const rawVueltas = Number(obj.vueltas);
    const rawDescartadas = Number(obj.descartadas);
    const entry = {
      key: key,
      id: id,
      layout: layout,
      maquina: String(obj.maquina || "").trim(),
      sku: sku,
      ciclo_medido: Math.round(rawCiclo * 10) / 10,
      vueltas: Number.isFinite(rawVueltas) && rawVueltas > 0 ? rawVueltas : 1,
      descartadas: Number.isFinite(rawDescartadas) && rawDescartadas >= 0 ? rawDescartadas : 0,
      timestamp: String(obj.timestamp || "").trim()
    };
    ciclosByKey[key] = entry;
    if (id) {
      ciclosById[id] = entry;
    }
  }
  return { ciclosByKey: ciclosByKey, ciclosById: ciclosById };
}

function handleSaveCicloMedido_(ss, payload) {
  const src = payload && typeof payload === "object" ? payload : {};
  const id = String(src.id || "").trim();
  const layout = String(src.layout || "").trim().toLowerCase();
  const maquina = String(src.maquina || "").trim();
  const sku = validateSku_(src.sku);

  if (!layout || !CONFIG.HOJAS_HMI[layout]) {
    return jsonOut_({
      ok: false,
      error: "INVALID_MACHINE",
      message: "Máquina no válida: " + layout
    });
  }

  const rawCiclo = Number(String(src.ciclo_medido !== undefined && src.ciclo_medido !== null ? src.ciclo_medido : "").replace(",", "."));
  if (!Number.isFinite(rawCiclo) || rawCiclo <= 0) {
    return jsonOut_({
      ok: false,
      error: "INVALID_VALUE",
      message: "El ciclo medido debe ser un número positivo."
    });
  }

  const cicloMedido = Math.round(rawCiclo * 10) / 10;
  const rawVueltas = Number(src.vueltas);
  const vueltas = Number.isFinite(rawVueltas) && rawVueltas > 0 ? Math.round(rawVueltas) : 1;
  const rawDescartadas = Number(src.descartadas);
  const descartadas = Number.isFinite(rawDescartadas) && rawDescartadas >= 0 ? Math.round(rawDescartadas) : 0;

  const key = buildCicloKey_(layout, sku);
  const timestamp = new Date().toISOString();

  const sheet = getOrCreateSheet_(ss, CONFIG.HOJA_CICLOS, CONFIG.CICLOS_HEADERS);
  ensureHeaders_(sheet, CONFIG.CICLOS_HEADERS);

  const entry = {
    key: key,
    id: id,
    layout: layout,
    maquina: maquina,
    sku: sku,
    ciclo_medido: cicloMedido,
    vueltas: vueltas,
    descartadas: descartadas,
    timestamp: timestamp
  };

  const built = buildRowFromHeaders_(sheet, entry, null);

  const matchingRows = [];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow >= 2 && lastCol >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const allRows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    const skuLower = sku.toLowerCase();
    for (let i = 0; i < allRows.length; i++) {
      const obj = rowArrayToObject_(headers, allRows[i]);
      const rKey = String(obj.key || "").trim().toLowerCase();
      const rLay = String(obj.layout || "").trim().toLowerCase();
      const rSku = String(obj.sku || "").trim().toLowerCase();
      if (rKey === key || (rLay === layout && rSku === skuLower)) {
        matchingRows.push(i + 2);
      }
    }
  }

  if (matchingRows.length > 0) {
    // Sobrescribir la primera coincidencia y borrar duplicados de abajo hacia arriba
    for (let j = matchingRows.length - 1; j >= 1; j--) {
      sheet.deleteRow(matchingRows[j]);
    }
    writeRowWithFormats_(sheet, matchingRows[0], built.headers, built.values);
  } else {
    appendCleanRow_(sheet, built.headers, built.values);
  }

  const maps = readCiclosMedidosMaps_(ss);
  return jsonOut_({
    ok: true,
    mode: "save_ciclo_medido",
    entry: entry,
    ciclosByKey: maps.ciclosByKey,
    ciclosById: maps.ciclosById
  });
}

function handleClearCicloMedido_(ss, payload) {
  const src = payload && typeof payload === "object" ? payload : {};
  const id = String(src.id || "").trim();
  const layout = String(src.layout || "").trim().toLowerCase();
  const skuRaw = String(src.sku || "").trim();
  const targetKey = layout && skuRaw ? buildCicloKey_(layout, skuRaw) : "";
  const idLower = id.toLowerCase();

  let deletedCount = 0;
  const sheet = getSheetByNameInsensitive_(ss, CONFIG.HOJA_CICLOS);
  if (sheet) {
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow >= 2 && lastCol >= 1 && (targetKey || idLower)) {
      const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      const allRows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
      const toDelete = [];
      for (let i = 0; i < allRows.length; i++) {
        const obj = rowArrayToObject_(headers, allRows[i]);
        const rKey = String(obj.key || "").trim().toLowerCase();
        const rId = String(obj.id || "").trim().toLowerCase();
        const matchKey = targetKey && rKey === targetKey;
        const matchId = idLower && rId === idLower;
        if (matchKey || matchId) {
          toDelete.push(i + 2);
        }
      }
      for (let j = toDelete.length - 1; j >= 0; j--) {
        sheet.deleteRow(toDelete[j]);
        deletedCount++;
      }
    }
  }

  const maps = readCiclosMedidosMaps_(ss);
  return jsonOut_({
    ok: true,
    mode: "clear_ciclo_medido",
    deleted: deletedCount > 0,
    ciclosByKey: maps.ciclosByKey,
    ciclosById: maps.ciclosById
  });
}

function handleCreateOrUpdate_(ss, action, payload, actorRole, hoy) {
  const receta = Object.assign({}, payload.receta || {});
  const hmi = Object.assign({}, payload.hmi || {});
  const layout = String(receta.layout || "").trim().toLowerCase();
  const sku = validateSku_(receta.sku);

  if (!layout || !CONFIG.HOJAS_HMI[layout]) {
    return jsonOut_({ ok: false, error: "INVALID_MACHINE", message: "Máquina no válida: " + layout });
  }

  validateTextLengths_(receta);
  validateTextLengths_(hmi);

  const rawCicloTipo = String(receta.cicloTipo || "").trim();
  if (/te[oó]rico/i.test(rawCicloTipo)) {
    receta.cicloTipo = "Ciclo estándar";
  } else if (action === "create" && !rawCicloTipo && String(receta.ciclo ?? "").trim() !== "") {
    receta.cicloTipo = "Ciclo estándar";
  }

  const hasFoto = Object.prototype.hasOwnProperty.call(receta, "foto");
  if (action === "create" || hasFoto) {
    receta.foto = normalizeFoto_(receta.foto);
  }

  const sheetRecetas = getSheetByNameInsensitive_(ss, CONFIG.HOJA_RECETAS);
  const sheetHmi = getSheetByNameInsensitive_(ss, CONFIG.HOJAS_HMI[layout]);
  if (!sheetRecetas || !sheetHmi) {
    return jsonOut_({
      ok: false,
      error: "SHEET_NOT_FOUND",
      message: "No se encontró la pestaña " + CONFIG.HOJA_RECETAS + " o " + CONFIG.HOJAS_HMI[layout]
    });
  }

  ensureHeaders_(sheetRecetas, CONFIG.RECETAS_EXTRA_HEADERS);

  const legacyId = buildLegacyId_(sku);
  const compositeId = buildCompositeId_(sku, layout);

  if (action === "update") {
    const requestedId = String(receta.id || "").trim();
    const rowIndexReceta = locateRecetaRow_(sheetRecetas, requestedId, sku, layout);
    if (rowIndexReceta === -1) {
      return jsonOut_({
        ok: false,
        error: "NOT_FOUND",
        message: "No se encontró el ID " + (requestedId || compositeId) + " para actualizar."
      });
    }

    const existingReceta = getRowValues_(sheetRecetas, rowIndexReceta);
    const headers = getSheetHeaders_(sheetRecetas);
    const existingObj = rowArrayToObject_(headers, existingReceta);
    const resolvedId = String(existingObj.id || requestedId || compositeId).trim();
    const versionPrev = String(existingObj.version || "1.0").trim() || "1.0";
    const versionNew = bumpMinorVersion_(versionPrev);

    receta.id = resolvedId;
    receta.sku = sku;
    receta.layout = layout;
    receta.version = versionNew;
    if (!receta.fecha) receta.fecha = hoy;
    if (!String(existingObj.legacy_id || "").trim()) {
      receta.legacy_id = legacyId;
    }
    if (Object.prototype.hasOwnProperty.call(receta, "prioridad")) {
      receta.prioridad = String(receta.prioridad || "").trim().toLowerCase() === "respaldo"
        ? "respaldo"
        : "principal";
    }
    if (!Object.prototype.hasOwnProperty.call(receta, "activo") &&
        String(existingObj.activo === undefined || existingObj.activo === null ? "" : existingObj.activo).trim() === "") {
      receta.activo = true;
    }

    hmi.id = resolvedId;
    hmi.sku = sku;

    const builtReceta = buildRowFromHeaders_(sheetRecetas, receta, existingReceta);
    const diff = computeDiff_(builtReceta.headers, existingReceta, builtReceta.values);
    const changedCount = Object.keys(diff).length;

    writeRowWithFormats_(sheetRecetas, rowIndexReceta, builtReceta.headers, builtReceta.values);

    const rowIndexHmi = findRowById_(sheetHmi, resolvedId);
    if (rowIndexHmi !== -1) {
      const existingHmi = getRowValues_(sheetHmi, rowIndexHmi);
      const builtHmi = buildRowFromHeaders_(sheetHmi, hmi, existingHmi);
      writeRowWithFormats_(sheetHmi, rowIndexHmi, builtHmi.headers, builtHmi.values);
    } else {
      const builtHmiNew = buildRowFromHeaders_(sheetHmi, hmi, null);
      appendCleanRow_(sheetHmi, builtHmiNew.headers, builtHmiNew.values);
    }

    appendAuditLog_(ss, {
      actor_rol: actorRole,
      action: "update",
      id: resolvedId,
      sku: sku,
      layout: layout,
      version_prev: versionPrev,
      version_new: versionNew,
      changed_count: changedCount,
      changes_json: JSON.stringify(diff)
    });

    return jsonOut_({
      ok: true,
      mode: "update",
      id: resolvedId,
      sku: sku,
      layout: layout,
      version: versionNew,
      version_prev: versionPrev,
      changed_count: changedCount
    });
  }

  // Modo "create": el servidor deriva SIEMPRE el ID compuesto
  if (findRowById_(sheetRecetas, compositeId) !== -1 || findRowBySkuAndLayout_(sheetRecetas, sku, layout) !== -1) {
    return jsonOut_({
      ok: false,
      error: "DUPLICATE_ID",
      message: "El SKU (" + sku + ") ya existe en la máquina " + layout + " (" + compositeId + ")."
    });
  }

  receta.id = compositeId;
  receta.legacy_id = legacyId;
  receta.sku = sku;
  receta.layout = layout;
  receta.prioridad = String(receta.prioridad || "").trim().toLowerCase() === "respaldo"
    ? "respaldo"
    : "principal";
  receta.activo = true;
  receta.version = "1.0";
  if (!receta.fecha) receta.fecha = hoy;

  hmi.id = compositeId;
  hmi.sku = sku;

  const builtRecetaNew = buildRowFromHeaders_(sheetRecetas, receta, null);
  const builtHmiNew = buildRowFromHeaders_(sheetHmi, hmi, null);

  const insertedRecetaRow = appendCleanRow_(sheetRecetas, builtRecetaNew.headers, builtRecetaNew.values);
  try {
    appendCleanRow_(sheetHmi, builtHmiNew.headers, builtHmiNew.values);
  } catch (hmiErr) {
    try {
      sheetRecetas.deleteRow(insertedRecetaRow);
    } catch (rollbackErr) {}
    throw hmiErr;
  }

  appendAuditLog_(ss, {
    actor_rol: actorRole,
    action: "create",
    id: compositeId,
    sku: sku,
    layout: layout,
    version_prev: "",
    version_new: "1.0",
    changed_count: Object.keys(receta).length,
    changes_json: JSON.stringify({ created: { id: compositeId, legacy_id: legacyId, prioridad: receta.prioridad } })
  });

  return jsonOut_({
    ok: true,
    mode: "create",
    id: compositeId,
    legacy_id: legacyId,
    sku: sku,
    layout: layout,
    prioridad: receta.prioridad,
    activo: true,
    version: "1.0"
  });
}

function handleArchive_(ss, payload, actorRole, hoy) {
  const src = payload.receta && typeof payload.receta === "object" ? payload.receta : payload;
  const requestedId = String(src.id || payload.id || "").trim();
  const skuRaw = String(src.sku || payload.sku || "").trim();
  const layout = String(src.layout || payload.layout || "").trim().toLowerCase();

  if (skuRaw) validateSku_(skuRaw);
  if (layout && !CONFIG.HOJAS_HMI[layout]) {
    return jsonOut_({ ok: false, error: "INVALID_MACHINE", message: "Máquina no válida: " + layout });
  }
  if (!requestedId && !skuRaw) {
    return jsonOut_({ ok: false, error: "MISSING_ID", message: "Se requiere id o sku para archivar." });
  }

  const sheetRecetas = getSheetByNameInsensitive_(ss, CONFIG.HOJA_RECETAS);
  if (!sheetRecetas) {
    return jsonOut_({
      ok: false,
      error: "SHEET_NOT_FOUND",
      message: "No se encontró la pestaña " + CONFIG.HOJA_RECETAS
    });
  }

  ensureHeaders_(sheetRecetas, CONFIG.RECETAS_EXTRA_HEADERS);

  const rowIndex = locateRecetaRow_(sheetRecetas, requestedId, skuRaw, layout);
  if (rowIndex === -1) {
    return jsonOut_({
      ok: false,
      error: "NOT_FOUND",
      message: "No se encontró la ficha " + (requestedId || skuRaw) + " para archivar."
    });
  }

  const existingReceta = getRowValues_(sheetRecetas, rowIndex);
  const headers = getSheetHeaders_(sheetRecetas);
  const existingObj = rowArrayToObject_(headers, existingReceta);
  const resolvedId = String(existingObj.id || requestedId).trim();
  const resolvedSku = String(existingObj.sku || skuRaw).trim();
  const resolvedLayout = String(existingObj.layout || layout).trim().toLowerCase();
  const versionPrev = String(existingObj.version || "1.0").trim() || "1.0";
  const versionNew = bumpMinorVersion_(versionPrev);

  const patch = {
    id: resolvedId,
    activo: false,
    version: versionNew,
    fecha: hoy
  };
  if (!String(existingObj.legacy_id || "").trim() && resolvedSku) {
    patch.legacy_id = buildLegacyId_(resolvedSku);
  }

  const built = buildRowFromHeaders_(sheetRecetas, patch, existingReceta);
  const diff = computeDiff_(built.headers, existingReceta, built.values);
  writeRowWithFormats_(sheetRecetas, rowIndex, built.headers, built.values);

  appendAuditLog_(ss, {
    actor_rol: actorRole,
    action: "archive",
    id: resolvedId,
    sku: resolvedSku,
    layout: resolvedLayout,
    version_prev: versionPrev,
    version_new: versionNew,
    changed_count: Object.keys(diff).length,
    changes_json: JSON.stringify(diff)
  });

  return jsonOut_({
    ok: true,
    mode: "archive",
    id: resolvedId,
    sku: resolvedSku,
    layout: resolvedLayout,
    activo: false,
    version: versionNew,
    version_prev: versionPrev
  });
}

function handleLogTurno_(ss, payload, actorRole, hoy) {
  const isBatch = Array.isArray(payload.turnos);
  const rawList = isBatch
    ? payload.turnos
    : [payload.turno && typeof payload.turno === "object" ? payload.turno : payload];

  if (isBatch && rawList.length === 0) {
    return jsonOut_({
      ok: false,
      error: "EMPTY_TURNOS",
      message: "No se recibieron registros de turno para guardar."
    });
  }

  const timestamp = new Date().toISOString();
  const normalizedRows = [];

  for (let i = 0; i < rawList.length; i++) {
    const src = rawList[i] && typeof rawList[i] === "object" ? rawList[i] : {};
    const turnoData = Object.assign({}, src);
    validateTextLengths_(turnoData);

    const rawSupervisor = String(turnoData.supervisor !== undefined && turnoData.supervisor !== null ? turnoData.supervisor : "").trim();
    let supervisor = "";
    if (isBatch || rawSupervisor) {
      if (actorRole !== "admin" && actorRole !== "supervisor") {
        return jsonOut_({
          ok: false,
          error: "FORBIDDEN",
          message: "El rol '" + actorRole + "' no tiene permiso para registrar producción de supervisor."
        });
      }
      supervisor = normalizeSupervisor_(rawSupervisor);
      if (!supervisor) {
        return jsonOut_({
          ok: false,
          error: "INVALID_SUPERVISOR",
          message: "Supervisor no válido. Usa Denar, Fabricio o Jaime."
        });
      }
    }

    const sku = String(turnoData.sku || "").trim();
    if (sku) validateSku_(sku);

    const layout = String(turnoData.layout || "").trim().toLowerCase();
    if (layout && !CONFIG.HOJAS_HMI[layout]) {
      return jsonOut_({ ok: false, error: "INVALID_MACHINE", message: "Máquina no válida: " + layout });
    }

    const detalleRaw = turnoData.detalle_json !== undefined
      ? (typeof turnoData.detalle_json === "string"
          ? turnoData.detalle_json
          : JSON.stringify(turnoData.detalle_json))
      : "";
    if (detalleRaw.length > CONFIG.MAX_LONG_TEXT_LEN) {
      throw makeCodedError_(
        "INVALID_LENGTH",
        "El campo detalle_json excede el máximo de " + CONFIG.MAX_LONG_TEXT_LEN + " caracteres."
      );
    }

    normalizedRows.push({
      timestamp: timestamp,
      fecha: String(turnoData.fecha || hoy).trim(),
      turno_horas: turnoData.turno_horas,
      maquina: turnoData.maquina || "",
      layout: layout,
      sku: sku,
      disponibilidad_pct: turnoData.disponibilidad_pct,
      rendimiento_pct: turnoData.rendimiento_pct,
      calidad_pct: turnoData.calidad_pct,
      oee_pct: turnoData.oee_pct,
      paro_min: turnoData.paro_min,
      merma_unid: turnoData.merma_unid,
      bolsas_ok: turnoData.bolsas_ok,
      actor_rol: actorRole,
      detalle_json: detalleRaw,
      supervisor: supervisor,
      bolsas_meta: turnoData.bolsas_meta,
      eficiencia_pct: turnoData.eficiencia_pct
    });
  }

  const sheetTurnos = getOrCreateSheet_(ss, CONFIG.HOJA_TURNOS, CONFIG.TURNOS_HEADERS);
  ensureHeaders_(sheetTurnos, CONFIG.TURNOS_HEADERS);

  const saved = [];
  for (let i = 0; i < normalizedRows.length; i++) {
    const rowObj = normalizedRows[i];
    const built = buildRowFromHeaders_(sheetTurnos, rowObj, null);
    appendCleanRow_(sheetTurnos, built.headers, built.values);
    saved.push(rowObj);
  }

  return jsonOut_({
    ok: true,
    mode: "log_turno",
    count: saved.length,
    timestamp: timestamp,
    actor_rol: actorRole,
    sku: saved[0].sku,
    layout: saved[0].layout,
    supervisor: saved[0].supervisor || "",
    items: saved
  });
}

function validateSku_(rawSku) {
  const sku = String(rawSku || "").trim();
  if (!sku) {
    throw makeCodedError_("MISSING_SKU", "El código SKU es obligatorio.");
  }
  if (sku.length > CONFIG.SKU_MAX_LEN || !SKU_REGEX.test(sku)) {
    throw makeCodedError_(
      "INVALID_SKU",
      "El código SKU debe tener máximo " + CONFIG.SKU_MAX_LEN + " caracteres y solo usar letras, números, '.', '_', '-' o '/'."
    );
  }
  return sku;
}

function validateTextLengths_(obj) {
  if (!obj || typeof obj !== "object") return;
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const val = obj[key];
    if (typeof val !== "string") continue;
    const maxLen = LONG_TEXT_FIELDS.has(key) ? CONFIG.MAX_LONG_TEXT_LEN : CONFIG.MAX_TEXT_LEN;
    if (val.length > maxLen) {
      throw makeCodedError_(
        "INVALID_LENGTH",
        "El campo '" + key + "' excede el máximo de " + maxLen + " caracteres."
      );
    }
  }
}

function isCampoTexto_(key) {
  return CAMPOS_TEXTO.has(key) || CAMPOS_TEXTO_REGEX.test(key);
}

function sanitizeFormulaText_(str) {
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function safeDecode_(str) {
  try {
    return decodeURIComponent(str);
  } catch (err) {
    return str;
  }
}

/**
 * Valida y normaliza rutas de fotos hacia img/envases/ en GitHub Raw.
 * Rechaza http://, path traversal (..), dominios arbitrarios y extensiones no permitidas.
 */
function normalizeFoto_(raw) {
  const txt = String(raw || "").trim();
  if (!txt || PLACEHOLDERS_VACIOS.has(txt.toLowerCase())) return "";

  const decoded = safeDecode_(txt);
  if (txt.indexOf("..") !== -1 || decoded.indexOf("..") !== -1 ||
      txt.indexOf("\\") !== -1 || decoded.indexOf("\\") !== -1 ||
      /[\x00-\x1f]/.test(txt)) {
    throw makeCodedError_("INVALID_FOTO_URL", "La ruta de foto contiene caracteres o secuencias no permitidas.");
  }

  if (/^http:\/\//i.test(txt)) {
    throw makeCodedError_("INVALID_FOTO_URL", "No se permiten URLs inseguras (http://) para fotos.");
  }

  if (/^https:\/\//i.test(txt)) {
    const repoMatch = txt.match(REPO_PHOTO_HTTPS_REGEX);
    if (!repoMatch) {
      throw makeCodedError_(
        "INVALID_FOTO_URL",
        "Solo se permiten fotos del repositorio oficial en https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/ con extensión .jpg, .jpeg, .png o .webp."
      );
    }
    const repoFile = repoMatch[1];
    const repoFileDecoded = safeDecode_(repoFile);
    if (repoFile.indexOf("..") !== -1 || repoFileDecoded.indexOf("..") !== -1 || !IMAGE_FILENAME_REGEX.test(repoFile)) {
      throw makeCodedError_("INVALID_FOTO_URL", "Nombre de archivo de foto inválido.");
    }
    return CONFIG.GITHUB_RAW_BASE + repoFile;
  }

  if (/^[a-z][a-z0-9+.\-]*:/i.test(txt)) {
    throw makeCodedError_("INVALID_FOTO_URL", "Esquema de URL no permitido para fotos.");
  }

  const cleanFile = txt.replace(/^\/+/, "").replace(/^img\/envases\//i, "");
  if (!cleanFile || cleanFile.indexOf("/") !== -1 || !IMAGE_FILENAME_REGEX.test(cleanFile)) {
    throw makeCodedError_(
      "INVALID_FOTO_URL",
      "Usa solo el nombre de archivo de imagen (.jpg, .jpeg, .png, .webp) sin rutas externas ni '..'."
    );
  }
  return CONFIG.GITHUB_RAW_BASE + cleanFile;
}

function getSheetByNameInsensitive_(ss, targetName) {
  const exact = ss.getSheetByName(targetName);
  if (exact) return exact;
  const needle = String(targetName || "").trim().toLowerCase();
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().trim().toLowerCase() === needle) {
      return sheets[i];
    }
  }
  return null;
}

function getOrCreateSheet_(ss, name, headers) {
  let sheet = getSheetByNameInsensitive_(ss, name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
    return sheet;
  }
  if (sheet.getLastRow() === 0 && headers && headers.length) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
}

function getSheetHeaders_(sheet) {
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return [];
  return sheet.getRange(1, 1, 1, lastCol).getValues()[0];
}

function ensureHeaders_(sheet, extraHeaders) {
  if (!extraHeaders || !extraHeaders.length) return getSheetHeaders_(sheet);
  const existing = getSheetHeaders_(sheet);
  const seen = new Set(existing.map(function(h) {
    return String(h || "").trim().toLowerCase();
  }));
  const missing = [];
  for (let i = 0; i < extraHeaders.length; i++) {
    const h = String(extraHeaders[i] || "").trim();
    if (h && !seen.has(h.toLowerCase())) {
      missing.push(h);
      seen.add(h.toLowerCase());
    }
  }
  if (missing.length > 0) {
    const startCol = existing.length + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
    return existing.concat(missing);
  }
  return existing;
}

function buildLegacyId_(sku) {
  const clean = String(sku || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean ? "sku-" + clean : "";
}

function buildCompositeId_(sku, layout) {
  const legacy = buildLegacyId_(sku);
  const lay = String(layout || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!legacy) return "";
  return lay ? legacy + "--" + lay : legacy;
}

function bumpMinorVersion_(ver) {
  const s = String(ver || "").trim();
  const match = s.match(/^(\d+)\.(\d+)$/);
  if (match) {
    return match[1] + "." + (parseInt(match[2], 10) + 1);
  }
  const majorOnly = s.match(/^(\d+)$/);
  if (majorOnly) {
    return majorOnly[1] + ".1";
  }
  return "1.1";
}

function rowArrayToObject_(headers, rowValues) {
  const obj = {};
  for (let i = 0; i < headers.length; i++) {
    const key = String(headers[i] || "").trim();
    if (key) obj[key] = rowValues[i];
  }
  return obj;
}

function computeDiff_(headers, prevRow, nextValues) {
  const diff = {};
  for (let i = 0; i < headers.length; i++) {
    const key = String(headers[i] || "").trim();
    if (!key) continue;
    const prevRaw = prevRow && i < prevRow.length ? prevRow[i] : "";
    const nextRaw = i < nextValues.length ? nextValues[i] : "";
    const prevStr = prevRaw === null || prevRaw === undefined ? "" : String(prevRaw).trim();
    const nextStr = nextRaw === null || nextRaw === undefined ? "" : String(nextRaw).trim();
    if (prevStr !== nextStr) {
      diff[key] = { prev: prevRaw === undefined ? "" : prevRaw, next: nextRaw === undefined ? "" : nextRaw };
    }
  }
  return diff;
}

function appendAuditLog_(ss, entry) {
  const sheet = getOrCreateSheet_(ss, CONFIG.HOJA_HISTORIAL, CONFIG.HISTORIAL_HEADERS);
  ensureHeaders_(sheet, CONFIG.HISTORIAL_HEADERS);
  const rawChanges = String(entry.changes_json || "");
  const safeChanges = rawChanges.length > 45000 ? rawChanges.slice(0, 44990) + "...(trunc)" : rawChanges;
  const rowObj = {
    timestamp: new Date().toISOString(),
    actor_rol: String(entry.actor_rol || ""),
    action: String(entry.action || ""),
    id: String(entry.id || ""),
    sku: String(entry.sku || ""),
    layout: String(entry.layout || ""),
    version_prev: String(entry.version_prev || ""),
    version_new: String(entry.version_new || ""),
    changed_count: Number(entry.changed_count || 0),
    changes_json: safeChanges
  };
  const built = buildRowFromHeaders_(sheet, rowObj, null);
  appendCleanRow_(sheet, built.headers, built.values);
}

// Devuelve el número de fila (1-based) donde coincide el id, o -1 si no existe
function findRowById_(sheet, targetId) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1 || !targetId) return -1;

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const colIdx = headers.findIndex(function(h) {
    return String(h || "").trim().toLowerCase() === "id";
  });
  if (colIdx === -1) return -1;

  const needle = String(targetId || "").trim().toLowerCase();
  const values = sheet.getRange(2, colIdx + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || "").trim().toLowerCase() === needle) {
      return i + 2;
    }
  }
  return -1;
}

function findRowBySkuAndLayout_(sheet, sku, layout) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1 || !sku || !layout) return -1;

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const skuIdx = headers.findIndex(function(h) {
    return String(h || "").trim().toLowerCase() === "sku";
  });
  const layoutIdx = headers.findIndex(function(h) {
    return String(h || "").trim().toLowerCase() === "layout";
  });
  if (skuIdx === -1 || layoutIdx === -1) return -1;

  const needleSku = String(sku).trim().toLowerCase();
  const needleLayout = String(layout).trim().toLowerCase();
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  for (let i = 0; i < rows.length; i++) {
    const rSku = String(rows[i][skuIdx] || "").trim().toLowerCase();
    const rLay = String(rows[i][layoutIdx] || "").trim().toLowerCase();
    if (rSku === needleSku && rLay === needleLayout) {
      return i + 2;
    }
  }
  return -1;
}

function locateRecetaRow_(sheet, requestedId, sku, layout) {
  if (requestedId) {
    const byReq = findRowById_(sheet, requestedId);
    if (byReq !== -1) return byReq;
  }
  if (sku && layout) {
    const byComposite = findRowById_(sheet, buildCompositeId_(sku, layout));
    if (byComposite !== -1) return byComposite;
    const byPair = findRowBySkuAndLayout_(sheet, sku, layout);
    if (byPair !== -1) return byPair;
  }
  if (sku) {
    const legacyId = buildLegacyId_(sku);
    const byLegacy = findRowById_(sheet, legacyId);
    if (byLegacy !== -1) {
      if (!layout) return byLegacy;
      const headers = getSheetHeaders_(sheet);
      const existing = rowArrayToObject_(headers, getRowValues_(sheet, byLegacy));
      const existingLayout = String(existing.layout || "").trim().toLowerCase();
      if (!existingLayout || existingLayout === layout) return byLegacy;
    }
  }
  return -1;
}

function getRowValues_(sheet, rowIndex) {
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return [];
  return sheet.getRange(rowIndex, 1, 1, lastCol).getValues()[0];
}

function buildRowFromHeaders_(sheet, dataObj, existingRow) {
  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];

  const values = headers.map(function(rawHeader, idx) {
    const key = String(rawHeader || "").trim();
    const hasExisting = Boolean(existingRow && idx < existingRow.length);
    if (!key) return hasExisting ? existingRow[idx] : "";

    if (existingRow && !Object.prototype.hasOwnProperty.call(dataObj, key)) {
      return hasExisting ? existingRow[idx] : "";
    }

    const val = Object.prototype.hasOwnProperty.call(dataObj, key) ? dataObj[key] : "";
    const rawStr = val === null || val === undefined ? "" : String(val);
    const strVal = rawStr.trim();
    if (!strVal || PLACEHOLDERS_VACIOS.has(strVal.toLowerCase())) {
      return "";
    }

    if (CAMPOS_BOOL.has(key) || /_on$/i.test(key)) {
      if (typeof val === "boolean") return val;
      const upper = strVal.toUpperCase();
      return upper === "TRUE" || upper === "VERDADERO" || upper === "1" || upper === "SI" || upper === "SÍ";
    }

    if (isCampoTexto_(key)) {
      return sanitizeFormulaText_(strVal);
    }

    if (typeof val === "number") return Number.isFinite(val) ? val : "";
    const normalized = strVal.replace(",", ".");
    if (/^-?\d+(\.\d+)?$/.test(normalized)) {
      return Number(normalized);
    }

    return sanitizeFormulaText_(strVal);
  });

  return { headers: headers, values: values };
}

function writeRowWithFormats_(sheet, rowIndex, headers, rowValues) {
  if (!rowValues.length) return;
  const range = sheet.getRange(rowIndex, 1, 1, rowValues.length);
  const existingFormats = range.getNumberFormats()[0] || [];
  const formats = [];
  for (let i = 0; i < rowValues.length; i++) {
    const key = String(headers[i] || "").trim();
    if (key && isCampoTexto_(key)) {
      formats.push("@");
    } else {
      formats.push(existingFormats[i] || "");
    }
  }
  range.setNumberFormats([formats]);
  range.setValues([rowValues]);
}

function appendCleanRow_(sheet, headers, rowValues) {
  const nextRow = sheet.getLastRow() + 1;
  writeRowWithFormats_(sheet, nextRow, headers, rowValues);
  return nextRow;
}

/**
 * Crea una copia semanal automática de la hoja activa en Google Drive,
 * reteniendo únicamente las últimas 8 copias automáticas.
 */
function createWeeklyBackup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const folderId = props.getProperty("BACKUP_FOLDER_ID") || CONFIG.BACKUP_FOLDER_ID;
  const folder = DriveApp.getFolderById(folderId);
  const fecha = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const backupName = CONFIG.BACKUP_PREFIX + fecha;
  const sourceFile = DriveApp.getFileById(ss.getId());
  const copied = sourceFile.makeCopy(backupName, folder);

  const filesIter = folder.getFiles();
  const backups = [];
  while (filesIter.hasNext()) {
    const f = filesIter.next();
    if (f.getName().indexOf(CONFIG.BACKUP_PREFIX) === 0) {
      backups.push({
        file: f,
        name: f.getName(),
        created: f.getDateCreated().getTime()
      });
    }
  }
  backups.sort(function(a, b) {
    if (b.created !== a.created) return b.created - a.created;
    return b.name.localeCompare(a.name);
  });

  const removed = [];
  for (let i = CONFIG.BACKUP_KEEP_COUNT; i < backups.length; i++) {
    backups[i].file.setTrashed(true);
    removed.push(backups[i].name);
  }

  return {
    ok: true,
    name: backupName,
    id: copied.getId(),
    kept: Math.min(backups.length, CONFIG.BACKUP_KEEP_COUNT),
    removed: removed
  };
}

/**
 * Instala de forma idempotente el disparador semanal (domingos 02:00).
 */
function installWeeklyBackupTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "createWeeklyBackup") {
      return { ok: true, status: "already_installed" };
    }
  }
  ScriptApp.newTrigger("createWeeklyBackup")
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(2)
    .create();
  return { ok: true, status: "installed" };
}

function makeCodedError_(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
