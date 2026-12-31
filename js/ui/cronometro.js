import { $, esc, num, n1, stats, toast } from "./bloques.js";
import { openModal, closeModal } from "./modal.js";
import { getTurnoConfig, onTurnoConfigChange } from "./turno-config.js";
import {
  saveCicloMedidoInSheets,
  clearCicloMedidoInSheets,
  fetchCiclosMedidosLive
} from "./nuevo-sku/sku-api.js";

const vib = (pat = 30) => {
  try { if (navigator.vibrate) navigator.vibrate(pat); } catch (e) {}
};

function buildCicloKey(layout, sku) {
  return `${String(layout || "").trim().toLowerCase()}::${String(sku || "").trim().toLowerCase()}`;
}

function esSinEstandar(f) {
  return f.layout === "pet-1" || !(f.ciclo > 0);
}

function tituloVerificador(f) {
  return esSinEstandar(f) ? "Verificador de ritmo de carga" : "Verificador de ciclo real";
}

function loadSaved(id) {
  try {
    const raw = localStorage.getItem(`fp-ciclo-${id}`);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && Number(data.ciclo) > 0 ? data : null;
  } catch (e) {
    return null;
  }
}

function saveCiclo(id, ciclo, meta = {}) {
  try {
    localStorage.setItem(`fp-ciclo-${id}`, JSON.stringify({
      ciclo: +Number(ciclo).toFixed(1),
      ts: Date.now(),
      ...meta
    }));
  } catch (e) {}
}

function clearCiclo(id) {
  try { localStorage.removeItem(`fp-ciclo-${id}`); } catch (e) {}
}

function formatHora(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const hoy = new Date();
  const esHoy = d.toDateString() === hoy.toDateString();
  const hora = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (esHoy) return `Hoy ${hora}`;
  return `${d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" })} ${hora}`;
}

function calcMediana(vals) {
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function resumirVueltas(laps) {
  if (!laps.length) return { resultado: 0, mediana: 0, promedio: 0, descartadasIdx: [] };
  const mediana = calcMediana(laps);
  const descartadasIdx = [];
  const validas = [];

  if (laps.length >= 4 && mediana > 0) {
    laps.forEach((v, i) => {
      if (Math.abs(v - mediana) / mediana > 0.15) {
        descartadasIdx.push(i);
      } else {
        validas.push(v);
      }
    });
  }

  const base = validas.length > 0 ? validas : laps;
  const promedio = base.reduce((acc, v) => acc + v, 0) / base.length;
  return {
    resultado: +promedio.toFixed(1),
    mediana: +mediana.toFixed(1),
    promedio: +promedio.toFixed(1),
    descartadasIdx
  };
}

function estadoUmbral(std, med) {
  if (!(std > 0)) {
    return {
      clase: "warn",
      etiqueta: "SIN ESTÁNDAR",
      aviso: "Esta ficha no tiene ciclo estándar cargado. El tiempo real quedó registrado como referencia de ritmo."
    };
  }
  const diff = +(med - std).toFixed(2);
  const pct = (diff / std) * 100;

  if (pct >= 4 || diff >= 1.0) {
    return {
      clase: "bad",
      etiqueta: "LENTO · FUERA DE ESTÁNDAR",
      aviso: "Retraso ≥ +4 % o ≥ +1,0 s genera pérdida directa de bolsas. Avisar a mecánica."
    };
  }
  if (pct > 2) {
    return {
      clase: "warn",
      etiqueta: "ATENCIÓN · LIGERAMENTE LENTO",
      aviso: "Ciclo entre +2 % y +4 % más lento que el estándar; conviene vigilar el ritmo."
    };
  }
  if (pct < -6) {
    return {
      clase: "bad",
      etiqueta: "DEMASIADO RÁPIDO · RIESGO CALIDAD",
      aviso: "Más de 6 % bajo el estándar: alto riesgo de enfriamiento insuficiente, deformación u ovalado."
    };
  }
  if (pct < -3) {
    return {
      clase: "warn",
      etiqueta: "ATENCIÓN · CICLO RÁPIDO — vigilar enfriamiento/ovalado",
      aviso: "Ciclo entre −3 % y −6 % respecto al estándar. Vigilar enfriamiento, cuello y ovalado."
    };
  }
  return {
    clase: "ok",
    etiqueta: "ÓPTIMO · EN RANGO",
    aviso: "La máquina está corriendo dentro del rango óptimo del ciclo estándar."
  };
}

function evaluarCiclo(f, cicloReal) {
  const horasTurno = getTurnoConfig().horas;
  const std = f.ciclo > 0 ? f.ciclo : 0;
  const hasStd = std > 0;
  const med = +Number(cicloReal).toFixed(1);
  const diff = hasStd ? +(med - std).toFixed(1) : null;
  const pct = hasStd ? +(((med - std) / std) * 100).toFixed(1) : null;
  const s = stats(f);

  const { clase, etiqueta, aviso } = estadoUmbral(std, med);

  // Proyección real vs meta de turno dinámico
  const esBolsasHora = String(f.bolsasPeriodo || "").toUpperCase().includes("HORA");
  const metaBolsas = f.bolsas > 0
    ? Math.floor(esBolsasHora ? f.bolsas * horasTurno : f.bolsas)
    : (f.envasesPorBolsa > 0 && s.teorico > 0 ? Math.floor((s.teorico * horasTurno) / f.envasesPorBolsa) : 0);

  let proyBolsas = 0;
  if (med > 0) {
    if (f.envasesPorBolsa > 0 && s.porCiclo > 0) {
      const envTurnoReal = ((horasTurno * 3600) / med) * s.porCiclo;
      proyBolsas = Math.floor(envTurnoReal / f.envasesPorBolsa);
    } else if (metaBolsas > 0 && hasStd) {
      proyBolsas = Math.floor(metaBolsas * (std / med));
    }
  }

  const diffBolsas = metaBolsas > 0 && proyBolsas > 0 ? proyBolsas - metaBolsas : 0;
  const pctTxt = hasStd
    ? `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${n1(Math.abs(pct))} %`
    : "";
  const diffSegTxt = hasStd
    ? `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${n1(Math.abs(diff))} s (${pctTxt})`
    : "sin estándar";
  const diffBolsasTxt = metaBolsas > 0 && proyBolsas > 0
    ? (diffBolsas > 0 ? `+${diffBolsas} bolsas vs. meta` : diffBolsas < 0 ? `${diffBolsas} bolsas vs. meta` : "En meta exacta")
    : (metaBolsas > 0 ? "Sin proyección" : "Sin meta cargada");

  return {
    horasTurno, std, hasStd, med, diff, pct, clase, etiqueta, aviso,
    metaBolsas, proyBolsas, diffBolsas, diffSegTxt, diffBolsasTxt
  };
}

function buildPanelInner(f) {
  const saved = loadSaved(f.id);
  const titulo = tituloVerificador(f);
  const sinStd = esSinEstandar(f);

  if (!saved) {
    return `
      <div class="crono-strip" data-no-export="true">
        <div class="crono-strip-txt">
          <b>${titulo}</b>
          <span>${sinStd ? "Sin estándar fijo · Mide el tiempo real de ciclo / ritmo de carga en planta" : `Estándar: ${num(f.ciclo)} s · Cronómetro radial (1 / 3 / 5 vueltas) para validar ritmo en planta`}</span>
        </div>
        <button class="btn solid" type="button" data-crono="open">⏱ Medir ciclo</button>
      </div>`;
  }

  const ev = evaluarCiclo(f, saved.ciclo);
  const multiMeta = saved.vueltas > 1
    ? ` · ${saved.vueltas} vueltas${saved.descartadas > 0 ? ` (${saved.descartadas} desc.)` : ""}`
    : "";

  const sharedTag = saved.shared
    ? ` <span class="andon-shared-tag" title="Ciclo medido compartido en planta">Compartido</span>`
    : "";

  return `
    <div class="andon ${ev.clase}">
      <div class="andon-top">
        <span class="pill ${ev.clase}">${ev.etiqueta}</span>
        <span class="andon-meta">Medido · ${formatHora(saved.ts)}${multiMeta}${sharedTag}</span>
        <div class="andon-acts" data-no-export="true">
          <button class="pill-btn" type="button" data-crono="open">⏱ Volver a medir</button>
          <button class="pill-btn" type="button" data-crono="clear" aria-label="Borrar medición">✕</button>
        </div>
      </div>

      <div class="andon-grid">
        <div class="andon-kpi">
          <span class="k-code">${ev.hasStd ? `CICLO MEDIDO VS. ESTÁNDAR (${num(ev.std)} s)` : "RITMO DE CARGA MEDIDO (SIN ESTÁNDAR)"}</span>
          <span class="k-val" data-andon-val>${n1(ev.med)} <small>s${ev.hasStd ? ` · ${ev.diffSegTxt}` : ""}</small></span>
        </div>
        <div class="andon-kpi">
          <span class="k-code">PROYECCIÓN TURNO ${n1(ev.horasTurno)} H (META: ${ev.metaBolsas || "—"})</span>
          <span class="k-val" data-andon-val>${ev.metaBolsas && ev.proyBolsas > 0 ? `${ev.proyBolsas} <small>bolsas (${ev.diffBolsasTxt})</small>` : "—"}</span>
        </div>
      </div>
      <p class="andon-note">${ev.aviso}</p>
    </div>`;
}

function buildGuiaAnimada() {
  return `
    <details class="crono-guide">
      <summary>¿Cómo medir el ciclo? (guía visual rápida)</summary>
      <div class="crono-guide-body">
        <svg class="mold-svg" viewBox="0 0 280 86" role="img" aria-label="Animación de cierre de molde para marcar inicio y fin del ciclo">
          <rect x="0" y="0" width="280" height="86" fill="#070C14" stroke="#263345" stroke-width="2"/>
          <g class="mold-l">
            <rect x="64" y="16" width="44" height="54" fill="#1E293B" stroke="#94A3B8" stroke-width="2"/>
            <path d="M108 26 h-10 v34 h10" fill="#0F172A"/>
          </g>
          <g class="mold-r">
            <rect x="172" y="16" width="44" height="54" fill="#1E293B" stroke="#94A3B8" stroke-width="2"/>
            <path d="M172 26 h10 v34 h-10" fill="#0F172A"/>
          </g>
          <g class="mold-bottle">
            <rect x="135" y="21" width="10" height="7" rx="1" fill="#FACC15"/>
            <rect x="131" y="28" width="18" height="34" rx="4" fill="#FACC15"/>
          </g>
          <circle class="mold-pulse" cx="140" cy="43" r="10" fill="none" stroke="#FACC15" stroke-width="2.5"/>
          <text x="140" y="12" text-anchor="middle" fill="#FACC15" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600" class="mold-lbl">PUNTO FIJO: AL CERRAR EL MOLDE</text>
          <text x="140" y="80" text-anchor="middle" fill="#94A3B8" font-family="IBM Plex Mono, monospace" font-size="8.5">MEDIR AL CERRAR · PARAR AL VOLVER A CERRAR</text>
        </svg>
        <ol class="crono-steps">
          <li>Mira un punto fijo (ej. <b>cuando cierra el molde</b> o al cargar una preforma).</li>
          <li>Toca <b>MEDIR</b> justo en ese instante.</li>
          <li>En modo 3 o 5 vueltas, pulsa <b>VUELTA</b> en cada cierre consecutivo para promediar y descartar valores atípicos.</li>
        </ol>
      </div>
    </details>`;
}

export function renderCronoPanel(f) {
  return `<div id="crono-host">${buildPanelInner(f)}</div>`;
}

export function bindCronoPanel(f) {
  const host = $("#crono-host");
  if (!host) return;

  const refreshHost = (animar = false) => {
    if (!host.isConnected) return;
    host.innerHTML = buildPanelInner(f);
    if (animar) {
      host.querySelectorAll("[data-andon-val]").forEach((el) => {
        el.classList.remove("qty-flash");
        void el.offsetWidth;
        el.classList.add("qty-flash");
      });
    }
  };

  const off = onTurnoConfigChange(() => {
    if (!host.isConnected) {
      off();
      return;
    }
    if (loadSaved(f.id)) refreshHost(false);
  });

  // Sincronización en segundo plano del ciclo medido compartido
  fetchCiclosMedidosLive()
    .then((res) => {
      if (!res || !host.isConnected) return;
      const key = buildCicloKey(f.layout, f.sku);
      const entry = res.ciclosByKey?.[key] || res.ciclosById?.[f.id] || null;
      if (!entry || !(Number(entry.ciclo_medido) > 0)) return;
      const local = loadSaved(f.id);
      const remoteCiclo = +Number(entry.ciclo_medido).toFixed(1);
      const remoteTs = entry.timestamp ? Date.parse(entry.timestamp) || Date.now() : Date.now();
      const differs =
        !local ||
        Math.abs(Number(local.ciclo) - remoteCiclo) > 0.05 ||
        !local.shared;
      if (differs) {
        saveCiclo(f.id, remoteCiclo, {
          ts: remoteTs,
          vueltas: Number(entry.vueltas) || 1,
          descartadas: Number(entry.descartadas) || 0,
          shared: true
        });
        refreshHost(false);
      }
    })
    .catch(() => {});

  host.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-crono]");
    if (!btn) return;
    const act = btn.dataset.crono;
    if (act === "open") openCronoModal(f, () => refreshHost(true));
    else if (act === "clear") {
      if (!window.confirm("¿Borrar la medición de ciclo guardada?")) return;
      clearCiclo(f.id);
      refreshHost(false);
      toast("Medición eliminada");
      clearCicloMedidoInSheets({ id: f.id, layout: f.layout, sku: f.sku }).catch(() => {});
    }
  });
}

function openCronoModal(f, onSaved) {
  let estado = "idle"; // idle | running | done
  let targetLaps = 1; // 1 | 3 | 5
  let laps = [];
  let lapStartTime = 0;
  let rafId = null;
  let medidoActual = 0;
  let resumenActual = null;
  let lastTenth = -1;
  let wakeLock = null;

  const titulo = tituloVerificador(f);
  const sinStd = esSinEstandar(f);
  const std = f.ciclo > 0 ? f.ciclo : 30;
  const R = 82;
  const C = +(2 * Math.PI * R).toFixed(2);

  const requestWakeLock = async () => {
    try {
      if (navigator.wakeLock && typeof navigator.wakeLock.request === "function") {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => { wakeLock = null; });
      }
    } catch (e) {
      wakeLock = null;
    }
  };

  const releaseWakeLock = () => {
    try {
      if (wakeLock) {
        const wl = wakeLock;
        wakeLock = null;
        wl.release().catch(() => {});
      }
    } catch (e) {
      wakeLock = null;
    }
  };

  const stopLoop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const ov = openModal({
    id: "crono",
    container: "#ovbox",
    backdropSelector: "#crono-ov",
    initialFocus: "#crono-main",
    onClose: () => {
      stopLoop();
      releaseWakeLock();
    },
    html: `
      <div class="ov" id="crono-ov" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
        <div class="ovin crono-modal">
          <div class="crono-head">
            <div>
              <span class="sk-tag">SKU ${esc(f.sku)}</span>
              <h3>${titulo}</h3>
            </div>
            <button class="btn ghost crono-close" id="crono-x" type="button" aria-label="Cerrar">✕</button>
          </div>

          <div class="crono-mode-bar" role="group" aria-label="Modo de medición">
            <button class="pill-btn active" type="button" data-laps="1">1 ciclo</button>
            <button class="pill-btn" type="button" data-laps="3">3 vueltas</button>
            <button class="pill-btn" type="button" data-laps="5">5 vueltas</button>
          </div>

          <div class="crono-dial-box" id="crono-dial-box">
            <svg class="crono-ring" viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="${R}" class="ring-track"/>
              <circle cx="100" cy="100" r="${R}" class="ring-fill" id="crono-arc"
                      stroke-dasharray="${C}" stroke-dashoffset="${C}"/>
            </svg>
            <div class="crono-dial-inner">
              <small>${sinStd ? "SIN ESTÁNDAR" : `ESTÁNDAR: ${num(f.ciclo)} s`}</small>
              <span class="dig" id="crono-dig">0,0</span>
              <span class="u" id="crono-sub">Listo para medir</span>
              <span class="crono-live-delta" id="crono-live-delta" hidden></span>
            </div>
          </div>

          <div class="crono-laps" id="crono-laps" hidden></div>

          <div id="crono-preview" hidden></div>

          <div class="crono-controls" id="crono-ctrl-run">
            <button class="btn solid crono-main-btn" id="crono-main" type="button">MEDIR</button>
          </div>

          <div class="crono-done-acts" id="crono-ctrl-done" hidden>
            <button class="btn solid crono-save-btn" id="crono-save" type="button">GUARDAR</button>
            <button class="btn crono-retry-btn" id="crono-retry" type="button">VOLVER A MEDIR</button>
          </div>

          ${buildGuiaAnimada()}
        </div>
      </div>`
  });
  if (!ov) return;

  const elDial = $("#crono-dial-box", ov);
  const elArc = $("#crono-arc", ov);
  const elDig = $("#crono-dig", ov);
  const elSub = $("#crono-sub", ov);
  const elLiveDelta = $("#crono-live-delta", ov);
  const elLaps = $("#crono-laps", ov);
  const elPreview = $("#crono-preview", ov);
  const elMain = $("#crono-main", ov);
  const elCtrlRun = $("#crono-ctrl-run", ov);
  const elCtrlDone = $("#crono-ctrl-done", ov);
  const modeBtns = [...ov.querySelectorAll("[data-laps]")];

  const renderLaps = (descartadasIdx = []) => {
    if (!laps.length) {
      elLaps.hidden = true;
      elLaps.innerHTML = "";
      return;
    }
    elLaps.hidden = false;
    elLaps.innerHTML = laps
      .map((t, i) => {
        const isOut = descartadasIdx.includes(i);
        return `<span class="crono-lap-pill${isOut ? " is-outlier" : ""}" title="${isOut ? "Valor atípico descartado (>15 % de la mediana)" : `Vuelta ${i + 1}`}">V${i + 1}: <b>${n1(t)} s</b>${isOut ? " ✕" : ""}</span>`;
      })
      .join("");
  };

  const setRing = (seg) => {
    const ratio = std > 0 ? Math.min(1, seg / std) : 0;
    const offset = C * (1 - ratio);
    elArc.setAttribute("stroke-dashoffset", offset.toFixed(2));

    if (f.ciclo > 0) {
      if (estado === "done") {
        elDial.dataset.state = estadoUmbral(f.ciclo, seg).clase;
      } else {
        const pct = ((seg - f.ciclo) / f.ciclo) * 100;
        let state = "ok";
        if (pct >= 4 || seg - f.ciclo >= 1) state = "bad";
        else if (pct > 2) state = "warn";
        elDial.dataset.state = state;
      }
    } else {
      delete elDial.dataset.state;
    }

    if (f.ciclo > 0 && seg > 0.5) {
      elLiveDelta.hidden = false;
      const diff = +(seg - f.ciclo).toFixed(1);
      const pct = +(((seg - f.ciclo) / f.ciclo) * 100).toFixed(1);
      const signPct = pct > 0 ? "+" : pct < 0 ? "−" : "";
      if (estado === "done") {
        const sign = diff > 0 ? "+" : diff < 0 ? "−" : "";
        elLiveDelta.textContent = `Δ vs. est.: ${sign}${n1(Math.abs(diff))} s (${signPct}${n1(Math.abs(pct))} %)`;
      } else {
        elLiveDelta.textContent = diff <= 0
          ? `Quedan ${n1(Math.abs(diff))} s`
          : `+${n1(diff)} s (${signPct}${n1(Math.abs(pct))} %)`;
      }
    } else if (estado === "done") {
      elLiveDelta.hidden = false;
      elLiveDelta.textContent = "Detenido";
    } else {
      elLiveDelta.hidden = true;
    }
  };

  const tick = () => {
    if (estado !== "running") return;
    const seg = (performance.now() - lapStartTime) / 1000;
    const tenth = Math.floor(seg * 10);
    if (tenth !== lastTenth) {
      lastTenth = tenth;
      elDig.textContent = n1(seg);
      setRing(seg);
    }
    rafId = requestAnimationFrame(tick);
  };

  const labelRunning = () => {
    if (targetLaps <= 1) return "PARAR";
    return `VUELTA ${laps.length + 1}/${targetLaps}`;
  };

  const finish = () => {
    stopLoop();
    releaseWakeLock();
    elDial.classList.remove("is-running");
    vib([35, 30, 35]);
    estado = "done";

    resumenActual = resumirVueltas(laps);
    medidoActual = resumenActual.resultado;
    elDig.textContent = n1(medidoActual);
    setRing(medidoActual);
    elDig.classList.remove("qty-flash");
    void elDig.offsetWidth;
    elDig.classList.add("qty-flash");
    renderLaps(resumenActual.descartadasIdx);

    elSub.textContent = targetLaps > 1
      ? `Promedio ${laps.length} vueltas${resumenActual.descartadasIdx.length ? ` (sin ${resumenActual.descartadasIdx.length} atípica)` : ""}`
      : "Ciclo medido";

    const ev = evaluarCiclo(f, medidoActual);
    const multiStatsHtml = targetLaps > 1
      ? `<p class="andon-note" style="margin-top:4px">Mediana: <b>${n1(resumenActual.mediana)} s</b> · Promedio${resumenActual.descartadasIdx.length ? " depurado" : ""}: <b>${n1(resumenActual.promedio)} s</b>${resumenActual.descartadasIdx.length ? ` · <b>${resumenActual.descartadasIdx.length}</b> vuelta atípica descartada (&gt;15 %)` : ""}</p>`
      : "";

    elPreview.hidden = false;
    elPreview.innerHTML = `
      <div class="andon ${ev.clase} role-anim">
        <div class="andon-top">
          <span class="pill ${ev.clase}">${ev.etiqueta}</span>
          <span class="andon-meta">${ev.hasStd ? `${ev.diffSegTxt} vs. estándar` : "Sin ciclo estándar"}</span>
        </div>
        <div class="andon-grid">
          <div class="andon-kpi">
            <span class="k-code">PROYECCIÓN ${n1(ev.horasTurno)} H</span>
            <span class="k-val">${ev.metaBolsas && ev.proyBolsas > 0 ? `${ev.proyBolsas} <small>bolsas</small>` : "—"}</span>
          </div>
          <div class="andon-kpi">
            <span class="k-code">VS. META (${ev.metaBolsas || "—"})</span>
            <span class="k-val"><small>${ev.diffBolsasTxt}</small></span>
          </div>
        </div>
        <p class="andon-note">${ev.aviso}</p>
        ${multiStatsHtml}
      </div>`;

    elCtrlRun.hidden = true;
    elCtrlDone.hidden = false;
  };

  const start = () => {
    vib(30);
    requestWakeLock();
    estado = "running";
    laps = [];
    renderLaps();
    lapStartTime = performance.now();
    lastTenth = -1;
    elDial.classList.add("is-running");
    elPreview.hidden = true;
    elCtrlDone.hidden = true;
    elCtrlRun.hidden = false;
    elMain.textContent = labelRunning();
    elMain.classList.remove("solid");
    elMain.classList.add("stop");
    elSub.textContent = targetLaps > 1 ? `Midiendo vuelta 1 de ${targetLaps}...` : "Midiendo ciclo...";
    tick();
  };

  const markLapOrStop = () => {
    if (estado !== "running") return;
    const now = performance.now();
    const seg = (now - lapStartTime) / 1000;
    if (seg < 0.5) {
      if (laps.length === 0) {
        reset();
        toast("Medición muy corta, intenta de nuevo");
      } else {
        toast("Vuelta muy corta, espera el siguiente ciclo");
      }
      return;
    }

    laps.push(+seg.toFixed(2));
    if (laps.length >= targetLaps) {
      finish();
      return;
    }

    vib(25);
    lapStartTime = now;
    lastTenth = -1;
    renderLaps();
    elMain.textContent = labelRunning();
    elSub.textContent = `Midiendo vuelta ${laps.length + 1} de ${targetLaps}...`;
  };

  const reset = () => {
    stopLoop();
    releaseWakeLock();
    estado = "idle";
    laps = [];
    medidoActual = 0;
    resumenActual = null;
    lastTenth = -1;
    elDial.classList.remove("is-running");
    delete elDial.dataset.state;
    elArc.setAttribute("stroke-dashoffset", String(C));
    elDig.textContent = "0,0";
    elSub.textContent = targetLaps > 1 ? `Listo · ${targetLaps} vueltas continuas` : "Listo para medir";
    elLiveDelta.hidden = true;
    renderLaps();
    elMain.textContent = "MEDIR";
    elMain.classList.remove("stop");
    elMain.classList.add("solid");
    elPreview.hidden = true;
    elCtrlDone.hidden = true;
    elCtrlRun.hidden = false;
  };

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = Number(btn.dataset.laps) || 1;
      if (next === targetLaps) return;
      targetLaps = next;
      modeBtns.forEach((b) => b.classList.toggle("active", b === btn));
      reset();
    });
  });

  const close = () => closeModal("crono");

  elMain.addEventListener("click", () => {
    if (estado === "idle") start();
    else if (estado === "running") markLapOrStop();
  });

  $("#crono-retry", ov).addEventListener("click", reset);
  $("#crono-save", ov).addEventListener("click", () => {
    if (!medidoActual) return;
    vib([25, 40, 25]);
    const meta = targetLaps > 1 && resumenActual
      ? {
          vueltas: laps.length,
          mediana: resumenActual.mediana,
          promedio: resumenActual.promedio,
          descartadas: resumenActual.descartadasIdx.length
        }
      : { vueltas: 1, descartadas: 0 };
    const valorGuardado = medidoActual;
    saveCiclo(f.id, valorGuardado, { ...meta, shared: false });
    close();
    if (onSaved) onSaved();

    saveCicloMedidoInSheets({
      id: f.id,
      layout: f.layout,
      maquina: f.maquina,
      sku: f.sku,
      ciclo_medido: valorGuardado,
      vueltas: meta.vueltas || 1,
      descartadas: meta.descartadas || 0
    })
      .then(() => {
        saveCiclo(f.id, valorGuardado, { ...meta, shared: true });
        if (onSaved) onSaved();
        toast("Ciclo medido guardado y compartido");
      })
      .catch(() => {
        toast("Ciclo guardado en este equipo (pendiente de red)");
      });
  });

  $("#crono-x", ov).addEventListener("click", close);
}