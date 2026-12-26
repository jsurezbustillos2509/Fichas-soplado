import { getMissingFields, isFichaIncompleta } from "../datos.js";
import { CATEGORIAS } from "../config.js";
import { $, esc, num, stats, bindFotoFallback, fotoImgHtml } from "./bloques.js";
import { openNewSkuFlow, openCloneSkuFlow } from "./nuevo-sku.js";
import { getMachineSvg } from "./categorias.js";

const VIEW_KEY = "fp-catalog-view-v2";

const filt = {
  maq: "",
  estado: "todas", // todas | completas | incompletas | sinfoto
  sort: "sku",     // sku | recientes | ciclo | peso
  q: ""
};

function getSavedViewMode() {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === "cards" || saved === "table") return saved;
  } catch (e) {}
  return window.innerWidth >= 1024 ? "cards" : "cards";
}

function saveViewMode(mode) {
  try {
    localStorage.setItem(VIEW_KEY, mode);
  } catch (e) {}
}

function matchesQuery(f, rawQ) {
  const q = rawQ.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    f.sku,
    f.desc,
    f.maquina,
    f.observaciones,
    f.preparada?.mp1?.nombre,
    f.preparada?.mp1?.codigo,
    f.preparada?.mp2?.nombre,
    f.preparada?.master?.nombre
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return q.split(/\s+/).every((tk) => hay.includes(tk));
}

function sortList(list, sortBy) {
  const copy = [...list];
  if (sortBy === "recientes") {
    return copy.sort((a, b) => (b.fecha || "").localeCompare(a.fecha || "") || a.sku.localeCompare(b.sku));
  }
  if (sortBy === "ciclo") {
    return copy.sort((a, b) => (a.ciclo ?? 9999) - (b.ciclo ?? 9999));
  }
  if (sortBy === "peso") {
    return copy.sort((a, b) => (b.pesoG ?? -1) - (a.pesoG ?? -1));
  }
  return copy.sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
}

export function renderCatalog(fichas, catId = "sopladora") {
  const cat = CATEGORIAS.find((c) => c.id === catId) || CATEGORIAS[0];
  const catFichas = fichas.filter((f) => cat.layouts.includes(f.layout));
  const maqs = [...new Set(catFichas.map((f) => f.maquina).filter(Boolean))].sort();
  if (filt.maq && !maqs.includes(filt.maq)) filt.maq = "";

  let viewMode = getSavedViewMode();

  const totalInc = catFichas.filter(isFichaIncompleta).length;
  const totalComp = catFichas.length - totalInc;
  const totalSinFoto = catFichas.filter((f) => !f.foto).length;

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
            <button class="filter-pill${!filt.maq ? " active" : ""}" type="button" data-maq="" aria-pressed="${!filt.maq}">Todas (${catFichas.length})</button>
            ${maqs
              .map((m) => {
                const cnt = catFichas.filter((f) => f.maquina === m).length;
                const act = filt.maq === m;
                return `<button class="filter-pill${act ? " active" : ""}" type="button" data-maq="${esc(m)}" aria-pressed="${act}">${esc(m)} (${cnt})</button>`;
              })
              .join("")}
          </div>

          <div class="pill-group" role="group" aria-label="Filtrar por estado">
            <span class="pill-grp-lbl">Estado</span>
            <button class="filter-pill${filt.estado === "todas" ? " active" : ""}" type="button" data-est="todas" aria-pressed="${filt.estado === "todas"}">Todas</button>
            <button class="filter-pill ok${filt.estado === "completas" ? " active" : ""}" type="button" data-est="completas" aria-pressed="${filt.estado === "completas"}">Completas (${totalComp})</button>
            <button class="filter-pill warn${filt.estado === "incompletas" ? " active" : ""}" type="button" data-est="incompletas" aria-pressed="${filt.estado === "incompletas"}">Incompletas (${totalInc})</button>
            <button class="filter-pill${filt.estado === "sinfoto" ? " active" : ""}" type="button" data-est="sinfoto" aria-pressed="${filt.estado === "sinfoto"}">Sin foto (${totalSinFoto})</button>
            <button class="btn-link" id="f-clear" type="button">Limpiar</button>
          </div>
        </div>
      </section>
    ` : ""}

    <div id="catalog-stage"></div>
    <footer class="app-foot">FICHAS DE PROCESO · ${esc(cat.titulo)} · CONTROL DE PLANTA</footer>`;

  const stage = $("#catalog-stage");

  const draw = () => {
    if (!cat.layouts.length || !catFichas.length) {
      $("#count").textContent = "0 fichas";
      stage.innerHTML = `
        <div class="empty-machine-box">
          <div class="empty-machine-stage" style="--cat-bg:${esc(cat.color)}">
            ${getMachineSvg(cat.id)}
          </div>
          <h3>Categoría ${esc(cat.titulo)} lista para crecer</h3>
          <p>Todavía no hay máquinas ni SKUs registrados en <b>${esc(cat.titulo)}</b>. Cuando ingeniería habilite esta línea, aquí verás sus recetas técnicas.</p>
          <a class="btn solid" href="#">← Volver a categorías</a>
        </div>`;
      return;
    }

    const filtered = catFichas.filter((f) => {
      if (filt.maq && f.maquina !== filt.maq) return false;
      if (filt.estado === "completas" && isFichaIncompleta(f)) return false;
      if (filt.estado === "incompletas" && !isFichaIncompleta(f)) return false;
      if (filt.estado === "sinfoto" && f.foto) return false;
      return matchesQuery(f, filt.q);
    });
    const list = sortList(filtered, filt.sort);

    $("#count").textContent = `${list.length} de ${catFichas.length} ${catFichas.length === 1 ? "ficha" : "fichas"}`;

    if (!list.length) {
      stage.innerHTML = `<div class="empty">Ninguna ficha coincide con los filtros activos. Prueba limpiando la búsqueda o eligiendo otra máquina.</div>`;
      return;
    }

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
              ${list
                .map((f, idx) => {
                  const missing = getMissingFields(f);
                  const master = f.preparada?.master?.nombre || "";
                  const mp = f.preparada?.mp1?.nombre || "";
                  return `<tr style="--d:${Math.min(idx * 18, 220)}ms">
                    <td class="thumb-cell" data-label="Envase">
                      <a href="#${esc(f.id)}" class="tbl-thumb${f.foto ? "" : " ph-empty"}">
                        ${f.foto ? fotoImgHtml(f, { thumb: true, eager: idx < 8, sizes: "56px" }) : `<span>S/F</span>`}
                      </a>
                    </td>
                    <td class="mono-cell" data-label="SKU"><a class="sku-link" href="#${esc(f.id)}">${esc(f.sku)}</a></td>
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
        </div>`;
    } else {
      stage.innerHTML = `<div class="cards">${list
        .map((f, idx) => {
          const s = stats(f);
          const missing = getMissingFields(f);
          const master = f.preparada?.master?.nombre;
          const fotoHtml = f.foto
            ? `<div class="ph">${fotoImgHtml(f, { thumb: true, eager: idx < 4, highPriority: idx < 2, sizes: "(max-width:640px) 160px, 260px" })}</div>`
            : `<div class="ph ph-empty"><span>Sin foto</span></div>`;
          return `<article class="card" style="--d:${Math.min(idx * 28, 280)}ms">
            <a class="card-hit" href="#${esc(f.id)}">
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
        .join("")}</div>`;
    }

    stage.querySelectorAll("img").forEach(bindFotoFallback);

    stage.querySelectorAll("[data-clone-id]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const src = fichas.find((x) => x.id === btn.dataset.cloneId);
        if (!src) return;
        openCloneSkuFlow(src, null, fichas, (created) => {
          location.hash = created.id;
        });
      });
    });
  };

  // Bind controls
  const btnNew = $("#btn-new-sku");
  if (btnNew) {
    btnNew.addEventListener("click", () => {
      openNewSkuFlow(fichas, () => renderCatalog(fichas, cat.id));
    });
  }

  const inQ = $("#f-q");
  if (inQ) {
    inQ.addEventListener("input", (e) => {
      filt.q = e.target.value;
      draw();
    });
  }

  const selSort = $("#f-sort");
  if (selSort) {
    selSort.addEventListener("change", (e) => {
      filt.sort = e.target.value;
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
      document.querySelectorAll("[data-est]").forEach((b) => {
        const act = b === btn;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      draw();
    });
  });

  $("#f-clear")?.addEventListener("click", () => {
    filt.maq = "";
    filt.estado = "todas";
    filt.sort = "sku";
    filt.q = "";
    renderCatalog(fichas, cat.id);
  });

  draw();
}