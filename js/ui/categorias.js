import { CATEGORIAS, MACHINES, getMachinesByCategoria } from "../config.js";
import { isFichaIncompleta, getRecentIds } from "../datos.js";
import { $, esc, num, animateCounters, bindFotoFallback, fotoImgHtml } from "./bloques.js";
import { openGlobalSearch } from "./buscador.js";
import { isActiveSku } from "./smed.js";

// Ilustraciones técnicas animadas por tipo de maquinaria (ciclos industriales vivos)
export function getMachineSvg(catId) {
  if (catId === "sopladora") {
    return `
      <svg viewBox="0 0 260 150" fill="none" aria-hidden="true">
        <rect x="24" y="122" width="212" height="14" rx="2" fill="#0B111A" stroke="#CBD5E1" stroke-width="1.4"/>
        <rect x="38" y="68" width="16" height="54" fill="#1E293B" stroke="#CBD5E1" stroke-width="1.4"/>
        <rect x="206" y="68" width="16" height="54" fill="#1E293B" stroke="#CBD5E1" stroke-width="1.4"/>
        <polygon points="34,14 58,14 51,32 41,32" fill="#FACC15" stroke="#0B111A" stroke-width="1.4"/>
        <rect x="32" y="32" width="84" height="16" rx="2" fill="#334155" stroke="#CBD5E1" stroke-width="1.4"/>
        <rect x="116" y="26" width="28" height="30" rx="3" fill="#0B111A" stroke="#FACC15" stroke-width="1.8"/>
        <rect class="anim-parison" x="125" y="56" width="10" height="48" rx="3" fill="#FACC15" opacity="0.95"/>
        <g class="anim-clamp-l">
          <rect x="86" y="66" width="42" height="44" rx="2" fill="#334155" stroke="#F1F5F9" stroke-width="1.5"/>
          <line x1="66" y1="88" x2="86" y2="88" stroke="#FACC15" stroke-width="4"/>
        </g>
        <g class="anim-clamp-r">
          <rect x="132" y="66" width="42" height="44" rx="2" fill="#334155" stroke="#F1F5F9" stroke-width="1.5"/>
          <line x1="174" y1="88" x2="194" y2="88" stroke="#FACC15" stroke-width="4"/>
        </g>
        <rect class="anim-blow-bottle" x="120" y="72" width="20" height="32" rx="5" fill="#FEF3C7" stroke="#0B111A" stroke-width="1.4"/>
        <rect x="127" y="110" width="6" height="12" fill="#FACC15"/>
        <rect x="184" y="42" width="24" height="18" rx="2" fill="#070C14" stroke="#FACC15" stroke-width="1.3"/>
        <circle class="anim-led" cx="191" cy="51" r="2.5" fill="#34D399"/>
      </svg>`;
  }

  if (catId === "pet") {
    return `
      <svg viewBox="0 0 260 150" fill="none" aria-hidden="true">
        <rect x="34" y="122" width="192" height="14" rx="2" fill="#0B111A" stroke="#CBD5E1" stroke-width="1.4"/>
        <rect x="56" y="28" width="10" height="94" fill="#334155" stroke="#CBD5E1" stroke-width="1.3"/>
        <rect x="194" y="28" width="10" height="94" fill="#334155" stroke="#CBD5E1" stroke-width="1.3"/>
        <rect x="48" y="20" width="164" height="12" rx="2" fill="#0B111A" stroke="#CBD5E1" stroke-width="1.4"/>
        <g class="anim-pet-rod">
          <rect x="103" y="32" width="4" height="36" fill="#FACC15"/>
          <rect x="153" y="32" width="4" height="36" fill="#FACC15"/>
          <rect x="92" y="32" width="76" height="6" rx="2" fill="#FACC15" stroke="#0B111A" stroke-width="1.2"/>
        </g>
        <rect x="76" y="64" width="108" height="52" rx="3" fill="#1E293B" stroke="#F1F5F9" stroke-width="1.6"/>
        <line x1="130" y1="64" x2="130" y2="116" stroke="#F1F5F9" stroke-width="1.3" stroke-dasharray="3 3"/>
        <rect x="92" y="70" width="26" height="40" rx="7" fill="#0B1924" stroke="#7DD3FC" stroke-width="1.2"/>
        <rect x="142" y="70" width="26" height="40" rx="7" fill="#0B1924" stroke="#7DD3FC" stroke-width="1.2"/>
        <rect class="anim-pet-bottle" x="95" y="72" width="20" height="36" rx="6" fill="#E0F2FE" stroke="#FACC15" stroke-width="1.4"/>
        <rect class="anim-pet-bottle" x="145" y="72" width="20" height="36" rx="6" fill="#E0F2FE" stroke="#FACC15" stroke-width="1.4"/>
        <rect x="100" y="60" width="10" height="5" fill="#FACC15"/>
        <rect x="150" y="60" width="10" height="5" fill="#FACC15"/>
      </svg>`;
  }

  if (catId === "inyeccion") {
    return `
      <svg viewBox="0 0 260 150" fill="none" aria-hidden="true">
        <rect x="20" y="116" width="220" height="18" rx="2" fill="#0B111A" stroke="#CBD5E1" stroke-width="1.4"/>
        <rect x="34" y="54" width="14" height="62" rx="2" fill="#334155" stroke="#CBD5E1" stroke-width="1.4"/>
        <rect x="98" y="54" width="14" height="62" rx="2" fill="#334155" stroke="#CBD5E1" stroke-width="1.4"/>
        <line x1="48" y1="64" x2="98" y2="64" stroke="#CBD5E1" stroke-width="3"/>
        <line x1="48" y1="106" x2="98" y2="106" stroke="#CBD5E1" stroke-width="3"/>
        <g class="anim-clamp-l">
          <rect x="64" y="58" width="12" height="54" fill="#475569" stroke="#F1F5F9" stroke-width="1.3"/>
          <rect x="76" y="68" width="10" height="34" fill="#FACC15" stroke="#0B111A" stroke-width="1.2"/>
        </g>
        <rect x="88" y="68" width="10" height="34" fill="#FACC15" stroke="#0B111A" stroke-width="1.2"/>
        <rect class="anim-inj-part" x="81" y="84" width="10" height="8" rx="2" fill="#FFFFFF" stroke="#0B111A" stroke-width="1.2"/>
        <polygon points="154,28 182,28 174,56 162,56" fill="#FACC15" stroke="#0B111A" stroke-width="1.4"/>
        <rect x="112" y="76" width="82" height="18" rx="2" fill="#1E293B" stroke="#CBD5E1" stroke-width="1.4"/>
        <rect class="anim-heater" x="124" y="73" width="10" height="24" rx="1" fill="#F97316"/>
        <rect class="anim-heater" x="140" y="73" width="10" height="24" rx="1" fill="#F97316"/>
        <rect class="anim-heater" x="156" y="73" width="10" height="24" rx="1" fill="#F97316"/>
        <g class="anim-inj-screw">
          <rect x="194" y="72" width="32" height="26" rx="3" fill="#334155" stroke="#FACC15" stroke-width="1.6"/>
          <line x1="176" y1="85" x2="194" y2="85" stroke="#FACC15" stroke-width="4"/>
        </g>
      </svg>`;
  }

  return `
    <svg viewBox="0 0 260 150" fill="none" aria-hidden="true">
      <rect x="22" y="118" width="216" height="16" rx="2" fill="#0B111A" stroke="#CBD5E1" stroke-width="1.4"/>
      <rect x="38" y="88" width="44" height="30" fill="#1E293B" stroke="#CBD5E1" stroke-width="1.4"/>
      <rect x="156" y="88" width="16" height="30" fill="#1E293B" stroke="#CBD5E1" stroke-width="1.4"/>
      <rect x="28" y="56" width="34" height="32" rx="3" fill="#334155" stroke="#CBD5E1" stroke-width="1.4"/>
      <line x1="33" y1="63" x2="57" y2="63" stroke="#94A3B8" stroke-width="2"/>
      <line x1="33" y1="71" x2="57" y2="71" stroke="#94A3B8" stroke-width="2"/>
      <line x1="33" y1="79" x2="57" y2="79" stroke="#94A3B8" stroke-width="2"/>
      <rect x="62" y="52" width="22" height="36" rx="2" fill="#FACC15" stroke="#0B111A" stroke-width="1.4"/>
      <polygon points="84,24 112,24 104,56 92,56" fill="#FACC15" stroke="#0B111A" stroke-width="1.4"/>
      <rect x="84" y="62" width="88" height="18" rx="2" fill="#1E293B" stroke="#CBD5E1" stroke-width="1.4"/>
      <rect class="anim-heater" x="110" y="59" width="11" height="24" rx="1" fill="#F97316"/>
      <rect class="anim-heater" x="126" y="59" width="11" height="24" rx="1" fill="#F97316"/>
      <rect class="anim-heater" x="142" y="59" width="11" height="24" rx="1" fill="#F97316"/>
      <polygon points="172,60 188,65 188,77 172,82" fill="#FACC15" stroke="#0B111A" stroke-width="1.4"/>
      <line class="anim-ext-flow" x1="188" y1="71" x2="242" y2="71" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round"/>
      <circle cx="204" cy="80" r="5" fill="#FACC15" stroke="#0B111A" stroke-width="1.3"/>
      <circle cx="226" cy="80" r="5" fill="#FACC15" stroke="#0B111A" stroke-width="1.3"/>
      <rect x="196" y="85" width="38" height="33" fill="#334155" stroke="#CBD5E1" stroke-width="1.3"/>
    </svg>`;
}

export function renderCategorias(fichas) {
  const activeFichas = fichas.filter((f) => f.activo !== false);
  const totalSkus = activeFichas.length;
  const completas = activeFichas.filter((f) => !isFichaIncompleta(f)).length;
  const conFoto = activeFichas.filter((f) => Boolean(f.foto)).length;
  const pctCompletas = totalSkus ? Math.round((completas / totalSkus) * 100) : 0;
  const activeMachines = MACHINES.length;

  const recentIds = getRecentIds();
  const recentFichas = recentIds
    .map((id) => activeFichas.find((f) => f.id === id))
    .filter(Boolean);

  const recentsHtml = recentFichas.length
    ? `<section class="recents-sec" aria-label="Fichas vistas recientemente">
        <div class="sec-h tight">
          <span class="tag">RECIENTES</span>
          <h2>Acceso rápido</h2>
          <span class="sub">Últimas fichas abiertas en este equipo</span>
        </div>
        <div class="recents-rail">
          ${recentFichas
            .map(
              (f) => `<a class="recent-card" href="#${esc(f.id)}">
                <div class="recent-thumb${f.foto ? "" : " ph-empty"}">
                  ${f.foto ? fotoImgHtml(f, { eager: true }) : `<span>S/F</span>`}
                </div>
                <div class="recent-body">
                  <b>${esc(f.sku)}</b>
                  <span>${esc(f.maquina)}${f.ciclo ? ` · ${num(f.ciclo)}s` : ""}</span>
                </div>
              </a>`
            )
            .join("")}
        </div>
      </section>`
    : "";

  const cardsHtml = CATEGORIAS.map((cat, idx) => {
    const catList = activeFichas.filter((f) => cat.layouts.includes(f.layout));
    const count = catList.length;
    const enProdCount = catList.filter((f) => isActiveSku(f)).length;
    const catDone = catList.filter((f) => !isFichaIncompleta(f)).length;
    const catPct = count ? Math.round((catDone / count) * 100) : 0;
    const catMachines = getMachinesByCategoria(cat.id, { includePlanned: true });

    const machineChipsHtml = catMachines.length
      ? catMachines
          .map((m) =>
            m.implemented === false
              ? `<span class="chip-mini is-planned" title="Próximamente">${esc(m.maquina)}</span>`
              : `<span class="chip-mini">${esc(m.maquina)}</span>`
          )
          .join("")
      : `<span class="chip-mini muted">Sin máquinas aún</span>`;

    return `
      <a class="cat-card${count === 0 ? " is-empty" : ""}${enProdCount > 0 ? " has-live-prod" : ""}" href="#cat-${esc(cat.id)}" style="--cat-bg:${esc(cat.color)};--d:${idx * 65}ms">
        <div class="cat-stage">
          <div class="cat-stage-badge">${count > 0 ? `<span class="live-dot"></span>ACTIVA` : "PRÓXIMAMENTE"}</div>
          ${enProdCount > 0 ? `<div class="cat-live-pill"><span class="live-dot-sm" aria-hidden="true"></span>${enProdCount} en prod.</div>` : ""}
          ${getMachineSvg(cat.id)}
        </div>
        <div class="cat-foot">
          <div class="cat-info">
            <div class="cat-title-row">
              <h2>${esc(cat.titulo)}</h2>
              <span class="cat-count">${count > 0 ? `${count} ${count === 1 ? "SKU" : "SKUs"}` : "0 SKUs"}</span>
            </div>
            <p class="cat-sub">${esc(cat.subtitulo)}</p>
            <div class="cat-machines">
              ${machineChipsHtml}
            </div>
            ${count > 0 ? `
              <div class="cat-prog">
                <div class="cat-prog-track"><div class="cat-prog-fill" style="width:${catPct}%"></div></div>
                <span>${catPct}% completas</span>
              </div>` : ""}
          </div>
          <span class="cat-arrow" aria-hidden="true">→</span>
        </div>
      </a>`;
  }).join("");

  const supCardHtml = `
    <a class="cat-card" href="#supervisor" style="--cat-bg:#0F172A;margin-top:16px;--d:${CATEGORIAS.length * 65}ms">
      <div class="cat-stage">
        <div class="cat-stage-badge"><span class="live-dot"></span>SUPERVISIÓN</div>
        <svg viewBox="0 0 260 150" fill="none" aria-hidden="true">
          <path d="M55 112 A75 75 0 0 1 205 112" stroke="#334155" stroke-width="14" stroke-linecap="round"/>
          <path d="M55 112 A75 75 0 0 1 112 40" stroke="#EF4444" stroke-width="14" stroke-linecap="round"/>
          <path d="M112 40 A75 75 0 0 1 168 48" stroke="#F59E0B" stroke-width="14" stroke-linecap="round"/>
          <path d="M168 48 A75 75 0 0 1 205 112" stroke="#10B981" stroke-width="14" stroke-linecap="round"/>
          <line x1="130" y1="112" x2="176" y2="68" stroke="#FACC15" stroke-width="5" stroke-linecap="round"/>
          <circle cx="130" cy="112" r="9" fill="#FACC15" stroke="#0B111A" stroke-width="2"/>
          <rect x="86" y="124" width="88" height="16" rx="3" fill="#1E293B" stroke="#475569" stroke-width="1"/>
          <text x="130" y="135" fill="#F8FAFC" font-size="9" font-weight="700" text-anchor="middle" font-family="monospace">EFICIENCIA</text>
        </svg>
      </div>
      <div class="cat-foot">
        <div class="cat-info">
          <div class="cat-title-row">
            <h2>Panel Supervisor · Eficiencia y Producción</h2>
            <span class="cat-count">En vivo</span>
          </div>
          <p class="cat-sub">Seguimiento rápido multi-máquina de bolsas hechas vs. meta estándar por turno (Denar · Fabricio · Jaime).</p>
          <div class="cat-machines">
            <span class="chip-mini">Eficiencia</span>
            <span class="chip-mini">Multi-máquina</span>
            <span class="chip-mini">Denar · Fabricio · Jaime</span>
          </div>
        </div>
        <span class="cat-arrow" aria-hidden="true">→</span>
      </div>
    </a>`;

  $("#app").innerHTML = `
    <section class="hero-plate">
      <div class="hero-copy">
        <span class="hero-kicker">SISTEMA DE CONTROL · PLANTA DE ENVASES</span>
        <h1>Centro operativo de fichas HMI</h1>
        <p class="hero-lead">Consulta parámetros estándar, cronometra ciclos reales, calcula mezclas y controla el avance de turno desde planta o supervisión.</p>
        <button class="hero-search" id="hero-search-btn" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>
          </svg>
          <span>Buscar por SKU, descripción, color o materia prima...</span>
          <kbd class="kbd-hint">/</kbd>
        </button>
      </div>
      <div class="hero-stats" aria-label="Resumen operativo de planta">
        <div class="kpi-tile">
          <span class="kpi-val" data-count-to="${totalSkus}">${totalSkus}</span>
          <span class="kpi-lbl">SKUs registrados</span>
        </div>
        <div class="kpi-tile">
          <span class="kpi-val" data-count-to="${activeMachines}">${activeMachines}</span>
          <span class="kpi-lbl">Máquinas HMI</span>
        </div>
        <div class="kpi-tile">
          <span class="kpi-val" data-count-to="${pctCompletas}" data-suffix="%">${pctCompletas}%</span>
          <span class="kpi-lbl">Fichas completas</span>
        </div>
        <div class="kpi-tile">
          <span class="kpi-val" data-count-to="${conFoto}">${conFoto}</span>
          <span class="kpi-lbl">Fotos vinculadas</span>
        </div>
      </div>
    </section>

    ${recentsHtml}

    <section class="cat-sec">
      <div class="sec-h tight">
        <span class="tag">LÍNEAS</span>
        <h2>Elige una categoría</h2>
        <span class="sub">También puedes escanear el código QR en la máquina</span>
      </div>
      <div class="cat-grid">
        ${cardsHtml}
      </div>
      ${supCardHtml}
    </section>

    <footer class="app-foot">FICHAS DE PROCESO · SOPLADO INDUSTRIAL · ARQUITECTURA ESCALABLE V2</footer>`;

  $("#hero-search-btn")?.addEventListener("click", () => openGlobalSearch(() => fichas));
  $("#app").querySelectorAll("img").forEach(bindFotoFallback);
  animateCounters($("#app"));

  // Pausa animaciones SVG de tarjetas fuera del viewport en celulares de gama baja
  if (catCardObserver) {
    catCardObserver.disconnect();
    catCardObserver = null;
  }
  if ("IntersectionObserver" in window) {
    catCardObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          entry.target.classList.toggle("is-paused", !entry.isIntersecting);
        });
      },
      { rootMargin: "40px 0px" }
    );
    $("#app").querySelectorAll(".cat-card").forEach((card) => catCardObserver.observe(card));
  }
}

let catCardObserver = null;