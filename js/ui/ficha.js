import { getCategoriaByLayout, getMachineCapabilities, SHARE_BASE } from "../config.js";
import { pushRecentId, normalizeCicloTipo } from "../datos.js";
import { renderHmiBody, bindHmiInteractions } from "../hmis/index.js";
import { $, esc, num, dateEs, moldesTxt, toast, bindFotoFallback, fotoImgHtml } from "./bloques.js";
import { renderOperador, bindOperador, renderMolinero, bindMolinero } from "./calculadora.js";
import { renderCronoPanel, bindCronoPanel } from "./cronometro.js";
import { renderAvanceTurno, bindAvanceTurno } from "./avance.js";
import { saveImage } from "./exportar.js";
import { openEditSkuFlow, openCloneSkuFlow } from "./nuevo-sku.js";
import { openModal, closeModal } from "./modal.js";
import {
  openSmedModal,
  isActiveSku,
  getActiveSkuForMachine,
  toggleEnProduccion,
  renderSafetyAndTroubleshooting
} from "./smed.js";

const ROLES = [
  { id: "operador", label: "Operador" },
  { id: "mecanico", label: "Mecánico" },
  { id: "molinero", label: "Molinero" },
  { id: "todo", label: "Todo" }
];

function qrSvg(text) {
  if (!window.qrcode) return "";
  const qr = window.qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

function openPhotoLightbox(f) {
  if (!f.foto) return;
  const ov = openModal({
    id: "lightbox",
    container: "#ovbox",
    backdropSelector: "#lb-ov",
    initialFocus: "#lb-close",
    html: `
      <div class="ov lightbox-ov" id="lb-ov" role="dialog" aria-modal="true" aria-label="Vista ampliada de ${esc(f.sku)}">
        <div class="lightbox-card">
          <div class="lightbox-head">
            <div>
              <span class="sk-tag">${esc(f.maquina)}</span>
              <h3>${esc(f.sku)} · ${esc(f.desc || "Envase")}</h3>
            </div>
            <button class="btn ghost crono-close" id="lb-close" type="button" aria-label="Cerrar imagen">✕</button>
          </div>
          <div class="lightbox-stage">
            ${fotoImgHtml(f, { eager: true, highPriority: true })}
          </div>
          <div class="lightbox-meta">
            <span>${f.pesoG !== null ? `Peso: <b>${num(f.pesoG)} g</b>` : ""}</span>
            <span>${f.ciclo !== null ? `Ciclo: <b>${num(f.ciclo)} s</b>` : ""}</span>
            <span>${f.moldes && f.cavidades ? `<b>${f.moldes}×${f.cavidades} cav.</b>` : ""}</span>
          </div>
        </div>
      </div>`
  });
  if (!ov) return;
  const img = $(".lightbox-stage img", ov);
  if (img) bindFotoFallback(img);
  $("#lb-close", ov)?.addEventListener("click", () => closeModal("lightbox"));
}

export function renderFicha(f, hmiRow, allFichas = []) {
  pushRecentId(f.id);

  const url = `${SHARE_BASE}#${f.id}`;
  const caps = getMachineCapabilities(f.layout);
  const rolesDisponibles = caps.hasMolinero ? ROLES : ROLES.filter((r) => r.id !== "molinero");
  const packUnit = caps.packUnit || "bolsas";
  const isRespaldo = String(f.prioridad || "").trim().toLowerCase() === "respaldo";
  const isArchived = f.activo === false;
  let activeRole = "operador";
  try {
    activeRole = localStorage.getItem("fp-role") || "operador";
  } catch (e) {}
  if (!rolesDisponibles.some((r) => r.id === activeRole)) activeRole = "operador";

  $("#app").innerHTML = `
    <div class="nav ficha-nav" data-nav data-no-export="true">
      <button class="btn" id="back" type="button">← Catálogo</button>
      <span class="sp"></span>
      <button class="btn ghost-line" id="btn-smed" type="button" title="Comparar y ejecutar cambio de formato SMED">Cambio formato (SMED)</button>
      <button class="btn ghost-line" id="clone-sku" type="button" title="Duplicar esta ficha con otro SKU">Clonar</button>
      <button class="btn" id="edit-sku" type="button">Editar</button>
      <button class="btn" id="copy" type="button">Copiar link</button>
      <button class="btn solid" id="img" type="button">Guardar imagen</button>
    </div>

    <article class="sheet" id="sheet" aria-label="Ficha de proceso ${esc(f.sku)}">
      <div class="stripe"></div>

      <div class="plate">
        ${f.foto
          ? `<button class="foto foto-btn" id="foto-zoom" type="button" title="Toca para ampliar foto" aria-label="Ampliar foto del envase ${esc(f.sku)}">
               ${fotoImgHtml(f, { eager: true, highPriority: true })}
               <span class="zoom-badge" data-no-export="true" aria-hidden="true">⤢</span>
             </button>`
          : `<div class="foto ph-empty"><span>Sin foto</span></div>`}

        <div class="info">
          <div class="kicker">Ficha de proceso · ${esc(caps.processLabel)} · <span class="role-badge" id="role-badge"></span></div>
          <h1 class="sku-big">${esc(f.sku)}</h1>
          <div class="desc-big">${f.desc ? esc(f.desc) : '<span class="pend-inline">Descripción por registrar</span>'}</div>
          <div class="chips">
            <span class="chip plate-chip">MÁQUINA ${esc(f.maquina)}</span>
            <span class="chip out plate-chip-out">${moldesTxt(f)}</span>
            ${isRespaldo ? `<span class="chip card-priority">Respaldo</span>` : ""}
            ${isArchived ? `<span class="chip card-archived">ARCHIVADA</span>` : ""}
            ${f.observaciones ? `<span class="chip plate-chip-obs">${esc(f.observaciones)}</span>` : ""}
            <button class="active-sku-badge${isActiveSku(f) ? " is-active" : ""}" id="btn-active-sku" type="button" data-no-export="true" aria-pressed="${isActiveSku(f) ? "true" : "false"}">${isActiveSku(f) ? `<span class="live-dot-sm" aria-hidden="true"></span>EN PRODUCCIÓN` : "Activar en producción"}</button>
          </div>
        </div>

        <div class="lcds">
          <div class="lcd" id="lcd-meta">
            <small>Meta${f.bolsasPeriodo ? ` (${esc(f.bolsasPeriodo)})` : ""}</small>
            <span class="dig${f.bolsas !== null && f.bolsas > 0 ? "" : " dig-pend"}">${f.bolsas !== null && f.bolsas > 0 ? Math.floor(f.bolsas) : "Por reg."}</span>
            <span class="u">${esc(packUnit)}</span>
          </div>
          ${caps.hasCiclo ? `
          <div class="lcd">
            <small>${esc(normalizeCicloTipo(f.cicloTipo))}</small>
            <span class="dig${f.ciclo !== null && f.ciclo > 0 ? "" : " dig-pend"}">${f.ciclo !== null && f.ciclo > 0 ? num(f.ciclo) : "Por reg."}</span>
            <span class="u">${f.ciclo !== null && f.ciclo > 0 ? "segundos" : "sin ciclo"}</span>
          </div>` : ""}
        </div>
      </div>

      <nav class="role-bar" id="role-bar" data-no-export="true" role="tablist" aria-label="Filtrar ficha por rol">
        ${rolesDisponibles.map((r) => `<button class="role-btn" type="button" role="tab" aria-selected="${r.id === activeRole ? "true" : "false"}" tabindex="${r.id === activeRole ? "0" : "-1"}" aria-controls="role-content" data-role="${r.id}">${r.label}</button>`).join("")}
      </nav>

      <div class="sec" id="role-content" role="tabpanel"></div>

      ${(f.leyenda && f.leyenda.length) ? `<div class="legend">${f.leyenda.map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : ""}

      <div class="foot">
        <div class="qr" role="img" aria-label="Código QR para abrir ficha ${esc(f.sku)}">${qrSvg(url)}</div>
        <div class="foot-info">
          <h2>Escanea para abrir esta ficha</h2>
          <code id="url">${esc(url)}</code>
          <div class="meta">Ficha v${esc(f.version)} · ${esc(dateEs(f.fecha))} · ${esc(f.maquina)} · SKU ${esc(f.sku)}</div>
        </div>
      </div>

      <div class="stripe"></div>
    </article>`;

  const fotoImg = $("#sheet .foto img");
  if (fotoImg) bindFotoFallback(fotoImg);

  $("#foto-zoom")?.addEventListener("click", () => openPhotoLightbox(f));

  const roleBar = $("#role-bar");

  const paintRole = (role, { focusTab = false } = {}) => {
    activeRole = role;
    try { localStorage.setItem("fp-role", role); } catch (e) {}

    const label = ROLES.find((r) => r.id === role)?.label || "Operador";
    $("#role-badge").textContent = `Vista: ${label}`;
    let activeBtn = null;
    roleBar.querySelectorAll(".role-btn").forEach((b) => {
      const isAct = b.dataset.role === role;
      b.classList.toggle("active", isAct);
      b.setAttribute("aria-selected", isAct ? "true" : "false");
      b.setAttribute("tabindex", isAct ? "0" : "-1");
      if (isAct) activeBtn = b;
    });
    if (focusTab && activeBtn) activeBtn.focus();

    const showMeta = role === "operador" || role === "todo";
    $("#lcd-meta").hidden = !showMeta;

    const box = $("#role-content");
    if (role === "operador") {
      box.innerHTML =
        (caps.hasCronometro ? renderCronoPanel(f) : "") +
        renderOperador(f) +
        renderAvanceTurno(f) +
        renderSafetyAndTroubleshooting(f, caps);
      if (caps.hasCronometro) bindCronoPanel(f);
      bindOperador(f);
      bindAvanceTurno(f);
    } else if (role === "mecanico") {
      box.innerHTML = renderHmiBody(f, hmiRow) + renderSafetyAndTroubleshooting(f, caps);
      bindHmiInteractions(box);
    } else if (role === "molinero") {
      box.innerHTML = renderMolinero(f);
      bindMolinero(f);
    } else {
      box.innerHTML =
        renderOperador(f) +
        (caps.hasMolinero ? renderMolinero(f) : "") +
        renderHmiBody(f, hmiRow) +
        renderSafetyAndTroubleshooting(f, caps);
      bindOperador(f);
      if (caps.hasMolinero) bindMolinero(f);
      bindHmiInteractions(box);
    }

    box.classList.remove("role-anim");
    void box.offsetWidth;
    box.classList.add("role-anim");
  };

  roleBar.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-role]");
    if (btn) paintRole(btn.dataset.role);
  });

  roleBar.addEventListener("keydown", (e) => {
    const tabs = [...roleBar.querySelectorAll('[role="tab"]')];
    const currentIdx = tabs.indexOf(document.activeElement);
    if (currentIdx === -1) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (currentIdx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      paintRole(tabs[nextIdx].dataset.role, { focusTab: true });
    }
  });

  const activeBadge = $("#btn-active-sku");
  activeBadge?.addEventListener("click", async () => {
    activeBadge.disabled = true;
    activeBadge.classList.add("is-busy");
    try {
      const res = await toggleEnProduccion(f, allFichas);
      const isNow = Boolean(res?.enProduccion);
      activeBadge.classList.toggle("is-active", isNow);
      activeBadge.setAttribute("aria-pressed", isNow ? "true" : "false");
      activeBadge.innerHTML = isNow
        ? `<span class="live-dot-sm" aria-hidden="true"></span>EN PRODUCCIÓN`
        : "Activar en producción";
      const offlineNote = res && !res.synced ? " (guardado local; se sincronizará al reconectar)" : "";
      if (isNow) {
        const replacedSku = res?.replaced?.sku;
        toast(
          replacedSku
            ? `${f.sku} ahora EN PRODUCCIÓN en ${f.maquina} (reemplazó a ${replacedSku})${offlineNote}`
            : `${f.sku} ahora EN PRODUCCIÓN en ${f.maquina}${offlineNote}`
        );
      } else {
        toast(`${f.sku} retirado de producción en ${f.maquina}${offlineNote}`);
      }
    } catch (err) {
      toast("No se pudo cambiar el estado de producción");
    } finally {
      activeBadge.disabled = false;
      activeBadge.classList.remove("is-busy");
    }
  });

  $("#btn-smed")?.addEventListener("click", () => {
    openSmedModal(f, hmiRow, allFichas);
  });

  $("#back").addEventListener("click", () => {
    const cat = getCategoriaByLayout(f.layout);
    location.hash = `cat-${cat.id}`;
  });
  $("#clone-sku").addEventListener("click", () => {
    openCloneSkuFlow(f, hmiRow, allFichas, (createdFicha) => {
      location.hash = createdFicha.id;
    });
  });
  $("#edit-sku").addEventListener("click", () => {
    openEditSkuFlow(f, hmiRow, (updatedFicha, updatedHmi) => {
      renderFicha(updatedFicha, updatedHmi, allFichas);
    });
  });
  $("#copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copiado al portapapeles");
    } catch (e) {
      toast("Toca el link de abajo y cópialo");
    }
  });
  $("#img").addEventListener("click", () => saveImage(f, activeRole));

  paintRole(activeRole);
}