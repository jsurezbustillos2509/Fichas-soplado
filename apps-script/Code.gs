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
  "agujas_R_casquillo", "agujas_R_cuchilla", "agujas_R_cuello",
  "herramientas_cono", "herramientas_funda", "herramientas_cuello"
]);

const CAMPOS_TEXTO_REGEX = /(_codigo|^agujas_|^herramientas_)/i;

const CAMPOS_BOOL = new Set([
  "unidad_confirmada",
  "calef_cuchilla", "calef_turbina_1", "calef_turbina_2", "calef_turbina_3"
]);

const ALLOWED_ACTIONS = new Set(["create", "update"]);

const PLACEHOLDERS_VACIOS = new Set([".", "-", "—", "n/a", "na"]);

function doGet() {
  return jsonOut_({ ok: true, servicio: "Fichas Soplado API", version: "2.1" });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: "EMPTY_BODY", message: "No se recibieron datos." });
    }

    const payload = JSON.parse(e.postData.contents);

    if (String(payload.pin || "").trim() !== String(CONFIG.PIN_ADMIN)) {
      return jsonOut_({ ok: false, error: "INVALID_PIN", message: "PIN incorrecto." });
    }

    const action = String(payload.action || "").trim().toLowerCase();
    if (!ALLOWED_ACTIONS.has(action)) {
      return jsonOut_({
        ok: false,
        error: "INVALID_ACTION",
        message: "Acción no válida: " + (action || "(vacía)")
      });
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

    if (action === "update") {
      if (rowIndexReceta === -1) {
        return jsonOut_({ ok: false, error: "NOT_FOUND", message: "No se encontró el ID " + id + " para actualizar." });
      }

      const existingReceta = getRowValues_(sheetRecetas, rowIndexReceta);
      const builtReceta = buildRowFromHeaders_(sheetRecetas, receta, existingReceta);
      writeRowWithFormats_(sheetRecetas, rowIndexReceta, builtReceta.headers, builtReceta.values);

      const rowIndexHmi = findRowById_(sheetHmi, id);
      if (rowIndexHmi !== -1) {
        const existingHmi = getRowValues_(sheetHmi, rowIndexHmi);
        const builtHmi = buildRowFromHeaders_(sheetHmi, hmi, existingHmi);
        writeRowWithFormats_(sheetHmi, rowIndexHmi, builtHmi.headers, builtHmi.values);
      } else {
        const builtHmiNew = buildRowFromHeaders_(sheetHmi, hmi, null);
        appendCleanRow_(sheetHmi, builtHmiNew.headers, builtHmiNew.values);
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

    const builtRecetaNew = buildRowFromHeaders_(sheetRecetas, receta, null);
    const builtHmiNew = buildRowFromHeaders_(sheetHmi, hmi, null);
    appendCleanRow_(sheetRecetas, builtRecetaNew.headers, builtRecetaNew.values);
    appendCleanRow_(sheetHmi, builtHmiNew.headers, builtHmiNew.values);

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

function isCampoTexto_(key) {
  return CAMPOS_TEXTO.has(key) || CAMPOS_TEXTO_REGEX.test(key);
}

function sanitizeFormulaText_(str) {
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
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
    if (!key) return existingRow ? existingRow[idx] : "";

    if (existingRow && !Object.prototype.hasOwnProperty.call(dataObj, key)) {
      return existingRow[idx];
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

    if (typeof val === "number") return val;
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
  const formats = range.getNumberFormats()[0];
  for (var i = 0; i < headers.length; i++) {
    const key = String(headers[i] || "").trim();
    if (key && isCampoTexto_(key)) {
      formats[i] = "@";
    }
  }
  range.setNumberFormats([formats]);
  range.setValues([rowValues]);
}

function appendCleanRow_(sheet, headers, rowValues) {
  const nextRow = sheet.getLastRow() + 1;
  writeRowWithFormats_(sheet, nextRow, headers, rowValues);
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
