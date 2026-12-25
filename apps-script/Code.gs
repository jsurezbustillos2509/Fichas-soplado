/**
 * Backend para Fichas de Proceso Soplado (Crear, Clonar y Editar SKUs)
 * Respaldo versionado en repositorio: apps-script/Code.gs
 */

const CONFIG = {
  PIN_ADMIN: "1402",
  HOJA_RECETAS: "Recetas",
  HOJAS_HMI: {
    "qcm-75-1": "QCM-75-1",
    "qcm-75":   "QCM-75",
    "bekum":    "BEKUM",
    "pet-1":    "PET-1"
  },
  GITHUB_RAW_ROOT: "https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/main/",
  GITHUB_RAW_BASE: "https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/main/img/envases/"
};

const CAMPOS_TEXTO = new Set([
  "id", "layout", "sku", "desc", "maquina", "hmi", "cicloTipo",
  "bolsasPeriodo", "foto", "fecha", "version", "leyenda", "observaciones",
  "mp1_nombre", "mp1_codigo", "mp2_nombre", "mp2_codigo",
  "master_nombre", "master_codigo", "manga_estado", "manga_nota",
  "agujas_L_casquillo", "agujas_L_cuchilla", "agujas_L_cuello",
  "agujas_R_casquillo", "agujas_R_cuchilla", "agujas_R_cuello"
]);

const CAMPOS_BOOL = new Set([
  "unidad_confirmada",
  "calef_cuchilla", "calef_turbina_1", "calef_turbina_2", "calef_turbina_3"
]);

const PLACEHOLDERS_VACIOS = new Set([".", "-", "—", "n/a", "na"]);

function doGet() {
  return jsonOut_({ ok: true, servicio: "Fichas Soplado API", version: "2.0" });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: "EMPTY_BODY", message: "No se recibieron datos." });
    }

    const payload = JSON.parse(e.postData.contents);
    const action = String(payload.action || "create").trim().toLowerCase();

    if (String(payload.pin || "").trim() !== String(CONFIG.PIN_ADMIN)) {
      return jsonOut_({ ok: false, error: "INVALID_PIN", message: "PIN incorrecto." });
    }

    const receta = payload.receta || {};
    const hmi = payload.hmi || {};
    const layout = String(receta.layout || "").trim().toLowerCase();
    const sku = String(receta.sku || "").trim();

    if (!layout || !CONFIG.HOJAS_HMI[layout]) {
      return jsonOut_({ ok: false, error: "INVALID_MACHINE", message: "Máquina no válida: " + layout });
    }
    if (!sku) {
      return jsonOut_({ ok: false, error: "MISSING_SKU", message: "El código SKU es obligatorio." });
    }

    const id = String(receta.id || buildId_(sku)).trim();
    receta.id = id;
    receta.sku = sku;
    receta.layout = layout;
    hmi.id = id;
    hmi.sku = sku;

    receta.foto = normalizeFoto_(receta.foto);

    const hoy = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
    if (!receta.fecha) receta.fecha = hoy;
    if (!receta.version) receta.version = "1.0";

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetRecetas = getSheetByNameInsensitive_(ss, CONFIG.HOJA_RECETAS);
    const sheetHmi = getSheetByNameInsensitive_(ss, CONFIG.HOJAS_HMI[layout]);

    if (!sheetRecetas || !sheetHmi) {
      return jsonOut_({
        ok: false,
        error: "SHEET_NOT_FOUND",
        message: "No se encontró la pestaña " + CONFIG.HOJA_RECETAS + " o " + CONFIG.HOJAS_HMI[layout]
      });
    }

    const rowIndexReceta = findRowById_(sheetRecetas, id);
    const filaReceta = buildRowFromHeaders_(sheetRecetas, receta);
    const filaHmi = buildRowFromHeaders_(sheetHmi, hmi);

    if (action === "update") {
      if (rowIndexReceta === -1) {
        return jsonOut_({ ok: false, error: "NOT_FOUND", message: "No se encontró el ID " + id + " para actualizar." });
      }
      sheetRecetas.getRange(rowIndexReceta, 1, 1, filaReceta.length).setValues([filaReceta]);

      const rowIndexHmi = findRowById_(sheetHmi, id);
      if (rowIndexHmi !== -1) {
        sheetHmi.getRange(rowIndexHmi, 1, 1, filaHmi.length).setValues([filaHmi]);
      } else {
        appendCleanRow_(sheetHmi, filaHmi);
      }

      return jsonOut_({ ok: true, mode: "update", id: id, sku: sku, layout: layout });
    }

    // Modo "create" (nuevo SKU o clonado)
    if (rowIndexReceta !== -1) {
      return jsonOut_({
        ok: false,
        error: "DUPLICATE_ID",
        message: "El SKU (" + id + ") ya existe en la hoja " + sheetRecetas.getName() + "."
      });
    }

    appendCleanRow_(sheetRecetas, filaReceta);
    appendCleanRow_(sheetHmi, filaHmi);

    return jsonOut_({ ok: true, mode: "create", id: id, sku: sku, layout: layout });

  } catch (err) {
    return jsonOut_({
      ok: false,
      error: "SERVER_ERROR",
      message: err && err.message ? err.message : String(err)
    });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

/**
 * Normaliza rutas de fotos hacia img/envases/ en GitHub Raw:
 * - "500128.320.jpg" -> ".../main/img/envases/500128.320.jpg"
 * - "img/envases/500128.320.jpg" -> ".../main/img/envases/500128.320.jpg"
 * - ".../Fichas-soplado/main/500128.320.jpg" -> ".../main/img/envases/500128.320.jpg"
 * - URLs externas (otro dominio) se conservan intactas.
 */
function normalizeFoto_(raw) {
  const txt = String(raw || "").trim();
  if (!txt || PLACEHOLDERS_VACIOS.has(txt.toLowerCase())) return "";

  const repoMatch = txt.match(
    /^https?:\/\/raw\.githubusercontent\.com\/jsurezbustillos2509\/Fichas-soplado\/[^/]+\/(?:img\/envases\/)?([^/?#]+)$/i
  );
  if (repoMatch) {
    return CONFIG.GITHUB_RAW_BASE + repoMatch[1];
  }

  if (/^https?:\/\//i.test(txt)) {
    return txt;
  }

  const cleanFile = txt.replace(/^\/+/, "").replace(/^img\/envases\//i, "");
  return cleanFile ? CONFIG.GITHUB_RAW_BASE + cleanFile : "";
}

function getSheetByNameInsensitive_(ss, targetName) {
  const exact = ss.getSheetByName(targetName);
  if (exact) return exact;
  const needle = String(targetName || "").trim().toLowerCase();
  const sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().trim().toLowerCase() === needle) {
      return sheets[i];
    }
  }
  return null;
}

function buildId_(sku) {
  const clean = String(sku || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return "sku-" + clean;
}

// Devuelve el número de fila (1-based) donde coincide el id, o -1 si no existe
function findRowById_(sheet, targetId) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return -1;

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const colIdx = headers.findIndex(function(h) {
    return String(h || "").trim().toLowerCase() === "id";
  });
  if (colIdx === -1) return -1;

  const needle = String(targetId || "").trim().toLowerCase();
  const values = sheet.getRange(2, colIdx + 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0] || "").trim().toLowerCase() === needle) {
      return i + 2; // +2 porque empieza en la fila 2
    }
  }
  return -1;
}

function buildRowFromHeaders_(sheet, dataObj) {
  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];

  return headers.map(function(rawHeader) {
    const key = String(rawHeader || "").trim();
    if (!key) return "";

    const val = Object.prototype.hasOwnProperty.call(dataObj, key) ? dataObj[key] : "";
    const strVal = val === null || val === undefined ? "" : String(val).trim();
    if (!strVal || PLACEHOLDERS_VACIOS.has(strVal.toLowerCase())) {
      return "";
    }

    if (CAMPOS_BOOL.has(key) || /_on$/i.test(key)) {
      if (typeof val === "boolean") return val;
      const upper = strVal.toUpperCase();
      return upper === "TRUE" || upper === "VERDADERO" || upper === "1" || upper === "SI" || upper === "SÍ";
    }

    if (CAMPOS_TEXTO.has(key)) {
      return strVal;
    }

    if (typeof val === "number") return val;
    const normalized = strVal.replace(",", ".");
    if (/^-?\d+(\.\d+)?$/.test(normalized)) {
      return Number(normalized);
    }

    return strVal;
  });
}

function appendCleanRow_(sheet, rowValues) {
  const nextRow = sheet.getLastRow() + 1;
  sheet.getRange(nextRow, 1, 1, rowValues.length).setValues([rowValues]);
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
