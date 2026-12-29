// Tablero Supervisor · OEE, Paros y Mermas
import { $, esc, num, toast } from "./bloques.js";
import { getTurnoConfig } from "./turno-config.js";
import { isAuthenticated, getAuthSession, logTurnoOee } from "./nuevo-sku/sku-api.js";

const STORAGE_KEY = "fp-oee-turnos-v1";
const MAX_HISTORY = 20;

const PARO_CATEGORIAS = [
  "Cambio formato / SMED",
  "Falla mecánica / HMI",
  "Falta MP / Color",
  "Ajuste calidad",
  "Limpieza / Purga",
  "Otro"
];

const MERMA_MOTIVOS = [
  "Rebaba / corte",
  "Peso fuera rango",
  "Color / purga",
  "Cuello / fuga",
  "Arranque",
  "Otro"
];

const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

const round1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
const clampPct = (v) => (Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0);

function oeeTone(pct) {
  if (pct >= 85) return "ok";
  if (pct >= 65) return "warn";
  return "bad";
}

function oeeToneLabel(pct) {
  if (pct >= 85) return "Óptimo";
  if (pct >= 65) return "Alerta";
  return "Crítico";
}

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Calcula métricas OEE estándar (porcentajes acotados a 0..100, redondeados a 1 decimal).
 */
export function calculateOee({
  plannedMin = 0,
  downtimeMin = 0,
  idealCycleSec = 0,
  totalUnits = 0,
  scrapUnits = 0,
  cavidadesPorCiclo = 1
} = {}) {
  const planned = Math.max(0, Number(plannedMin) || 0);
  const downtime = Math.max(0, Number(downtimeMin) || 0);
  const rawRunMin = Math.max(0, planned - downtime);
  const runMin = round1(rawRunMin);

  const cycle = Math.max(0, Number(idealCycleSec) || 0);
  const cav = Math.max(1, Number(cavidadesPorCiclo) || 1);
  const total = Math.max(0, Number(totalUnits) || 0);
  const scrap = Math.max(0, Number(scrapUnits) || 0);
  const goodUnits = Math.max(0, Math.round(total - scrap));

  const dispRaw = planned > 0 ? clampPct((rawRunMin / planned) * 100) : 0;
  const runSec = rawRunMin * 60;
  const rendRaw = runSec > 0 && cycle > 0 && total > 0
    ? clampPct((((total / cav) * cycle) / runSec) * 100)
    : 0;
  const calRaw = total > 0 ? clampPct((goodUnits / total) * 100) : 0;

  const disponibilidad = round1(dispRaw);
  const rendimiento = round1(rendRaw);
  const calidad = round1(calRaw);
  const oee = round1((disponibilidad * rendimiento * calidad) / 10000);

  return { disponibilidad, rendimiento, calidad, oee, goodUnits, runMin };
}

function createEmptyCurrent(plannedMin) {
  return {
    fecha: todayIso(),
    maquina: "",
    layout: "",
    skuId: "",
    sku: "",
    plannedMin,
    idealCycleSec: 0,
    cavidades: 1,
    pesoG: 0,
    envasesPorBolsa: 0,
    totalUnits: 0,
    paros: [],
    mermas: []
  };
}

function loadStore() {
  const defaultPlanned = Math.max(30, Math.round((Number(getTurnoConfig().horas) || 7.2) * 60));
  const fallback = { current: createEmptyCurrent(defaultPlanned), history: [] };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const cur = parsed.current && typeof parsed.current === "object"
      ? {
          ...createEmptyCurrent(defaultPlanned),
          ...parsed.current,
          paros: Array.isArray(parsed.current.paros) ? parsed.current.paros : [],
          mermas: Array.isArray(parsed.current.mermas) ? parsed.current.mermas : []
        }
      : createEmptyCurrent(defaultPlanned);
    const history = Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [];
    return { current: cur, history };
  } catch (e) {
    return fallback;
  }
}

function saveStore(store) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        current: store.current,
        history: (store.history || []).slice(0, MAX_HISTORY)
      })
    );
  } catch (e) {}
}

function applyFichaDefaults(cur, ficha) {
  if (!ficha) return;
  cur.maquina = ficha.maquina || cur.maquina;
  cur.layout = ficha.layout || cur.layout;
  cur.skuId = ficha.id || "";
  cur.sku = ficha.sku || "";
  cur.idealCycleSec = ficha.ciclo !== null && ficha.ciclo > 0 ? Number(ficha.ciclo) : 0;
  const moldes = Number(ficha.moldes) > 0 ? Number(ficha.moldes) : 1;
  const cavs = Number(ficha.cavidades) > 0 ? Number(ficha.cavidades) : 1;
  cur.cavidades = Math.max(1, moldes * cavs);
  cur.pesoG = ficha.pesoG !== null && ficha.pesoG > 0 ? Number(ficha.pesoG) : 0;
  cur.envasesPorBolsa = ficha.envasesPorBolsa !== null && ficha.envasesPorBolsa > 0
    ? Number(ficha.envasesPorBolsa)
    : 0;
}

function computeTotals(cur) {
  const totalParoMin = round1(cur.paros.reduce((acc, p) => acc + Math.max(0, Number(p.min) || 0), 0));
  const totalMermaUnid = Math.round(cur.mermas.reduce((acc, m) => acc + Math.max(0, Number(m.unidades) || 0), 0));
  const oee = calculateOee({
    plannedMin: cur.plannedMin,
    downtimeMin: totalParoMin,
    idealCycleSec: cur.idealCycleSec,
    totalUnits: cur.totalUnits,
    scrapUnits: totalMermaUnid,
    cavidadesPorCiclo: cur.cavidades
  });
  const bolsasOk = cur.envasesPorBolsa > 0 ? Math.floor(oee.goodUnits / cur.envasesPorBolsa) : null;
  return { totalParoMin, totalMermaUnid, oee, bolsasOk };
}

function buildPareto(paros) {
  const totals = new Map();
  let sum = 0;
  for (const p of paros) {
    const cat = p.categoria || "Otro";
    const min = Math.max(0, Number(p.min) || 0);
    if (min <= 0) continue;
    totals.set(cat, round1((totals.get(cat) || 0) + min));
    sum += min;
  }
  const rows = [...totals.entries()]
    .map(([categoria, min]) => ({
      categoria,
      min,
      pct: sum > 0 ? round1((min / sum) * 100) : 0
    }))
    .sort((a, b) => b.min - a.min || collator.compare(a.categoria, b.categoria));
  return { rows, sum: round1(sum) };
}

function fmtPct(v) {
  return `${Number(v || 0).toFixed(1).replace(".", ",")}%`;
}

function renderKpiCard(label, value, sub) {
  const tone = oeeTone(value);
  return `
    <article class="oee-card ${tone}">
      <div class="oee-ring" style="--pct:${value}" role="img" aria-label="${esc(label)}: ${fmtPct(value)}">
        <span class="oee-val">${fmtPct(value)}</span>
      </div>
      <div class="oee-meta">
        <h3>${esc(label)}</h3>
        <span class="pill ${tone}">${oeeToneLabel(value)}</span>
        <p>${esc(sub)}</p>
      </div>
    </article>`;
}

export function renderSupervisor(fichas = []) {
  const root = $("#app");
  if (!root) return;

  const activeFichas = (fichas || []).filter((f) => f.activo !== false);
  const maquinas = [...new Set(activeFichas.map((f) => f.maquina).filter(Boolean))].sort(collator.compare);

  const store = loadStore();
  const turnoCfg = getTurnoConfig();
  let syncNotice = { type: "", text: "" };
  let isSyncing = false;

  if (!store.current.maquina && maquinas.length > 0) {
    store.current.maquina = maquinas[0];
  }
  const getMaqFichas = (maq) =>
    activeFichas
      .filter((f) => !maq || f.maquina === maq)
      .sort((a, b) => collator.compare(a.sku || "", b.sku || ""));

  if (!store.current.skuId) {
    const firstList = getMaqFichas(store.current.maquina);
    if (firstList.length > 0) applyFichaDefaults(store.current, firstList[0]);
  } else {
    const matched = activeFichas.find((f) => f.id === store.current.skuId);
    if (matched) {
      store.current.maquina = matched.maquina || store.current.maquina;
      store.current.layout = matched.layout || store.current.layout;
      if (!store.current.pesoG && matched.pesoG > 0) store.current.pesoG = Number(matched.pesoG);
      if (!store.current.envasesPorBolsa && matched.envasesPorBolsa > 0) {
        store.current.envasesPorBolsa = Number(matched.envasesPorBolsa);
      }
    }
  }
  saveStore(store);

  const wrap = document.createElement("div");
  wrap.className = "sup-wrap";
  root.innerHTML = "";
  root.appendChild(wrap);

  const updateKpisAndDerived = () => {
    const cur = store.current;
    const { totalParoMin, totalMermaUnid, oee, bolsasOk } = computeTotals(cur);

    const grid = $("#sup-oee-grid", wrap);
    if (grid) {
      grid.innerHTML = [
        renderKpiCard("OEE Global", oee.oee, "Disp × Rend × Cal"),
        renderKpiCard("Disponibilidad", oee.disponibilidad, `${num(oee.runMin)} / ${num(cur.plannedMin)} min op.`),
        renderKpiCard("Rendimiento", oee.rendimiento, cur.idealCycleSec > 0 ? `${num(cur.idealCycleSec)} s · ${cur.cavidades} cav.` : "Define ciclo ideal"),
        renderKpiCard("Calidad", oee.calidad, `${oee.goodUnits} buenas de ${Math.round(cur.totalUnits || 0)}`)
      ].join("");
    }

    const summary = $("#sup-summary-strip", wrap);
    if (summary) {
      summary.innerHTML = `
        <span><b>${num(oee.runMin)} min</b> tiempo operativo</span>
        <span><b>${num(totalParoMin)} min</b> paros</span>
        <span><b>${totalMermaUnid} unid.</b> mermas</span>
        <span><b>${oee.goodUnits} unid.</b> buenas</span>
        ${bolsasOk !== null ? `<span><b>${bolsasOk}</b> bolsas OK</span>` : ""}`;
    }

    const pareto = buildPareto(cur.paros);
    const paretoEl = $("#sup-pareto-box", wrap);
    if (paretoEl) {
      paretoEl.innerHTML = pareto.rows.length
        ? pareto.rows
            .map(
              (r) => `
              <div class="pareto-row">
                <div class="pareto-lbl">
                  <span>${esc(r.categoria)}</span>
                  <b>${num(r.min)} min (${fmtPct(r.pct)})</b>
                </div>
                <div class="pareto-track">
                  <div class="pareto-bar" style="width:${Math.max(3, r.pct)}%"></div>
                </div>
              </div>`
            )
            .join("")
        : `<p class="sup-empty">Registra un paro para visualizar el Pareto por categoría.</p>`;
    }
  };

  const draw = () => {
    const cur = store.current;
    const maqFichas = getMaqFichas(cur.maquina);
    const authed = isAuthenticated();
    const session = getAuthSession();
    const { totalParoMin, totalMermaUnid, oee, bolsasOk } = computeTotals(cur);
    const pareto = buildPareto(cur.paros);

    wrap.innerHTML = `
        <div class="nav">
          <a class="btn" href="#">← Categorías</a>
          <span class="nav-crumb">Supervisor · OEE</span>
          <span class="sp"></span>
          <span class="pill ${authed ? "ok" : "warn"}">${authed ? `Sesión: ${esc(session?.role || "activa")}` : "Solo local (sin sesión)"}</span>
        </div>

        <section class="sup-hero">
          <div>
            <span class="hero-kicker">CONTROL DE TURNO · OEE EN VIVO</span>
            <h1>Tablero Supervisor · OEE, Paros y Mermas</h1>
            <p class="lead">Registra producción real, paros y rechazos por turno. Los datos se guardan automáticamente en este equipo (últimos ${MAX_HISTORY} turnos) y pueden sincronizarse a la hoja <b>TURNOS</b>.</p>
          </div>
          <div class="sup-hero-actions">
            <button class="btn" id="sup-use-turno-cfg" type="button" data-turno-apply="1">Usar turno ${esc(turnoCfg.label)}</button>
            <button class="btn solid" id="sup-sync-btn" type="button" data-sync-sheets="1"${isSyncing ? " disabled" : ""}>${isSyncing ? "Sincronizando..." : "Sincronizar turno a Sheets"}</button>
            <button class="btn" id="sup-close-btn" type="button" data-close-shift="1">Cerrar y guardar turno en historial</button>
          </div>
        </section>

        ${syncNotice.text ? `<div class="sup-notice ${esc(syncNotice.type)}" role="status" aria-live="polite">${esc(syncNotice.text)}</div>` : ""}

        <section class="sup-panel" aria-label="Parámetros del turno">
          <div class="sec-h tight">
            <span class="tag">TURNO</span>
            <h2>Selección de máquina, SKU y producción</h2>
            <span class="sub">Al elegir SKU se prellenan ciclo ideal y cavidades</span>
          </div>
          <div class="sup-form-row">
            <label class="sup-field">
              <span>Fecha</span>
              <input id="sup-fecha" type="date" value="${esc(cur.fecha)}">
            </label>
            <label class="sup-field">
              <span>Máquina</span>
              <select id="sup-maquina">
                ${maquinas.length
                  ? maquinas.map((m) => `<option value="${esc(m)}"${m === cur.maquina ? " selected" : ""}>${esc(m)}</option>`).join("")
                  : `<option value="">Sin máquinas</option>`}
              </select>
            </label>
            <label class="sup-field">
              <span>SKU</span>
              <select id="sup-sku">
                <option value="">— Selecciona SKU —</option>
                ${maqFichas
                  .map(
                    (f) => `<option value="${esc(f.id)}"${f.id === cur.skuId ? " selected" : ""}>${esc(f.sku)}${f.desc ? ` · ${esc(f.desc.slice(0, 32))}` : ""}</option>`
                  )
                  .join("")}
              </select>
            </label>
            <label class="sup-field">
              <span>Duración turno (min)</span>
              <input id="sup-planned" type="number" min="1" max="1440" step="1" value="${esc(cur.plannedMin)}">
            </label>
            <label class="sup-field">
              <span>Ciclo ideal (s)</span>
              <input id="sup-ciclo" type="number" min="0" step="0.1" value="${esc(cur.idealCycleSec || "")}" placeholder="Ej. 18.5">
            </label>
            <label class="sup-field">
              <span>Cavidades / ciclo</span>
              <input id="sup-cav" type="number" min="1" step="1" value="${esc(cur.cavidades || 1)}">
            </label>
            <label class="sup-field">
              <span>Total producido (unid.)</span>
              <input id="sup-total" type="number" min="0" step="1" inputmode="numeric" value="${esc(cur.totalUnits || "")}" placeholder="Ej. 1200">
            </label>
          </div>
          <div class="sup-summary-strip" id="sup-summary-strip" aria-live="polite">
            <span><b>${num(oee.runMin)} min</b> tiempo operativo</span>
            <span><b>${num(totalParoMin)} min</b> paros</span>
            <span><b>${totalMermaUnid} unid.</b> mermas</span>
            <span><b>${oee.goodUnits} unid.</b> buenas</span>
            ${bolsasOk !== null ? `<span><b>${bolsasOk}</b> bolsas OK</span>` : ""}
          </div>
        </section>

        <section class="oee-grid" id="sup-oee-grid" aria-label="Indicadores OEE">
          ${renderKpiCard("OEE Global", oee.oee, "Disp × Rend × Cal")}
          ${renderKpiCard("Disponibilidad", oee.disponibilidad, `${num(oee.runMin)} / ${num(cur.plannedMin)} min op.`)}
          ${renderKpiCard("Rendimiento", oee.rendimiento, cur.idealCycleSec > 0 ? `${num(cur.idealCycleSec)} s · ${cur.cavidades} cav.` : "Define ciclo ideal")}
          ${renderKpiCard("Calidad", oee.calidad, `${oee.goodUnits} buenas de ${Math.round(cur.totalUnits || 0)}`)}
        </section>

        <div class="sup-split">
          <section class="sup-panel" aria-label="Registro rápido de paros">
            <div class="sec-h tight">
              <span class="tag">PAROS</span>
              <h2>Registro rápido de Paros</h2>
              <span class="sub">Total acumulado: ${num(totalParoMin)} min</span>
            </div>
            <form class="sup-form-row" id="sup-paro-form">
              <label class="sup-field">
                <span>Categoría</span>
                <select id="sup-paro-cat" required>
                  ${PARO_CATEGORIAS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
                </select>
              </label>
              <label class="sup-field">
                <span>Minutos</span>
                <input id="sup-paro-min" type="number" min="1" step="0.5" placeholder="Ej. 15" required>
              </label>
              <label class="sup-field sup-field-grow">
                <span>Nota</span>
                <input id="sup-paro-nota" type="text" maxlength="200" placeholder="Detalle opcional">
              </label>
              <button class="btn solid" type="submit">+ Registrar paro</button>
            </form>

            <div class="sup-log-list" aria-label="Lista de paros registrados">
              ${cur.paros.length
                ? cur.paros
                    .map(
                      (p) => `
                      <div class="sup-log-item">
                        <div class="sup-log-main">
                          <b>${esc(p.categoria)}</b>
                          <span class="mono-cell">${num(p.min)} min</span>
                          ${p.nota ? `<small>${esc(p.nota)}</small>` : ""}
                        </div>
                        <button class="btn-mini ghost" type="button" data-del-paro="${esc(p.id)}" aria-label="Eliminar paro">Eliminar</button>
                      </div>`
                    )
                    .join("")
                : `<p class="sup-empty">Sin paros registrados en este turno.</p>`}
            </div>

            <div class="sup-pareto">
              <h3>Pareto de Paros</h3>
              <div id="sup-pareto-box">
                ${pareto.rows.length
                  ? pareto.rows
                      .map(
                        (r) => `
                        <div class="pareto-row">
                          <div class="pareto-lbl">
                            <span>${esc(r.categoria)}</span>
                            <b>${num(r.min)} min (${fmtPct(r.pct)})</b>
                          </div>
                          <div class="pareto-track">
                            <div class="pareto-bar" style="width:${Math.max(3, r.pct)}%"></div>
                          </div>
                        </div>`
                      )
                      .join("")
                  : `<p class="sup-empty">Registra un paro para visualizar el Pareto por categoría.</p>`}
              </div>
            </div>
          </section>

          <section class="sup-panel" aria-label="Registro rápido de mermas y rechazos">
            <div class="sec-h tight">
              <span class="tag">MERMAS</span>
              <h2>Registro rápido de Mermas / Rechazos</h2>
              <span class="sub">Total acumulado: ${totalMermaUnid} unid.${cur.pesoG > 0 ? ` · 1 unid. = ${num(cur.pesoG)} g` : ""}</span>
            </div>
            <form class="sup-form-row" id="sup-merma-form">
              <label class="sup-field">
                <span>Motivo</span>
                <select id="sup-merma-motivo" required>
                  ${MERMA_MOTIVOS.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("")}
                </select>
              </label>
              <label class="sup-field">
                <span>Cantidad</span>
                <input id="sup-merma-val" type="number" min="0.01" step="any" placeholder="Ej. 12" required>
              </label>
              <label class="sup-field">
                <span>Unidad</span>
                <select id="sup-merma-unit">
                  <option value="unid">Unidades</option>
                  <option value="kg"${cur.pesoG > 0 ? "" : " disabled"}>kg${cur.pesoG > 0 ? ` (${num(cur.pesoG)} g/u)` : " (sin peso)"}</option>
                </select>
              </label>
              <label class="sup-field sup-field-grow">
                <span>Nota</span>
                <input id="sup-merma-nota" type="text" maxlength="200" placeholder="Detalle opcional">
              </label>
              <button class="btn solid" type="submit">+ Registrar merma</button>
            </form>

            <div class="sup-log-list" aria-label="Lista de mermas registradas">
              ${cur.mermas.length
                ? cur.mermas
                    .map(
                      (m) => `
                      <div class="sup-log-item">
                        <div class="sup-log-main">
                          <b>${esc(m.motivo)}</b>
                          <span class="mono-cell">${m.unidades} unid.${m.inputUnit === "kg" ? ` (${num(m.inputVal)} kg)` : ""}</span>
                          ${m.nota ? `<small>${esc(m.nota)}</small>` : ""}
                        </div>
                        <button class="btn-mini ghost" type="button" data-del-merma="${esc(m.id)}" aria-label="Eliminar merma">Eliminar</button>
                      </div>`
                    )
                    .join("")
                : `<p class="sup-empty">Sin mermas registradas en este turno.</p>`}
            </div>
          </section>
        </div>

        <section class="sup-panel sup-history" aria-label="Historial de turnos cerrados">
          <div class="sec-h tight">
            <span class="tag">HISTORIAL</span>
            <h2>Últimos turnos cerrados (${store.history.length} / ${MAX_HISTORY})</h2>
            <span class="sub">Almacenado localmente en este dispositivo</span>
          </div>
          ${store.history.length
            ? `<div class="sup-log-list">
                ${store.history
                  .map(
                    (h) => `
                    <div class="sup-log-item">
                      <div class="sup-log-main">
                        <b>${esc(h.fecha)} · ${esc(h.maquina || "—")} · ${esc(h.sku || "Sin SKU")}</b>
                        <span class="pill ${oeeTone(h.oee)}">OEE ${fmtPct(h.oee)}</span>
                        <small>Disp ${fmtPct(h.disponibilidad)} · Rend ${fmtPct(h.rendimiento)} · Cal ${fmtPct(h.calidad)} · Paros ${num(h.paroMin)} min · Mermas ${h.mermaUnid} u. · OK ${h.goodUnits} u.${h.synced ? " · Sincronizado" : ""}</small>
                      </div>
                      <button class="btn-mini ghost" type="button" data-del-hist="${esc(h.id)}" aria-label="Eliminar registro">Quitar</button>
                    </div>`
                  )
                  .join("")}
              </div>`
            : `<p class="sup-empty">Todavía no has cerrado turnos en este dispositivo.</p>`}
        </section>`;
  };

  // Delegación de eventos sobre el contenedor de supervisor (se libera solo al cambiar de vista)
  const onClick = async (e) => {
    if (e.target.closest("[data-turno-apply]")) {
      const cfg = getTurnoConfig();
      store.current.plannedMin = Math.max(30, Math.round((Number(cfg.horas) || 7.2) * 60));
      saveStore(store);
      draw();
      toast(`Duración de turno actualizada a ${store.current.plannedMin} min`);
      return;
    }

    const delParo = e.target.closest("[data-del-paro]");
    if (delParo) {
      const id = delParo.dataset.delParo;
      store.current.paros = store.current.paros.filter((p) => p.id !== id);
      saveStore(store);
      draw();
      return;
    }

    const delMerma = e.target.closest("[data-del-merma]");
    if (delMerma) {
      const id = delMerma.dataset.delMerma;
      store.current.mermas = store.current.mermas.filter((m) => m.id !== id);
      saveStore(store);
      draw();
      return;
    }

    const delHist = e.target.closest("[data-del-hist]");
    if (delHist) {
      const id = delHist.dataset.delHist;
      store.history = store.history.filter((h) => h.id !== id);
      saveStore(store);
      draw();
      return;
    }

    if (e.target.closest("[data-close-shift]")) {
      const cur = store.current;
      const { totalParoMin, totalMermaUnid, oee, bolsasOk } = computeTotals(cur);
      const snapshot = {
        id: uid(),
        closedAt: new Date().toISOString(),
        fecha: cur.fecha,
        maquina: cur.maquina,
        layout: cur.layout,
        sku: cur.sku,
        plannedMin: cur.plannedMin,
        totalUnits: Math.round(cur.totalUnits || 0),
        goodUnits: oee.goodUnits,
        paroMin: totalParoMin,
        mermaUnid: totalMermaUnid,
        bolsasOk,
        disponibilidad: oee.disponibilidad,
        rendimiento: oee.rendimiento,
        calidad: oee.calidad,
        oee: oee.oee,
        paros: cur.paros.slice(),
        mermas: cur.mermas.slice(),
        synced: false
      };
      store.history = [snapshot, ...store.history].slice(0, MAX_HISTORY);
      store.current.totalUnits = 0;
      store.current.paros = [];
      store.current.mermas = [];
      syncNotice = { type: "ok", text: `Turno ${snapshot.fecha} guardado en el historial local (${store.history.length}/${MAX_HISTORY}).` };
      saveStore(store);
      draw();
      toast("Turno cerrado y guardado en historial");
      return;
    }

    if (e.target.closest("[data-sync-sheets]")) {
      if (!isAuthenticated()) {
        syncNotice = {
          type: "warn",
          text: "Inicia sesión con tu PIN (admin, supervisor o molinero) desde \"+ Agregar SKU\" o \"Editar\" en cualquier ficha antes de sincronizar a Google Sheets."
        };
        draw();
        toast("Inicia sesión con tu PIN para sincronizar el turno");
        return;
      }

      const cur = store.current;
      const { totalParoMin, totalMermaUnid, oee, bolsasOk } = computeTotals(cur);
      const payload = {
        fecha: cur.fecha,
        turno_horas: round1(cur.plannedMin / 60),
        maquina: cur.maquina,
        layout: cur.layout,
        sku: cur.sku,
        disponibilidad_pct: oee.disponibilidad,
        rendimiento_pct: oee.rendimiento,
        calidad_pct: oee.calidad,
        oee_pct: oee.oee,
        paro_min: totalParoMin,
        merma_unid: totalMermaUnid,
        bolsas_ok: bolsasOk ?? 0,
        detalle_json: JSON.stringify({
          paros: cur.paros,
          mermas: cur.mermas,
          totalUnits: Math.round(cur.totalUnits || 0),
          goodUnits: oee.goodUnits,
          idealCycleSec: cur.idealCycleSec,
          cavidades: cur.cavidades
        })
      };

      isSyncing = true;
      syncNotice = { type: "", text: "" };
      draw();
      try {
        const res = await logTurnoOee(payload);
        if (res && res.ok) {
          syncNotice = { type: "ok", text: "Turno sincronizado correctamente en la hoja TURNOS de Google Sheets." };
          toast("Turno sincronizado a Sheets");
        } else {
          syncNotice = { type: "bad", text: (res && res.message) || "No se pudo sincronizar el turno. Verifica tu sesión y Apps Script v3.0." };
          toast("Error al sincronizar turno");
        }
      } catch (err) {
        syncNotice = { type: "bad", text: `Error de red al sincronizar turno: ${err?.message || err}` };
        toast("Sin conexión con Google Sheets");
      } finally {
        isSyncing = false;
        draw();
      }
    }
  };

  const onChange = (e) => {
    const id = e.target.id;
    if (id === "sup-fecha") {
      store.current.fecha = e.target.value || todayIso();
      saveStore(store);
    } else if (id === "sup-maquina") {
      store.current.maquina = e.target.value;
      const list = getMaqFichas(store.current.maquina);
      if (list.length > 0) applyFichaDefaults(store.current, list[0]);
      else {
        store.current.skuId = "";
        store.current.sku = "";
        store.current.layout = "";
      }
      saveStore(store);
      draw();
    } else if (id === "sup-sku") {
      const f = activeFichas.find((x) => x.id === e.target.value);
      if (f) applyFichaDefaults(store.current, f);
      else {
        store.current.skuId = "";
        store.current.sku = "";
        store.current.pesoG = 0;
        store.current.envasesPorBolsa = 0;
      }
      saveStore(store);
      draw();
    }
  };

  const onInput = (e) => {
    const id = e.target.id;
    if (id === "sup-planned") {
      store.current.plannedMin = Math.max(1, Number(e.target.value) || 0);
    } else if (id === "sup-ciclo") {
      store.current.idealCycleSec = Math.max(0, Number(e.target.value) || 0);
    } else if (id === "sup-cav") {
      store.current.cavidades = Math.max(1, Math.round(Number(e.target.value) || 1));
    } else if (id === "sup-total") {
      store.current.totalUnits = Math.max(0, Math.round(Number(e.target.value) || 0));
    } else {
      return;
    }
    saveStore(store);
    updateKpisAndDerived();
  };

  const onSubmit = (e) => {
    if (e.target.id === "sup-paro-form") {
      e.preventDefault();
      const cat = $("#sup-paro-cat", wrap)?.value || "Otro";
      const min = Number($("#sup-paro-min", wrap)?.value);
      const nota = ($("#sup-paro-nota", wrap)?.value || "").trim();
      if (!Number.isFinite(min) || min <= 0) {
        toast("Ingresa una duración de paro válida (> 0 min)");
        return;
      }
      store.current.paros.unshift({ id: uid(), categoria: cat, min: round1(min), nota });
      saveStore(store);
      draw();
      toast(`Paro registrado: ${cat} (${num(round1(min))} min)`);
      return;
    }

    if (e.target.id === "sup-merma-form") {
      e.preventDefault();
      const motivo = $("#sup-merma-motivo", wrap)?.value || "Otro";
      const rawVal = Number($("#sup-merma-val", wrap)?.value);
      const unit = $("#sup-merma-unit", wrap)?.value || "unid";
      const nota = ($("#sup-merma-nota", wrap)?.value || "").trim();
      if (!Number.isFinite(rawVal) || rawVal <= 0) {
        toast("Ingresa una cantidad de merma válida (> 0)");
        return;
      }
      let unidades = Math.round(rawVal);
      if (unit === "kg") {
        if (!(store.current.pesoG > 0)) {
          toast("El SKU no tiene peso (g) definido para convertir kg");
          return;
        }
        unidades = Math.max(1, Math.round((rawVal * 1000) / store.current.pesoG));
      }
      store.current.mermas.unshift({
        id: uid(),
        motivo,
        unidades,
        inputVal: rawVal,
        inputUnit: unit,
        nota
      });
      saveStore(store);
      draw();
      toast(`Merma registrada: ${unidades} unid. (${motivo})`);
    }
  };

  wrap.addEventListener("click", onClick);
  wrap.addEventListener("change", onChange);
  wrap.addEventListener("input", onInput);
  wrap.addEventListener("submit", onSubmit);

  draw();
}
