// Registro único de categorías y máquinas.
// Para sumar una nueva máquina / HMI en el futuro:
// 1) Crea su esquema en js/machines/<id>.js
// 2) Impórtalo y agrégalo a MACHINES aquí abajo.

import qcm751 from "./qcm-75-1.js";
import qcm75 from "./qcm-75.js";
import bekum from "./bekum.js";
import pet1 from "./pet-1.js";

export const MACHINES = [qcm751, qcm75, bekum, pet1];

export const MACHINE_MAP = Object.fromEntries(
  MACHINES.map((m) => [m.layout, m])
);

export const HMI_URLS = Object.fromEntries(
  MACHINES.map((m) => [m.layout, m.csvUrl])
);

export const PROCESS_MACHINES = {
  sopladora: [
    ...MACHINES.filter((m) => m.categoria === "sopladora").map((m) => ({
      layout: m.layout,
      maquina: m.maquina,
      categoria: "sopladora",
      implemented: true,
      hmiDefault: m.hmiDefault
    })),
    { layout: "qcm-55", maquina: "QCM-55", categoria: "sopladora", implemented: false, hmiDefault: "" },
    { layout: "rogeflex-2", maquina: "ROGEFLEX-2", categoria: "sopladora", implemented: false, hmiDefault: "" },
    { layout: "rogeflex-3", maquina: "ROGEFLEX-3", categoria: "sopladora", implemented: false, hmiDefault: "" },
    { layout: "qcm-45", maquina: "QCM-45", categoria: "sopladora", implemented: false, hmiDefault: "" }
  ],
  pet: [
    ...MACHINES.filter((m) => m.categoria === "pet").map((m) => ({
      layout: m.layout,
      maquina: m.maquina,
      categoria: "pet",
      implemented: true,
      hmiDefault: m.hmiDefault
    })),
    { layout: "pet-2", maquina: "PET-2", categoria: "pet", implemented: false, hmiDefault: "" },
    { layout: "pet-3", maquina: "PET-3", categoria: "pet", implemented: false, hmiDefault: "" },
    { layout: "pet-4", maquina: "PET-4", categoria: "pet", implemented: false, hmiDefault: "" },
    { layout: "pet-5", maquina: "PET-5", categoria: "pet", implemented: false, hmiDefault: "" }
  ],
  inyeccion: [],
  extrusora: []
};

export const CATEGORIAS = [
  {
    id: "sopladora",
    titulo: "SOPLADORA",
    subtitulo: "Extrusión-soplado PEAD (QCM-75-1, QCM-75, BEKUM · previstas: QCM-55, ROGEFLEX-2/3, QCM-45)",
    color: "#15803D",
    layouts: MACHINES.filter((m) => m.categoria === "sopladora").map((m) => m.layout)
  },
  {
    id: "pet",
    titulo: "PET",
    subtitulo: "Sopladoras PET (PET-1 activa · previstas: PET-2..PET-5)",
    color: "#0284C7",
    layouts: MACHINES.filter((m) => m.categoria === "pet").map((m) => m.layout)
  },
  {
    id: "inyeccion",
    titulo: "INYECCIÓN",
    subtitulo: "Inyectora hidráulica compacta (tipo ZSJ-388)",
    color: "#B91C1C",
    layouts: MACHINES.filter((m) => m.categoria === "inyeccion").map((m) => m.layout)
  },
  {
    id: "extrusora",
    titulo: "EXTRUSORA",
    subtitulo: "Línea de extrusión simple continua",
    color: "#B45309",
    layouts: MACHINES.filter((m) => m.categoria === "extrusora").map((m) => m.layout)
  }
];

const DEFAULT_CYCLE_TOLERANCE = {
  warnPct: 2,
  badPct: 4,
  fastWarnPct: -3,
  fastBadPct: -6
};

export const CATEGORY_CAPABILITIES_DEFAULTS = {
  sopladora: {
    processType: "pead",
    processLabel: "Soplado PEAD",
    hasMolinero: true,
    hasCiclo: true,
    hasCronometro: true,
    calcMode: "ciclo",
    packUnit: "bolsas",
    shiftHours: 7.2,
    cycleTolerance: { ...DEFAULT_CYCLE_TOLERANCE },
    requiredFields: ["maquina", "desc", "ciclo", "moldes", "cavidades", "pesoG", "envasesPorBolsa", "foto", "mp1"],
    stations: 2
  },
  pet: {
    processType: "pet",
    processLabel: "Soplado PET",
    hasMolinero: false,
    hasCiclo: false,
    hasCronometro: true,
    calcMode: "empirico",
    packUnit: "bolsas",
    shiftHours: 7.2,
    cycleTolerance: { ...DEFAULT_CYCLE_TOLERANCE },
    requiredFields: ["maquina", "desc", "moldes", "cavidades", "pesoG", "envasesPorBolsa", "foto"],
    stations: 1
  },
  inyeccion: {
    processType: "inyeccion",
    processLabel: "Inyección",
    hasMolinero: true,
    hasCiclo: true,
    hasCronometro: true,
    calcMode: "ciclo",
    packUnit: "bolsas",
    shiftHours: 7.2,
    cycleTolerance: { ...DEFAULT_CYCLE_TOLERANCE },
    requiredFields: ["maquina", "desc", "ciclo", "moldes", "cavidades", "pesoG", "envasesPorBolsa", "foto", "mp1"],
    stations: 1
  },
  extrusora: {
    processType: "extrusora",
    processLabel: "Extrusión",
    hasMolinero: false,
    hasCiclo: false,
    hasCronometro: false,
    calcMode: "empirico",
    packUnit: "kg",
    shiftHours: 7.2,
    cycleTolerance: { ...DEFAULT_CYCLE_TOLERANCE },
    requiredFields: ["maquina", "desc", "pesoG", "foto"],
    stations: 1
  }
};

function inferCategoriaFromLayout(layoutKey) {
  if (layoutKey.startsWith("pet")) return "pet";
  if (layoutKey.startsWith("iny") || layoutKey.startsWith("zsj")) return "inyeccion";
  if (layoutKey.startsWith("ext")) return "extrusora";
  return "sopladora";
}

export function getMachine(layout) {
  const key = String(layout || "").trim().toLowerCase();
  return MACHINE_MAP[key] || null;
}

export function getMachinesByCategoria(catId, { includePlanned = true } = {}) {
  const key = String(catId || "").trim().toLowerCase();
  const list = PROCESS_MACHINES[key] || [];
  const filtered = includePlanned ? list : list.filter((m) => m.implemented);
  return filtered.map((m) => ({ ...m }));
}

export function getCategoriaCapabilities(catId) {
  const key = String(catId || "").trim().toLowerCase();
  const base = CATEGORY_CAPABILITIES_DEFAULTS[key] || CATEGORY_CAPABILITIES_DEFAULTS.sopladora;
  return {
    ...base,
    cycleTolerance: { ...base.cycleTolerance },
    requiredFields: [...base.requiredFields]
  };
}

export function getCategoriaByLayout(layout) {
  const key = String(layout || "").trim().toLowerCase();
  const machine = getMachine(key);
  const byMachine = machine ? CATEGORIAS.find((c) => c.id === machine.categoria) : null;
  if (byMachine) return byMachine;
  const byList = CATEGORIAS.find((c) => c.layouts.includes(key));
  if (byList) return byList;
  const inferred = inferCategoriaFromLayout(key);
  return CATEGORIAS.find((c) => c.id === inferred) || CATEGORIAS[0];
}

export function getMachineCapabilities(layout) {
  const key = String(layout || "").trim().toLowerCase();
  const machine = getMachine(key);
  const categoriaId = machine?.categoria || inferCategoriaFromLayout(key);
  const base = CATEGORY_CAPABILITIES_DEFAULTS[categoriaId] || CATEGORY_CAPABILITIES_DEFAULTS.sopladora;
  const custom = machine?.capabilities && typeof machine.capabilities === "object" ? machine.capabilities : {};

  return {
    ...base,
    ...custom,
    hasMolinero: custom.hasMolinero ?? machine?.hasMolinero ?? base.hasMolinero,
    hasCiclo: custom.hasCiclo ?? machine?.hasCiclo ?? base.hasCiclo,
    hasCronometro: custom.hasCronometro ?? machine?.hasCronometro ?? base.hasCronometro,
    cycleTolerance: {
      ...base.cycleTolerance,
      ...(custom.cycleTolerance || {})
    },
    requiredFields: Array.isArray(custom.requiredFields)
      ? [...custom.requiredFields]
      : [...base.requiredFields]
  };
}

export function resolveMatrixCellKey(sec, row, col) {
  if (sec && typeof sec.cellKey === "function") return sec.cellKey(row, col);
  if (row && typeof row.cellKey === "function") return row.cellKey(col);
  if (row?.cells && col?.key && row.cells[col.key]) return row.cells[col.key];
  if (row?.keys && col?.key && row.keys[col.key]) return row.keys[col.key];
  if (row?.prefix && col?.key) return `${row.prefix}_${col.key}`;
  if (row?.key && col?.key) return `${row.key}_${col.key}`;
  return "";
}

// Convierte las secciones declarativas de una máquina en grupos de campos para el formulario
export function getMachineFormSections(layout) {
  const machine = getMachine(layout);
  if (!machine) return [];

  return machine.sections.map((sec) => {
    const fields = [];

    if (sec.type === "bars-single") {
      sec.items.forEach((it) => fields.push({ key: it.key, label: it.label, type: "num" }));
    } else if (sec.type === "bars-double") {
      sec.items.forEach((it) => {
        fields.push(
          { key: it.l, label: `${it.label} (L)`, type: "num" },
          { key: it.r, label: `${it.label} (R)`, type: "num" }
        );
      });
    } else if (sec.type === "table-lr") {
      [...sec.left, ...sec.right].forEach((row) => {
        if (row.r) {
          fields.push(
            { key: row.l, label: `${row.label} (L)`, type: "num" },
            { key: row.r, label: `${row.label} (R)`, type: "num" }
          );
        } else {
          fields.push({ key: row.l, label: row.label, type: "num" });
        }
      });
    } else if (sec.type === "pq-valve") {
      [...sec.pq1Left, ...sec.pq1Right].forEach((row) => {
        fields.push(
          { key: row.l, label: `${row.label} (L)`, type: "num" },
          { key: row.r, label: `${row.label} (R)`, type: "num" }
        );
      });
      sec.pq2.forEach((blk) => {
        [1, 2, 3].forEach((i) => fields.push({ key: `${blk.prefix}_P${i}`, label: `${blk.short} P${i}`, type: "num" }));
        [1, 2, 3].forEach((i) => fields.push({ key: `${blk.prefix}_Q${i}`, label: `${blk.short} Q${i}`, type: "num" }));
      });
    } else if (sec.type === "matrix-table") {
      const cols = Array.isArray(sec.columns) ? sec.columns : [];
      const rows = Array.isArray(sec.rows) ? sec.rows : [];
      rows.forEach((row) => {
        const rowLbl = row.short || row.label || row.title || row.prefix || "";
        cols.forEach((col) => {
          const key = resolveMatrixCellKey(sec, row, col);
          if (!key) return;
          const colLbl = col.formLabel || col.label || col.key || "";
          const unit = col.unit || row.unit || "";
          const label = `${rowLbl}${rowLbl && colLbl ? " · " : ""}${colLbl}${unit ? ` (${unit})` : ""}`;
          fields.push({
            key,
            label,
            type: col.type || row.type || "num",
            ...(col.placeholder || row.placeholder ? { placeholder: col.placeholder || row.placeholder } : {})
          });
        });
      });
    } else if (sec.type === "temps") {
      (sec.headerRefs || []).forEach((ref) => {
        fields.push({ key: ref.key, label: ref.formLabel || ref.label, type: "num" });
      });
      sec.zones.forEach((z) => {
        if (z.onKey) fields.push({ key: z.onKey, label: `${z.label} Estado`, type: "bool" });
        fields.push(
          { key: z.consignaKey, label: `${z.label} Consigna °C`, type: "num" },
          { key: z.actualKey, label: `${z.label} Actual °C`, type: "num" }
        );
      });
      (sec.switches || []).forEach((sw) => {
        fields.push({ key: sw.key, label: sw.label, type: "bool" });
      });
      (sec.extras || []).forEach((ex) => {
        if (ex.consignaKey) {
          fields.push(
            { key: ex.consignaKey, label: ex.formLabelC || `${ex.label} Consigna`, type: "num" },
            { key: ex.actualKey, label: ex.formLabelA || `${ex.label} Actual`, type: "num" }
          );
        } else if (ex.key) {
          fields.push({ key: ex.key, label: ex.formLabel || ex.label, type: "num" });
        }
      });
    } else if (sec.type === "temps-pet") {
      sec.zones.forEach((z) => {
        fields.push(
          { key: z.actualKey, label: `${z.label} · PV (°C)`, type: "num" },
          { key: z.consignaKey, label: `${z.label} · SV (°C)`, type: "num" }
        );
      });
      if (sec.transducer) {
        fields.push({ key: sec.transducer.key, label: "Transducer", type: "num" });
      }
    } else if (sec.type === "cards") {
      sec.items.forEach((it) => {
        fields.push({ key: it.key, label: it.formLabel || `${it.label}${it.unit ? ` (${it.unit})` : ""}`, type: "num" });
      });
      if (sec.statusField) {
        const isEditable = sec.statusField.readonly === false;
        fields.push({
          key: sec.statusField.key,
          label: isEditable ? sec.statusField.label : `${sec.statusField.label} (Fijo)`,
          type: "text",
          ...(isEditable
            ? { defaultValue: sec.statusField.defaultValue ?? sec.statusField.fixedValue, readonly: false }
            : { fixedValue: sec.statusField.fixedValue ?? sec.statusField.defaultValue })
        });
      }
      if (sec.noteField) {
        fields.push({
          key: sec.noteField.key,
          label: sec.noteField.label || "Nota",
          type: "text",
          placeholder: sec.noteField.placeholder || "Por registrar"
        });
      }
    } else if (sec.type === "tooling") {
      if (sec.cabezal) {
        fields.push(
          { key: sec.cabezal.cono, label: "Cabezal · Cono (mm)", type: "num" },
          { key: sec.cabezal.funda, label: "Cabezal · Funda (mm)", type: "num" }
        );
        if (sec.cabezal.cuello) {
          fields.push({ key: sec.cabezal.cuello, label: "Cabezal · Cuello (mm)", type: "num" });
        }
      }
      if (sec.agujasLR) {
        fields.push(
          { key: sec.agujasLR.L.casquillo, label: "Molde L · Casquillo (mm)", type: "num" },
          { key: sec.agujasLR.L.cuchilla, label: "Molde L · Cuchilla (mm)", type: "num" },
          { key: sec.agujasLR.L.cuello, label: "Molde L · Altura cuello (mm)", type: "num" },
          { key: sec.agujasLR.R.casquillo, label: "Molde R · Casquillo (mm)", type: "num" },
          { key: sec.agujasLR.R.cuchilla, label: "Molde R · Cuchilla (mm)", type: "num" },
          { key: sec.agujasLR.R.cuello, label: "Molde R · Altura cuello (mm)", type: "num" }
        );
      }
    }

    return {
      id: sec.id,
      tag: sec.jumpLabel || sec.tag,
      title: sec.formTitle || sec.title,
      fields
    };
  });
}
