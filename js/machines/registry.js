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

export const CATEGORIAS = [
  {
    id: "sopladora",
    titulo: "SOPLADORA",
    subtitulo: "Extrusión-soplado PEAD (QCM-75, QCM-75-1, BEKUM)",
    color: "#15803D",
    layouts: MACHINES.filter((m) => m.categoria === "sopladora").map((m) => m.layout)
  },
  {
    id: "pet",
    titulo: "PET",
    subtitulo: "Sopladora PET semiautomática · 1 molde × 2 cavidades",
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

export function getMachine(layout) {
  const key = String(layout || "").trim().toLowerCase();
  return MACHINE_MAP[key] || null;
}

export function getCategoriaByLayout(layout) {
  const key = String(layout || "").trim().toLowerCase();
  return CATEGORIAS.find((c) => c.layouts.includes(key)) || CATEGORIAS[0];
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
        fields.push({
          key: sec.statusField.key,
          label: `${sec.statusField.label} (Fijo)`,
          type: "text",
          fixedValue: sec.statusField.fixedValue
        });
      }
    } else if (sec.type === "tooling") {
      if (sec.cabezal) {
        fields.push(
          { key: sec.cabezal.cono, label: "Cabezal · Cono (mm)", type: "num" },
          { key: sec.cabezal.funda, label: "Cabezal · Funda (mm)", type: "num" }
        );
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
