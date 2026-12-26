import {
  URL_GUARDAR_SKU,
  PIN_ADMIN,
  MACHINES,
  getMachine,
  getMachineFormSections
} from "../config.js";
import {
  addRecetaLocal,
  updateRecetaLocal,
  loadHmiRow,
  extractFotoFilename,
  buildCanonicalFotoUrl,
  resolveFotoUrl
} from "../datos.js";
import { $, esc, toast } from "./bloques.js";
import { openModal, closeModal } from "./modal.js";

const SESSION_KEY = "fp-admin-unlock";
const SESSION_MS = 30 * 60 * 1000;

function normalizeDecimalInput(val) {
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

function buildSkuId(sku) {
  const clean = String(sku || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean ? `sku-${clean}` : "";
}

function isUnlocked() {
  try {
    return Date.now() < Number(sessionStorage.getItem(SESSION_KEY) || 0);
  } catch (e) {
    return false;
  }
}

function setUnlocked() {
  try {
    sessionStorage.setItem(SESSION_KEY, String(Date.now() + SESSION_MS));
  } catch (e) {}
}

function runWithAuth(fn) {
  if (isUnlocked()) {
    fn();
    return;
  }
  openPinModal(() => {
    setUnlocked();
    fn();
  });
}

// 1) Crear SKU nuevo desde cero
export function openNewSkuFlow(fichas, onSaved) {
  runWithAuth(() => openFormModal({ mode: "create", fichas, onSaved }));
}

// 2) Editar SKU existente
export function openEditSkuFlow(ficha, hmiRow, onSaved) {
  runWithAuth(() => openFormModal({ mode: "update", ficha, hmiRow: hmiRow || {}, onSaved }));
}

// 3) Clonar SKU existente (copia receta + HMI y deja listo el código nuevo)
export function openCloneSkuFlow(sourceFicha, sourceHmiRow, fichas, onSaved) {
  runWithAuth(async () => {
    let resolvedHmi = sourceHmiRow;
    if (!resolvedHmi || !Object.keys(resolvedHmi).length) {
      toast(`Cargando parámetros HMI de ${sourceFicha.sku}...`);
      try {
        resolvedHmi = await loadHmiRow(sourceFicha.layout, sourceFicha.id);
      } catch (e) {
        resolvedHmi = {};
        toast("No se pudieron cargar los datos HMI; se copiará la receta base");
      }
    }
    openFormModal({
      mode: "clone",
      ficha: sourceFicha,
      hmiRow: resolvedHmi || {},
      fichas: fichas || [],
      onSaved
    });
  });
}

// ================= MODAL DE PIN (4 DÍGITOS) =================

function openPinModal(onSuccess) {
  const ov = openModal({
    id: "pin-modal",
    container: "#ovbox",
    backdropSelector: "#pin-ov",
    initialFocus: "#pin-input",
    html: `
      <div class="ov" id="pin-ov" role="dialog" aria-modal="true" aria-label="Acceso restringido">
        <div class="ovin pin-modal">
          <div class="crono-head">
            <div>
              <span class="sk-tag">ACCESO SUPERVISOR</span>
              <h3>Ingresa tu PIN de 4 dígitos</h3>
            </div>
            <button class="btn ghost crono-close" id="pin-close" type="button" aria-label="Cerrar">✕</button>
          </div>
          <p class="note" style="margin:0">Solo personal autorizado puede crear, clonar o editar SKUs. La sesión quedará activa por 30 minutos.</p>
          <form id="pin-form" class="pin-form">
            <label class="sr-only" for="pin-input">PIN de supervisor de 4 dígitos</label>
            <input class="pin-input" id="pin-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="••••" autocomplete="off" required>
            <p class="pin-err" id="pin-err" role="alert" hidden>PIN incorrecto. Intenta nuevamente.</p>
            <div class="ovb">
              <button class="btn solid" style="flex:1" type="submit">Desbloquear</button>
              <button class="btn" id="pin-cancel" type="button">Cancelar</button>
            </div>
          </form>
        </div>
      </div>`
  });
  if (!ov) return;

  const close = () => closeModal("pin-modal");
  $("#pin-close", ov).addEventListener("click", close);
  $("#pin-cancel", ov).addEventListener("click", close);

  const input = $("#pin-input", ov);
  const errEl = $("#pin-err", ov);

  $("#pin-form", ov).addEventListener("submit", (e) => {
    e.preventDefault();
    if (input.value.trim() === String(PIN_ADMIN)) {
      closeModal("pin-modal", { force: true });
      onSuccess();
    } else {
      errEl.hidden = false;
      input.value = "";
      input.focus();
    }
  });
}

// ================= MODAL UNIFICADO: CREAR / CLONAR / EDITAR SKU =================

function openFormModal(opts) {
  const isEdit = opts.mode === "update";
  const isClone = opts.mode === "clone";
  const ficha = opts.ficha || null;
  const hmiRow = opts.hmiRow || {};
  const fichas = opts.fichas || [];
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/La_Paz" }).format(new Date());
  let dirty = false;

  const modalTag = isEdit ? "EDITAR / COMPLETAR FICHA" : isClone ? "CLONAR FICHA EXISTENTE" : "NUEVA FICHA DE PROCESO";
  const modalTitle = isEdit
    ? `Editar SKU ${esc(ficha.sku)}`
    : isClone
      ? `Clonar desde ${esc(ficha.sku)}`
      : "Agregar SKU a la base de datos";

  const ov = openModal({
    id: "sku-form-modal",
    container: "#ovbox",
    backdropSelector: "#sku-ov",
    initialFocus: isClone ? "#f-sku" : "#sku-close",
    isDirty: () => dirty,
    html: `
    <div class="ov" id="sku-ov" role="dialog" aria-modal="true" aria-label="${modalTitle}">
      <div class="ovin sku-modal">
        <div class="crono-head">
          <div>
            <span class="sk-tag">${modalTag}</span>
            <h3>${modalTitle}</h3>
          </div>
          <button class="btn ghost crono-close" id="sku-close" type="button" aria-label="Cerrar">✕</button>
        </div>

        ${isClone ? `
          <div class="clone-banner">
            <b>Modo clonación activo:</b> Se copiaron los datos de <b>${esc(ficha.sku)}</b> (${esc(ficha.maquina)}). Ingresa el <b>nuevo código SKU</b> y ajusta solo lo que cambie (ej. color, foto o tiempos).
          </div>` : ""}

        <div class="sku-prog-bar">
          <div class="sku-prog-top">
            <span id="sku-prog-txt">0 de 0 campos llenos</span>
            <span class="sku-id-prev" id="sku-id-prev">ID: pendiente</span>
          </div>
          <div class="av-prog-track">
            <div class="av-prog-fill ok" id="sku-prog-fill" style="width:0%"></div>
          </div>
        </div>

        <form id="sku-form" class="sku-form" novalidate>
          <details class="form-sec active-sec" open>
            <summary>
              <span class="tag">1 · GENERAL</span>
              <b>Máquina, código y estándar operativo</b>
              <span class="avance-chev">▾</span>
            </summary>
            <div class="form-grid">
              <div class="field">
                <label for="f-layout">Máquina * ${isEdit ? "(Bloqueada)" : "(Obligatorio)"}</label>
                <select id="f-layout" name="layout" data-scope="receta" ${isEdit ? "disabled" : "required"}>
                  <option value="">— Selecciona máquina —</option>
                  ${MACHINES.map((m) => `<option value="${esc(m.layout)}">${esc(m.maquina)}</option>`).join("")}
                </select>
              </div>
              <div class="field">
                <label for="f-sku">Código SKU * ${isEdit ? "(Clave fija)" : "(Obligatorio)"}</label>
                <input id="f-sku" name="sku" data-scope="receta" type="text" placeholder="Ej: 500128.320" autocomplete="off" ${isEdit ? "disabled" : "required"}>
              </div>
              <div class="dup-alert" id="sku-dup-alert" role="alert" hidden></div>

              <div class="field span-2">
                <label for="f-desc">Descripción del envase</label>
                <input id="f-desc" name="desc" data-scope="receta" type="text" placeholder="Ej: Env Pead Emulsión 320ml c/Blanco">
              </div>

              <div class="field">
                <label for="f-hmi">Pantalla HMI</label>
                <input id="f-hmi" name="hmi" data-scope="receta" type="text" placeholder="Ej: Siemens Smart Line">
              </div>
              <div class="field">
                <label for="f-ciclo">Ciclo estándar (segundos)</label>
                <input id="f-ciclo" name="ciclo" data-scope="receta" type="text" inputmode="decimal" placeholder="Ej: 24">
              </div>

              <div class="field">
                <label for="f-cicloTipo">Tipo de ciclo</label>
                <select id="f-cicloTipo" name="cicloTipo" data-scope="receta">
                  <option value="Ciclo real" selected>Ciclo real</option>
                  <option value="Ciclo teórico">Ciclo teórico</option>
                  <option value="Ciclo estándar">Ciclo estándar</option>
                </select>
              </div>
              <div class="field">
                <label for="f-moldes">Cantidad de moldes</label>
                <input id="f-moldes" name="moldes" data-scope="receta" type="text" inputmode="numeric" placeholder="Ej: 2">
              </div>

              <div class="field">
                <label for="f-cavidades">Cavidades por molde</label>
                <input id="f-cavidades" name="cavidades" data-scope="receta" type="text" inputmode="numeric" placeholder="Ej: 3">
              </div>
              <div class="field">
                <label for="f-pesoG">Peso del envase (g)</label>
                <input id="f-pesoG" name="pesoG" data-scope="receta" type="text" inputmode="decimal" placeholder="Ej: 29">
              </div>

              <div class="field">
                <label for="f-envases_por_bolsa">Envases por bolsa</label>
                <input id="f-envases_por_bolsa" name="envases_por_bolsa" data-scope="receta" type="text" inputmode="numeric" placeholder="Ej: 230">
              </div>
              <div class="field">
                <label for="f-bolsas">Meta de bolsas</label>
                <input id="f-bolsas" name="bolsas" data-scope="receta" type="text" inputmode="numeric" placeholder="Ej: 28">
              </div>

              <div class="field">
                <label for="f-bolsasPeriodo">Periodo de meta</label>
                <select id="f-bolsasPeriodo" name="bolsasPeriodo" data-scope="receta">
                  <option value="TURNO" selected>TURNO</option>
                  <option value="HORA">HORA</option>
                  <option value="">Sin definir</option>
                </select>
              </div>

              <div class="field span-2">
                <label for="f-foto">Foto del envase (carpeta <code>img/envases/</code>)</label>
                <div class="foto-input-row">
                  <div class="foto-input-col">
                    <div class="foto-field-bar">
                      <input id="f-foto" name="foto" data-scope="receta" type="text" placeholder="Ej: 500128.320.jpg">
                      <button class="pill-btn" id="btn-suggest-foto" type="button" hidden>Usar SKU.jpg</button>
                    </div>
                    <span class="foto-status" id="foto-status">Se guardará la ruta dentro de img/envases/.</span>
                  </div>
                  <div class="foto-prev-box ph-empty" id="foto-prev-box"><span>Vista</span></div>
                </div>
              </div>

              <div class="field span-2">
                <label for="f-observaciones">Observaciones técnicas</label>
                <input id="f-observaciones" name="observaciones" data-scope="receta" type="text" placeholder="Ej: 16-18 espacios x preforma">
              </div>
            </div>
          </details>

          <details class="form-sec">
            <summary>
              <span class="tag">2 · MOLINERO</span>
              <b>Fórmula de preparada y materia prima</b>
              <span class="avance-chev">▾</span>
            </summary>
            <div class="form-grid">
              <div class="field">
                <label for="f-mp1_nombre">Materia Prima 1 (Nombre)</label>
                <input id="f-mp1_nombre" name="mp1_nombre" data-scope="receta" type="text" placeholder="Ej: PEAD - 4950">
              </div>
              <div class="field">
                <label for="f-mp1_codigo">MP1 Código</label>
                <input id="f-mp1_codigo" name="mp1_codigo" data-scope="receta" type="text" placeholder="Ej: 500104.056">
              </div>
              <div class="field">
                <label for="f-mp1_kg">MP1 Kilos base (kg)</label>
                <input id="f-mp1_kg" name="mp1_kg" data-scope="receta" type="text" inputmode="decimal" placeholder="Ej: 25">
              </div>

              <div class="field">
                <label for="f-mp2_nombre">Materia Prima 2 (Opcional)</label>
                <input id="f-mp2_nombre" name="mp2_nombre" data-scope="receta" type="text" placeholder="Ej: PEAD Recuperado">
              </div>
              <div class="field">
                <label for="f-mp2_codigo">MP2 Código</label>
                <input id="f-mp2_codigo" name="mp2_codigo" data-scope="receta" type="text" placeholder="Código MP2">
              </div>
              <div class="field">
                <label for="f-mp2_kg">MP2 Kilos base (kg)</label>
                <input id="f-mp2_kg" name="mp2_kg" data-scope="receta" type="text" inputmode="decimal" placeholder="Ej: 0">
              </div>

              <div class="field">
                <label for="f-master_nombre">Masterbatch (Color)</label>
                <input id="f-master_nombre" name="master_nombre" data-scope="receta" type="text" placeholder="Ej: BLANCO / ROJO">
              </div>
              <div class="field">
                <label for="f-master_codigo">Master Código</label>
                <input id="f-master_codigo" name="master_codigo" data-scope="receta" type="text" placeholder="Ej: 500104.116">
              </div>
              <div class="field">
                <label for="f-master_gr">Master Gramos (g)</label>
                <input id="f-master_gr" name="master_gr" data-scope="receta" type="text" inputmode="decimal" placeholder="Ej: 350">
              </div>

              <div class="field">
                <label for="f-molido_min_kg">Molido mínimo (kg)</label>
                <input id="f-molido_min_kg" name="molido_min_kg" data-scope="receta" type="text" inputmode="decimal" placeholder="Ej: 12">
              </div>
              <div class="field">
                <label for="f-molido_max_kg">Molido máximo (kg)</label>
                <input id="f-molido_max_kg" name="molido_max_kg" data-scope="receta" type="text" inputmode="decimal" placeholder="Ej: 17">
              </div>
            </div>
          </details>

          <div id="hmi-dynamic-sections">
            <div class="empty" style="margin-top:8px">
              Selecciona una <b>Máquina</b> arriba para desplegar automáticamente su planilla de parámetros HMI.
            </div>
          </div>

          <div class="ovb" style="margin-top:16px">
            <button class="btn solid" style="flex:1;min-height:50px" type="submit">${isEdit ? "Revisar cambios" : isClone ? "Revisar clonación" : "Revisar y guardar"}</button>
            <button class="btn" id="sku-cancel" type="button">Cancelar</button>
          </div>
        </form>

        <div id="sku-confirm-box" hidden></div>
      </div>
    </div>`
  });
  if (!ov) return;

  const form = $("#sku-form", ov);
  const confirmBox = $("#sku-confirm-box", ov);
  const layoutSel = $("#f-layout", ov);
  const skuInput = $("#f-sku", ov);
  const hmiInput = $("#f-hmi", ov);
  const fotoInput = $("#f-foto", ov);
  const suggestBtn = $("#btn-suggest-foto", ov);
  const fotoStatus = $("#foto-status", ov);
  const fotoPrevBox = $("#foto-prev-box", ov);
  const dupAlert = $("#sku-dup-alert", ov);
  const progTxt = $("#sku-prog-txt", ov);
  const progFill = $("#sku-prog-fill", ov);
  const idPrev = $("#sku-id-prev", ov);
  const hmiContainer = $("#hmi-dynamic-sections", ov);

  const close = (opts) => closeModal("sku-form-modal", opts);
  $("#sku-close", ov).addEventListener("click", () => close());
  $("#sku-cancel", ov).addEventListener("click", () => close());

  const updatePhotoPreview = () => {
    const skuVal = skuInput.value.trim();
    if (!isEdit && skuVal) {
      suggestBtn.hidden = false;
      suggestBtn.textContent = `Usar ${skuVal}.jpg`;
    } else {
      suggestBtn.hidden = true;
    }

    const raw = fotoInput.value.trim();
    if (!raw) {
      fotoPrevBox.className = "foto-prev-box ph-empty";
      fotoPrevBox.innerHTML = "<span>Sin foto</span>";
      fotoStatus.className = "foto-status";
      fotoStatus.textContent = "Opcional. Se guarda en img/envases/ cuando la subas al repo.";
      return;
    }

    const resolved = resolveFotoUrl(raw);
    fotoStatus.className = "foto-status";
    fotoStatus.textContent = "Verificando archivo...";

    const img = new Image();
    img.alt = "Vista previa";
    img.onload = () => {
      fotoPrevBox.className = "foto-prev-box";
      fotoPrevBox.innerHTML = "";
      fotoPrevBox.appendChild(img);
      fotoStatus.className = "foto-status ok";
      fotoStatus.textContent = resolved.isRepo
        ? `✓ Foto encontrada en img/envases/${resolved.filename}`
        : "✓ URL externa cargada correctamente";
    };
    img.onerror = () => {
      if (resolved.fallback && img.dataset.triedFb !== "1") {
        img.dataset.triedFb = "1";
        img.src = resolved.fallback;
        return;
      }
      fotoPrevBox.className = "foto-prev-box ph-empty";
      fotoPrevBox.innerHTML = "<span>No hallada</span>";
      fotoStatus.className = "foto-status warn";
      fotoStatus.textContent = `⚠ Aún no está en img/envases/${resolved.filename}. Se guardará el link listo para cuando la subas.`;
    };
    img.src = resolved.src;
  };

  let previewDebounce = null;
  fotoInput.addEventListener("input", () => {
    clearTimeout(previewDebounce);
    previewDebounce = setTimeout(updatePhotoPreview, 220);
  });

  suggestBtn.addEventListener("click", () => {
    const skuVal = skuInput.value.trim();
    if (!skuVal) return;
    fotoInput.value = `${skuVal}.jpg`;
    updatePhotoPreview();
    updateProgress();
  });

  const updateProgress = () => {
    const allInputs = [...form.querySelectorAll("input, select")].filter((el) => !el.disabled && el.name);
    const filled = allInputs.filter((el) => String(el.value || "").trim() !== "").length;
    const pct = allInputs.length ? Math.round((filled / allInputs.length) * 100) : 0;
    progTxt.textContent = `${filled} de ${allInputs.length} campos llenos (${pct}%)`;
    progFill.style.width = `${pct}%`;

    const id = isEdit ? ficha.id : buildSkuId(skuInput.value);
    idPrev.textContent = id ? `ID: ${id}` : "ID: pendiente";
  };

  const checkDuplicate = () => {
    if (isEdit) return false;
    const id = buildSkuId(skuInput.value);
    if (!id) {
      dupAlert.hidden = true;
      return false;
    }
    const existente = fichas.find((f) => f.id.toLowerCase() === id.toLowerCase());
    if (existente) {
      dupAlert.hidden = false;
      dupAlert.innerHTML = `⚠️ <b>SKU duplicado:</b> El código <b>${esc(existente.sku)}</b> ya existe en <b>${esc(existente.maquina)}</b>. Usa otro código.`;
      return true;
    }
    dupAlert.hidden = true;
    return false;
  };

  const renderHmiGrid = (layout) => {
    const info = MACHINES.find((m) => m.layout === layout);
    if (info && !hmiInput.value.trim()) {
      hmiInput.value = info.hmiDefault;
    }

    const machine = getMachine(layout);
    const rawSections = getMachineFormSections(layout);
    if (!rawSections.length) {
      hmiContainer.innerHTML = `<div class="empty" style="margin-top:8px">Selecciona una <b>Máquina</b> arriba para desplegar su planilla de parámetros HMI.</div>`;
      updateProgress();
      return;
    }

    const sections = rawSections.map((sec) => {
      const mSec = machine?.sections?.find((s) => s.id === sec.id);
      const fields = sec.fields.map((fld) => {
        if (mSec?.statusField && fld.key === mSec.statusField.key && mSec.statusField.readonly === false) {
          return {
            ...fld,
            label: mSec.statusField.label || fld.label.replace(/\s*\(Fijo\)\s*$/i, ""),
            fixedValue: undefined,
            defaultValue: mSec.statusField.defaultValue ?? fld.fixedValue,
            readonly: false
          };
        }
        return fld;
      });

      if (mSec?.noteField && !fields.some((f) => f.key === mSec.noteField.key)) {
        fields.push({
          key: mSec.noteField.key,
          label: mSec.noteField.label || "Nota",
          type: "text",
          placeholder: mSec.noteField.placeholder || "Por registrar"
        });
      }

      if (mSec?.cabezal?.cuello && !fields.some((f) => f.key === mSec.cabezal.cuello)) {
        const fundaIdx = fields.findIndex((f) => f.key === mSec.cabezal.funda);
        const cuelloField = { key: mSec.cabezal.cuello, label: "Cabezal · Cuello (mm)", type: "num" };
        if (fundaIdx !== -1) fields.splice(fundaIdx + 1, 0, cuelloField);
        else fields.push(cuelloField);
      }

      return { ...sec, fields };
    });

    hmiContainer.innerHTML = sections
      .map(
        (sec, idx) => `
      <details class="form-sec"${isEdit || isClone ? " open" : ""}>
        <summary>
          <span class="tag">${idx + 3} · ${esc(sec.tag)}</span>
          <b>${esc(sec.title)}</b>
          <span class="avance-chev">▾</span>
        </summary>
        <div class="form-grid hmi-grid">
          ${sec.fields
            .map((fld) => {
              if (fld.type === "bool") {
                return `
                  <div class="field">
                    <label for="h-${esc(fld.key)}">${esc(fld.label)}</label>
                    <select id="h-${esc(fld.key)}" name="${esc(fld.key)}" data-scope="hmi">
                      <option value="">Por registrar</option>
                      <option value="TRUE">ON (Encendido)</option>
                      <option value="FALSE">OFF (Apagado)</option>
                    </select>
                  </div>`;
              }
              const valAttr = fld.fixedValue
                ? ` value="${esc(fld.fixedValue)}"${fld.readonly === false ? "" : " readonly"}`
                : (!isEdit && !isClone && fld.defaultValue ? ` value="${esc(fld.defaultValue)}"` : "");
              const ph = fld.placeholder || "Por registrar";
              return `
                <div class="field">
                  <label for="h-${esc(fld.key)}">${esc(fld.label)}</label>
                  <input id="h-${esc(fld.key)}" name="${esc(fld.key)}" data-scope="hmi" type="text"${fld.type === "num" ? ' inputmode="decimal"' : ""}${valAttr} placeholder="${esc(ph)}">
                </div>`;
            })
            .join("")}
        </div>
      </details>`
      )
      .join("");

    updateProgress();
  };

  layoutSel.addEventListener("change", () => {
    renderHmiGrid(layoutSel.value);
    checkDuplicate();
  });

  // Precargar valores para Edición o Clonación
  if ((isEdit || isClone) && ficha) {
    layoutSel.value = ficha.layout;
    skuInput.value = isEdit ? ficha.sku : "";
    renderHmiGrid(ficha.layout);

    const recetaMap = {
      desc: ficha.desc || "",
      hmi: ficha.hmi || "",
      ciclo: ficha.ciclo ?? "",
      cicloTipo: ficha.cicloTipo || "Ciclo real",
      moldes: ficha.moldes ?? "",
      cavidades: ficha.cavidades ?? "",
      pesoG: ficha.pesoG ?? "",
      envases_por_bolsa: ficha.envasesPorBolsa ?? "",
      bolsas: ficha.bolsas ?? "",
      bolsasPeriodo: ficha.bolsasPeriodo ?? "",
      foto: isEdit ? extractFotoFilename(ficha.fotoRaw || ficha.foto) : "",
      observaciones: ficha.observaciones || "",
      mp1_nombre: ficha.preparada?.mp1?.nombre || "",
      mp1_codigo: ficha.preparada?.mp1?.codigo || "",
      mp1_kg: ficha.preparada?.mp1?.kg ?? "",
      mp2_nombre: ficha.preparada?.mp2?.nombre || "",
      mp2_codigo: ficha.preparada?.mp2?.codigo || "",
      mp2_kg: ficha.preparada?.mp2?.kg ?? "",
      master_nombre: ficha.preparada?.master?.nombre || "",
      master_codigo: ficha.preparada?.master?.codigo || "",
      master_gr: ficha.preparada?.master?.gr ?? "",
      molido_min_kg: ficha.preparada?.molido?.minKg ?? "",
      molido_max_kg: ficha.preparada?.molido?.maxKg ?? ""
    };

    form.querySelectorAll("[data-scope='receta']").forEach((el) => {
      if (Object.prototype.hasOwnProperty.call(recetaMap, el.name)) {
        el.value = recetaMap[el.name];
      }
    });

    form.querySelectorAll("[data-scope='hmi']").forEach((el) => {
      const val = hmiRow[el.name];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        if (el.tagName === "SELECT") {
          const upper = String(val).trim().toUpperCase();
          el.value = upper === "TRUE" || upper === "VERDADERO" ? "TRUE" : upper === "FALSE" || upper === "FALSO" ? "FALSE" : "";
        } else {
          el.value = String(val).trim();
        }
      }
    });
  }

  skuInput.addEventListener("input", () => {
    checkDuplicate();
    updateProgress();
    clearTimeout(previewDebounce);
    previewDebounce = setTimeout(updatePhotoPreview, 250);
  });

  form.addEventListener("input", () => {
    dirty = true;
    updateProgress();
  });
  form.addEventListener("change", () => {
    dirty = true;
    updateProgress();
  });
  updateProgress();
  updatePhotoPreview();

  const collectPayload = () => {
    const layout = isEdit ? ficha.layout : layoutSel.value.trim().toLowerCase();
    const maqObj = MACHINES.find((m) => m.layout === layout);
    const sku = isEdit ? ficha.sku : skuInput.value.trim();
    const id = isEdit ? ficha.id : buildSkuId(sku);

    const existingFactor = Number(ficha?.unidad?.factor);
    const unidadFactor = isEdit && Number.isFinite(existingFactor) && existingFactor > 0
      ? String(existingFactor)
      : "0.1";
    const unidadConfirmada = isEdit
      ? (ficha?.unidad?.confirmada === true ? "TRUE" : "FALSE")
      : "FALSE";

    const receta = {
      id,
      layout,
      sku,
      maquina: isEdit ? ficha.maquina : (maqObj ? maqObj.maquina : layout.toUpperCase()),
      fecha: hoy,
      version: isEdit ? (ficha.version || "1.0") : "1.0",
      unidad_factor: unidadFactor,
      unidad_confirmada: unidadConfirmada,
      leyenda: isEdit && Array.isArray(ficha.leyenda) ? ficha.leyenda.join(" | ") : ""
    };

    const hmi = { id, sku };

    const readInputValue = (el) => {
      const mode = (el.getAttribute("inputmode") || "").toLowerCase();
      return mode === "decimal" || mode === "numeric"
        ? normalizeDecimalInput(el.value)
        : el.value.trim();
    };

    form.querySelectorAll("[data-scope='receta']").forEach((el) => {
      if (el.name && el.name !== "layout" && el.name !== "sku") {
        receta[el.name] = readInputValue(el);
      }
    });

    if (receta.foto) {
      receta.foto = buildCanonicalFotoUrl(receta.foto);
    }

    form.querySelectorAll("[data-scope='hmi']").forEach((el) => {
      if (el.name) hmi[el.name] = readInputValue(el);
    });

    return {
      action: isEdit ? "update" : "create",
      pin: PIN_ADMIN,
      receta,
      hmi
    };
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!isEdit && !layoutSel.value) {
      toast("Selecciona primero la máquina");
      layoutSel.focus();
      return;
    }
    if (!isEdit && !skuInput.value.trim()) {
      toast("Ingresa el código SKU");
      skuInput.focus();
      return;
    }
    if (checkDuplicate()) {
      toast("Ese código SKU ya existe");
      skuInput.focus();
      return;
    }

    const payload = collectPayload();
    const allInputs = [...form.querySelectorAll("input, select")].filter((el) => el.name);
    const filledCount = allInputs.filter((el) => String(el.value || "").trim() !== "").length;
    const emptyCount = allInputs.length - filledCount;

    form.hidden = true;
    confirmBox.hidden = false;
    confirmBox.innerHTML = `
      <div class="confirm-card">
        <span class="sk-tag">${isEdit ? "CONFIRMAR ACTUALIZACIÓN" : isClone ? "CONFIRMAR CLONACIÓN" : "CONFIRMAR REGISTRO"}</span>
        <h3>${isEdit ? "Resumen antes de actualizar" : isClone ? "Resumen del nuevo SKU clonado" : "Resumen antes de guardar en Sheets"}</h3>
        <div class="confirm-grid">
          <div><small>Máquina</small><b>${esc(payload.receta.maquina)}</b></div>
          <div><small>Código SKU</small><b>${esc(payload.receta.sku)}</b></div>
          <div><small>ID</small><b>${esc(payload.receta.id)}</b></div>
          <div><small>Descripción</small><b>${esc(payload.receta.desc || "Por registrar")}</b></div>
          <div><small>Foto asignada</small><b>${esc(extractFotoFilename(payload.receta.foto) || "Sin foto")}</b></div>
          <div><small>Campos llenos</small><b>${filledCount} de ${allInputs.length} (${emptyCount} vacíos)</b></div>
        </div>
        <p class="note">Se ${isEdit ? "actualizará" : "creará una fila nueva"} simultáneamente en <b>Recetas</b> y en <b>${esc(payload.receta.maquina)}</b>.</p>
        <div id="send-status" role="alert" aria-live="assertive" style="margin-top:12px"></div>
        <div class="ovb" style="margin-top:14px" id="confirm-btns">
          <button class="btn solid" style="flex:1;min-height:50px" id="btn-send-now" type="button">${isEdit ? "Actualizar en Sheets" : "Guardar en Sheets"}</button>
          <button class="btn" id="btn-back-edit" type="button">Volver a editar</button>
        </div>
      </div>`;

    const sendToSheets = async () => {
      const statusEl = $("#send-status");
      const btnsEl = $("#confirm-btns");
      if (!URL_GUARDAR_SKU || URL_GUARDAR_SKU.includes("PEGA_AQUI")) {
        statusEl.innerHTML = `<div class="empty alert-box">Falta configurar <code>URL_GUARDAR_SKU</code> en <code>js/config.js</code>.</div>`;
        return;
      }

      btnsEl.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      statusEl.innerHTML = `<div class="sk-status" style="margin:0"><span class="sk-tag">ENVIANDO</span><span class="sk-status-txt">${isEdit ? "Actualizando ficha" : "Guardando en BD_Fichas_Soplado"}<span class="sk-dots">...</span></span></div>`;

      try {
        const res = await fetch(URL_GUARDAR_SKU, {
          method: "POST",
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!data || !data.ok) {
          throw new Error(data?.message || "El servidor rechazó la operación.");
        }

        const fichaResult = isEdit
          ? updateRecetaLocal(payload.receta, payload.hmi)
          : addRecetaLocal(payload.receta, payload.hmi);

        dirty = false;
        close({ force: true });
        toast(isEdit ? "Ficha actualizada" : isClone ? "SKU clonado y guardado" : "SKU guardado en Sheets");
        if (typeof opts.onSaved === "function") opts.onSaved(fichaResult, payload.hmi);
      } catch (err) {
        btnsEl.querySelectorAll("button").forEach((b) => { b.disabled = false; });
        $("#btn-send-now").textContent = "Reintentar envío";
        statusEl.innerHTML = `
          <div class="empty alert-box" style="text-align:left">
            <span class="pill bad">ERROR DE CONEXIÓN</span>
            <p>No se perdió ningún dato escrito. Verifica tu señal e intenta de nuevo.</p>
            <small>Detalle: ${esc(err.message)}</small>
          </div>`;
      }
    };

    $("#btn-back-edit").addEventListener("click", () => {
      confirmBox.hidden = true;
      form.hidden = false;
    });
    $("#btn-send-now").addEventListener("click", sendToSheets);
  });
}