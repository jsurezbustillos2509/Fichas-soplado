import test from "node:test";
import assert from "node:assert/strict";
import { normalizeDecimalInput, validateRecetaPayload } from "../js/ui/nuevo-sku/validator.js";
import {
  buildCompositeId,
  buildLegacyId,
  normalizeCicloTipo,
  normalizeSearchText,
  resolveFichaByHash,
  getMissingFields,
  isFichaIncompleta
} from "../js/datos.js";
import { calculateOee } from "../js/ui/supervisor.js";

test("normalizeDecimalInput normaliza comas, miles y espacios", () => {
  assert.equal(normalizeDecimalInput("18,5"), "18.5");
  assert.equal(normalizeDecimalInput("1.234,56"), "1234.56");
  assert.equal(normalizeDecimalInput("1,234.56"), "1234.56");
  assert.equal(normalizeDecimalInput(" 22.05 "), "22.05");
  assert.equal(normalizeDecimalInput(""), "");
  assert.equal(normalizeDecimalInput(null), "");
});

test("validateRecetaPayload valida SKU, duplicados compuestos, rangos, fechas y fotos", () => {
  const existing = [
    { id: "sku-500128-207--qcm-75-1", sku: "500128.207", layout: "qcm-75-1", maquina: "QCM-75-1", activo: true }
  ];

  // Alta válida en otra máquina (respaldo)
  const okRespaldo = validateRecetaPayload(
    {
      sku: "500128.207",
      layout: "bekum",
      prioridad: "respaldo",
      ciclo: "18,5",
      moldes: "2",
      cavidades: "1",
      pesoG: "45,2",
      envases_por_bolsa: "100",
      mp1_kg: "25",
      molido_min_kg: "5",
      molido_max_kg: "10",
      peso_min_g: "44",
      peso_max_g: "46",
      fecha: "2026-12-29",
      foto: "500128.207.jpg"
    },
    {},
    {},
    existing,
    { isEdit: false }
  );
  assert.equal(okRespaldo.valid, true);
  assert.deepEqual(okRespaldo.errors, []);

  // Duplicado exacto (sku + layout) en create
  const dup = validateRecetaPayload(
    { sku: "500128.207", layout: "qcm-75-1" },
    {},
    {},
    existing,
    { isEdit: false }
  );
  assert.equal(dup.valid, false);
  assert.ok(dup.fieldErrors.sku);
  assert.ok(dup.duplicate);

  // En modo edit permite el mismo SKU/máquina
  const editOk = validateRecetaPayload(
    { sku: "500128.207", layout: "qcm-75-1", fecha: "2026-12-29" },
    {},
    {},
    existing,
    { isEdit: true }
  );
  assert.equal(editOk.valid, true);

  // SKU inválido con espacios / > 40 chars
  assert.equal(
    validateRecetaPayload({ sku: "500 128", layout: "bekum" }).valid,
    false
  );
  assert.equal(
    validateRecetaPayload({ sku: "A".repeat(41), layout: "bekum" }).valid,
    false
  );

  // Rangos invertidos, fecha inválida y fotos inseguras
  const badRanges = validateRecetaPayload(
    {
      sku: "500128.333",
      layout: "bekum",
      molido_min_kg: "12",
      molido_max_kg: "8",
      peso_min_g: "50",
      peso_max_g: "40",
      fecha: "2026-02-30",
      foto: "http://inseguro.test/a.jpg"
    },
    {},
    {},
    []
  );
  assert.equal(badRanges.valid, false);
  assert.ok(badRanges.fieldErrors.molido_max_kg);
  assert.ok(badRanges.fieldErrors.peso_max_g);
  assert.ok(badRanges.fieldErrors.fecha);
  assert.ok(badRanges.fieldErrors.foto);

  const badTraversal = validateRecetaPayload(
    { sku: "500128.334", layout: "bekum", foto: "../secret.png" },
    {},
    {},
    []
  );
  assert.equal(badTraversal.valid, false);
  assert.ok(badTraversal.fieldErrors.foto);

  const badScheme = validateRecetaPayload(
    { sku: "500128.335", layout: "bekum", foto: "javascript:alert(1)" },
    {},
    {},
    []
  );
  assert.equal(badScheme.valid, false);
  assert.ok(badScheme.fieldErrors.foto);
});

test("buildLegacyId, buildCompositeId, normalizeSearchText y resolveFichaByHash (incl. QR legacy)", () => {
  assert.equal(buildLegacyId("500128.207"), "sku-500128-207");
  assert.equal(buildCompositeId("500128.207", "BEKUM"), "sku-500128-207--bekum");
  assert.equal(buildCompositeId("", "bekum"), "");
  assert.equal(normalizeSearchText("  Ácido  Bórico  500mL "), "acido borico 500ml");

  const fichas = [
    {
      id: "sku-500128-207--qcm-75",
      legacyId: "sku-500128-207",
      sku: "500128.207",
      layout: "qcm-75",
      prioridad: "principal",
      activo: false
    },
    {
      id: "sku-500128-207--bekum",
      legacyId: "sku-500128-207",
      sku: "500128.207",
      layout: "bekum",
      prioridad: "respaldo",
      activo: true
    },
    {
      id: "sku-500128-207--qcm-75-1",
      legacyId: "sku-500128-207",
      sku: "500128.207",
      layout: "qcm-75-1",
      prioridad: "principal",
      activo: true
    }
  ];

  // Exacto por ID compuesto
  assert.equal(
    resolveFichaByHash(fichas, "sku-500128-207--bekum")?.id,
    "sku-500128-207--bekum"
  );

  // QR antiguo (legacyId) prioriza ficha activa y principal
  assert.equal(
    resolveFichaByHash(fichas, "sku-500128-207")?.id,
    "sku-500128-207--qcm-75-1"
  );

  // Inexistente devuelve null
  assert.equal(resolveFichaByHash(fichas, "sku-no-existe"), null);
});

test("calculateOee calcula disponibilidad, rendimiento, calidad, oee y acota bordes", () => {
  // Caso estándar: 480 plan, 48 paro => 432 min op (90.0%)
  // ciclo 20 s, 2 cav => 6 unid/min => ideal 2592 unid en 432 min
  // 2333 producidas => rend 90.0%; 47 merma => 2286 buenas => cal 98.0%
  const std = calculateOee({
    plannedMin: 480,
    downtimeMin: 48,
    idealCycleSec: 20,
    totalUnits: 2333,
    scrapUnits: 47,
    cavidadesPorCiclo: 2
  });
  assert.equal(std.runMin, 432);
  assert.equal(std.goodUnits, 2286);
  assert.equal(std.disponibilidad, 90);
  assert.equal(std.rendimiento, 90);
  assert.equal(std.calidad, 98);
  assert.equal(std.oee, 79.4);

  // Rendimiento superior al ideal se acota a 100%
  const capped = calculateOee({
    plannedMin: 60,
    downtimeMin: 0,
    idealCycleSec: 30,
    totalUnits: 200,
    scrapUnits: 0,
    cavidadesPorCiclo: 1
  });
  assert.equal(capped.disponibilidad, 100);
  assert.equal(capped.rendimiento, 100);
  assert.equal(capped.calidad, 100);
  assert.equal(capped.oee, 100);

  // Paro >= planificado y merma > total
  const zeroRun = calculateOee({
    plannedMin: 60,
    downtimeMin: 90,
    idealCycleSec: 15,
    totalUnits: 50,
    scrapUnits: 80,
    cavidadesPorCiclo: 2
  });
  assert.equal(zeroRun.runMin, 0);
  assert.equal(zeroRun.goodUnits, 0);
  assert.equal(zeroRun.disponibilidad, 0);
  assert.equal(zeroRun.rendimiento, 0);
  assert.equal(zeroRun.calidad, 0);
  assert.equal(zeroRun.oee, 0);

  // Planificado 0 / sin unidades
  const empty = calculateOee({});
  assert.deepEqual(empty, {
    disponibilidad: 0,
    rendimiento: 0,
    calidad: 0,
    oee: 0,
    goodUnits: 0,
    runMin: 0
  });
});

test("normalizeCicloTipo y consistencia de getMissingFields / isFichaIncompleta", () => {
  assert.equal(normalizeCicloTipo("Ciclo real"), "Ciclo real");
  assert.equal(normalizeCicloTipo("ciclo REAL"), "Ciclo real");
  assert.equal(normalizeCicloTipo("Ciclo teórico"), "Ciclo estándar");
  assert.equal(normalizeCicloTipo("Ciclo teorico"), "Ciclo estándar");
  assert.equal(normalizeCicloTipo("Ciclo estándar"), "Ciclo estándar");
  assert.equal(normalizeCicloTipo(""), "Ciclo estándar");
  assert.equal(normalizeCicloTipo(null), "Ciclo estándar");

  // PET completa sin Molinero ni Ciclo, con HMI válido
  const petCompleta = {
    id: "sku-pet-001--pet-1",
    legacyId: "sku-pet-001",
    sku: "PET-001",
    layout: "pet-1",
    maquina: "PET-1",
    desc: "Botella PET 500ml",
    ciclo: null,
    moldes: 1,
    cavidades: 2,
    pesoG: 22,
    envasesPorBolsa: 100,
    foto: "img/envases/pet.jpg",
    preparada: { mp1: { kg: null } }
  };
  assert.deepEqual(getMissingFields(petCompleta, { id: petCompleta.id, time_c_mould: "2.4" }), []);
  assert.equal(isFichaIncompleta(petCompleta, { id: petCompleta.id, time_c_mould: "2.4" }), false);

  // PEAD sin HMI explícito -> incluye Parámetros HMI y es consistente con isFichaIncompleta
  const peadBase = {
    id: "sku-500128-900--qcm-75-1",
    legacyId: "sku-500128-900",
    sku: "500128.900",
    layout: "qcm-75-1",
    maquina: "QCM-75-1",
    desc: "Envase 1L",
    ciclo: 18.5,
    moldes: 2,
    cavidades: 1,
    pesoG: 45,
    envasesPorBolsa: 50,
    foto: "img/envases/500128.900.jpg",
    preparada: { mp1: { kg: 25 } }
  };
  assert.deepEqual(getMissingFields(peadBase, {}), ["Parámetros HMI"]);
  assert.equal(isFichaIncompleta(peadBase, {}), true);
  assert.deepEqual(getMissingFields(peadBase, { id: peadBase.id, time1_BLOW: "10" }), []);
  assert.equal(isFichaIncompleta(peadBase, { id: peadBase.id, time1_BLOW: "10" }), false);
  // Sin hmiRow ni caché cargado -> no marca Parámetros HMI falsamente
  assert.deepEqual(getMissingFields(peadBase), []);
  assert.equal(isFichaIncompleta(peadBase), false);
});
