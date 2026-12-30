// Esquema declarativo de secciones y campos de Receta (filtrado por capabilities)
// Sin dependencias del DOM para facilitar inspección y pruebas unitarias.

export const PRIORIDAD_OPTIONS = [
  { value: "principal", label: "Principal" },
  { value: "respaldo", label: "Respaldo" }
];

export const CICLO_TIPO_OPTIONS = [
  { value: "Ciclo real", label: "Ciclo real" },
  { value: "Ciclo teórico", label: "Ciclo teórico" },
  { value: "Ciclo estándar", label: "Ciclo estándar" }
];

export const BOLSAS_PERIODO_OPTIONS = [
  { value: "TURNO", label: "TURNO" },
  { value: "HORA", label: "HORA" },
  { value: "", label: "Sin definir" }
];

/**
 * Devuelve las secciones declarativas de Receta para el formulario Crear/Clonar/Editar SKU.
 * Filtra campos de ciclo según `capabilities.hasCiclo` y la sección de molinero según
 * `capabilities.hasMolinero`.
 */
export function getRecetaFormSections(capabilities = {}, { isEdit = false } = {}) {
  const hasCiclo = capabilities?.hasCiclo !== false;
  const hasMolinero = capabilities?.hasMolinero !== false;

  const identificacionFields = [
    {
      key: "layout",
      label: `Máquina * ${isEdit ? "(Bloqueada)" : "(Obligatorio)"}`,
      type: "machine-select",
      required: !isEdit,
      disabled: isEdit,
      scope: "receta"
    },
    {
      key: "sku",
      label: `Código SKU * ${isEdit ? "(Clave fija)" : "(Obligatorio)"}`,
      type: "text",
      placeholder: "Ej: 500128.320",
      required: !isEdit,
      disabled: isEdit,
      autocomplete: "off",
      scope: "receta"
    },
    {
      key: "prioridad",
      label: "Prioridad en máquina",
      type: "select",
      options: PRIORIDAD_OPTIONS,
      defaultValue: "principal",
      scope: "receta"
    },
    {
      key: "hmi",
      label: "Pantalla HMI",
      type: "text",
      placeholder: "Ej: Siemens Smart Line",
      scope: "receta"
    },
    {
      key: "desc",
      label: "Descripción del envase",
      type: "text",
      placeholder: "Ej: Env Pead Emulsión 320ml c/Blanco",
      span: 2,
      scope: "receta"
    },
    {
      key: "foto",
      label: "Foto del envase (carpeta img/envases/)",
      type: "foto",
      placeholder: "Ej: 500128.320.jpg",
      span: 2,
      scope: "receta"
    },
    {
      key: "observaciones",
      label: "Observaciones técnicas",
      type: "text",
      placeholder: "Ej: 16-18 espacios x preforma",
      span: 2,
      scope: "receta"
    }
  ];

  const produccionFields = [];
  if (hasCiclo) {
    produccionFields.push(
      {
        key: "ciclo",
        label: "Ciclo estándar (segundos)",
        type: "decimal",
        placeholder: "Ej: 24",
        scope: "receta"
      },
      {
        key: "cicloTipo",
        label: "Tipo de ciclo",
        type: "select",
        options: CICLO_TIPO_OPTIONS,
        defaultValue: "Ciclo real",
        scope: "receta"
      }
    );
  }
  produccionFields.push(
    {
      key: "moldes",
      label: "Cantidad de moldes",
      type: "int",
      placeholder: "Ej: 2",
      scope: "receta"
    },
    {
      key: "cavidades",
      label: "Cavidades por molde",
      type: "int",
      placeholder: "Ej: 3",
      scope: "receta"
    },
    {
      key: "pesoG",
      label: "Peso neto del envase (g)",
      type: "decimal",
      placeholder: "Ej: 29",
      scope: "receta"
    },
    {
      key: "envases_por_bolsa",
      label: "Envases por bolsa",
      type: "int",
      placeholder: "Ej: 230",
      scope: "receta"
    },
    {
      key: "bolsas",
      label: "Meta de bolsas",
      type: "decimal",
      placeholder: "Ej: 28",
      scope: "receta"
    },
    {
      key: "bolsasPeriodo",
      label: "Periodo de meta",
      type: "select",
      options: BOLSAS_PERIODO_OPTIONS,
      defaultValue: "TURNO",
      scope: "receta"
    }
  );

  const toleranciasFields = [
    {
      key: "peso_min_g",
      label: "Peso mínimo (g, opcional)",
      type: "decimal",
      placeholder: "Ej: 28",
      scope: "receta"
    },
    {
      key: "peso_max_g",
      label: "Peso máximo (g, opcional)",
      type: "decimal",
      placeholder: "Ej: 30",
      scope: "receta"
    },
    {
      key: "peso_bruto_g",
      label: "Peso bruto c/rebaba (g, opcional)",
      type: "decimal",
      placeholder: "Ej: 38",
      scope: "receta"
    },
    {
      key: "temp_tol_c",
      label: "Tolerancia térmica ±°C (opcional)",
      type: "decimal",
      placeholder: "Ej: 3",
      scope: "receta"
    }
  ];

  const sections = [
    {
      id: "identificacion",
      tag: "GENERAL",
      chipLabel: "General",
      title: "Máquina, código, prioridad e imagen",
      defaultOpen: true,
      persistent: true,
      fields: identificacionFields
    },
    {
      id: "produccion",
      tag: "PRODUCCIÓN",
      chipLabel: "Producción",
      title: hasCiclo
        ? "Ciclo, moldes, peso y meta de empaque"
        : "Moldes, peso y meta de empaque",
      defaultOpen: true,
      fields: produccionFields
    },
    {
      id: "tolerancias",
      tag: "TOLERANCIAS",
      chipLabel: "Tolerancias",
      title: "Bandas opcionales de peso y temperatura",
      defaultOpen: false,
      fields: toleranciasFields
    }
  ];

  if (hasMolinero) {
    sections.push({
      id: "molinero",
      tag: "MOLINERO",
      chipLabel: "Molinero",
      title: "Fórmula de preparada y materia prima",
      defaultOpen: false,
      fields: [
        { key: "mp1_nombre", label: "Materia Prima 1 (Nombre)", type: "text", placeholder: "Ej: PEAD - 4950", scope: "receta" },
        { key: "mp1_codigo", label: "MP1 Código", type: "text", placeholder: "Ej: 500104.056", scope: "receta" },
        { key: "mp1_kg", label: "MP1 Kilos base (kg)", type: "decimal", placeholder: "Ej: 25", scope: "receta" },
        { key: "mp2_nombre", label: "Materia Prima 2 (Opcional)", type: "text", placeholder: "Ej: PEAD Recuperado", scope: "receta" },
        { key: "mp2_codigo", label: "MP2 Código", type: "text", placeholder: "Código MP2", scope: "receta" },
        { key: "mp2_kg", label: "MP2 Kilos base (kg)", type: "decimal", placeholder: "Ej: 0", scope: "receta" },
        { key: "master_nombre", label: "Masterbatch (Color)", type: "text", placeholder: "Ej: BLANCO / ROJO", scope: "receta" },
        { key: "master_codigo", label: "Master Código", type: "text", placeholder: "Ej: 500104.116", scope: "receta" },
        { key: "master_gr", label: "Master Gramos (g)", type: "decimal", placeholder: "Ej: 350", scope: "receta" },
        { key: "molido_min_kg", label: "Molido mínimo (kg)", type: "decimal", placeholder: "Ej: 12", scope: "receta" },
        { key: "molido_max_kg", label: "Molido máximo (kg)", type: "decimal", placeholder: "Ej: 17", scope: "receta" }
      ]
    });
  }

  return sections;
}

export function getDynamicRecetaSections(capabilities = {}, opts = {}) {
  return getRecetaFormSections(capabilities, opts).filter((s) => !s.persistent);
}
