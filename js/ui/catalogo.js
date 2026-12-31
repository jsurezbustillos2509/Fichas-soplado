import { getMissingFields, isFichaIncompleta, normalizeSearchText } from "../datos.js";
import { CATEGORIAS, getMachinesByCategoria } from "../config.js";
import { $, esc, num, stats, bindFotoFallback, fotoImgHtml } from "./bloques.js";
import { openNewSkuFlow, openCloneSkuFlow } from "./nuevo-sku.js";
import { getMachineSvg } from "./categorias.js";
import { isActiveSku } from "./smed.js";

const VIEW_KEY = "fp-catalog-view-v2";
const PAGE_SIZE = 48;
const SEARCH_DEBOUNCE_MS = 120;

const skuCollator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

let prodChangedCleanup = null;

const filt = {
  maq: "",
  estado: "todas", // todas | completas | incompletas | sinfoto | enprod
  sort: "sku",     // sku | recientes | ciclo | peso
  q: "",
  showArchived: false
};

function getSavedViewMode() {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === "cards" || saved === "table") return saved;
  } catch (e) {}
  return "cards";
}

function saveViewMode(mode) {
  try {
    localStorage.setItem(VIEW_KEY, mode);
  } catch (e) {}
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

function matchesTokens(f, tokens) {
  if (!tokens.length) return true;
  const hay = getSearchIndex(f);
  return tokens.every((tk) => hay.includes(tk));
}

function sortList(list, sortBy) {
  const copy = [...list];
  if (sortBy === "recientes") {
    return copy.sort((a, b) => (b.fecha || "").localeCompare(a.fecha || "") || skuCollator.compare(a.sku || "", b.sku || ""));
  }
  if (sortBy === "ciclo") {
    return copy.sort((a, b) => (a.ciclo ?? 9999) - (b.ciclo ?? 9999) || skuCollator.compare(a.sku || "", b.sku || ""));
  }
  if (sortBy === "peso") {
    return copy.sort((a, b) => (b.pesoG ?? -1) - (a.pesoG ?? -1) || skuCollator.compare(a.sku || "", b.sku || ""));
  }
  return copy.sort((a, b) => skuCollator.compare(a.sku || "", b.sku || ""));
}

function buildSkuMachineMap(fichas) {
  const map = new Map();
  for (const f of fichas) {
    if (f.activo === false) continue;
    const key = String(f.sku || "").trim().toUpperCase();
    if (!key) continue;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(f.layout || f.maquina || "");
  }
  return map;
}

export function renderCatalog(fichas, catId = "sopladora") {
  if (typeof prodChangedCleanup === "function") {
    prodChangedCleanup();
    prodChangedCleanup = null;
  }

  const cat = CATEGORIAS.find((c) => c.id === catId) || CATEGORIAS[0];
  const catMachines = getMachinesByCategoria(cat.id, { includePlanned: true });
  const plannedMachines = catMachines.filter((m) => m.implemented === false);
  const allCatFichas = fichas.filter((f) => cat.layouts.includes(f.layout));
  const archivedCount = allCatFichas.filter((f) => f.activo === false).length;
  if (archivedCount === 0) filt.showArchived = false;

  const baseFichas = filt.showArchived
    ? allCatFichas
    : allCatFichas.filter((f) => f.activo !== false);

  const maqs = [...new Set(baseFichas.map((f) => f.maquina).filter(Boolean))].sort(skuCollator.compare);
  if (filt.maq && !maqs.includes(filt.maq)) filt.maq = "";

  const skuMachineMap = buildSkuMachineMap(fichas);
  const showRespaldoBadge = (f) => {
    if (f.prioridad === "respaldo") return true;
    const key = String(f.sku || "").trim().toUpperCase();
    return (skuMachineMap.get(key)?.size || 0) > 1;
  };

  let viewMode = getSavedViewMode();
  let visibleLimit = PAGE_SIZE;
  let searchTimer = null;

  const isInc = (f) => isFichaIncompleta(f);
  const inProd = (f) => isActiveSku(f);

  const computeStatusCounts = () => {
    let totalInc = 0;
    let totalSinFoto = 0;
    let totalEnProd = 0;
    for (const f of baseFichas) {
      if (isInc(f)) totalInc++;
      if (!f.foto) totalSinFoto++;
      if (inProd(f)) totalEnProd++;
    }
    return {
      totalComp: baseFichas.length - totalInc,
      totalInc,
      totalSinFoto,
      totalEnProd
    };
  };

  const initialCounts = computeStatusCounts();

  const plannedChipsHtml = plannedMachines.length
    ? plannedMachines
        .map((m) => `<span class="chip-mini is-planned" title="Próximamente">${esc(m.maquina)} · Próx.</span>`)
        .join("")
    : "";

  $("#app").innerHTML = `
    <div class="nav">
      <a class="btn" href="#">← Categorías</a>
      <span class="nav-crumb">${esc(cat.titulo)}</span>
      <span class="sp"></span>
      ${cat.layouts.length ? `<button class="btn solid" id="btn-new-sku" type="button">+ Agregar SKU</button>` : ""}
    </div>

    <div class="page-h">
      <div>
        <h1>Catálogo · ${esc(cat.titulo)}</h1>
        <p class="lead">${esc(cat.subtitulo)}</p>
        ${plannedChipsHtml ? `<div class="cat-planned-row">${plannedChipsHtml}</div>` : ""}
      </div>
      <div class="page-meta">
        <span class="count" id="count" aria-live="polite"></span>
      </div>
    </div>

    ${cat.layouts.length ? `
      <section class="toolbar" aria-label="Filtros del catálogo">
        <div class="toolbar-top">
          <div class="search-field">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>
            </svg>
            <label class="sr-only" for="f-q">Filtrar catálogo</label>
            <input id="f-q" type="search" placeholder="Filtrar por SKU, descripción, color o materia prima..." value="${esc(filt.q)}" autocomplete="off">
          </div>

          <div class="toolbar-controls">
            <select class="ctrl-select" id="f-sort" aria-label="Ordenar fichas">
              <option value="sku"${filt.sort === "sku" ? " selected" : ""}>Orden: SKU ↑</option>
              <option value="recientes"${filt.sort === "recientes" ? " selected" : ""}>Orden: Recientes</option>
              <option value="ciclo"${filt.sort === "ciclo" ? " selected" : ""}>Orden: Ciclo ↑</option>
              <option value="peso"${filt.sort === "peso" ? " selected" : ""}>Orden: Peso ↓</option>
            </select>

            <div class="view-toggle" role="group" aria-label="Modo de visualización">
              <button class="vt-btn${viewMode === "cards" ? " active" : ""}" id="vt-cards" type="button" title="Vista de tarjetas" aria-pressed="${viewMode === "cards"}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
                <span>Tarjetas</span>
              </button>
              <button class="vt-btn${viewMode === "table" ? " active" : ""}" id="vt-table" type="button" title="Vista de tabla técnica" aria-pressed="${viewMode === "table"}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
                <span>Tabla</span>
              </button>
            </div>
          </div>
        </div>

        <div class="pill-rows">
          <div class="pill-group" role="group" aria-label="Filtrar por máquina">
            <span class="pill-grp-lbl">Máquina</span>
            <button class="filter-pill${!filt.maq ? " active" : ""}" type="button" data-maq="" aria-pressed="${!filt.maq}">Todas (${baseFichas.length})</button>
            ${maqs
              .map((m) => {
                const cnt = baseFichas.filter((f) => f.maquina === m).length;
                const act = filt.maq === m;
                return `<button class="filter-pill${act ? " active" : ""}" type="button" data-maq="${esc(m)}" aria-pressed="${act}">${esc(m)} (${cnt})</button>`;
              })
              .join("")}
          </div>

          <div class="pill-group" role="group" aria-label="Filtrar por estado">
            <span class="pill-grp-lbl">Estado</span>
            <button class="filter-pill${filt.estado === "todas" ? " active" : ""}" type="button" data-est="todas" aria-pressed="${filt.estado === "todas"}">Todas</button>
            <button class="filter-pill ok${filt.estado === "completas" ? " active" : ""}" type="button" data-est="completas" aria-pressed="${filt.estado === "completas"}">Completas (${initialCounts.totalComp})</button>
            <button class="filter-pill warn${filt.estado === "incompletas" ? " active" : ""}" type="button" data-est="incompletas" aria-pressed="${filt.estado === "incompletas"}">Incompletas (${initialCounts.totalInc})</button>
            <button class="filter-pill${filt.estado === "sinfoto" ? " active" : ""}" type="button" data-est="sinfoto" aria-pressed="${filt.estado === "sinfoto"}">Sin foto (${initialCounts.totalSinFoto})</button>
            <button class="filter-pill live-pill${filt.estado === "enprod" ? " active" : ""}" type="button" data-est="enprod" aria-pressed="${filt.estado === "enprod"}">${initialCounts.totalEnProd > 0 ? `<span class="live-dot-sm" aria-hidden="true"></span>` : ""}En producción (${initialCounts.totalEnProd})</button>
            ${archivedCount > 0
              ? `<button class="filter-pill${filt.showArchived ? " active" : ""}" type="button" id="f-archived-toggle" aria-pressed="${filt.showArchived}">Archivados (${archivedCount})</button>`
              : ""}
            <button class="btn-link" id="f-clear" type="button">Limpiar</button>
          </div>
        </div>
      </section>
    ` : ""}

    <div id="catalog-stage"></div>
    <footer class="app-foot">FICHAS DE PROCESO · ${esc(cat.titulo)} · CONTROL DE PLANTA</footer>`;

  const stage = $("#catalog-stage");

  const updateStatusPillCounts = () => {
    const c = computeStatusCounts();
    const elComp = document.querySelector('[data-est="completas"]');
    const elInc = document.querySelector('[data-est="incompletas"]');
    const elSinFoto = document.querySelector('[data-est="sinfoto"]');
    const elEnProd = document.querySelector('[data-est="enprod"]');
    if (elComp) elComp.textContent = `Completas (${c.totalComp})`;
    if (elInc) elInc.textContent = `Incompletas (${c.totalInc})`;
    if (elSinFoto) elSinFoto.textContent = `Sin foto (${c.totalSinFoto})`;
    if (elEnProd) {
      elEnProd.innerHTML = `${c.totalEnProd > 0 ? `<span class="live-dot-sm" aria-hidden="true"></span>` : ""}En producción (${c.totalEnProd})`;
    }
  };

  const draw = () => {
    updateStatusPillCounts();
    if (!cat.layouts.length || !allCatFichas.length) {
      $("#count").textContent = "0 fichas";
      stage.innerHTML = `
        <div class="empty-machine-box">
          <div class="empty-machine-stage" style="--cat-bg:${esc(cat.color)}">
            ${getMachineSvg(cat.id)}
          </div>
          <h3>Categoría ${esc(cat.titulo)} lista para crecer</h3>
          <p>Todavía no hay máquinas ni SKUs registrados en <b>${esc(cat.titulo)}</b>. Cuando ingeniería habilite esta línea, aquí verás sus recetas técnicas.</p>
          ${plannedChipsHtml ? `<div class="cat-planned-row" style="justify-content:center;margin-bottom:14px">${plannedChipsHtml}</div>` : ""}
          <a class="btn solid" href="#">← Volver a categorías</a>
        </div>`;
      return;
    }

    const qNorm = normalizeSearchText(filt.q.trim());
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

    const filtered = baseFichas.filter((f) => {
      if (filt.maq && f.maquina !== filt.maq) return false;
      if (filt.estado === "completas" && isInc(f)) return false;
      if (filt.estado === "incompletas" && !isInc(f)) return false;
      if (filt.estado === "sinfoto" && f.foto) return false;
      if (filt.estado === "enprod" && !inProd(f)) return false;
      return matchesTokens(f, tokens);
    });
    const list = sortList(filtered, filt.sort);
    const pageItems = list.slice(0, visibleLimit);
    const remaining = Math.max(0, list.length - pageItems.length);

    $("#count").textContent = `${list.length} de ${baseFichas.length} ${baseFichas.length === 1 ? "ficha" : "fichas"}`;

    if (!list.length) {
      stage.innerHTML = `<div class="empty">Ninguna ficha coincide con los filtros activos. Prueba limpiando la búsqueda o eligiendo otra máquina.</div>`;
      return;
    }

    const loadMoreHtml = remaining > 0
      ? `<button class="btn catalog-load-more" type="button" data-load-more="1">Mostrar más (${remaining} restantes)</button>`
      : "";

    if (viewMode === "table") {
      stage.innerHTML = `
        <div class="table-wrap">
          <table class="sku-table" aria-label="Tabla técnica de SKUs">
            <thead>
              <tr>
                <th>Envase</th>
                <th>SKU</th>
                <th>Descripción</th>
                <th>Máquina</th>
                <th>Molde × Cav.</th>
                <th class="num-col">Ciclo</th>
                <th class="num-col">Peso</th>
                <th class="num-col">Meta</th>
                <th>Color / MP</th>
                <th>Estado</th>
                <th class="act-col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${pageItems
                .map((f, idx) => {
                  const missing = Array.isArray(f._missing) ? f._missing : getMissingFields(f);
                  const master = f.preparada?.master?.nombre || "";
                  const mp = f.preparada?.mp1?.nombre || "";
                  const archived = f.activo === false;
                  const respaldo = showRespaldoBadge(f);
                  const liveProd = inProd(f);
                  const rowCls = [archived ? "card-archived" : "", liveProd ? "is-en-produccion" : ""].filter(Boolean).join(" ");
                  return `<tr class="${rowCls}" style="--d:${Math.min(idx * 12, 180)}ms">
                    <td class="thumb-cell" data-label="Envase">
                      <a href="#${esc(f.id)}" class="tbl-thumb${f.foto ? "" : " ph-empty"}">
                        ${f.foto ? fotoImgHtml(f, { thumb: true, eager: idx < 8, sizes: "56px" }) : `<span>S/F</span>`}
                      </a>
                    </td>
                    <td class="mono-cell" data-label="SKU">
                      <a class="sku-link" href="#${esc(f.id)}">${esc(f.sku)}</a>
                      ${liveProd ? `<span class="badge-en-prod"><span class="live-dot-sm" aria-hidden="true"></span>EN PROD.</span>` : ""}
                      ${respaldo ? `<span class="card-priority">Respaldo</span>` : ""}
                      ${archived ? `<span class="chip warn">Archivada</span>` : ""}
                    </td>
                    <td class="desc-cell" data-label="Descripción">${f.desc ? esc(f.desc) : '<span class="pend-inline">Por registrar</span>'}</td>
                    <td data-label="Máquina"><span class="chip">${esc(f.maquina)}</span></td>
                    <td class="mono-cell" data-label="Molde × Cav.">${f.moldes && f.cavidades ? `${f.moldes}×${f.cavidades}` : "—"}</td>
                    <td class="num-col mono-cell" data-label="Ciclo">${f.ciclo !== null ? `${num(f.ciclo)} s` : "—"}</td>
                    <td class="num-col mono-cell" data-label="Peso">${f.pesoG !== null ? `${num(f.pesoG)} g` : "—"}</td>
                    <td class="num-col mono-cell" data-label="Meta">${f.bolsas !== null ? `${Math.floor(f.bolsas)} b.` : "—"}</td>
                    <td class="mp-cell" data-label="Color / MP">${master ? `<b>${esc(master)}</b>` : ""}${mp ? `<span>${esc(mp)}</span>` : !master ? "—" : ""}</td>
                    <td class="status-cell" data-label="Estado">
                      ${missing.length === 0
                        ? `<span class="pill ok">Completa</span>`
                        : `<span class="pill warn" title="Falta: ${esc(missing.join(", "))}">Faltan ${missing.length}</span>`}
                    </td>
                    <td class="act-col" data-label="Acciones">
                      <div class="tbl-actions">
                        <a class="btn-mini" href="#${esc(f.id)}">Ver</a>
                        <button class="btn-mini ghost" type="button" data-clone-id="${esc(f.id)}" title="Clonar este SKU">Clonar</button>
                      </div>
                    </td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
        ${loadMoreHtml}`;
    } else {
      stage.innerHTML = `
        <div class="cards">${pageItems
          .map((f, idx) => {
            const s = stats(f);
            const missing = Array.isArray(f._missing) ? f._missing : getMissingFields(f);
            const master = f.preparada?.master?.nombre;
            const archived = f.activo === false;
            const respaldo = showRespaldoBadge(f);
            const liveProd = inProd(f);
            const fotoHtml = f.foto
              ? `<div class="ph">${fotoImgHtml(f, { thumb: true, eager: idx < 4, highPriority: idx < 2, sizes: "(max-width:640px) 160px, 260px" })}</div>`
              : `<div class="ph ph-empty"><span>Sin foto</span></div>`;
            return `<article class="card catalog-card-cv${archived ? " card-archived" : ""}${liveProd ? " is-en-produccion" : ""}" style="--d:${Math.min(idx * 20, 220)}ms">
              <a class="card-hit" href="#${esc(f.id)}">
                ${liveProd ? `<span class="badge-en-prod card-live-ribbon"><span class="live-dot-sm" aria-hidden="true"></span>EN PRODUCCIÓN</span>` : ""}
                ${fotoHtml}
                <div class="body">
                  <div class="card-top">
                    <div class="sku">${esc(f.sku)}</div>
                    ${missing.length === 0
                      ? `<span class="dot-status ok" title="Ficha completa"></span>`
                      : `<span class="chip warn" title="Falta: ${esc(missing.join(", "))}">Faltan ${missing.length}</span>`}
                  </div>
                  <div class="desc">${f.desc ? esc(f.desc) : '<span class="pend-inline">Descripción por registrar</span>'}</div>
                  <div class="chips">
                    <span class="chip">${esc(f.maquina)}</span>
                    ${respaldo ? `<span class="card-priority">Respaldo</span>` : ""}
                    ${archived ? `<span class="chip warn">Archivada</span>` : ""}
                    <span class="chip out">${f.moldes && f.cavidades ? `${f.moldes}×${f.cavidades} cav.` : "Molde pend."}</span>
                    ${master ? `<span class="chip color-chip">${esc(master)}</span>` : ""}
                  </div>
                  <div class="mini">
                    <span><b>${f.ciclo !== null ? num(f.ciclo) + " s" : "—"}</b> ciclo</span>
                    <span><b>${s.porCiclo !== null ? s.porCiclo : "—"}</b> env/ciclo</span>
                    <span><b>${f.pesoG !== null ? num(f.pesoG) + " g" : "—"}</b> peso</span>
                  </div>
                  ${missing.length > 0 ? `<div class="card-missing">Pendiente: ${esc(missing.slice(0, 3).join(", "))}${missing.length > 3 ? "…" : ""}</div>` : ""}
                </div>
              </a>
              <button class="card-clone-btn" type="button" data-clone-id="${esc(f.id)}" title="Clonar SKU ${esc(f.sku)}" aria-label="Clonar SKU ${esc(f.sku)}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                </svg>
                <span>Clonar</span>
              </button>
            </article>`;
          })
          .join("")}</div>
        ${loadMoreHtml}`;
    }

    stage.querySelectorAll("img").forEach(bindFotoFallback);
  };

  // Delegación única de eventos sobre #catalog-stage (escala para 500+ SKUs)
  stage.addEventListener("click", (e) => {
    const loadMoreBtn = e.target.closest("[data-load-more]");
    if (loadMoreBtn) {
      e.preventDefault();
      visibleLimit += PAGE_SIZE;
      draw();
      return;
    }

    const cloneBtn = e.target.closest("[data-clone-id]");
    if (cloneBtn) {
      e.preventDefault();
      e.stopPropagation();
      const src = fichas.find((x) => x.id === cloneBtn.dataset.cloneId);
      if (!src) return;
      openCloneSkuFlow(src, null, fichas, (created) => {
        location.hash = created.id;
      }, { catId: cat.id });
    }
  });

  // Bind controls
  const btnNew = $("#btn-new-sku");
  if (btnNew) {
    btnNew.addEventListener("click", () => {
      openNewSkuFlow(fichas, () => renderCatalog(fichas, cat.id), { catId: cat.id });
    });
  }

  const inQ = $("#f-q");
  if (inQ) {
    inQ.addEventListener("input", (e) => {
      filt.q = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        visibleLimit = PAGE_SIZE;
        draw();
      }, SEARCH_DEBOUNCE_MS);
    });
  }

  const selSort = $("#f-sort");
  if (selSort) {
    selSort.addEventListener("change", (e) => {
      filt.sort = e.target.value;
      visibleLimit = PAGE_SIZE;
      draw();
    });
  }

  $("#vt-cards")?.addEventListener("click", () => {
    viewMode = "cards";
    saveViewMode(viewMode);
    $("#vt-cards").classList.add("active");
    $("#vt-cards").setAttribute("aria-pressed", "true");
    $("#vt-table").classList.remove("active");
    $("#vt-table").setAttribute("aria-pressed", "false");
    draw();
  });

  $("#vt-table")?.addEventListener("click", () => {
    viewMode = "table";
    saveViewMode(viewMode);
    $("#vt-table").classList.add("active");
    $("#vt-table").setAttribute("aria-pressed", "true");
    $("#vt-cards").classList.remove("active");
    $("#vt-cards").setAttribute("aria-pressed", "false");
    draw();
  });

  document.querySelectorAll("[data-maq]").forEach((btn) => {
    btn.addEventListener("click", () => {
      filt.maq = btn.dataset.maq;
      visibleLimit = PAGE_SIZE;
      document.querySelectorAll("[data-maq]").forEach((b) => {
        const act = b === btn;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      draw();
    });
  });

  document.querySelectorAll("[data-est]").forEach((btn) => {
    btn.addEventListener("click", () => {
      filt.estado = btn.dataset.est;
      visibleLimit = PAGE_SIZE;
      document.querySelectorAll("[data-est]").forEach((b) => {
        const act = b === btn;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      draw();
    });
  });

  $("#f-archived-toggle")?.addEventListener("click", () => {
    filt.showArchived = !filt.showArchived;
    renderCatalog(fichas, cat.id);
  });

  $("#f-clear")?.addEventListener("click", () => {
    clearTimeout(searchTimer);
    filt.maq = "";
    filt.estado = "todas";
    filt.sort = "sku";
    filt.q = "";
    filt.showArchived = false;
    renderCatalog(fichas, cat.id);
  });

  const onProdChanged = () => {
    if (!document.body.contains(stage)) {
      if (typeof prodChangedCleanup === "function") {
        prodChangedCleanup();
        prodChangedCleanup = null;
      }
      return;
    }
    draw();
  };
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("fp:production-changed", onProdChanged);
    prodChangedCleanup = () => window.removeEventListener("fp:production-changed", onProdChanged);
  }

  draw();
}