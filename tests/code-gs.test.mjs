import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CODE_GS_PATH = path.join(ROOT, "apps-script", "Code.gs");
const CODE_GS_SRC = fs.readFileSync(CODE_GS_PATH, "utf8");

function createMockSheet(name, initialRows = []) {
  const rows = initialRows.map((r) => r.slice());
  const formats = [];

  const ensureRow = (rIdx) => {
    while (rows.length <= rIdx) rows.push([]);
    while (formats.length <= rIdx) formats.push([]);
  };

  return {
    _rows: rows,
    _formats: formats,
    getName: () => name,
    getLastRow: () => rows.length,
    getLastColumn: () => rows.reduce((max, r) => Math.max(max, r.length), 0),
    deleteRow: (row1Based) => {
      rows.splice(row1Based - 1, 1);
      formats.splice(row1Based - 1, 1);
    },
    getRange: (row, col, numRows = 1, numCols = 1) => ({
      getValues: () => {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const ri = row - 1 + r;
          const srcRow = rows[ri] || [];
          const rowOut = [];
          for (let c = 0; c < numCols; c++) {
            const ci = col - 1 + c;
            rowOut.push(ci < srcRow.length ? srcRow[ci] : "");
          }
          out.push(rowOut);
        }
        return out;
      },
      setValues: (matrix) => {
        for (let r = 0; r < matrix.length; r++) {
          const ri = row - 1 + r;
          ensureRow(ri);
          for (let c = 0; c < matrix[r].length; c++) {
            rows[ri][col - 1 + c] = matrix[r][c];
          }
        }
      },
      getNumberFormats: () => {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const ri = row - 1 + r;
          const srcFmt = formats[ri] || [];
          const rowOut = [];
          for (let c = 0; c < numCols; c++) {
            const ci = col - 1 + c;
            rowOut.push(ci < srcFmt.length ? srcFmt[ci] : "");
          }
          out.push(rowOut);
        }
        return out;
      },
      setNumberFormats: (matrix) => {
        for (let r = 0; r < matrix.length; r++) {
          const ri = row - 1 + r;
          ensureRow(ri);
          for (let c = 0; c < matrix[r].length; c++) {
            formats[ri][col - 1 + c] = matrix[r][c];
          }
        }
      }
    }),
    rowAsObject: (row1Based) => {
      const headers = rows[0] || [];
      const vals = rows[row1Based - 1] || [];
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = vals[i];
      });
      return obj;
    }
  };
}

function createCodeGsEnv() {
  const propsStore = new Map();
  const cacheStore = new Map();
  const sheets = new Map();

  const recetasHeaders = [
    "id", "sku", "layout", "maquina", "desc", "foto", "observaciones",
    "version", "fecha", "col_extra_iso"
  ];
  const hmiHeaders = ["id", "sku", "time1_BLOW", "agujas_L_casquillo"];

  const addSheet = (s) => {
    sheets.set(s.getName(), s);
    return s;
  };

  addSheet(createMockSheet("Recetas", [recetasHeaders]));
  addSheet(createMockSheet("QCM-75-1", [hmiHeaders]));
  addSheet(createMockSheet("QCM-75", [hmiHeaders]));
  addSheet(createMockSheet("BEKUM", [hmiHeaders]));
  addSheet(createMockSheet("PET-1", [["id", "sku", "time_c_mould"]]));

  const mockSpreadsheet = {
    getId: () => "mock-ss-id",
    getSheetByName: (name) => sheets.get(name) || null,
    getSheets: () => [...sheets.values()],
    insertSheet: (name) => addSheet(createMockSheet(name, []))
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    decodeURIComponent,
    encodeURIComponent,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => mockSpreadsheet
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (propsStore.has(k) ? propsStore.get(k) : null),
        setProperty: (k, v) => propsStore.set(k, String(v)),
        setProperties: (obj) => {
          for (const [k, v] of Object.entries(obj)) propsStore.set(k, String(v));
        },
        deleteProperty: (k) => propsStore.delete(k)
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => {
          const entry = cacheStore.get(k);
          if (!entry) return null;
          if (entry.expiresAt && entry.expiresAt <= Date.now()) {
            cacheStore.delete(k);
            return null;
          }
          return entry.val;
        },
        put: (k, v, ttlSec = 600) => {
          cacheStore.set(k, {
            val: String(v),
            expiresAt: Date.now() + ttlSec * 1000
          });
        },
        remove: (k) => cacheStore.delete(k)
      })
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => true,
        releaseLock: () => {}
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: "SHA_256" },
      computeDigest: (_algo, input) => {
        const buf = crypto.createHash("sha256").update(String(input), "utf8").digest();
        // Igual que Apps Script: bytes firmados (-128..127)
        return Array.from(buf, (b) => (b >= 128 ? b - 256 : b));
      },
      getUuid: () => crypto.randomUUID(),
      formatDate: (date) => date.toISOString().slice(0, 10)
    },
    Session: {
      getScriptTimeZone: () => "America/La_Paz"
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text) => ({
        _text: text,
        getContent() {
          return this._text;
        },
        setMimeType() {
          return this;
        }
      })
    }
  };

  vm.runInNewContext(CODE_GS_SRC, sandbox, { filename: CODE_GS_PATH });

  const post = (body) => {
    const out = sandbox.doPost({
      postData: { contents: JSON.stringify(body) }
    });
    return JSON.parse(out.getContent());
  };

  const get = (e) => JSON.parse(sandbox.doGet(e).getContent());

  return { sandbox, post, get, sheets, propsStore, cacheStore };
}

test("Code.gs v3.0: auth lifecycle, RBAC lockout, create/sanitize/validate, non-destructive update + audit, molinero log_turno y archive soft-delete", () => {
  const { sandbox, post, get, sheets } = createCodeGsEnv();

  // doGet reporta v3.0
  const health = get();
  assert.equal(health.ok, true);
  assert.equal(health.version, "3.0");

  // 1) AUTH_NOT_CONFIGURED antes de setupAuthPins()
  const beforeSetup = post({ action: "auth", pin: "9991" });
  assert.equal(beforeSetup.ok, false);
  assert.equal(beforeSetup.error, "AUTH_NOT_CONFIGURED");

  // Rechaza placeholders por defecto
  assert.throws(() => sandbox.setupAuthPins(), /placeholder|INVALID_SETUP|CAMBIA_ADMIN/i);

  // 2) setupAuthPins() + auth exitoso por rol + lockout tras 5 fallos
  const setupRes = sandbox.setupAuthPins("9991", "8882", "7773");
  assert.equal(setupRes.ok, true);

  for (let i = 1; i <= 4; i++) {
    const bad = post({ action: "auth", pin: "0000" });
    assert.equal(bad.ok, false);
    assert.equal(bad.error, "INVALID_PIN");
    assert.equal(bad.remainingAttempts, 5 - i);
  }
  const fifthFail = post({ action: "auth", pin: "0000" });
  assert.equal(fifthFail.ok, false);
  assert.equal(fifthFail.error, "RATE_LIMITED");

  // Mientras dura el lockout incluso el PIN válido queda bloqueado
  const blockedValid = post({ action: "auth", pin: "9991" });
  assert.equal(blockedValid.ok, false);
  assert.equal(blockedValid.error, "RATE_LIMITED");

  // Nuevo entorno limpio para probar sesiones por rol y CRUD
  const env = createCodeGsEnv();
  env.sandbox.setupAuthPins("9991", "8882", "7773");

  const authAdmin = env.post({ action: "auth", pin: "9991" });
  const authSup = env.post({ action: "auth", pin: "8882" });
  const authMol = env.post({ action: "auth", pin: "7773" });
  assert.equal(authAdmin.ok, true);
  assert.equal(authAdmin.role, "admin");
  assert.ok(authAdmin.token);
  assert.equal(authSup.role, "supervisor");
  assert.equal(authMol.role, "molinero");

  // 3) create: deriva ID compuesto, aplica formato '@', neutraliza fórmula, rechaza fotos inseguras
  const badHttp = env.post({
    action: "create",
    token: authAdmin.token,
    receta: { sku: "500128.999", layout: "qcm-75-1", maquina: "QCM-75-1", foto: "http://evil.example/a.jpg" },
    hmi: {}
  });
  assert.equal(badHttp.ok, false);
  assert.equal(badHttp.error, "INVALID_FOTO_URL");

  const badTraversal = env.post({
    action: "create",
    token: authAdmin.token,
    receta: { sku: "500128.999", layout: "qcm-75-1", maquina: "QCM-75-1", foto: "../secret.png" },
    hmi: {}
  });
  assert.equal(badTraversal.ok, false);
  assert.equal(badTraversal.error, "INVALID_FOTO_URL");

  const created = env.post({
    action: "create",
    token: authAdmin.token,
    receta: {
      sku: "500128.901",
      layout: "qcm-75-1",
      maquina: "QCM-75-1",
      desc: "=IMPORTDATA(\"https://evil.example\")",
      observaciones: "Prueba inicial",
      foto: "500128.901.jpg",
      col_extra_iso: "CONSERVAR_ESTO"
    },
    hmi: {
      time1_BLOW: 22.5,
      agujas_L_casquillo: "22.05"
    }
  });
  assert.equal(created.ok, true);
  assert.equal(created.id, "sku-500128-901--qcm-75-1");
  assert.equal(created.legacy_id, "sku-500128-901");
  assert.equal(created.version, "1.0");
  assert.equal(created.activo, true);

  const recetasSheet = env.sheets.get("Recetas");
  const hmiSheet = env.sheets.get("QCM-75-1");
  const recRow2 = recetasSheet.rowAsObject(2);
  assert.equal(recRow2.id, "sku-500128-901--qcm-75-1");
  assert.equal(recRow2.desc, "'=IMPORTDATA(\"https://evil.example\")");
  assert.equal(recRow2.col_extra_iso, "CONSERVAR_ESTO");
  assert.match(recRow2.foto, /^https:\/\/raw\.githubusercontent\.com\/jsurezbustillos2509\/Fichas-soplado\/main\/img\/envases\/500128\.901\.jpg$/);

  const headers = recetasSheet._rows[0];
  const skuColIdx = headers.indexOf("sku");
  const idColIdx = headers.indexOf("id");
  assert.equal(recetasSheet._formats[1][skuColIdx], "@", "sku debe tener formato texto '@'");
  assert.equal(recetasSheet._formats[1][idColIdx], "@", "id debe tener formato texto '@'");

  const hmiAgujasIdx = hmiSheet._rows[0].indexOf("agujas_L_casquillo");
  assert.equal(hmiSheet._formats[1][hmiAgujasIdx], "@", "agujas_* debe tener formato texto '@'");
  assert.equal(hmiSheet._rows[1][hmiAgujasIdx], "22.05");

  // 4) update: merge no destructivo preservando col_extra_iso, version 1.0 -> 1.1, fila en HISTORIAL_CAMBIOS
  const updated = env.post({
    action: "update",
    token: authSup.token,
    receta: {
      id: "sku-500128-901--qcm-75-1",
      sku: "500128.901",
      layout: "qcm-75-1",
      observaciones: "Actualizado por supervisor"
    },
    hmi: {
      time1_BLOW: 24.0
    }
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.version_prev, "1.0");
  assert.equal(updated.version, "1.1");

  const recAfterUpdate = recetasSheet.rowAsObject(2);
  assert.equal(recAfterUpdate.version, "1.1");
  assert.equal(recAfterUpdate.observaciones, "Actualizado por supervisor");
  assert.equal(recAfterUpdate.col_extra_iso, "CONSERVAR_ESTO", "update debe preservar columnas extra no enviadas");
  assert.equal(hmiSheet.rowAsObject(2).time1_BLOW, 24);
  assert.equal(hmiSheet.rowAsObject(2).agujas_L_casquillo, "22.05", "update HMI debe preservar campos existentes");

  const histSheet = env.sheets.get("HISTORIAL_CAMBIOS");
  assert.ok(histSheet, "HISTORIAL_CAMBIOS debe crearse automáticamente");
  assert.ok(histSheet.getLastRow() >= 3, "HISTORIAL_CAMBIOS debe contener filas create y update");
  const updateAudit = histSheet.rowAsObject(histSheet.getLastRow());
  assert.equal(updateAudit.action, "update");
  assert.equal(updateAudit.actor_rol, "supervisor");
  assert.equal(updateAudit.version_prev, "1.0");
  assert.equal(updateAudit.version_new, "1.1");

  // 5) molinero recibe FORBIDDEN en create/update/archive pero puede ejecutar log_turno hacia TURNOS
  const molCreate = env.post({
    action: "create",
    token: authMol.token,
    receta: { sku: "500128.902", layout: "qcm-75-1", maquina: "QCM-75-1" },
    hmi: {}
  });
  assert.equal(molCreate.ok, false);
  assert.equal(molCreate.error, "FORBIDDEN");

  const molUpdate = env.post({
    action: "update",
    token: authMol.token,
    receta: { id: "sku-500128-901--qcm-75-1", sku: "500128.901", layout: "qcm-75-1" },
    hmi: {}
  });
  assert.equal(molUpdate.ok, false);
  assert.equal(molUpdate.error, "FORBIDDEN");

  const molTurno = env.post({
    action: "log_turno",
    token: authMol.token,
    turno: {
      fecha: "2026-12-29",
      turno_horas: 7.2,
      maquina: "QCM-75-1",
      layout: "qcm-75-1",
      sku: "500128.901",
      disponibilidad_pct: 90,
      rendimiento_pct: 88,
      calidad_pct: 98,
      oee_pct: 77.6,
      paro_min: 43,
      merma_unid: 18,
      bolsas_ok: 45,
      detalle_json: "{\"paros\":[],\"mermas\":[]}"
    }
  });
  assert.equal(molTurno.ok, true);
  assert.equal(molTurno.actor_rol, "molinero");

  const turnosSheet = env.sheets.get("TURNOS");
  assert.ok(turnosSheet, "TURNOS debe crearse automáticamente");
  assert.equal(turnosSheet.getLastRow(), 2);
  const turnoRow = turnosSheet.rowAsObject(2);
  assert.equal(turnoRow.actor_rol, "molinero");
  assert.equal(turnoRow.sku, "500128.901");
  assert.equal(turnoRow.oee_pct, 77.6);

  // 6) archive: soft-delete (activo = false) sin borrar fila y registra en HISTORIAL_CAMBIOS
  const rowsBeforeArchive = recetasSheet.getLastRow();
  const archived = env.post({
    action: "archive",
    token: authAdmin.token,
    id: "sku-500128-901--qcm-75-1",
    sku: "500128.901",
    layout: "qcm-75-1"
  });
  assert.equal(archived.ok, true);
  assert.equal(archived.activo, false);
  assert.equal(archived.version, "1.2");
  assert.equal(recetasSheet.getLastRow(), rowsBeforeArchive, "archive no debe eliminar la fila");
  assert.equal(recetasSheet.rowAsObject(2).activo, false);

  const archiveAudit = histSheet.rowAsObject(histSheet.getLastRow());
  assert.equal(archiveAudit.action, "archive");
  assert.equal(archiveAudit.actor_rol, "admin");
  assert.equal(archiveAudit.version_prev, "1.1");
  assert.equal(archiveAudit.version_new, "1.2");
});

test("Code.gs: set_en_produccion sin PIN (exclusividad + desmarcado), doGet(?action=en_produccion) y normalización de cicloTipo", () => {
  const env = createCodeGsEnv();
  const recetasSheet = env.sheets.get("Recetas");
  // Añadir columna cicloTipo y ciclo para probar normalización
  recetasSheet._rows[0].push("ciclo", "cicloTipo");

  env.sandbox.setupAuthPins("9991", "8882", "7773");
  const authAdmin = env.post({ action: "auth", pin: "9991" });

  // Crear dos SKUs en qcm-75-1 y uno en bekum
  const s1 = env.post({
    action: "create",
    token: authAdmin.token,
    receta: { sku: "500128.101", layout: "qcm-75-1", maquina: "QCM-75-1", desc: "SKU 1", ciclo: 18, cicloTipo: "Ciclo teórico" },
    hmi: {}
  });
  const s2 = env.post({
    action: "create",
    token: authAdmin.token,
    receta: { sku: "500128.102", layout: "qcm-75-1", maquina: "QCM-75-1", desc: "SKU 2", ciclo: 20, cicloTipo: "" },
    hmi: {}
  });
  const s3 = env.post({
    action: "create",
    token: authAdmin.token,
    receta: { sku: "500128.201", layout: "bekum", maquina: "BEKUM", desc: "SKU 3", ciclo: 22, cicloTipo: "Ciclo real" },
    hmi: {}
  });
  assert.equal(s1.ok, true);
  assert.equal(s2.ok, true);
  assert.equal(s3.ok, true);

  // Normalización de cicloTipo
  assert.equal(recetasSheet.rowAsObject(2).cicloTipo, "Ciclo estándar");
  assert.equal(recetasSheet.rowAsObject(3).cicloTipo, "Ciclo estándar");
  assert.equal(recetasSheet.rowAsObject(4).cicloTipo, "Ciclo real");

  // Marcar s1 en producción SIN token / PIN
  const mark1 = env.post({
    action: "set_en_produccion",
    id: s1.id,
    sku: "500128.101",
    layout: "qcm-75-1",
    en_produccion: true
  });
  assert.equal(mark1.ok, true);
  assert.equal(mark1.mode, "set_en_produccion");
  assert.equal(mark1.en_produccion, true);
  assert.equal(mark1.replaced, null);
  assert.equal(mark1.activeByLayout["qcm-75-1"]?.id, s1.id);
  assert.equal(recetasSheet.rowAsObject(2).en_produccion, true);

  // Marcar s3 en bekum (no afecta qcm-75-1)
  const mark3 = env.post({
    action: "set_en_produccion",
    id: s3.id,
    sku: "500128.201",
    layout: "bekum",
    en_produccion: true
  });
  assert.equal(mark3.ok, true);
  assert.equal(mark3.replaced, null);
  assert.equal(mark3.activeByLayout["qcm-75-1"]?.id, s1.id);
  assert.equal(mark3.activeByLayout["bekum"]?.id, s3.id);

  // Marcar s2 en qcm-75-1 debe desmarcar s1 automáticamente y reportarlo en replaced
  const mark2 = env.post({
    action: "set_en_produccion",
    id: s2.id,
    sku: "500128.102",
    layout: "qcm-75-1",
    en_produccion: true
  });
  assert.equal(mark2.ok, true);
  assert.equal(mark2.en_produccion, true);
  assert.deepEqual(mark2.replaced, { id: s1.id, sku: "500128.101", layout: "qcm-75-1" });
  assert.equal(recetasSheet.rowAsObject(2).en_produccion, false);
  assert.equal(recetasSheet.rowAsObject(3).en_produccion, true);
  assert.equal(recetasSheet.rowAsObject(4).en_produccion, true);

  // doGet(?action=en_produccion) devuelve activeByLayout actualizado
  const live = env.get({ parameter: { action: "en_produccion" } });
  assert.equal(live.ok, true);
  assert.equal(live.activeByLayout["qcm-75-1"]?.id, s2.id);
  assert.equal(live.activeByLayout["bekum"]?.id, s3.id);
  assert.ok(live.updatedAt);

  // Desmarcar s2
  const unmark2 = env.post({
    action: "set_en_produccion",
    id: s2.id,
    sku: "500128.102",
    layout: "qcm-75-1",
    en_produccion: false
  });
  assert.equal(unmark2.ok, true);
  assert.equal(unmark2.en_produccion, false);
  assert.equal(unmark2.activeByLayout["qcm-75-1"], undefined);
  assert.equal(unmark2.activeByLayout["bekum"]?.id, s3.id);
  assert.equal(recetasSheet.rowAsObject(3).en_produccion, false);

  // SKU inexistente devuelve NOT_FOUND
  const missing = env.post({
    action: "set_en_produccion",
    id: "sku-no-existe--bekum",
    layout: "bekum",
    en_produccion: true
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, "NOT_FOUND");
});

test("Code.gs: save_ciclo_medido y clear_ciclo_medido sin PIN (1 fila por máquina+SKU) y doGet(?action=ciclos_medidos)", () => {
  const env = createCodeGsEnv();

  // Validaciones básicas
  const badMachine = env.post({
    action: "save_ciclo_medido",
    id: "sku-500128-001--unknown",
    layout: "no-existe",
    maquina: "X",
    sku: "500128.001",
    ciclo_medido: 18.2
  });
  assert.equal(badMachine.ok, false);
  assert.equal(badMachine.error, "INVALID_MACHINE");

  const badValue = env.post({
    action: "save_ciclo_medido",
    id: "sku-500128-001--qcm-75-1",
    layout: "qcm-75-1",
    maquina: "QCM-75-1",
    sku: "500128.001",
    ciclo_medido: 0
  });
  assert.equal(badValue.ok, false);
  assert.equal(badValue.error, "INVALID_VALUE");

  // Crear ciclo sin PIN
  const saved1 = env.post({
    action: "save_ciclo_medido",
    id: "sku-500128-001--qcm-75-1",
    layout: "qcm-75-1",
    maquina: "QCM-75-1",
    sku: "500128.001",
    ciclo_medido: 18.34,
    vueltas: 5,
    descartadas: 1
  });
  assert.equal(saved1.ok, true);
  assert.equal(saved1.mode, "save_ciclo_medido");
  assert.equal(saved1.entry.key, "qcm-75-1::500128.001");
  assert.equal(saved1.entry.ciclo_medido, 18.3);
  assert.equal(saved1.entry.vueltas, 5);
  assert.equal(saved1.entry.descartadas, 1);

  const ciclosSheet = env.sheets.get("CICLOS_MEDIDOS");
  assert.ok(ciclosSheet, "CICLOS_MEDIDOS debe crearse automáticamente");
  assert.equal(ciclosSheet.getLastRow(), 2);

  // Sobrescribir el mismo (layout, sku) sin duplicar filas
  const saved2 = env.post({
    action: "save_ciclo_medido",
    id: "sku-500128-001--qcm-75-1",
    layout: "QCM-75-1",
    maquina: "QCM-75-1",
    sku: "500128.001",
    ciclo_medido: 19.06,
    vueltas: 8,
    descartadas: 2
  });
  assert.equal(saved2.ok, true);
  assert.equal(saved2.entry.ciclo_medido, 19.1);
  assert.equal(ciclosSheet.getLastRow(), 2, "Debe existir estrictamente 1 fila por máquina+SKU");
  assert.equal(ciclosSheet.rowAsObject(2).ciclo_medido, 19.1);
  assert.equal(ciclosSheet.rowAsObject(2).vueltas, 8);

  // Otro SKU en la misma máquina agrega una segunda fila
  const savedOther = env.post({
    action: "save_ciclo_medido",
    id: "sku-500128-002--qcm-75-1",
    layout: "qcm-75-1",
    maquina: "QCM-75-1",
    sku: "500128.002",
    ciclo_medido: 22.5
  });
  assert.equal(savedOther.ok, true);
  assert.equal(ciclosSheet.getLastRow(), 3);

  // doGet(?action=ciclos_medidos)
  const live = env.get({ parameter: { action: "ciclos_medidos" } });
  assert.equal(live.ok, true);
  assert.equal(live.ciclosByKey["qcm-75-1::500128.001"]?.ciclo_medido, 19.1);
  assert.equal(live.ciclosByKey["qcm-75-1::500128.002"]?.ciclo_medido, 22.5);
  assert.equal(live.ciclosById["sku-500128-001--qcm-75-1"]?.vueltas, 8);
  assert.ok(live.updatedAt);

  // clear_ciclo_medido sin PIN elimina la fila limpiamente
  const cleared = env.post({
    action: "clear_ciclo_medido",
    id: "sku-500128-001--qcm-75-1",
    layout: "qcm-75-1",
    sku: "500128.001"
  });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.mode, "clear_ciclo_medido");
  assert.equal(cleared.deleted, true);
  assert.equal(ciclosSheet.getLastRow(), 2);
  assert.equal(cleared.ciclosByKey["qcm-75-1::500128.001"], undefined);
  assert.equal(cleared.ciclosByKey["qcm-75-1::500128.002"]?.ciclo_medido, 22.5);
});

test("Code.gs: log_turno batch para supervisores (RBAC, validación) y doGet(?action=turnos) newest-first", () => {
  const env = createCodeGsEnv();
  env.sandbox.setupAuthPins("9991", "8882", "7773");
  const authSup = env.post({ action: "auth", pin: "8882" });
  const authMol = env.post({ action: "auth", pin: "7773" });

  // Molinero no puede guardar producción de supervisor (batch ni con supervisor)
  const molBatch = env.post({
    action: "log_turno",
    token: authMol.token,
    turnos: [
      {
        fecha: "2026-12-30",
        turno_horas: 7.2,
        maquina: "QCM-75-1",
        layout: "qcm-75-1",
        sku: "500128.001",
        bolsas_ok: 40,
        bolsas_meta: 50,
        eficiencia_pct: 80,
        supervisor: "Denar"
      }
    ]
  });
  assert.equal(molBatch.ok, false);
  assert.equal(molBatch.error, "FORBIDDEN");

  const molSingleWithSup = env.post({
    action: "log_turno",
    token: authMol.token,
    turno: {
      fecha: "2026-12-30",
      turno_horas: 7.2,
      maquina: "QCM-75-1",
      layout: "qcm-75-1",
      sku: "500128.001",
      bolsas_ok: 40,
      supervisor: "Denar"
    }
  });
  assert.equal(molSingleWithSup.ok, false);
  assert.equal(molSingleWithSup.error, "FORBIDDEN");

  // Supervisor inválido rechazado sin escribir filas
  const badSup = env.post({
    action: "log_turno",
    token: authSup.token,
    turnos: [
      {
        fecha: "2026-12-30",
        turno_horas: 7.2,
        maquina: "QCM-75-1",
        layout: "qcm-75-1",
        sku: "500128.001",
        bolsas_ok: 45,
        supervisor: "Juan"
      }
    ]
  });
  assert.equal(badSup.ok, false);
  assert.equal(badSup.error, "INVALID_SUPERVISOR");
  assert.equal(env.sheets.get("TURNOS"), undefined);

  // Batch válido con Denar, Fabricio y Jaime
  const batchRes = env.post({
    action: "log_turno",
    token: authSup.token,
    turnos: [
      {
        fecha: "2026-12-30",
        turno_horas: 7.2,
        maquina: "QCM-75-1",
        layout: "qcm-75-1",
        sku: "500128.001",
        bolsas_ok: 45,
        bolsas_meta: 50,
        eficiencia_pct: 90,
        supervisor: "denar"
      },
      {
        fecha: "2026-12-30",
        turno_horas: 7.2,
        maquina: "BEKUM",
        layout: "bekum",
        sku: "500128.201",
        bolsas_ok: 38,
        bolsas_meta: 40,
        eficiencia_pct: 95,
        supervisor: "Fabricio"
      },
      {
        fecha: "2026-12-30",
        turno_horas: 7.2,
        maquina: "PET-1",
        layout: "pet-1",
        sku: "500128.301",
        bolsas_ok: 60,
        bolsas_meta: 60,
        eficiencia_pct: 100,
        supervisor: "JAIME"
      }
    ]
  });
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.mode, "log_turno");
  assert.equal(batchRes.count, 3);
  assert.equal(batchRes.supervisor, "Denar");
  assert.equal(batchRes.items.length, 3);
  assert.equal(batchRes.items[1].supervisor, "Fabricio");
  assert.equal(batchRes.items[2].supervisor, "Jaime");

  const turnosSheet = env.sheets.get("TURNOS");
  assert.equal(turnosSheet.getLastRow(), 4);
  assert.equal(turnosSheet.rowAsObject(2).supervisor, "Denar");
  assert.equal(turnosSheet.rowAsObject(3).supervisor, "Fabricio");
  assert.equal(turnosSheet.rowAsObject(4).supervisor, "Jaime");
  assert.equal(turnosSheet.rowAsObject(4).bolsas_meta, 60);
  assert.equal(turnosSheet.rowAsObject(4).eficiencia_pct, 100);

  // doGet(?action=turnos) devuelve los turnos newest-first
  const liveTurnos = env.get({ parameter: { action: "turnos" } });
  assert.equal(liveTurnos.ok, true);
  assert.equal(liveTurnos.turnos.length, 3);
  assert.equal(liveTurnos.turnos[0].sku, "500128.301");
  assert.equal(liveTurnos.turnos[0].supervisor, "Jaime");
  assert.equal(liveTurnos.turnos[1].supervisor, "Fabricio");
  assert.equal(liveTurnos.turnos[2].supervisor, "Denar");
  assert.ok(liveTurnos.updatedAt);
});
