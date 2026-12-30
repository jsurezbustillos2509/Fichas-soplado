// Buscador global instantáneo / Paleta de comandos (Ctrl+K / Cmd+K / '/')
import { isFichaIncompleta, normalizeSearchText } from "../datos.js";
import { $, esc, num, bindFotoFallback, fotoImgHtml } from "./bloques.js";
import { openModal, closeModal } from "./modal.js";

const SEARCH_DEBOUNCE_MS = 120;
const skuCollator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

let isOpen = false;
let activeIdx = 0;
let currentResults = [];
let selectedMaq = "";

function highlight(text, query) {
  const raw = String(text ?? "");
  const nq = normalizeSearchText(query);
  if (!nq) return esc(raw);

  let normStr = "";
  const idxMap = [];
  for (let i = 0; i < raw.length; i++) {
    const piece = normalizeSearchText(raw[i]);
    for (let j = 0; j < piece.length; j++) {
      normStr += piece[j];
      idxMap.push(i);
    }
  }

  let out = "";
  let lastRaw = 0;
  let pos = 0;
  while (pos <= normStr.length - nq.length) {
    const hit = normStr.indexOf(nq, pos);
    if (hit === -1) break;
    const rawStart = idxMap[hit];
    let rawEnd = idxMap[hit + nq.length - 1] + 1;
    while (rawEnd < raw.length && /[\u0300-\u036f]/.test(raw[rawEnd])) rawEnd++;
    if (rawStart >= lastRaw) {
      out += esc(raw.slice(lastRaw, rawStart));
      out += `<mark>${esc(raw.slice(rawStart, rawEnd))}</mark>`;
      lastRaw = rawEnd;
    }
    pos = hit + nq.length;
  }
  out += esc(raw.slice(lastRaw));
  return out;
}

function getSearchIndex(f) {
  if (typeof f._search === "string") return f._search;
  return normalizeSearchText(
    [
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
  );
}

export function closeGlobalSearch() {
  closeModal("global-search", { force: true });
}

export function openGlobalSearch(getFichas, initialQuery = "") {
  if (document.querySelector("#sku-ov, #pin-ov")) return;
  const host = $("#searchbox");
  if (!host) return;
  const rawFichas = typeof getFichas === "function" ? getFichas() || [] : [];
  const fichas = rawFichas.filter((f) => f.activo !== false);
  if (!fichas.length) return;

  isOpen = true;
  activeIdx = 0;
  selectedMaq = "";
  let debounceTimer = null;
  const maquinas = [...new Set(fichas.map((f) => f.maquina).filter(Boolean))].sort(skuCollator.compare);

  const layer = openModal({
    id: "global-search",
    container: "#searchbox",
    backdropSelector: "#cmd-ov",
    initialFocus: "#cmd-input",
    onClose: () => {
      clearTimeout(debounceTimer);
      isOpen = false;
      selectedMaq = "";
    },
    html: `
      <div class="cmd-ov" id="cmd-ov" role="dialog" aria-modal="true" aria-label="Búsqueda global de SKUs">
        <div class="cmd-box">
          <div class="cmd-head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7"></circle>
              <path d="m20 20-3.5-3.5"></path>
            </svg>
            <label class="sr-only" for="cmd-input">Buscar ficha</label>
            <input id="cmd-input" type="search" role="combobox" aria-expanded="true" aria-controls="cmd-results" aria-autocomplete="list" placeholder="Busca por SKU, descripción, color (blanco/rojo), MP o máquina..." autocomplete="off" value="${esc(initialQuery)}">
            <button class="cmd-esc" id="cmd-close" type="button" aria-label="Cerrar buscador">ESC</button>
          </div>

          <div class="cmd-filters">
            <button class="filter-pill active" type="button" data-cmaq="" aria-pressed="true">Todas (${fichas.length})</button>
            ${maquinas
              .map((m) => {
                const cnt = fichas.filter((x) => x.maquina === m).length;
                return `<button class="filter-pill" type="button" data-cmaq="${esc(m)}" aria-pressed="false">${esc(m)} (${cnt})</button>`;
              })
              .join("")}
          </div>

          <div class="cmd-results" id="cmd-results" role="listbox" aria-label="Resultados de búsqueda"></div>

          <div class="cmd-foot">
            <span><kbd>↑↓</kbd> navegar</span>
            <span><kbd>Enter</kbd> abrir ficha</span>
            <span><kbd>Esc</kbd> cerrar</span>
          </div>
        </div>
      </div>`
  });
  if (!layer) {
    isOpen = false;
    return;
  }

  const input = $("#cmd-input", layer);
  const resEl = $("#cmd-results", layer);

  const syncActiveDescendant = () => {
    if (currentResults.length > 0 && activeIdx >= 0 && activeIdx < Math.min(currentResults.length, 24)) {
      input.setAttribute("aria-activedescendant", `cmd-opt-${activeIdx}`);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };

  const renderResults = () => {
    const q = normalizeSearchText(input.value.trim());
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const queryMatches = fichas
      .filter((f) => {
        if (!tokens.length) return true;
        const hay = getSearchIndex(f);
        return tokens.every((tk) => hay.includes(tk));
      })
      .sort((a, b) => skuCollator.compare(a.sku || "", b.sku || ""));

    layer.querySelectorAll("[data-cmaq]").forEach((btn) => {
      const m = btn.dataset.cmaq;
      const cnt = m ? queryMatches.filter((x) => x.maquina === m).length : queryMatches.length;
      btn.textContent = `${m || "Todas"} (${cnt})`;
    });

    currentResults = selectedMaq
      ? queryMatches.filter((f) => f.maquina === selectedMaq)
      : queryMatches;

    if (activeIdx >= currentResults.length) activeIdx = Math.max(0, currentResults.length - 1);

    if (!currentResults.length) {
      resEl.innerHTML = `<div class="cmd-empty">No se encontraron fichas para <b>"${esc(input.value.trim())}"</b>. Prueba con otro código, color o máquina.</div>`;
      syncActiveDescendant();
      return;
    }

    const qFirst = tokens[0] || "";
    resEl.innerHTML = currentResults
      .slice(0, 24)
      .map((f, i) => {
        const inc = isFichaIncompleta(f);
        const master = f.preparada?.master?.nombre ? ` · ${f.preparada.master.nombre}` : "";
        const mp = f.preparada?.mp1?.nombre ? `${f.preparada.mp1.nombre}${master}` : f.observaciones || "";
        return `<a class="cmd-item${i === activeIdx ? " active" : ""}" id="cmd-opt-${i}" href="#${esc(f.id)}" data-idx="${i}" role="option" aria-selected="${i === activeIdx}">
          <div class="cmd-thumb${f.foto ? "" : " ph-empty"}">
            ${f.foto ? fotoImgHtml(f, { thumb: true, eager: false, sizes: "48px" }) : `<span>S/F</span>`}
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

    syncActiveDescendant();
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
    syncActiveDescendant();
  };

  input.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      activeIdx = 0;
      renderResults();
    }, SEARCH_DEBOUNCE_MS);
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
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
        activeIdx = 0;
        renderResults();
      }
      const hit = currentResults[activeIdx];
      if (hit) {
        e.preventDefault();
        closeGlobalSearch();
        location.hash = hit.id;
      }
    }
  });

  layer.querySelectorAll("[data-cmaq]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedMaq = btn.dataset.cmaq;
      layer.querySelectorAll("[data-cmaq]").forEach((b) => {
        const act = b === btn;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      activeIdx = 0;
      renderResults();
      input.focus();
    });
  });

  resEl.addEventListener("click", (e) => {
    if (e.target.closest(".cmd-item")) closeGlobalSearch();
  });

  $("#cmd-close", layer)?.addEventListener("click", () => closeModal("global-search"));

  renderResults();
}

export function bindGlobalSearchHotkeys(getFichas) {
  document.addEventListener("keydown", (e) => {
    const isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    const isTyping = tag === "input" || tag === "textarea" || tag === "select";
    const blockedByForm = Boolean(document.querySelector("#sku-ov, #pin-ov"));
    if (isCmdK || (e.key === "/" && !isTyping && !isOpen && !$("#ovbox")?.children.length)) {
      if (blockedByForm && !isOpen) return;
      e.preventDefault();
      if (isOpen) closeGlobalSearch();
      else openGlobalSearch(getFichas);
    }
  });
}
