// Buscador global instantáneo / Paleta de comandos (Ctrl+K / Cmd+K / '/')
import { isFichaIncompleta } from "../datos.js";
import { $, esc, num, bindFotoFallback, fotoImgHtml } from "./bloques.js";

let isOpen = false;
let activeIdx = 0;
let currentResults = [];
let selectedMaq = "";

function highlight(text, query) {
  const safe = esc(text);
  if (!query) return safe;
  const escapedQ = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return safe.replace(new RegExp(`(${escapedQ})`, "ig"), "<mark>$1</mark>");
  } catch (e) {
    return safe;
  }
}

function buildHaystack(f) {
  return [
    f.sku,
    f.desc,
    f.maquina,
    f.layout,
    f.observaciones,
    f.preparada?.mp1?.nombre,
    f.preparada?.mp1?.codigo,
    f.preparada?.mp2?.nombre,
    f.preparada?.mp2?.codigo,
    f.preparada?.master?.nombre,
    f.preparada?.master?.codigo
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function closeGlobalSearch() {
  const host = $("#searchbox");
  if (!host) return;
  host.innerHTML = "";
  isOpen = false;
  selectedMaq = "";
}

export function openGlobalSearch(getFichas, initialQuery = "") {
  const host = $("#searchbox");
  if (!host) return;
  const fichas = typeof getFichas === "function" ? getFichas() || [] : [];
  if (!fichas.length) return;

  isOpen = true;
  activeIdx = 0;
  selectedMaq = "";
  const maquinas = [...new Set(fichas.map((f) => f.maquina).filter(Boolean))].sort();

  host.innerHTML = `
    <div class="cmd-ov" id="cmd-ov" role="dialog" aria-modal="true" aria-label="Búsqueda global de SKUs">
      <div class="cmd-box">
        <div class="cmd-head">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7"></circle>
            <path d="m20 20-3.5-3.5"></path>
          </svg>
          <input id="cmd-input" type="search" placeholder="Busca por SKU, descripción, color (blanco/rojo), MP o máquina..." autocomplete="off" value="${esc(initialQuery)}">
          <button class="cmd-esc" id="cmd-close" type="button" aria-label="Cerrar buscador">ESC</button>
        </div>

        <div class="cmd-filters">
          <button class="filter-pill active" type="button" data-cmaq="">Todas (${fichas.length})</button>
          ${maquinas
            .map((m) => {
              const cnt = fichas.filter((x) => x.maquina === m).length;
              return `<button class="filter-pill" type="button" data-cmaq="${esc(m)}">${esc(m)} (${cnt})</button>`;
            })
            .join("")}
        </div>

        <div class="cmd-results" id="cmd-results" role="listbox"></div>

        <div class="cmd-foot">
          <span><kbd>↑↓</kbd> navegar</span>
          <span><kbd>Enter</kbd> abrir ficha</span>
          <span><kbd>Esc</kbd> cerrar</span>
        </div>
      </div>
    </div>`;

  const input = $("#cmd-input", host);
  const resEl = $("#cmd-results", host);

  const renderResults = () => {
    const q = input.value.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    currentResults = fichas.filter((f) => {
      if (selectedMaq && f.maquina !== selectedMaq) return false;
      if (!tokens.length) return true;
      const hay = buildHaystack(f);
      return tokens.every((tk) => hay.includes(tk));
    });

    if (activeIdx >= currentResults.length) activeIdx = Math.max(0, currentResults.length - 1);

    if (!currentResults.length) {
      resEl.innerHTML = `<div class="cmd-empty">No se encontraron fichas para <b>"${esc(input.value.trim())}"</b>. Prueba con otro código, color o máquina.</div>`;
      return;
    }

    const qFirst = tokens[0] || "";
    resEl.innerHTML = currentResults
      .slice(0, 24)
      .map((f, i) => {
        const inc = isFichaIncompleta(f);
        const master = f.preparada?.master?.nombre ? ` · ${f.preparada.master.nombre}` : "";
        const mp = f.preparada?.mp1?.nombre ? `${f.preparada.mp1.nombre}${master}` : f.observaciones || "";
        return `<a class="cmd-item${i === activeIdx ? " active" : ""}" href="#${esc(f.id)}" data-idx="${i}" role="option" aria-selected="${i === activeIdx}">
          <div class="cmd-thumb${f.foto ? "" : " ph-empty"}">
            ${f.foto ? fotoImgHtml(f, { eager: true }) : `<span>S/F</span>`}
          </div>
          <div class="cmd-info">
            <div class="cmd-top">
              <span class="cmd-sku">${highlight(f.sku, qFirst)}</span>
              <span class="chip">${esc(f.maquina)}</span>
              ${inc ? `<span class="chip warn">Incompleta</span>` : ""}
            </div>
            <div class="cmd-desc">${highlight(f.desc || "Descripción por registrar", qFirst)}</div>
            ${mp ? `<div class="cmd-meta">${highlight(mp, qFirst)}</div>` : ""}
          </div>
          <div class="cmd-specs">
            ${f.ciclo !== null ? `<span><b>${num(f.ciclo)}s</b> ciclo</span>` : ""}
            ${f.pesoG !== null ? `<span><b>${num(f.pesoG)}g</b> peso</span>` : ""}
          </div>
        </a>`;
      })
      .join("");

    resEl.querySelectorAll("img").forEach(bindFotoFallback);
  };

  const syncActive = () => {
    const nodes = [...resEl.querySelectorAll(".cmd-item")];
    nodes.forEach((n, i) => {
      const act = i === activeIdx;
      n.classList.toggle("active", act);
      n.setAttribute("aria-selected", act ? "true" : "false");
      if (act) n.scrollIntoView({ block: "nearest" });
    });
  };

  input.addEventListener("input", () => {
    activeIdx = 0;
    renderResults();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (currentResults.length) {
        activeIdx = (activeIdx + 1) % Math.min(currentResults.length, 24);
        syncActive();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (currentResults.length) {
        const len = Math.min(currentResults.length, 24);
        activeIdx = (activeIdx - 1 + len) % len;
        syncActive();
      }
    } else if (e.key === "Enter") {
      const hit = currentResults[activeIdx];
      if (hit) {
        e.preventDefault();
        closeGlobalSearch();
        location.hash = hit.id;
      }
    }
  });

  host.querySelectorAll("[data-cmaq]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedMaq = btn.dataset.cmaq;
      host.querySelectorAll("[data-cmaq]").forEach((b) => b.classList.toggle("active", b === btn));
      activeIdx = 0;
      renderResults();
      input.focus();
    });
  });

  resEl.addEventListener("click", (e) => {
    if (e.target.closest(".cmd-item")) closeGlobalSearch();
  });

  $("#cmd-close", host).addEventListener("click", closeGlobalSearch);
  $("#cmd-ov", host).addEventListener("click", (e) => {
    if (e.target.id === "cmd-ov") closeGlobalSearch();
  });

  renderResults();
  setTimeout(() => input.focus(), 20);
}

export function bindGlobalSearchHotkeys(getFichas) {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen) {
      closeGlobalSearch();
      return;
    }
    const isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    const isTyping = tag === "input" || tag === "textarea" || tag === "select";
    if (isCmdK || (e.key === "/" && !isTyping && !isOpen && !$("#ovbox")?.innerHTML)) {
      e.preventDefault();
      if (isOpen) closeGlobalSearch();
      else openGlobalSearch(getFichas);
    }
  });
}
