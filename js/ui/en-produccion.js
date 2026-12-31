import { MACHINES, PROCESS_MACHINES, getCategoriaByLayout, getMachineCapabilities } from "../config.js";
import { normalizeCicloTipo } from "../datos.js";
import { $, esc, num, toast, stats, bindFotoFallback, fotoImgHtml } from "./bloques.js";
import { getAllActiveSkus, getActiveSkuForMachine, toggleEnProduccion, syncEnProduccionLive } from "./smed.js";

function renderRadarSvg() {
  return `
    <svg class="prod-radar-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="50" stroke="rgba(52,211,153,0.22)" stroke-width="1.5"/>
      <circle cx="60" cy="60" r="34" stroke="rgba(52,211,153,0.3)" stroke-width="1.2" stroke-dasharray="4 4"/>
      <circle cx="60" cy="60" r="18" stroke="rgba(52,211,153,0.4)" stroke-width="1.2"/>
      <line x1="60" y1="10" x2="60" y2="110" stroke="rgba(52,211,153,0.16)" stroke-width="1"/>
      <line x1="10" y1="60" x2="110" y2="60" stroke="rgba(52,211,153,0.16)" stroke-width="1"/>
      <g class="prod-radar-sweep">
        <path d="M60 60 L60 10 A50 50 0 0 1 103 35 Z" fill="url(#prodSweepGrad)"/>
        <line x1="60" y1="60" x2="60" y2="10" stroke="#34D399" stroke-width="2"/>
      </g>
      <circle class="prod-radar-ping" cx="60" cy="60" r="6" fill="#34D399"/>
      <defs>
        <linearGradient id="prodSweepGrad" x1="60" y1="10" x2="103" y2="35" gradientUnits="userSpaceOnUse">
          <stop stop-color="#34D399" stop-opacity="0.45"/>
          <stop offset="1" stop-color="#34D399" stop-opacity="0"/>
        </linearGradient>
      </defs>
    </svg>`;
}

function renderEmptyPlantSvg() {
  return `
    <svg class="prod-empty-svg" viewBox="0 0 260 130" fill="none" aria-hidden="true">
      <rect x="20" y="96" width="220" height="12" rx="3" fill="#0F172A" stroke="#475569" stroke-width="1.4"/>
      <rect x="44" y="42" width="46" height="54" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="1.4"/>
      <rect x="107" y="32" width="46" height="64" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="1.4"/>
      <rect x="170" y="48" width="46" height="48" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="1.4"/>
      <circle class="anim-led" cx="67" cy="58" r="5" fill="#94A3B8"/>
      <circle class="anim-led" cx="130" cy="50" r="5" fill="#34D399"/>
      <circle class="anim-led" cx="193" cy="64" r="5" fill="#94A3B8"/>
      <path class="prod-ecg-line" d="M32 118 H88 L98 106 L108 124 L118 112 L126 118 H228" stroke="#34D399" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
}

export function renderEnProduccion(fichas = []) {
  const activeEntries = getAllActiveSkus(fichas);
  const activeByLayout = new Map(activeEntries.map((e) => [e.layout, e]));
  const totalMachines = MACHINES.length;
  const runningCount = MACHINES.filter((m) => activeByLayout.has(m.layout)).length;
  const availableCount = Math.max(0, totalMachines - runningCount);
  const pctActive = totalMachines ? Math.round((runningCount / totalMachines) * 100) : 0;

  const plannedMachines = Array.isArray(PROCESS_MACHINES)
    ? PROCESS_MACHINES.filter((m) => m.implemented === false)
    : [];

  const cardsHtml = activeEntries.length
    ? `<section class="prod-grid" aria-label="SKUs actualmente en producción">
        ${activeEntries
          .map((entry, idx) => {
            const f = entry.ficha || fichas.find((x) => x.id === entry.id) || null;
            const lay = entry.layout;
            const caps = getMachineCapabilities(lay);
            const maqLabel = f?.maquina || entry.maquina || lay.toUpperCase();
            const skuLabel = f?.sku || entry.sku || entry.id;
            const descLabel = f?.desc || entry.desc || "Descripción por registrar";
            const s = f ? stats(f) : { porCiclo: null };
            const fotoHtml = f?.foto
              ? `<div class="prod-card-ph">${fotoImgHtml(f, { thumb: true, eager: idx < 4, sizes: "160px" })}</div>`
              : `<div class="prod-card-ph ph-empty"><span>Sin foto</span></div>`;
            const cycleLabel = f ? normalizeCicloTipo(f.cicloTipo) : "Ciclo estándar";

            return `
              <article class="prod-card" style="--d:${Math.min(idx * 55, 320)}ms" data-prod-id="${esc(entry.id)}">
                <div class="prod-card-glow" aria-hidden="true"></div>
                <div class="prod-card-head">
                  <span class="badge-en-prod"><span class="live-dot-sm" aria-hidden="true"></span>EN PRODUCCIÓN</span>
                  <div class="prod-card-badges">
                    <span class="chip plate-chip">${esc(maqLabel)}</span>
                    <span class="chip out">${esc(caps.processLabel || "SOPLADO")}</span>
                  </div>
                </div>

                <div class="prod-card-body">
                  <a class="prod-card-ph-link" href="#${esc(entry.id)}" aria-label="Ver ficha ${esc(skuLabel)}">
                    ${fotoHtml}
                  </a>
                  <div class="prod-card-info">
                    <a class="prod-card-sku" href="#${esc(entry.id)}">${esc(skuLabel)}</a>
                    <p class="prod-card-desc">${esc(descLabel)}</p>

                    <div class="prod-mini-stats">
                      <div class="prod-stat">
                        <small>${esc(cycleLabel)}</small>
                        <b>${f?.ciclo !== null && f?.ciclo !== undefined ? `${num(f.ciclo)} s` : "—"}</b>
                      </div>
                      <div class="prod-stat">
                        <small>Molde × Cav.</small>
                        <b>${f?.moldes && f?.cavidades ? `${f.moldes}×${f.cavidades}` : s.porCiclo ?? "—"}</b>
                      </div>
                      <div class="prod-stat">
                        <small>Peso neto</small>
                        <b>${f?.pesoG !== null && f?.pesoG !== undefined ? `${num(f.pesoG)} g` : "—"}</b>
                      </div>
                      <div class="prod-stat">
                        <small>Meta</small>
                        <b>${f?.bolsas !== null && f?.bolsas !== undefined ? `${Math.floor(f.bolsas)} b.` : "—"}</b>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="prod-card-actions">
                  <a class="btn solid" href="#${esc(entry.id)}">Ver ficha</a>
                  <button class="btn btn-danger-outline" type="button" data-remove-prod="${esc(entry.id)}" data-remove-layout="${esc(lay)}">Quitar de producción</button>
                </div>
              </article>`;
          })
          .join("")}
      </section>`
    : `<section class="prod-empty">
        <div class="prod-empty-stage">${renderEmptyPlantSvg()}</div>
        <h2>Ningún SKU en producción todavía</h2>
        <p>Abre cualquier ficha de proceso y pulsa <b>"Activar en producción"</b> para monitorearla aquí en tiempo real junto a todo el equipo.</p>
        <div class="prod-empty-acts">
          <a class="btn solid" href="#cat-sopladora">Ir a Sopladora PEAD</a>
          <a class="btn" href="#cat-pet">Ir a PET</a>
        </div>
      </section>`;

  const machineRailHtml = MACHINES.map((m, idx) => {
    const active = getActiveSkuForMachine(m.layout, fichas) || activeByLayout.get(m.layout) || null;
    const cat = getCategoriaByLayout(m.layout);
    const isRunning = Boolean(active && active.id);
    return `
      <div class="prod-rail-item${isRunning ? " is-running" : ""}" style="--d:${idx * 45}ms">
        <div class="prod-rail-top">
          <span class="prod-rail-dot" aria-hidden="true"></span>
          <b class="prod-rail-name">${esc(m.maquina)}</b>
          <span class="prod-rail-state">${isRunning ? "CORRIENDO" : "DISPONIBLE"}</span>
        </div>
        ${isRunning
          ? `<a class="prod-rail-link" href="#${esc(active.id)}">SKU <b>${esc(active.sku || active.id)}</b> →</a>`
          : `<a class="prod-rail-link muted" href="#cat-${esc(cat.id)}">Elegir SKU en ${esc(cat.titulo)} →</a>`}
      </div>`;
  }).join("");

  const plannedRailHtml = plannedMachines.length
    ? `<div class="prod-planned-rail">
        <span class="pill-grp-lbl">Próximamente</span>
        ${plannedMachines
          .map((m) => `<span class="chip-mini is-planned" title="Próximamente">${esc(m.maquina)}</span>`)
          .join("")}
      </div>`
    : "";

  $("#app").innerHTML = `
    <div class="nav">
      <a class="btn" href="#">← Categorías</a>
      <span class="nav-crumb">Planta en vivo</span>
      <span class="sp"></span>
      <button class="btn ghost-line" id="btn-prod-sync" type="button">↻ Actualizar ahora</button>
    </div>

    <section class="prod-hero" aria-label="Resumen en vivo de planta">
      <div class="prod-hero-strip" aria-hidden="true"></div>
      <div class="prod-hero-main">
        <div class="prod-hero-copy">
          <span class="prod-live-kicker"><span class="live-dot-sm" aria-hidden="true"></span>PLANTA EN VIVO · SINCRONIZADO</span>
          <h1>SKUs en producción</h1>
          <p class="prod-hero-lead">Vista operativa en tiempo real con el formato activo en cada máquina. Máximo un SKU corriendo por equipo.</p>
          <div class="prod-hero-prog">
            <div class="prod-prog-track"><div class="prod-prog-fill" style="width:${pctActive}%"></div></div>
            <span>${pctActive}% de capacidad asignada (${runningCount}/${totalMachines})</span>
          </div>
        </div>
        <div class="prod-hero-visual">
          ${renderRadarSvg()}
          <div class="prod-hero-kpis">
            <div class="prod-kpi ok">
              <b>${runningCount}</b>
              <small>Corriendo</small>
            </div>
            <div class="prod-kpi">
              <b>${availableCount}</b>
              <small>Disponibles</small>
            </div>
          </div>
        </div>
      </div>
    </section>

    ${cardsHtml}

    <section class="prod-machines-sec" aria-label="Estado de máquinas">
      <div class="sec-h tight">
        <span class="tag">PARQUE HMI</span>
        <h2>Estado de máquinas</h2>
        <span class="sub">Resumen rápido por equipo operativo</span>
      </div>
      <div class="prod-machines-rail">
        ${machineRailHtml}
      </div>
      ${plannedRailHtml}
    </section>

    <footer class="app-foot">FICHAS DE PROCESO · MONITOREO EN VIVO DE PLANTA</footer>`;

  $("#app").querySelectorAll("img").forEach(bindFotoFallback);

  $("#btn-prod-sync")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Actualizando...";
    try {
      await syncEnProduccionLive(fichas);
      toast("Estado de producción actualizado");
      renderEnProduccion(fichas);
    } catch (err) {
      toast("Sin conexión; mostrando estado local");
      btn.disabled = false;
      btn.textContent = "↻ Actualizar ahora";
    }
  });

  $("#app").querySelectorAll("[data-remove-prod]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.removeProd;
      const layout = btn.dataset.removeLayout;
      const f = fichas.find((x) => x.id === id) || { id, layout, sku: id, maquina: layout.toUpperCase() };
      btn.disabled = true;
      btn.textContent = "Retirando...";
      const res = await toggleEnProduccion(f, fichas);
      const offlineNote = res && !res.synced ? " (local)" : "";
      toast(`${f.sku || id} retirado de producción${offlineNote}`);
      renderEnProduccion(fichas);
    });
  });
}
