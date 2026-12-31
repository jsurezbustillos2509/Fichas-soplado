// Panel Supervisor · Eficiencia y Producción Multi-Máquina
import { $, esc, num, n1, stats, toast, fotoImgHtml, bindFotoFallback } from "./bloques.js";
import { getTurnoConfig } from "./turno-config.js";
import { getAllActiveSkus } from "./smed.js";
import { openModal, closeModal } from "./modal.js";
import {
  SUPERVISORES,
  getActiveSupervisor,
  isSupervisorSelected,
  formatSupervisorLabel,
  openTurnoSelectorModal
} from "./turno-supervisor.js";
import {
  authenticatePin,
  getAuthSession,
  isAuthenticated,
  fetchTurnosLive,
  saveSupervisorProduccionBatch
} from "./nuevo-sku/sku-api.js";

const HISTORY_KEY = "fp-sup-turnos-v2";
const DRAFT_KEY = "fp-sup-draft-v2";
const MAX_HISTORY = 40;

const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

const round1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
const clampPct = (v) => (Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0);

function effTone(pct) {
  if (pct >= 85) return "ok";
  if (pct >= 65) return "warn";
  return "bad";
}

function effToneLabel(pct) {
  if (pct >= 85) return "Óptimo";
  if (pct >= 65) return "Alerta";
  return "Bajo";
}

function fmtPct(v) {
  return `${Number(v || 0).toFixed(1).replace(".", ",")}%`;
}

function fmtInt(v) {
  return Math.round(Number(v) || 0).toLocaleString("es-ES");
}

function fmtDelta(v) {
  const n = Math.round(Number(v) || 0);
  if (n > 0) return `+${n.toLocaleString("es-ES")}`;
  if (n < 0) return `−${Math.abs(n).toLocaleString("es-ES")}`;
  return "0";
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
 * Conservado intacto para compatibilidad y tests unitarios.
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

/**
 * Calcula eficiencia de producción en bolsas vs. meta estándar del turno.
 */
export function calculateEficienciaBolsas({
  bolsasHechas = 0,
  metaBolsas = 0,
  envasesPorBolsa = 0,
  pesoG = 0,
  horasTurno = 7.2
} = {}) {
  const hechas = Math.max(0, Math.round(Number(bolsasHechas) || 0));
  const meta = Math.max(0, Math.round(Number(metaBolsas) || 0));
  const epb = Math.max(0, Number(envasesPorBolsa) || 0);
  const peso = Math.max(0, Number(pesoG) || 0);
  const hrs = Math.max(0, Number(horasTurno) || 0);

  const deltaBolsas = hechas - meta;
  const eficienciaPct = meta > 0 ? round1((hechas / meta) * 100) : 0;
  const envases = epb > 0 ? Math.round(hechas * epb) : 0;
  const kgEst = envases > 0 && peso > 0 ? round1((envases * peso) / 1000) : 0;
  const bolsasHora = hrs > 0 ? round1(hechas / hrs) : 0;

  return {
    bolsasHechas: hechas,
    metaBolsas: meta,
    deltaBolsas,
    eficienciaPct,
    envases,
    kgEst,
    bolsasHora
  };
}

function getMetaBolsasForFicha(ficha, horasTurno) {
  if (!ficha) return 0;
  const esBolsasHora = String(ficha.bolsasPeriodo || "").toUpperCase().includes("HORA");
  if (ficha.bolsas !== null && Number(ficha.bolsas) > 0) {
    return Math.max(0, Math.floor(esBolsasHora ? Number(ficha.bolsas) * horasTurno : Number(ficha.bolsas)));
  }
  const s = stats(ficha);
  if (ficha.envasesPorBolsa > 0 && s.teorico > 0) {
    return Math.max(0, Math.floor((s.teorico * horasTurno) / Number(ficha.envasesPorBolsa)));
  }
  return 0;
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveDraft(draft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft || {}));
  } catch (e) {}
}

function loadLocalHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY) : [];
  } catch (e) {
    return [];
  }
}

function saveLocalHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify((list || []).slice(0, MAX_HISTORY)));
  } catch (e) {}
}

function parseJsonSafe(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function normalizeRemoteTurno(t) {
  if (!t || typeof t !== "object") return null;
  const det = parseJsonSafe(t.detalle_json) || {};
  const supervisor = String(t.supervisor || det.supervisor || "").trim();
  const bolsasOk = Number(t.bolsas_ok ?? det.bolsas_ok ?? 0) || 0;
  const bolsasMeta = Number(t.bolsas_meta ?? det.bolsas_meta ?? 0) || 0;
  const efRaw = t.eficiencia_pct ?? det.eficiencia_pct ?? t.oee_pct;
  const eficienciaPct = Number.isFinite(Number(efRaw))
    ? round1(Number(efRaw))
    : (bolsasMeta > 0 ? round1((bolsasOk / bolsasMeta) * 100) : 0);
  const fecha = String(t.fecha || "").slice(0, 10) || todayIso();
  const maquina = String(t.maquina || "").trim();
  const sku = String(t.sku || "").trim();
  const layout = String(t.layout || "").trim();
  return {
    id: t.id || `${fecha}|${supervisor}|${maquina}|${sku}|${bolsasOk}`,
    fecha,
    supervisor: supervisor || "—",
    maquina,
    layout,
    sku,
    bolsas_ok: Math.round(bolsasOk),
    bolsas_meta: Math.round(bolsasMeta),
    eficiencia_pct: eficienciaPct,
    source: "remote",
    timestamp: t.timestamp || ""
  };
}

function mergeHistory(localList, remoteList) {
  const seen = new Set();
  const merged = [];

  const pushUnique = (item) => {
    if (!item) return;
    const key = [
      String(item.fecha || "").slice(0, 10),
      String(item.supervisor || "").toLowerCase(),
      String(item.maquina || "").toLowerCase(),
      String(item.sku || "").toLowerCase(),
      Math.round(Number(item.bolsas_ok) || 0),
      Math.round(Number(item.bolsas_meta) || 0)
    ].join("|");
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  };

  for (const r of remoteList || []) pushUnique(r);
  for (const l of localList || []) pushUnique(l);

  merged.sort((a, b) => {
    const da = String(a.fecha || "");
    const db = String(b.fecha || "");
    if (da !== db) return db.localeCompare(da);
    const ta = String(a.timestamp || a.closedAt || "");
    const tb = String(b.timestamp || b.closedAt || "");
    return tb.localeCompare(ta);
  });

  return merged.slice(0, MAX_HISTORY);
}

function hasSupervisorPinSession() {
  if (!isAuthenticated()) return false;
  const session = getAuthSession();
  const role = String(session?.role || "").toLowerCase();
  return role === "supervisor" || role === "admin";
}

function openSupervisorPinModal(onAuthed) {
  const ov = openModal({
    id: "sup-pin-modal",
    container: "#ovbox",
    backdropSelector: "#sup-pin-ov",
    initialFocus: "#sup-pin-input",
    html: `
      <div class="ov sup-pin-ov" id="sup-pin-ov" role="dialog" aria-modal="true" aria-labelledby="sup-pin-title">
        <div class="ovin sup-pin-card">
          <div class="turno-sup-head">
            <div>
              <span class="sk-tag">AUTORIZACIÓN</span>
              <h3 id="sup-pin-title">PIN de Supervisor</h3>
              <p class="turno-sup-sub">Ingresa tu PIN de supervisor o administrador para guardar la producción en Google Sheets.</p>
            </div>
            <button class="btn ghost crono-close" id="sup-pin-x" type="button" aria-label="Cerrar">✕</button>
          </div>
          <form id="sup-pin-form" class="sup-pin-form">
            <label class="sup-field">
              <span>PIN</span>
              <input id="sup-pin-input" type="password" inputmode="numeric" autocomplete="current-password" placeholder="••••" required>
            </label>
            <p class="sup-pin-err" id="sup-pin-err" hidden role="alert"></p>
            <div class="sup-pin-acts">
              <button class="btn ghost" id="sup-pin-cancel" type="button">Cancelar</button>
              <button class="btn solid" id="sup-pin-submit" type="submit">Validar y guardar</button>
            </div>
          </form>
        </div>
      </div>`
  });

  if (!ov) return;
  const form = $("#sup-pin-form", ov);
  const input = $("#sup-pin-input", ov);
  const errEl = $("#sup-pin-err", ov);
  const submitBtn = $("#sup-pin-submit", ov);

  const close = () => closeModal("sup-pin-modal");
  $("#sup-pin-x", ov)?.addEventListener("click", close);
  $("#sup-pin-cancel", ov)?.addEventListener("click", close);

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = String(input?.value || "").trim();
    if (!pin) return;
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = "";
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Verificando...";
    }
    try {
      const res = await authenticatePin(pin);
      if (!res || !res.ok) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = res?.message || "PIN incorrecto.";
        }
        input?.focus();
        input?.select();
        return;
      }
      const role = String(res.role || "").toLowerCase();
      if (role !== "supervisor" && role !== "admin") {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = "Este PIN no tiene permisos de supervisor.";
        }
        return;
      }
      closeModal("sup-pin-modal", { force: true });
      if (typeof onAuthed === "function") onAuthed();
    } catch (err) {
      if (errEl) {
        errEl.hidden = false;
        errEl.textContent = err?.message || "Error al validar PIN.";
      }
    } finally {
      if (submitBtn && submitBtn.isConnected) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Validar y guardar";
      }
    }
  });
}

export function renderSupervisor(fichas = []) {
  const root = $("#app");
  if (!root) return;

  const allFichas = Array.isArray(fichas) ? fichas : [];
  const fichaById = new Map(allFichas.filter(Boolean).map((f) => [String(f.id), f]));
  const turnoCfg = getTurnoConfig();
  const horasTurno = Number(turnoCfg.horas) || 7.2;

  const activeItems = getAllActiveSkus(allFichas)
    .map((entry) => {
      const ficha = entry.ficha || fichaById.get(String(entry.id)) || null;
      const metaBolsas = getMetaBolsasForFicha(ficha, horasTurno);
      const envasesPorBolsa = ficha && Number(ficha.envasesPorBolsa) > 0 ? Number(ficha.envasesPorBolsa) : 0;
      const pesoG = ficha && Number(ficha.pesoG) > 0 ? Number(ficha.pesoG) : 0;
      return {
        id: String(entry.id),
        layout: String(entry.layout || ficha?.layout || "").toLowerCase(),
        maquina: String(entry.maquina || ficha?.maquina || entry.layout || ""),
        sku: String(entry.sku || ficha?.sku || ""),
        desc: String(entry.desc || ficha?.desc || ""),
        foto: ficha?.foto || "",
        fotoFallback: ficha?.fotoFallback || "",
        ficha,
        metaBolsas,
        envasesPorBolsa,
        pesoG
      };
    })
    .sort((a, b) => collator.compare(a.maquina, b.maquina));

  const draft = loadDraft();
  const getValForItem = (item) => {
    const raw = draft[item.id];
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  let filterSup = "Todos";
  let fecha = todayIso();
  let isSaving = false;
  let notice = { type: "", text: "" };
  let localHistory = loadLocalHistory();
  let remoteHistory = [];
  let loadingRemote = true;

  const wrap = document.createElement("div");
  wrap.className = "sup-wrap";
  root.innerHTML = "";
  root.appendChild(wrap);

  const computeGlobal = () => {
    let totalHechas = 0;
    let totalMeta = 0;
    let totalEnvases = 0;
    let totalKg = 0;
    let loadedCount = 0;

    for (const item of activeItems) {
      const hechas = getValForItem(item);
      if (hechas > 0) loadedCount += 1;
      const metrics = calculateEficienciaBolsas({
        bolsasHechas: hechas,
        metaBolsas: item.metaBolsas,
        envasesPorBolsa: item.envasesPorBolsa,
        pesoG: item.pesoG,
        horasTurno
      });
      totalHechas += metrics.bolsasHechas;
      totalMeta += metrics.metaBolsas;
      totalEnvases += metrics.envases;
      totalKg += metrics.kgEst;
    }

    const globalEff = totalMeta > 0 ? round1((totalHechas / totalMeta) * 100) : 0;
    const globalDelta = totalHechas - totalMeta;
    return {
      totalHechas,
      totalMeta,
      globalDelta,
      globalEff,
      totalEnvases,
      totalKg: round1(totalKg),
      loadedCount
    };
  };

  const renderGlobalKpisHtml = () => {
    const g = computeGlobal();
    const tone = g.totalMeta > 0 ? effTone(g.globalEff) : "warn";
    const ringPct = clampPct(g.globalEff);
    return `
      <article class="oee-card sup-kpi-main ${tone}">
        <div class="oee-ring" style="--pct:${ringPct}" role="img" aria-label="Eficiencia global: ${fmtPct(g.globalEff)}">
          <span class="oee-val">${fmtPct(g.globalEff)}</span>
        </div>
        <div class="oee-meta">
          <h3>Eficiencia global</h3>
          <span class="pill ${tone}">${g.totalMeta > 0 ? effToneLabel(g.globalEff) : "Sin meta"}</span>
          <p>${activeItems.length} ${activeItems.length === 1 ? "máquina activa" : "máquinas activas"} en prod.</p>
        </div>
      </article>
      <article class="sup-kpi-tile">
        <span class="sup-kpi-lbl">Bolsas hechas / Meta</span>
        <div class="sup-kpi-val">${fmtInt(g.totalHechas)} <small>/ ${fmtInt(g.totalMeta)}</small></div>
        <span class="sup-kpi-sub ${g.globalDelta >= 0 ? "is-pos" : "is-neg"}">Δ ${fmtDelta(g.globalDelta)} bolsas</span>
      </article>
      <article class="sup-kpi-tile">
        <span class="sup-kpi-lbl">Envases estimados</span>
        <div class="sup-kpi-val">${fmtInt(g.totalEnvases)}</div>
        <span class="sup-kpi-sub">según env./bolsa del SKU</span>
      </article>
      <article class="sup-kpi-tile">
        <span class="sup-kpi-lbl">Kg estimados</span>
        <div class="sup-kpi-val">${n1(g.totalKg)} <small>kg</small></div>
        <span class="sup-kpi-sub">peso neto proyectado</span>
      </article>`;
  };

  const updateGlobalAndCardLive = (itemId) => {
    const kpiGrid = $("#sup-kpi-grid", wrap);
    if (kpiGrid) {
      kpiGrid.innerHTML = renderGlobalKpisHtml();
    }

    const item = activeItems.find((x) => x.id === itemId);
    if (item) {
      const card = wrap.querySelector(`[data-mm-card="${CSS.escape(item.id)}"]`);
      if (card) {
        const hechas = getValForItem(item);
        const m = calculateEficienciaBolsas({
          bolsasHechas: hechas,
          metaBolsas: item.metaBolsas,
          envasesPorBolsa: item.envasesPorBolsa,
          pesoG: item.pesoG,
          horasTurno
        });
        const tone = m.metaBolsas > 0 ? effTone(m.eficienciaPct) : "warn";
        const pill = card.querySelector("[data-mm-eff-pill]");
        if (pill) {
          pill.className = `pill ${tone}`;
          pill.textContent = m.metaBolsas > 0 ? fmtPct(m.eficienciaPct) : "Sin meta";
        }
        const bar = card.querySelector("[data-mm-eff-bar]");
        if (bar) {
          bar.className = `sup-eff-fill ${tone}`;
          bar.style.width = `${clampPct(m.eficienciaPct)}%`;
        }
        const deltaEl = card.querySelector("[data-mm-delta]");
        if (deltaEl) deltaEl.textContent = `${fmtDelta(m.deltaBolsas)} bolsas`;
        const envEl = card.querySelector("[data-mm-env]");
        if (envEl) envEl.textContent = `${fmtInt(m.envases)} env.`;
        const kgEl = card.querySelector("[data-mm-kg]");
        if (kgEl) kgEl.textContent = `${n1(m.kgEst)} kg`;
        card.classList.toggle("is-loaded", hechas > 0);
      }
    }

    const saveHint = $("#sup-save-hint", wrap);
    if (saveHint) {
      const count = activeItems.filter((x) => getValForItem(x) > 0).length;
      saveHint.textContent = count > 0
        ? `${count} ${count === 1 ? "máquina lista" : "máquinas listas"} para guardar`
        : "Carga bolsas en al menos una máquina";
    }
  };

  const renderHistoryInner = () => {
    const merged = mergeHistory(localHistory, remoteHistory);
    const filtered = filterSup === "Todos"
      ? merged
      : merged.filter((r) => String(r.supervisor || "").toLowerCase() === filterSup.toLowerCase());

    if (!filtered.length) {
      if (loadingRemote) {
        return `<p class="sup-empty">Cargando historial desde Google Sheets...</p>`;
      }
      return `<p class="sup-empty">${filterSup === "Todos" ? "Aún no hay registros de producción guardados." : `Sin registros para ${esc(filterSup)}.`}</p>`;
    }

    return `
      <div class="sup-hist-table-wrap">
        <table class="sup-hist-table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Supervisor</th>
              <th>Máquina</th>
              <th>SKU</th>
              <th>Bolsas / Meta</th>
              <th>Eficiencia</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((h) => {
                const tone = effTone(h.eficiencia_pct);
                return `
                  <tr>
                    <td class="mono-cell">${esc(h.fecha)}</td>
                    <td><span class="sup-hist-sup">${esc(h.supervisor || "—")}</span></td>
                    <td><b>${esc(h.maquina || "—")}</b></td>
                    <td class="mono-cell">${esc(h.sku || "—")}</td>
                    <td class="mono-cell">${fmtInt(h.bolsas_ok)} / ${fmtInt(h.bolsas_meta)}</td>
                    <td><span class="pill ${tone}">${fmtPct(h.eficiencia_pct)}</span></td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`;
  };

  const draw = () => {
    const sup = getActiveSupervisor();
    const isSup = isSupervisorSelected();
    const supLabel = isSup ? sup : "Solo consulta / Operador";
    const authed = hasSupervisorPinSession();
    const loadedCount = activeItems.filter((x) => getValForItem(x) > 0).length;

    const cardsHtml = activeItems.length
      ? `<div class="sup-mm-grid">
          ${activeItems
            .map((item, idx) => {
              const hechas = getValForItem(item);
              const m = calculateEficienciaBolsas({
                bolsasHechas: hechas,
                metaBolsas: item.metaBolsas,
                envasesPorBolsa: item.envasesPorBolsa,
                pesoG: item.pesoG,
                horasTurno
              });
              const tone = m.metaBolsas > 0 ? effTone(m.eficienciaPct) : "warn";
              const thumbHtml = item.foto
                ? fotoImgHtml({ foto: item.foto, fotoFallback: item.fotoFallback, sku: item.sku, desc: item.desc }, { thumb: true, eager: true })
                : `<span>S/F</span>`;
              return `
                <article class="sup-mm-card${hechas > 0 ? " is-loaded" : ""}" data-mm-card="${esc(item.id)}" style="--d:${idx * 45}ms">
                  <div class="sup-mm-head">
                    <div class="sup-mm-thumb${item.foto ? "" : " ph-empty"}">${thumbHtml}</div>
                    <div class="sup-mm-info">
                      <div class="sup-mm-badges">
                        <span class="chip plate-chip">${esc(item.maquina)}</span>
                        <span class="pill ${tone}" data-mm-eff-pill>${m.metaBolsas > 0 ? fmtPct(m.eficienciaPct) : "Sin meta"}</span>
                      </div>
                      <h3 class="sup-mm-sku">${esc(item.sku)}</h3>
                      <p class="sup-mm-desc">${esc(item.desc || "Envase en producción")}</p>
                      <span class="sup-mm-meta-lbl">Meta estándar (${n1(horasTurno)} h): <b>${item.metaBolsas > 0 ? `${fmtInt(item.metaBolsas)} bolsas` : "Por definir"}</b></span>
                    </div>
                  </div>

                  <div class="sup-eff-track" aria-hidden="true">
                    <div class="sup-eff-fill ${tone}" data-mm-eff-bar style="width:${clampPct(m.eficienciaPct)}%"></div>
                  </div>

                  <div class="sup-mm-controls">
                    <button class="btn sup-std-btn" type="button" data-mm-std="${esc(item.id)}"${item.metaBolsas > 0 ? "" : " disabled"}>
                      Cargar estándar${item.metaBolsas > 0 ? ` (${fmtInt(item.metaBolsas)})` : ""}
                    </button>
                    <div class="sup-stepper" role="group" aria-label="Bolsas hechas en ${esc(item.maquina)}">
                      <button class="sup-step-btn" type="button" data-mm-dec="${esc(item.id)}" aria-label="Restar 1 bolsa en ${esc(item.maquina)}">−1</button>
                      <input class="sup-step-input" type="number" min="0" step="1" inputmode="numeric" value="${hechas}" data-mm-input="${esc(item.id)}" aria-label="Bolsas hechas en ${esc(item.maquina)}">
                      <button class="sup-step-btn" type="button" data-mm-inc="${esc(item.id)}" aria-label="Sumar 1 bolsa en ${esc(item.maquina)}">+1</button>
                    </div>
                  </div>

                  <div class="sup-mm-stats">
                    <span><b>Δ</b> <span data-mm-delta>${fmtDelta(m.deltaBolsas)} bolsas</span></span>
                    <span><b data-mm-env>${fmtInt(m.envases)} env.</b></span>
                    <span><b data-mm-kg>${n1(m.kgEst)} kg</b></span>
                  </div>
                </article>`;
            })
            .join("")}
        </div>`
      : `<div class="sup-mm-empty">
          <span class="sk-tag">EN PRODUCCIÓN</span>
          <h3>No hay máquinas con SKU en producción activa</h3>
          <p>Activa el SKU que está corriendo en cada máquina para registrar su avance de turno aquí.</p>
          <a class="btn solid" href="#en-produccion">Ir a En producción</a>
        </div>`;

    wrap.innerHTML = `
      <div class="nav">
        <a class="btn" href="#">← Categorías</a>
        <span class="nav-crumb">Panel Supervisor</span>
        <span class="sp"></span>
        <span class="pill ${authed ? "ok" : "warn"}">${authed ? `PIN: ${esc(getAuthSession()?.role || "activo")}` : "PIN requerido al guardar"}</span>
      </div>

      <nav class="sup-modules-bar" aria-label="Módulos de supervisión">
        <button class="sup-mod-pill is-active" type="button" aria-current="page">
          <span>Producción y Eficiencia</span>
        </button>
        <button class="sup-mod-pill is-soon" type="button" disabled>
          <span>Asistencia</span>
          <small>Próximamente</small>
        </button>
        <button class="sup-mod-pill is-soon" type="button" disabled>
          <span>Inventario</span>
          <small>Próximamente</small>
        </button>
      </nav>

      <section class="sup-hero">
        <div>
          <span class="hero-kicker">PANEL SUPERVISOR · TURNO ${n1(horasTurno)} H</span>
          <h1>Producción y Eficiencia Multi-Máquina</h1>
          <p class="lead">Carga bolsas hechas frente a la meta estándar de cada máquina activa. Turno activo: <b>${esc(supLabel)}</b>.</p>
        </div>
        <div class="sup-hero-actions">
          <label class="sup-field sup-fecha-inline">
            <span>Fecha</span>
            <input id="sup-fecha" type="date" value="${esc(fecha)}">
          </label>
          <button class="btn" type="button" id="sup-change-turno">Cambiar turno (${esc(formatSupervisorLabel(sup))})</button>
        </div>
      </section>

      ${notice.text ? `<div class="sup-notice ${esc(notice.type)}" role="status" aria-live="polite">${esc(notice.text)}</div>` : ""}

      <section class="sup-kpi-grid" id="sup-kpi-grid" aria-label="Indicadores globales de eficiencia">
        ${renderGlobalKpisHtml()}
      </section>

      <section class="sup-panel" aria-label="Máquinas con SKU en producción">
        <div class="sec-h tight">
          <span class="tag">MULTI-MÁQUINA</span>
          <h2>Máquinas en producción activa (${activeItems.length})</h2>
          <span class="sub">Solo se muestran máquinas con SKU EN PRODUCCIÓN</span>
        </div>

        ${cardsHtml}

        ${activeItems.length ? `
        <div class="sup-save-bar">
          <div class="sup-save-info">
            <b id="sup-save-hint">${loadedCount > 0 ? `${loadedCount} ${loadedCount === 1 ? "máquina lista" : "máquinas listas"} para guardar` : "Carga bolsas en al menos una máquina"}</b>
            <small>Supervisor que registra: <b>${esc(isSup ? sup : "Sin elegir")}</b></small>
          </div>
          <button class="btn solid sup-save-btn" id="sup-save-all" type="button" data-save-all="1"${isSaving ? " disabled" : ""}>
            ${isSaving ? "Guardando..." : "Guardar producción del turno"}
          </button>
        </div>` : ""}
      </section>

      <section class="sup-panel sup-history" aria-label="Historial de producción por turno">
        <div class="sec-h tight">
          <span class="tag">HISTORIAL</span>
          <h2>Historial de producción</h2>
          <span class="sub">Filtrado por supervisor</span>
        </div>

        <div class="sup-hist-filters" role="group" aria-label="Filtrar historial por supervisor">
          ${["Todos", ...SUPERVISORES]
            .map(
              (name) =>
                `<button class="pill-btn${filterSup === name ? " active" : ""}" type="button" data-hist-filter="${esc(name)}">${esc(name)}</button>`
            )
            .join("")}
        </div>

        <div id="sup-hist-box">
          ${renderHistoryInner()}
        </div>

        <p class="note sup-hist-note">Referencia rápida del turno. El OEE oficial de planta es gestionado por Mejora Continua Pamco.</p>
      </section>`;

    wrap.querySelectorAll("img").forEach(bindFotoFallback);
  };

  const refreshRemoteHistory = () => {
    loadingRemote = true;
    fetchTurnosLive()
      .then((res) => {
        if (!wrap.isConnected) return;
        loadingRemote = false;
        if (res && Array.isArray(res.turnos)) {
          remoteHistory = res.turnos.map(normalizeRemoteTurno).filter(Boolean);
        }
        const box = $("#sup-hist-box", wrap);
        if (box) box.innerHTML = renderHistoryInner();
      })
      .catch(() => {
        if (!wrap.isConnected) return;
        loadingRemote = false;
        const box = $("#sup-hist-box", wrap);
        if (box) box.innerHTML = renderHistoryInner();
      });
  };

  const executeSave = async () => {
    const sup = getActiveSupervisor();
    const toSave = activeItems
      .map((item) => {
        const bolsasOk = getValForItem(item);
        const m = calculateEficienciaBolsas({
          bolsasHechas: bolsasOk,
          metaBolsas: item.metaBolsas,
          envasesPorBolsa: item.envasesPorBolsa,
          pesoG: item.pesoG,
          horasTurno
        });
        return { item, bolsasOk, m };
      })
      .filter((x) => x.bolsasOk > 0);

    if (!toSave.length) {
      toast("Carga bolsas en al menos una máquina antes de guardar");
      return;
    }

    const records = toSave.map(({ item, bolsasOk, m }) => ({
      fecha,
      turno_horas: round1(horasTurno),
      maquina: item.maquina,
      layout: item.layout,
      sku: item.sku,
      supervisor: sup,
      bolsas_ok: bolsasOk,
      bolsas_meta: m.metaBolsas,
      eficiencia_pct: m.eficienciaPct,
      disponibilidad_pct: m.eficienciaPct,
      rendimiento_pct: m.eficienciaPct,
      calidad_pct: 100,
      oee_pct: m.eficienciaPct,
      paro_min: 0,
      merma_unid: 0,
      detalle_json: JSON.stringify({
        supervisor: sup,
        bolsas_ok: bolsasOk,
        bolsas_meta: m.metaBolsas,
        eficiencia_pct: m.eficienciaPct,
        delta_bolsas: m.deltaBolsas,
        envases: m.envases,
        kg_est: m.kgEst,
        horas_turno: round1(horasTurno)
      })
    }));

    isSaving = true;
    notice = { type: "", text: "" };
    draw();

    try {
      const res = await saveSupervisorProduccionBatch(records);
      if (res && res.ok) {
        const nowIso = new Date().toISOString();
        const localEntries = records.map((r) => ({
          id: uid(),
          fecha: r.fecha,
          supervisor: r.supervisor,
          maquina: r.maquina,
          layout: r.layout,
          sku: r.sku,
          bolsas_ok: r.bolsas_ok,
          bolsas_meta: r.bolsas_meta,
          eficiencia_pct: r.eficiencia_pct,
          closedAt: nowIso,
          source: "local"
        }));
        localHistory = [...localEntries, ...localHistory].slice(0, MAX_HISTORY);
        saveLocalHistory(localHistory);

        // Limpiar borrador de las máquinas guardadas
        for (const { item } of toSave) {
          delete draft[item.id];
        }
        saveDraft(draft);

        notice = {
          type: "ok",
          text: `Producción guardada para ${sup} (${records.length} ${records.length === 1 ? "máquina" : "máquinas"}).`
        };
        toast(`Producción de ${sup} guardada (${records.length})`);
        refreshRemoteHistory();
      } else {
        notice = {
          type: "bad",
          text: (res && res.message) || "No se pudo guardar la producción del turno."
        };
        toast("Error al guardar producción");
      }
    } catch (err) {
      notice = {
        type: "bad",
        text: `Error al guardar producción: ${err?.message || err}`
      };
      toast("No se pudo conectar con Google Sheets");
    } finally {
      isSaving = false;
      draw();
    }
  };

  const handleSaveClick = () => {
    const anyLoaded = activeItems.some((item) => getValForItem(item) > 0);
    if (!anyLoaded) {
      toast("Carga bolsas en al menos una máquina antes de guardar");
      return;
    }

    if (!isSupervisorSelected()) {
      toast("Elige el supervisor de turno (Denar, Fabricio o Jaime) para guardar");
      openTurnoSelectorModal({
        dismissible: true,
        onSelect: (chosen) => {
          if (chosen && SUPERVISORES.includes(chosen)) {
            if (!hasSupervisorPinSession()) {
              openSupervisorPinModal(() => executeSave());
            } else {
              executeSave();
            }
          }
        }
      });
      return;
    }

    if (!hasSupervisorPinSession()) {
      openSupervisorPinModal(() => executeSave());
      return;
    }

    executeSave();
  };

  wrap.addEventListener("click", (e) => {
    if (e.target.closest("#sup-change-turno")) {
      openTurnoSelectorModal({ dismissible: true });
      return;
    }

    const filterBtn = e.target.closest("[data-hist-filter]");
    if (filterBtn) {
      filterSup = filterBtn.dataset.histFilter || "Todos";
      wrap.querySelectorAll("[data-hist-filter]").forEach((b) => {
        b.classList.toggle("active", b === filterBtn);
      });
      const box = $("#sup-hist-box", wrap);
      if (box) box.innerHTML = renderHistoryInner();
      return;
    }

    const stdBtn = e.target.closest("[data-mm-std]");
    if (stdBtn) {
      const id = stdBtn.dataset.mmStd;
      const item = activeItems.find((x) => x.id === id);
      if (!item || !(item.metaBolsas > 0)) return;
      draft[id] = item.metaBolsas;
      saveDraft(draft);
      const input = wrap.querySelector(`[data-mm-input="${CSS.escape(id)}"]`);
      if (input) input.value = String(item.metaBolsas);
      updateGlobalAndCardLive(id);
      return;
    }

    const incBtn = e.target.closest("[data-mm-inc]");
    if (incBtn) {
      const id = incBtn.dataset.mmInc;
      const next = Math.max(0, (Math.floor(Number(draft[id])) || 0) + 1);
      draft[id] = next;
      saveDraft(draft);
      const input = wrap.querySelector(`[data-mm-input="${CSS.escape(id)}"]`);
      if (input) input.value = String(next);
      updateGlobalAndCardLive(id);
      return;
    }

    const decBtn = e.target.closest("[data-mm-dec]");
    if (decBtn) {
      const id = decBtn.dataset.mmDec;
      const next = Math.max(0, (Math.floor(Number(draft[id])) || 0) - 1);
      draft[id] = next;
      saveDraft(draft);
      const input = wrap.querySelector(`[data-mm-input="${CSS.escape(id)}"]`);
      if (input) input.value = String(next);
      updateGlobalAndCardLive(id);
      return;
    }

    if (e.target.closest("[data-save-all]")) {
      handleSaveClick();
    }
  });

  wrap.addEventListener("input", (e) => {
    const input = e.target.closest("[data-mm-input]");
    if (!input) return;
    const id = input.dataset.mmInput;
    const val = Math.max(0, Math.floor(Number(input.value) || 0));
    draft[id] = val;
    saveDraft(draft);
    // Actualiza KPIs y tarjeta en vivo sin re-renderizar ni perder el foco del input
    updateGlobalAndCardLive(id);
  });

  wrap.addEventListener("change", (e) => {
    if (e.target.id === "sup-fecha") {
      fecha = e.target.value || todayIso();
    }
  });

  draw();
  refreshRemoteHistory();
}
