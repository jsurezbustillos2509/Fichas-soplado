// Validación pura de payload de Receta/HMI (sin DOM, testeable en Node)

const SKU_REGEX = /^[A-Za-z0-9._\-\/]+$/;
const SKU_MAX_LEN = 40;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const INSECURE_HTTP_RE = /^http:\/\//i;
const DANGEROUS_SCHEME_RE = /^(?:javascript|data|vbscript):/i;
const ALLOWED_PRIORIDADES = new Set(["principal", "respaldo"]);

const POSITIVE_INT_FIELDS = [
  { key: "moldes", label: "Cantidad de moldes" },
  { key: "cavidades", label: "Cavidades por molde" },
  { key: "envases_por_bolsa", label: "Envases por bolsa" }
];

const POSITIVE_NUM_FIELDS = [
  { key: "ciclo", label: "Ciclo estándar (s)" },
  { key: "pesoG", label: "Peso del envase (g)" },
  { key: "bolsas", label: "Meta de bolsas" },
  { key: "mp1_kg", label: "MP1 Kilos base (kg)" },
  { key: "peso_min_g", label: "Peso mínimo (g)" },
  { key: "peso_max_g", label: "Peso máximo (g)" },
  { key: "peso_bruto_g", label: "Peso bruto (g)" },
  { key: "unidad_factor", label: "Factor de unidad" }
];

const NON_NEGATIVE_NUM_FIELDS = [
  { key: "mp2_kg", label: "MP2 Kilos base (kg)" },
  { key: "master_gr", label: "Master Gramos (g)" },
  { key: "molido_min_kg", label: "Molido mínimo (kg)" },
  { key: "molido_max_kg", label: "Molido máximo (kg)" },
  { key: "temp_tol_c", label: "Tolerancia térmica (°C)" }
];

function slugSegment(val) {
  return String(val ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isBlank(val) {
  return val === null || val === undefined || String(val).trim() === "";
}

export function normalizeDecimalInput(val) {
  const s = String(val ?? "").trim();
  if (!s) return "";
  if (/^-?[\d\s.,]+$/.test(s) && s.includes(",")) {
    const compact = s.replace(/\s+/g, "");
    if (compact.includes(".") && compact.includes(",")) {
      return compact.lastIndexOf(",") > compact.lastIndexOf(".")
        ? compact.replace(/\./g, "").replace(/,/g, ".")
        : compact.replace(/,/g, "");
    }
    const parts = compact.split(",");
    if (parts.length === 2) return `${parts[0]}.${parts[1]}`;
    const last = parts.pop();
    return `${parts.join("")}.${last}`;
  }
  return s;
}

function parseFiniteNum(val) {
  const norm = normalizeDecimalInput(val);
  if (!norm) return null;
  const parsed = Number(norm);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function isValidCalendarDate(dateStr) {
  if (!DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function safeDecode(str) {
  try {
    return decodeURIComponent(str);
  } catch (e) {
    return str;
  }
}

export function validateRecetaPayload(
  receta = {},
  _hmi = {},
  _capabilities = {},
  existingFichas = [],
  { isEdit = false } = {}
) {
  const fieldErrors = {};
  const errors = [];
  let duplicate = null;

  const addErr = (key, msg) => {
    if (!fieldErrors[key]) {
      fieldErrors[key] = msg;
      errors.push(msg);
    }
  };

  const r = receta && typeof receta === "object" ? receta : {};
  const layout = String(r.layout ?? "").trim().toLowerCase();
  const sku = String(r.sku ?? "").trim();

  if (!layout) {
    addErr("layout", "Selecciona una máquina.");
  }

  if (!sku) {
    addErr("sku", "Ingresa el código SKU.");
  } else if (sku.length > SKU_MAX_LEN) {
    addErr("sku", `El código SKU no puede superar ${SKU_MAX_LEN} caracteres.`);
  } else if (!SKU_REGEX.test(sku)) {
    addErr("sku", "El SKU solo admite letras, números y . _ - / (sin espacios).");
  }

  if (!isEdit && sku && layout && Array.isArray(existingFichas) && existingFichas.length) {
    const skuSlug = slugSegment(sku);
    const skuLower = sku.toLowerCase();
    const existente = existingFichas.find((f) => {
      if (!f) return false;
      const fLayout = String(f.layout ?? "").trim().toLowerCase();
      if (fLayout !== layout) return false;
      const fSku = String(f.sku ?? "").trim();
      return (
        fSku.toLowerCase() === skuLower ||
        (skuSlug && slugSegment(fSku) === skuSlug)
      );
    });
    if (existente) {
      duplicate = {
        id: existente.id,
        sku: existente.sku,
        layout: existente.layout,
        maquina: existente.maquina || layout.toUpperCase(),
        activo: existente.activo !== false
      };
      const estado = existente.activo === false ? " (archivado)" : "";
      addErr(
        "sku",
        `El SKU ${existente.sku} ya existe en ${duplicate.maquina}${estado}. Puedes registrarlo en otra máquina como respaldo o usar otro código.`
      );
    }
  }

  if (!isBlank(r.prioridad)) {
    const prio = String(r.prioridad).trim().toLowerCase();
    if (!ALLOWED_PRIORIDADES.has(prio)) {
      addErr("prioridad", "La prioridad debe ser 'principal' o 'respaldo'.");
    }
  }

  const parsedNums = {};

  POSITIVE_INT_FIELDS.forEach(({ key, label }) => {
    if (isBlank(r[key])) return;
    const n = parseFiniteNum(r[key]);
    if (!Number.isFinite(n)) {
      addErr(key, `${label} debe ser un número válido.`);
    } else if (n <= 0 || !Number.isInteger(n)) {
      addErr(key, `${label} debe ser un entero mayor que 0.`);
    } else {
      parsedNums[key] = n;
    }
  });

  POSITIVE_NUM_FIELDS.forEach(({ key, label }) => {
    if (isBlank(r[key])) return;
    const n = parseFiniteNum(r[key]);
    if (!Number.isFinite(n)) {
      addErr(key, `${label} debe ser un número válido.`);
    } else if (n <= 0) {
      addErr(key, `${label} debe ser mayor que 0.`);
    } else {
      parsedNums[key] = n;
    }
  });

  NON_NEGATIVE_NUM_FIELDS.forEach(({ key, label }) => {
    if (isBlank(r[key])) return;
    const n = parseFiniteNum(r[key]);
    if (!Number.isFinite(n)) {
      addErr(key, `${label} debe ser un número válido.`);
    } else if (n < 0) {
      addErr(key, `${label} no puede ser negativo.`);
    } else {
      parsedNums[key] = n;
    }
  });

  if (
    parsedNums.molido_min_kg !== undefined &&
    parsedNums.molido_max_kg !== undefined &&
    parsedNums.molido_min_kg > parsedNums.molido_max_kg
  ) {
    addErr(
      "molido_max_kg",
      "Molido máximo debe ser mayor o igual que molido mínimo."
    );
  }

  if (
    parsedNums.peso_min_g !== undefined &&
    parsedNums.peso_max_g !== undefined &&
    parsedNums.peso_min_g > parsedNums.peso_max_g
  ) {
    addErr(
      "peso_max_g",
      "Peso máximo debe ser mayor o igual que peso mínimo."
    );
  }

  if (!isBlank(r.fecha)) {
    const fechaStr = String(r.fecha).trim();
    if (!isValidCalendarDate(fechaStr)) {
      addErr("fecha", "La fecha debe tener formato válido YYYY-MM-DD.");
    }
  }

  if (!isBlank(r.foto)) {
    const fotoStr = String(r.foto).trim();
    const decoded = safeDecode(fotoStr);
    if (fotoStr.includes("..") || decoded.includes("..")) {
      addErr("foto", "La ruta de foto no puede contener '..'.");
    } else if (INSECURE_HTTP_RE.test(fotoStr) || INSECURE_HTTP_RE.test(decoded)) {
      addErr("foto", "La URL de foto no puede usar http:// (usa https:// o nombre de archivo).");
    } else if (DANGEROUS_SCHEME_RE.test(fotoStr) || DANGEROUS_SCHEME_RE.test(decoded)) {
      addErr("foto", "El esquema de URL de la foto no está permitido.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    fieldErrors,
    duplicate
  };
}
