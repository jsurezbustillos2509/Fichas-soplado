import {
  MACHINES,
  getMachine,
  getMachinesByCategoria,
  getCategoriaByLayout,
  getCategoriaCapabilities,
  getMachineCapabilities,
  getMachineFormSections
} from "../../config.js";
import {
  addRecetaLocal,
  updateRecetaLocal,
  archiveRecetaLocal,
  buildCompositeId,
  loadHmiRow,
  extractFotoFilename,
  buildCanonicalFotoUrl,
  resolveFotoUrl,
  normalizeCicloTipo
} from "../../datos.js";
import { $, esc, toast } from "../bloques.js";
import { openModal, closeModal } from "../modal.js";
import { getRecetaFormSections, getDynamicRecetaSections, PRIORIDAD_OPTIONS } from "./schema-receta.js";
import { normalizeDecimalInput, validateRecetaPayload } from "./validator.js";
import {
  getAuthSession,
  isAuthenticated,
  authenticatePin,
  saveSkuToSheets,
  archiveSkuInSheets
} from "./sku-api.js";

function formatRoleLabel(role) {
  const r = String(role || "").trim().toLowerCase();
  if (r === "admin") return "Administrador";
  if (r === "supervisor") return "Supervisor";
  return r ? r.charAt(0).toUpperCase() + r.slice(1) : "Autorizado";
}

function getPinErrorMessage(res) {
  const code = String(res?.error || res?.code || "").toUpperCase();
  if (code === "INVALID_PIN") {
    const left = Number(res?.remainingAttempts);
    const suffix = Number.isFinite(left) && left > 0 ? ` (${left} intentos restantes)` : "";
    return `PIN incorrecto. Verifica tus dígitos e intenta nuevamente.${suffix}`;
  }
  if (code === "RATE_LIMITED") {
    const sec = Number(res?.retryAfterSec);
    const waitTxt = Number.isFinite(sec) && sec > 0 ? ` Espera ${sec} s.` : " Espera unos minutos.";
    return `Demasiados intentos fallidos.${waitTxt}`;
  }
  if (code === "AUTH_NOT_CONFIGURED" || code === "NOT_CONFIGURED") {
    return "Autenticación no configurada en el servidor (Apps Script).";
  }
  return res?.message || "No se pudo verificar el PIN. Revisa tu conexión.";
}

function runWithAuth(fn) {
  if (isAuthenticated()) {
    fn();
    return;
  }
  openPinModal(() => fn());
}

// 1) Crear SKU nuevo desde cero
export function openNewSkuFlow(fichas, onSaved, flowOpts = {}) {
  runWithAuth(() => openFormModal({ mode: "create", fichas: fichas || [], onSaved, flowOpts }));
}

// 2) Editar SKU existente
export function openEditSkuFlow(ficha, hmiRow, onSaved, flowOpts = {}) {
  runWithAuth(() => openFormModal({ mode: "update", ficha, hmiRow: hmiRow || {}, onSaved, flowOpts }));
}

// 3) Clonar SKU existente (copia receta + HMI y deja listo el código nuevo o respaldo)
export function openCloneSkuFlow(sourceFicha, sourceHmiRow, fichas, onSaved, flowOpts = {}) {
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
      onSaved,
      flowOpts
    });
  });
}

// ================= MODAL DE PIN (AUTENTICACIÓN EN SERVIDOR) =================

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
              <span class="sk-tag">ACCESO AUTORIZADO</span>
              <h3>Ingresa tu PIN</h3>
            </div>
            <button class="btn ghost crono-close" id="pin-close" type="button" aria-label="Cerrar">✕</button>
          </div>
          <p class="note" style="margin:0">Solo personal autorizado puede crear, clonar, editar o archivar SKUs. La validación ocurre en el servidor.</p>
          <form id="pin-form" class="pin-form">
            <label class="sr-only" for="pin-input">PIN numérico autorizado</label>
            <input class="pin-input" id="pin-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" placeholder="••••" autocomplete="off" required>
            <p class="pin-err" id="pin-err" role="alert" hidden></p>
            <p class="note" id="pin-ok" role="status" hidden style="margin:0;color:var(--ok,#15803d);font-weight:700"></p>
            <div class="ovb">
              <button class="btn solid" id="pin-submit" style="flex:1" type="submit">Desbloquear</button>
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
  const okEl = $("#pin-ok", ov);
  const submitBtn = $("#pin-submit", ov);

  $("#pin-form", ov).addEventListener("submit", async (e) => {
    e.preventDefault();
    const rawPin = input.value.trim();
    if (!rawPin) return;

    errEl.hidden = true;
    okEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "Verificando...";

    const res = await authenticatePin(rawPin);
    if (res && res.ok) {
      const roleLabel = formatRoleLabel(res.role);
      okEl.textContent = `✓ Sesión desbloqueada · Rol: ${roleLabel}`;
      okEl.hidden = false;
      toast(`Acceso concedido (${roleLabel})`);
      setTimeout(() => {
        closeModal("pin-modal", { force: true });
        onSuccess(res);
      }, 320);
      return;
    }

    submitBtn.disabled = false;
    submitBtn.textContent = "Desbloquear";
    errEl.textContent = getPinErrorMessage(res);
    errEl.hidden = false;
    input.value = "";
    input.focus();
  });
}

// ================= RENDER DE CAMPOS DECLARATIVOS =================

function renderRecetaFieldHtml(fld) {
  const spanCls = fld.span === 2 ? " span-2" : "";
  const idAttr = `f-${esc(fld.key)}`;
  const errHtml = `<span class="field-err" data-err-for="${esc(fld.key)}" role="alert" hidden></span>`;

  if (fld.type === "select") {
    const opts = (fld.options || [])
      .map(
        (o) =>
          `<option value="${esc(o.value)}"${o.value === fld.defaultValue ? " selected" : ""}>${esc(o.label)}</option>`
      )
      .join("");
    return `
      <div class="field${spanCls}">
        <label for="${idAttr}">${esc(fld.label)}</label>
        <select id="${idAttr}" name="${esc(fld.key)}" data-scope="receta">${opts}</select>
        ${errHtml}
      </div>`;
  }

  const inputMode = fld.type === "decimal" ? ' inputmode="decimal"' : fld.type === "int" ? ' inputmode="numeric"' : "";
  const ph = fld.placeholder ? ` placeholder="${esc(fld.placeholder)}"` : "";
  return `
    <div class="field${spanCls}">
      <label for="${idAttr}">${esc(fld.label)}</label>
      <input id="${idAttr}" name="${esc(fld.key)}" data-scope="receta" type="text"${inputMode}${ph}>
      ${errHtml}
    </div>`;
}

function renderRecetaDynamicSectionsHtml(capabilities, { isEdit = false, isClone = false } = {}) {
  const sections = getDynamicRecetaSections(capabilities, { isEdit });
  return sections
    .map((sec, idx) => {
      const openAttr = sec.defaultOpen || isEdit || isClone ? " open" : "";
      return `
        <details class="form-sec" id="sku-sec-${esc(sec.id)}" data-sec-label="${esc(sec.chipLabel || sec.tag)}"${openAttr}>
          <summary>
            <span class="tag">${idx + 2} · ${esc(sec.tag)}</span>
            <b>${esc(sec.title)}</b>
            <span class="avance-chev">▾</span>
          </summary>
          <div class="form-grid">
            ${sec.fields.map(renderRecetaFieldHtml).join("")}
          </div>
        </details>`;
    })
    .join("");
}

// ================= MODAL UNIFICADO: CREAR / CLONAR / EDITAR SKU =================

function openFormModal(opts) {
  const isEdit = opts.mode === "update";
  const isClone = opts.mode === "clone";
  const ficha = opts.ficha || null;
  const hmiRow = opts.hmiRow || {};
  const fichas = opts.fichas || [];
  const session = getAuthSession();
  const roleLabel = session ? formatRoleLabel(session.role) : "";
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/La_Paz" }).format(new Date());
  let dirty = false;

  // Borradores en memoria por máquina para no perder lo tipeado al cambiar layout
  const hmiDraftByLayout = new Map();
  const recetaDraft = {};
  let activeLayout = "";
  let lastAutoHmi = "";

  if ((isEdit || isClone) && ficha) {
    const initialLayout = String(ficha.layout || "").trim().toLowerCase();
    if (initialLayout) {
      hmiDraftByLayout.set(initialLayout, { ...(hmiRow || {}) });
      const initialMachine = getMachine(initialLayout);
      if (initialMachine && (!ficha.hmi || ficha.hmi.trim() === initialMachine.hmiDefault)) {
        lastAutoHmi = initialMachine.hmiDefault;
      }
    }
  }

  const flowOpts = opts.flowOpts || {};
  const effectiveCatId = (isEdit || isClone) && ficha
    ? (flowOpts.catId || getCategoriaByLayout(ficha.layout)?.id || null)
    : (flowOpts.catId || null);

  const catMachines = effectiveCatId
    ? getMachinesByCategoria(effectiveCatId, { includePlanned: true })
    : MACHINES.map((m) => ({ ...m, implemented: true }));

  const machineOptionsHtml = effectiveCatId && catMachines.length === 0
    ? `<option value="" disabled>Sin máquinas disponibles aún</option>`
    : catMachines
        .map((m) =>
          m.implemented === false
            ? `<option value="${esc(m.layout)}" disabled>${esc(m.maquina)} (Próximamente)</option>`
            : `<option value="${esc(m.layout)}">${esc(m.maquina)}</option>`
        )
        .join("");

  const initialCaps = effectiveCatId
    ? getCategoriaCapabilities(effectiveCatId)
    : getMachineCapabilities(ficha?.layout || "");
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
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span class="sk-tag">${modalTag}</span>
              ${roleLabel ? `<span class="chip">Sesión: ${esc(roleLabel)}</span>` : ""}
              ${isEdit && ficha.activo === false ? `<span class="chip card-archived">ARCHIVADA</span>` : ""}
            </div>
            <h3>${modalTitle}</h3>
          </div>
          <button class="btn ghost crono-close" id="sku-close" type="button" aria-label="Cerrar">✕</button>
        </div>

        ${isClone ? `
          <div class="clone-banner">
            <b>Modo clonación activo:</b> Se copiaron los datos de <b>${esc(ficha.sku)}</b> (${esc(ficha.maquina)}). Ingresa el <b>nuevo código SKU</b> o cambia de máquina para registrarlo como <b>Respaldo</b>.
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
          <nav class="sku-sec-nav" id="sku-sec-nav" aria-label="Ir a sección del formulario"></nav>

          <details class="form-sec active-sec" id="sku-sec-identificacion" data-sec-label="General" open>
            <summary>
              <span class="tag">1 · GENERAL</span>
              <b>Máquina, código, prioridad e imagen</b>
              <span class="avance-chev">▾</span>
            </summary>
            <div class="form-grid">
              <div class="field">
                <label for="f-layout">Máquina * ${isEdit ? "(Bloqueada)" : "(Obligatorio)"}</label>
                <select id="f-layout" name="layout" data-scope="receta" ${isEdit ? "disabled" : "required"}>
                  <option value="">— Selecciona máquina —</option>
                  ${machineOptionsHtml}
                </select>
                <span class="field-err" data-err-for="layout" role="alert" hidden></span>
              </div>
              <div class="field">
                <label for="f-sku">Código SKU * ${isEdit ? "(Clave fija)" : "(Obligatorio)"}</label>
                <input id="f-sku" name="sku" data-scope="receta" type="text" maxlength="40" placeholder="Ej: 500128.320" autocomplete="off" ${isEdit ? "disabled" : "required"}>
                <span class="field-err" data-err-for="sku" role="alert" hidden></span>
              </div>
              <div class="dup-alert" id="sku-dup-alert" role="alert" hidden></div>

              <div class="field">
                <label for="f-prioridad">Prioridad en máquina</label>
                <select id="f-prioridad" name="prioridad" data-scope="receta">
                  ${PRIORIDAD_OPTIONS.map((o) => `<option value="${esc(o.value)}"${o.value === "principal" ? " selected" : ""}>${esc(o.label)}</option>`).join("")}
                </select>
                <span class="field-err" data-err-for="prioridad" role="alert" hidden></span>
              </div>
              <div class="field">
                <label for="f-hmi">Pantalla HMI</label>
                <input id="f-hmi" name="hmi" data-scope="receta" type="text" placeholder="Ej: Siemens Smart Line">
              </div>

              <div class="field span-2">
                <label for="f-desc">Descripción del envase</label>
                <input id="f-desc" name="desc" data-scope="receta" type="text" placeholder="Ej: Env Pead Emulsión 320ml c/Blanco">
              </div>

              <div class="field span-2">
                <label for="f-foto">Foto del envase (carpeta <code>img/envases/</code>)</label>
                <div class="foto-input-row">
                  <div class="foto-input-col">
                    <div class="foto-field-bar foto-readonly-wrap">
                      <input id="f-foto" name="foto" class="foto-readonly" data-scope="receta" type="text" placeholder="Se genera automáticamente desde el SKU" readonly aria-readonly="true">
                      <span class="foto-auto-badge" title="Asignación automática para evitar errores de nombre">🔒 AUTO</span>
                    </div>
                    <span class="foto-status" id="foto-status">Se asigna automáticamente como &lt;SKU&gt;.jpg dentro de img/envases/.</span>
                    <span class="field-err" data-err-for="foto" role="alert" hidden></span>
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

          <div id="receta-dynamic-sections">
            ${renderRecetaDynamicSectionsHtml(initialCaps, { isEdit, isClone })}
          </div>

          <div id="hmi-dynamic-sections">
            <div class="empty" style="margin-top:8px">
              Selecciona una <b>Máquina</b> arriba para desplegar automáticamente su planilla de parámetros HMI.
            </div>
          </div>

          <div class="ovb" style="margin-top:16px;flex-wrap:wrap">
            <button class="btn solid" style="flex:1;min-height:50px" type="submit">${isEdit ? "Revisar cambios" : isClone ? "Revisar clonación" : "Revisar y guardar"}</button>
            ${isEdit && ficha.activo !== false ? `<button class="btn btn-danger-outline" id="sku-archive-btn" type="button">Archivar SKU</button>` : ""}
            <button class="btn" id="sku-cancel" type="button">Cancelar</button>
          </div>
        </form>

        <div id="sku-confirm-box" hidden></div>
      </div>
    </div>`
  });
  if (!ov) return;

  const form = $("#sku-form", ov);
  const secNav = $("#sku-sec-nav", ov);
  const confirmBox = $("#sku-confirm-box", ov);
  const layoutSel = $("#f-layout", ov);
  const skuInput = $("#f-sku", ov);
  const hmiInput = $("#f-hmi", ov);
  const fotoInput = $("#f-foto", ov);
  const fotoStatus = $("#foto-status", ov);
  const fotoPrevBox = $("#foto-prev-box", ov);
  const dupAlert = $("#sku-dup-alert", ov);
  const progTxt = $("#sku-prog-txt", ov);
  const progFill = $("#sku-prog-fill", ov);
  const idPrev = $("#sku-id-prev", ov);
  const recetaDynContainer = $("#receta-dynamic-sections", ov);
  const hmiContainer = $("#hmi-dynamic-sections", ov);
  const touchedFields = new Set();

  const close = (cOpts) => closeModal("sku-form-modal", cOpts);
  $("#sku-close", ov).addEventListener("click", () => close());
  $("#sku-cancel", ov).addEventListener("click", () => close());

  const getCurrentLayout = () =>
    (isEdit ? String(ficha.layout || "") : layoutSel.value).trim().toLowerCase();

  const getCurrentCaps = () => {
    const lay = getCurrentLayout();
    if (lay) return getMachineCapabilities(lay);
    return effectiveCatId ? getCategoriaCapabilities(effectiveCatId) : getMachineCapabilities("");
  };

  const readInputValue = (el) => {
    const mode = (el.getAttribute("inputmode") || "").toLowerCase();
    return mode === "decimal" || mode === "numeric"
      ? normalizeDecimalInput(el.value)
      : el.value.trim();
  };

  const captureRecetaDraft = () => {
    recetaDynContainer.querySelectorAll("[data-scope='receta']").forEach((el) => {
      if (el.name) recetaDraft[el.name] = el.value;
    });
  };

  const restoreRecetaDraft = () => {
    recetaDynContainer.querySelectorAll("[data-scope='receta']").forEach((el) => {
      if (el.name && Object.prototype.hasOwnProperty.call(recetaDraft, el.name)) {
        el.value = recetaDraft[el.name];
      }
    });
  };

  const captureHmiDraft = (layoutKey) => {
    if (!layoutKey) return;
    const prev = hmiDraftByLayout.get(layoutKey) || {};
    const draft = { ...prev };
    hmiContainer.querySelectorAll("[data-scope='hmi']").forEach((el) => {
      if (el.name) draft[el.name] = el.value;
    });
    hmiDraftByLayout.set(layoutKey, draft);
  };

  const restoreHmiDraft = (layoutKey) => {
    const draft = hmiDraftByLayout.get(layoutKey);
    if (!draft) return;
    hmiContainer.querySelectorAll("[data-scope='hmi']").forEach((el) => {
      if (!Object.prototype.hasOwnProperty.call(draft, el.name)) return;
      const val = draft[el.name];
      if (val === undefined || val === null) return;
      if (el.tagName === "SELECT") {
        const upper = String(val).trim().toUpperCase();
        el.value = upper === "TRUE" || upper === "VERDADERO"
          ? "TRUE"
          : upper === "FALSE" || upper === "FALSO"
            ? "FALSE"
            : "";
      } else {
        el.value = String(val).trim();
      }
    });
  };

  const updateCollapseButtonLabel = () => {
    const btn = $("#sku-collapse-btn", secNav);
    if (!btn) return;
    const details = [...form.querySelectorAll("details.form-sec")];
    const allOpen = details.length > 0 && details.every((d) => d.open);
    btn.textContent = allOpen ? "Contraer todo" : "Expandir todo";
  };

  const rebuildSectionNav = () => {
    const details = [...form.querySelectorAll("details.form-sec")];
    const chipsHtml = details
      .map(
        (d, idx) =>
          `<button class="sku-sec-chip" type="button" data-sec-target="${esc(d.id)}">${idx + 1}. ${esc(d.dataset.secLabel || `Sección ${idx + 1}`)}</button>`
      )
      .join("");
    secNav.innerHTML = `${chipsHtml}<button class="sku-collapse-btn" id="sku-collapse-btn" type="button">Expandir todo</button>`;

    secNav.querySelectorAll(".sku-sec-chip[data-sec-target]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const target = document.getElementById(chip.dataset.secTarget);
        if (!target) return;
        target.open = true;
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        target.classList.remove("sec-pulse");
        void target.offsetWidth;
        target.classList.add("sec-pulse");
        updateCollapseButtonLabel();
      });
    });

    $("#sku-collapse-btn", secNav)?.addEventListener("click", () => {
      const allDetails = [...form.querySelectorAll("details.form-sec")];
      const allOpen = allDetails.length > 0 && allDetails.every((d) => d.open);
      allDetails.forEach((d) => { d.open = !allOpen; });
      updateCollapseButtonLabel();
    });

    details.forEach((d) => {
      if (d.dataset.toggleBound === "1") return;
      d.dataset.toggleBound = "1";
      d.addEventListener("toggle", updateCollapseButtonLabel);
    });

    updateCollapseButtonLabel();
  };

  const syncAutoFoto = () => {
    const skuVal = (isEdit ? String(ficha?.sku || "") : skuInput.value).trim();
    fotoInput.value = skuVal ? `${skuVal}.jpg` : "";
  };

  const updatePhotoPreview = () => {
    syncAutoFoto();
    const raw = fotoInput.value.trim();
    if (!raw) {
      fotoPrevBox.className = "foto-prev-box ph-empty";
      fotoPrevBox.innerHTML = "<span>Sin SKU</span>";
      fotoStatus.className = "foto-status";
      fotoStatus.textContent = "Ingresa el Código SKU para asignar automáticamente <SKU>.jpg.";
      return;
    }

    const resolved = resolveFotoUrl(raw);
    if (!resolved.src) {
      fotoPrevBox.className = "foto-prev-box ph-empty";
      fotoPrevBox.innerHTML = "<span>Inválida</span>";
      fotoStatus.className = "foto-status warn";
      fotoStatus.textContent = "Ruta de foto no válida.";
      return;
    }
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
      fotoStatus.textContent = `⚠ Aún no está en img/envases/${resolved.filename}. Se guardará el link automático listo para cuando la subas.`;
    };
    img.src = resolved.src;
  };

  let previewDebounce = null;

  const collectDraftForValidation = () => {
    const layout = getCurrentLayout();
    const sku = isEdit ? String(ficha.sku || "") : skuInput.value.trim();
    const receta = { layout, sku, fecha: hoy };
    const hmi = {};

    form.querySelectorAll("[data-scope='receta']").forEach((el) => {
      if (el.name && el.name !== "layout" && el.name !== "sku") {
        receta[el.name] = readInputValue(el);
      }
    });
    form.querySelectorAll("[data-scope='hmi']").forEach((el) => {
      if (el.name) hmi[el.name] = readInputValue(el);
    });
    return { receta, hmi };
  };

  const runLiveValidation = ({ showAll = false } = {}) => {
    const { receta, hmi } = collectDraftForValidation();
    const result = validateRecetaPayload(receta, hmi, getCurrentCaps(), fichas, { isEdit });

    // Limpiar estados previos
    form.querySelectorAll(".field-err[data-err-for]").forEach((el) => {
      el.hidden = true;
      el.textContent = "";
    });
    form.querySelectorAll(".is-invalid").forEach((el) => {
      el.classList.remove("is-invalid");
      el.removeAttribute("aria-invalid");
    });

    if (result.duplicate && !isEdit) {
      const estado = result.duplicate.activo ? "" : " (archivada)";
      dupAlert.hidden = false;
      dupAlert.innerHTML = `⚠️ <b>SKU duplicado en máquina:</b> <b>${esc(result.duplicate.sku)}</b> ya existe en <b>${esc(result.duplicate.maquina)}</b>${estado}. Puedes registrarlo en otra máquina como respaldo o usar otro código.`;
    } else {
      dupAlert.hidden = true;
      dupAlert.innerHTML = "";
    }

    const immediateKeys = new Set(["sku", "foto", "molido_max_kg", "peso_max_g"]);
    Object.entries(result.fieldErrors).forEach(([key, msg]) => {
      const inputEl = form.querySelector(`[name="${key}"]`);
      const shouldShow =
        showAll ||
        touchedFields.has(key) ||
        (immediateKeys.has(key) && String(inputEl?.value || "").trim() !== "");
      if (!shouldShow) return;
      const errEl = form.querySelector(`.field-err[data-err-for="${key}"]`);
      if (errEl) {
        errEl.textContent = msg;
        errEl.hidden = false;
      }
      if (inputEl) {
        inputEl.classList.add("is-invalid");
        inputEl.setAttribute("aria-invalid", "true");
      }
    });

    return result;
  };

  const updateProgress = () => {
    const allInputs = [...form.querySelectorAll("input, select")].filter((el) => !el.disabled && el.name);
    const filled = allInputs.filter((el) => String(el.value || "").trim() !== "").length;
    const pct = allInputs.length ? Math.round((filled / allInputs.length) * 100) : 0;
    progTxt.textContent = `${filled} de ${allInputs.length} campos llenos (${pct}%)`;
    progFill.style.width = `${pct}%`;

    const layout = getCurrentLayout();
    const sku = isEdit ? ficha.sku : skuInput.value.trim();
    const id = isEdit ? ficha.id : (sku && layout ? buildCompositeId(sku, layout) : "");
    idPrev.textContent = id ? `ID: ${id}` : "ID: pendiente";
  };

  const renderMachineSections = (layout, { savePrevious = true } = {}) => {
    const nextLayout = String(layout || "").trim().toLowerCase();
    if (savePrevious) {
      captureRecetaDraft();
      if (activeLayout) captureHmiDraft(activeLayout);
    }

    activeLayout = nextLayout;
    const info = MACHINES.find((m) => m.layout === nextLayout);
    const caps = nextLayout
      ? getMachineCapabilities(nextLayout)
      : (effectiveCatId ? getCategoriaCapabilities(effectiveCatId) : getMachineCapabilities(""));

    if (info && (!hmiInput.value.trim() || hmiInput.value.trim() === lastAutoHmi)) {
      hmiInput.value = info.hmiDefault;
      lastAutoHmi = info.hmiDefault;
    }

    // Re-renderizar secciones dinámicas de Receta (producción filtrada por hasCiclo, tolerancias, molinero)
    recetaDynContainer.innerHTML = renderRecetaDynamicSectionsHtml(caps, { isEdit, isClone });
    restoreRecetaDraft();

    // Re-renderizar secciones dinámicas de HMI
    const sections = getMachineFormSections(nextLayout);
    const recetaSecCount = getRecetaFormSections(caps, { isEdit }).length;

    if (!sections.length) {
      hmiContainer.innerHTML = `<div class="empty" style="margin-top:8px">Selecciona una <b>Máquina</b> arriba para desplegar su planilla de parámetros HMI.</div>`;
    } else {
      hmiContainer.innerHTML = sections
        .map(
          (sec, idx) => `
        <details class="form-sec" id="sku-sec-hmi-${esc(sec.id)}" data-sec-label="${esc(sec.tag)}"${isEdit || isClone ? " open" : ""}>
          <summary>
            <span class="tag">${idx + recetaSecCount + 1} · ${esc(sec.tag)}</span>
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
      restoreHmiDraft(nextLayout);
    }

    rebuildSectionNav();
    updateProgress();
  };

  layoutSel.addEventListener("change", () => {
    touchedFields.add("layout");
    renderMachineSections(layoutSel.value, { savePrevious: true });
    runLiveValidation();
  });

  // Precargar valores para Edición o Clonación
  if ((isEdit || isClone) && ficha) {
    const recetaMap = {
      prioridad: String(ficha.prioridad || "principal").trim().toLowerCase() === "respaldo" ? "respaldo" : "principal",
      desc: ficha.desc || "",
      hmi: ficha.hmi || "",
      ciclo: ficha.ciclo ?? "",
      cicloTipo: normalizeCicloTipo(ficha.cicloTipo),
      moldes: ficha.moldes ?? "",
      cavidades: ficha.cavidades ?? "",
      pesoG: ficha.pesoG ?? "",
      envases_por_bolsa: ficha.envasesPorBolsa ?? "",
      bolsas: ficha.bolsas ?? "",
      bolsasPeriodo: ficha.bolsasPeriodo ?? "",
      peso_min_g: ficha.tolerancias?.pesoMinG ?? "",
      peso_max_g: ficha.tolerancias?.pesoMaxG ?? "",
      peso_bruto_g: ficha.tolerancias?.pesoBrutoG ?? "",
      temp_tol_c: ficha.tolerancias?.tempTolC ?? "",
      foto: isEdit && ficha.sku ? `${String(ficha.sku).trim()}.jpg` : "",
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

    Object.assign(recetaDraft, recetaMap);
    layoutSel.value = ficha.layout;
    skuInput.value = isEdit ? ficha.sku : "";
    renderMachineSections(ficha.layout, { savePrevious: false });

    form.querySelectorAll("[data-scope='receta']").forEach((el) => {
      if (Object.prototype.hasOwnProperty.call(recetaMap, el.name)) {
        el.value = recetaMap[el.name];
      }
    });
    syncAutoFoto();
  } else {
    rebuildSectionNav();
    syncAutoFoto();
  }

  skuInput.addEventListener("input", () => {
    touchedFields.add("sku");
    syncAutoFoto();
    runLiveValidation();
    updateProgress();
    clearTimeout(previewDebounce);
    previewDebounce = setTimeout(updatePhotoPreview, 250);
  });

  form.addEventListener("input", (e) => {
    dirty = true;
    if (e.target?.name) touchedFields.add(e.target.name);
    updateProgress();
    runLiveValidation();
  });
  form.addEventListener("change", (e) => {
    dirty = true;
    if (e.target?.name) touchedFields.add(e.target.name);
    updateProgress();
    runLiveValidation();
  });

  updateProgress();
  updatePhotoPreview();

  const collectPayload = () => {
    const layout = getCurrentLayout();
    const maqObj = MACHINES.find((m) => m.layout === layout);
    const sku = isEdit ? String(ficha.sku || "").trim() : skuInput.value.trim();
    const id = isEdit ? ficha.id : buildCompositeId(sku, layout);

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
      activo: isEdit ? (ficha.activo === false ? "FALSE" : "TRUE") : "TRUE",
      leyenda: isEdit && Array.isArray(ficha.leyenda) ? ficha.leyenda.join(" | ") : ""
    };

    const hmi = { id, sku };

    form.querySelectorAll("[data-scope='receta']").forEach((el) => {
      if (el.name && el.name !== "layout" && el.name !== "sku" && el.name !== "foto") {
        receta[el.name] = readInputValue(el);
      }
    });
    receta.foto = sku ? `${sku}.jpg` : "";

    form.querySelectorAll("[data-scope='hmi']").forEach((el) => {
      if (el.name) hmi[el.name] = readInputValue(el);
    });

    return {
      action: isEdit ? "update" : "create",
      receta,
      hmi
    };
  };

  // Flujo secundario: Archivar SKU (solo en modo edición)
  $("#sku-archive-btn", ov)?.addEventListener("click", () => {
    form.hidden = true;
    confirmBox.hidden = false;
    confirmBox.innerHTML = `
      <div class="confirm-card">
        <span class="sk-tag">ARCHIVAR FICHA</span>
        <h3>¿Archivar ${esc(ficha.sku)} en ${esc(ficha.maquina)}?</h3>
        <p class="note">La ficha dejará de mostrarse como activa en producción, pero conservará su historial y parámetros HMI en Google Sheets.</p>
        <div id="archive-status" role="alert" aria-live="assertive" style="margin-top:12px"></div>
        <div class="ovb" style="margin-top:14px" id="archive-btns">
          <button class="btn btn-danger-outline" style="flex:1;min-height:48px" id="btn-confirm-archive" type="button">Confirmar archivado</button>
          <button class="btn" id="btn-cancel-archive" type="button">Volver</button>
        </div>
      </div>`;

    $("#btn-cancel-archive", confirmBox).addEventListener("click", () => {
      confirmBox.hidden = true;
      form.hidden = false;
    });

    $("#btn-confirm-archive", confirmBox).addEventListener("click", async () => {
      const statusEl = $("#archive-status", confirmBox);
      const btnsEl = $("#archive-btns", confirmBox);
      btnsEl.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      statusEl.innerHTML = `<div class="sk-status" style="margin:0"><span class="sk-tag">ARCHIVANDO</span><span class="sk-status-txt">Actualizando estado en Sheets<span class="sk-dots">...</span></span></div>`;

      try {
        await archiveSkuInSheets({ id: ficha.id, sku: ficha.sku, layout: ficha.layout });
        const archived = archiveRecetaLocal(ficha.id) || { ...ficha, activo: false };
        dirty = false;
        close({ force: true });
        toast(`SKU ${ficha.sku} archivado`);
        if (typeof opts.onSaved === "function") opts.onSaved(archived, hmiRow);
      } catch (err) {
        btnsEl.querySelectorAll("button").forEach((b) => { b.disabled = false; });
        const needsReauth = err?.code === "UNAUTHORIZED" || err?.code === "INVALID_TOKEN";
        statusEl.innerHTML = `
          <div class="empty alert-box" style="text-align:left">
            <span class="pill bad">${needsReauth ? "SESIÓN EXPIRADA" : "ERROR AL ARCHIVAR"}</span>
            <p>${esc(err?.message || "No se pudo archivar el SKU.")}</p>
            ${needsReauth ? `<button class="btn solid" id="btn-reauth-archive" type="button" style="margin-top:8px">Reingresar PIN</button>` : ""}
          </div>`;
        $("#btn-reauth-archive", statusEl)?.addEventListener("click", () => {
          openPinModal(() => {
            statusEl.innerHTML = `<p class="note">Sesión renovada. Pulsa "Confirmar archivado" para continuar.</p>`;
          });
        });
      }
    });
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const validation = runLiveValidation({ showAll: true });
    if (!validation.valid) {
      toast(validation.errors[0] || "Revisa los campos marcados");
      const firstKey = Object.keys(validation.fieldErrors)[0];
      const firstEl = firstKey ? form.querySelector(`[name="${firstKey}"]`) : null;
      if (firstEl) {
        const det = firstEl.closest("details.form-sec");
        if (det) {
          det.open = true;
          updateCollapseButtonLabel();
        }
        firstEl.focus();
      }
      return;
    }

    const payload = collectPayload();
    if (payload.receta.foto) {
      payload.receta.foto = buildCanonicalFotoUrl(payload.receta.foto);
    }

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
          <div><small>Prioridad</small><b>${esc(payload.receta.prioridad === "respaldo" ? "Respaldo" : "Principal")}</b></div>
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
      const statusEl = $("#send-status", confirmBox);
      const btnsEl = $("#confirm-btns", confirmBox);
      btnsEl.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      statusEl.innerHTML = `<div class="sk-status" style="margin:0"><span class="sk-tag">ENVIANDO</span><span class="sk-status-txt">${isEdit ? "Actualizando ficha" : "Guardando en BD_Fichas_Soplado"}<span class="sk-dots">...</span></span></div>`;

      try {
        await saveSkuToSheets(payload);
        const fichaResult = isEdit
          ? updateRecetaLocal(payload.receta, payload.hmi)
          : addRecetaLocal(payload.receta, payload.hmi);

        dirty = false;
        close({ force: true });
        toast(isEdit ? "Ficha actualizada" : isClone ? "SKU clonado y guardado" : "SKU guardado en Sheets");
        if (typeof opts.onSaved === "function") opts.onSaved(fichaResult, payload.hmi);
      } catch (err) {
        btnsEl.querySelectorAll("button").forEach((b) => { b.disabled = false; });
        const errCode = String(err?.code || "").toUpperCase();
        const needsReauth = errCode === "UNAUTHORIZED" || errCode === "INVALID_TOKEN";
        const isNetworkError = errCode === "NETWORK_ERROR" || errCode === "TIMEOUT";
        const badgeText = needsReauth
          ? "SESIÓN EXPIRADA"
          : isNetworkError
            ? "ERROR DE CONEXIÓN"
            : "ERROR AL GUARDAR";
        const leadText = needsReauth
          ? "Vuelve a validar tu PIN e intenta nuevamente."
          : isNetworkError
            ? "Verifica tu señal e intenta de nuevo."
            : "El servidor rechazó el guardado. Revisa el detalle:";
        $("#btn-send-now", confirmBox).textContent = "Reintentar envío";
        statusEl.innerHTML = `
          <div class="empty alert-box" style="text-align:left">
            <span class="pill bad">${badgeText}</span>
            <p>No se perdió ningún dato escrito. ${leadText}</p>
            <p class="err-detail-prominent"><b>${esc(err?.message || "Error desconocido")}</b></p>
            ${needsReauth ? `<div style="margin-top:8px"><button class="btn solid" id="btn-reauth-send" type="button">Reingresar PIN</button></div>` : ""}
          </div>`;
        $("#btn-reauth-send", statusEl)?.addEventListener("click", () => {
          openPinModal(() => {
            statusEl.innerHTML = `<p class="note">Sesión renovada. Pulsa "Reintentar envío" para guardar.</p>`;
          });
        });
      }
    };

    $("#btn-back-edit", confirmBox).addEventListener("click", () => {
      confirmBox.hidden = true;
      form.hidden = false;
    });
    $("#btn-send-now", confirmBox).addEventListener("click", sendToSheets);
  });
}
