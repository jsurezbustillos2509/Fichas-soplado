import { $, esc, num, n1, stats, toast } from "./bloques.js";
import { openModal, closeModal } from "./modal.js";

const HORAS_TURNO = 7.2;

const vib = (pat = 30) => {
  try { if (navigator.vibrate) navigator.vibrate(pat); } catch (e) {}
};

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

function saveCiclo(id, ciclo) {
  try {
    localStorage.setItem(`fp-ciclo-${id}`, JSON.stringify({
      ciclo: +Number(ciclo).toFixed(1),
      ts: Date.now()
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

function evaluarCiclo(f, cicloReal) {
  const std = f.ciclo > 0 ? f.ciclo : 0;
  const hasStd = std > 0;
  const med = +Number(cicloReal).toFixed(1);
  const diff = hasStd ? +(med - std).toFixed(1) : null;
  const s = stats(f);

  // Semáforo Andon: +1,0 s o más lento SIEMPRE marca rojo
  let clase = "ok";
  let etiqueta = "ÓPTIMO · EN RANGO";
  let aviso = "La máquina está corriendo dentro del ciclo estándar.";
  if (!hasStd) {
    clase = "warn";
    etiqueta = "SIN ESTÁNDAR";
    aviso = "Esta ficha no tiene ciclo estándar cargado. Registra el ciclo estándar para evaluar el ritmo.";
  } else if (diff >= 1) {
    clase = "bad";
    etiqueta = "LENTO · FUERA DE ESTÁNDAR";
    aviso = "1 s o más lento genera pérdida directa de bolsas. Avisar a mecánica.";
  } else if (diff > 0.2) {
    clase = "warn";
    etiqueta = "ATENCIÓN · LIGERAMENTE LENTO";
    aviso = "Debajo de 1 s de retraso, pero conviene vigilar el ritmo.";
  }

  // Proyección real vs meta de turno (7.2 h)
  const esBolsasHora = String(f.bolsasPeriodo || "").toUpperCase().includes("HORA");
  const metaBolsas = f.bolsas > 0
    ? Math.floor(esBolsasHora ? f.bolsas * HORAS_TURNO : f.bolsas)
    : (f.envasesPorBolsa > 0 && s.teorico > 0 ? Math.floor((s.teorico * HORAS_TURNO) / f.envasesPorBolsa) : 0);

  let proyBolsas = 0;
  if (med > 0) {
    if (f.envasesPorBolsa > 0 && s.porCiclo > 0) {
      const envTurnoReal = ((HORAS_TURNO * 3600) / med) * s.porCiclo;
      proyBolsas = Math.floor(envTurnoReal / f.envasesPorBolsa);
    } else if (metaBolsas > 0 && hasStd) {
      proyBolsas = Math.floor(metaBolsas * (std / med));
    }
  }

  const diffBolsas = metaBolsas > 0 && proyBolsas > 0 ? proyBolsas - metaBolsas : 0;
  const diffSegTxt = hasStd
    ? `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${n1(Math.abs(diff))} s`
    : "sin estándar";
  const diffBolsasTxt = metaBolsas > 0 && proyBolsas > 0
    ? (diffBolsas > 0 ? `+${diffBolsas} bolsas vs. meta` : diffBolsas < 0 ? `${diffBolsas} bolsas vs. meta` : "En meta exacta")
    : (metaBolsas > 0 ? "Sin proyección" : "Sin meta cargada");

  return { std, hasStd, med, diff, clase, etiqueta, aviso, metaBolsas, proyBolsas, diffBolsas, diffSegTxt, diffBolsasTxt };
}

function buildPanelInner(f) {
  const saved = loadSaved(f.id);

  if (!saved) {
    return `
      <div class="crono-strip" data-no-export="true">
        <div class="crono-strip-txt">
          <b>Verificador de ciclo real</b>
          <span>Estándar: ${f.ciclo > 0 ? `${num(f.ciclo)} s` : "Por reg."} · Cronómetro radial interactivo para validar ritmo en planta</span>
        </div>
        <button class="btn solid" type="button" data-crono="open">⏱ Medir ciclo</button>
      </div>`;
  }

  const ev = evaluarCiclo(f, saved.ciclo);

  return `
    <div class="andon ${ev.clase}">
      <div class="andon-top">
        <span class="pill ${ev.clase}">${ev.etiqueta}</span>
        <span class="andon-meta">Medido · ${formatHora(saved.ts)}</span>
        <div class="andon-acts" data-no-export="true">
          <button class="pill-btn" type="button" data-crono="open">⏱ Volver a medir</button>
          <button class="pill-btn" type="button" data-crono="clear" aria-label="Borrar medición">✕</button>
        </div>
      </div>

      <div class="andon-grid">
        <div class="andon-kpi">
          <span class="k-code">${ev.hasStd ? `CICLO MEDIDO VS. ESTÁNDAR (${num(ev.std)} s)` : "CICLO MEDIDO (SIN ESTÁNDAR)"}</span>
          <span class="k-val" data-andon-val>${n1(ev.med)} <small>s${ev.hasStd ? ` (${ev.diffSegTxt})` : ""}</small></span>
        </div>
        <div class="andon-kpi">
          <span class="k-code">PROYECCIÓN TURNO 7,2 H (META: ${ev.metaBolsas || "—"})</span>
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
          <li>Mira un punto fijo (ej. <b>cuando cierra el molde</b>).</li>
          <li>Toca <b>MEDIR</b> justo en ese instante.</li>
          <li>Toca <b>PARAR</b> cuando el molde vuelva a cerrar y luego <b>GUARDAR</b>.</li>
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
    host.innerHTML = buildPanelInner(f);
    if (animar) {
      host.querySelectorAll("[data-andon-val]").forEach((el) => {
        el.classList.remove("qty-flash");
        void el.offsetWidth;
        el.classList.add("qty-flash");
      });
    }
  };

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
    }
  });
}

function openCronoModal(f, onSaved) {
  let estado = "idle"; // idle | running | done
  let startTime = 0;
  let rafId = null;
  let medidoActual = 0;
  let lastTenth = -1;

  const std = f.ciclo > 0 ? f.ciclo : 30;
  const R = 82;
  const C = +(2 * Math.PI * R).toFixed(2);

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
    onClose: () => stopLoop(),
    html: `
      <div class="ov" id="crono-ov" role="dialog" aria-modal="true" aria-label="Medir ciclo real">
        <div class="ovin crono-modal">
          <div class="crono-head">
            <div>
              <span class="sk-tag">SKU ${esc(f.sku)}</span>
              <h3>Verificador de ciclo real</h3>
            </div>
            <button class="btn ghost crono-close" id="crono-x" type="button" aria-label="Cerrar">✕</button>
          </div>

          <div class="crono-dial-box" id="crono-dial-box">
            <svg class="crono-ring" viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="${R}" class="ring-track"/>
              <circle cx="100" cy="100" r="${R}" class="ring-fill" id="crono-arc"
                      stroke-dasharray="${C}" stroke-dashoffset="${C}"/>
            </svg>
            <div class="crono-dial-inner">
              <small>ESTÁNDAR: ${f.ciclo > 0 ? `${num(f.ciclo)} s` : "—"}</small>
              <span class="dig" id="crono-dig">0,0</span>
              <span class="u" id="crono-sub">Listo para medir</span>
              <span class="crono-live-delta" id="crono-live-delta" hidden></span>
            </div>
          </div>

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
  const elPreview = $("#crono-preview", ov);
  const elMain = $("#crono-main", ov);
  const elCtrlRun = $("#crono-ctrl-run", ov);
  const elCtrlDone = $("#crono-ctrl-done", ov);

  const setRing = (seg) => {
    const ratio = std > 0 ? Math.min(1, seg / std) : 0;
    const offset = C * (1 - ratio);
    elArc.setAttribute("stroke-dashoffset", offset.toFixed(2));

    if (f.ciclo > 0) {
      let state = "ok";
      if (seg - f.ciclo >= 1) state = "bad";
      else if (seg - f.ciclo > 0.2) state = "warn";
      elDial.dataset.state = state;
    } else {
      delete elDial.dataset.state;
    }

    if (f.ciclo > 0 && seg > 0.5) {
      elLiveDelta.hidden = false;
      const diff = +(seg - f.ciclo).toFixed(1);
      if (estado === "done") {
        const sign = diff > 0 ? "+" : diff < 0 ? "−" : "";
        elLiveDelta.textContent = `Δ vs. est.: ${sign}${n1(Math.abs(diff))} s`;
      } else {
        elLiveDelta.textContent = diff <= 0
          ? `Quedan ${n1(Math.abs(diff))} s`
          : `+${n1(diff)} s sobre estándar`;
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
    const seg = (performance.now() - startTime) / 1000;
    const tenth = Math.floor(seg * 10);
    if (tenth !== lastTenth) {
      lastTenth = tenth;
      elDig.textContent = n1(seg);
      setRing(seg);
    }
    rafId = requestAnimationFrame(tick);
  };

  const start = () => {
    vib(30);
    estado = "running";
    startTime = performance.now();
    lastTenth = -1;
    elDial.classList.add("is-running");
    elPreview.hidden = true;
    elCtrlDone.hidden = true;
    elCtrlRun.hidden = false;
    elMain.textContent = "PARAR";
    elMain.classList.remove("solid");
    elMain.classList.add("stop");
    elSub.textContent = "Midiendo ciclo...";
    tick();
  };

  const stop = () => {
    if (estado !== "running") return;
    stopLoop();
    elDial.classList.remove("is-running");
    const seg = (performance.now() - startTime) / 1000;
    if (seg < 0.5) {
      reset();
      toast("Medición muy corta, intenta de nuevo");
      return;
    }

    vib([35, 30, 35]);
    estado = "done";
    medidoActual = +seg.toFixed(1);
    elDig.textContent = n1(medidoActual);
    setRing(medidoActual);
    elDig.classList.remove("qty-flash");
    void elDig.offsetWidth;
    elDig.classList.add("qty-flash");
    elSub.textContent = "Ciclo medido";

    const ev = evaluarCiclo(f, medidoActual);
    elPreview.hidden = false;
    elPreview.innerHTML = `
      <div class="andon ${ev.clase} role-anim">
        <div class="andon-top">
          <span class="pill ${ev.clase}">${ev.etiqueta}</span>
          <span class="andon-meta">${ev.hasStd ? `${ev.diffSegTxt} vs. estándar` : "Sin ciclo estándar"}</span>
        </div>
        <div class="andon-grid">
          <div class="andon-kpi">
            <span class="k-code">PROYECCIÓN 7,2 H</span>
            <span class="k-val">${ev.metaBolsas && ev.proyBolsas > 0 ? `${ev.proyBolsas} <small>bolsas</small>` : "—"}</span>
          </div>
          <div class="andon-kpi">
            <span class="k-code">VS. META (${ev.metaBolsas || "—"})</span>
            <span class="k-val"><small>${ev.diffBolsasTxt}</small></span>
          </div>
        </div>
        <p class="andon-note">${ev.aviso}</p>
      </div>`;

    elCtrlRun.hidden = true;
    elCtrlDone.hidden = false;
  };

  const reset = () => {
    stopLoop();
    estado = "idle";
    medidoActual = 0;
    lastTenth = -1;
    elDial.classList.remove("is-running");
    delete elDial.dataset.state;
    elArc.setAttribute("stroke-dashoffset", String(C));
    elDig.textContent = "0,0";
    elSub.textContent = "Listo para medir";
    elLiveDelta.hidden = true;
    elMain.textContent = "MEDIR";
    elMain.classList.remove("stop");
    elMain.classList.add("solid");
    elPreview.hidden = true;
    elCtrlDone.hidden = true;
    elCtrlRun.hidden = false;
  };

  const close = () => closeModal("crono");

  elMain.addEventListener("click", () => {
    if (estado === "idle") start();
    else if (estado === "running") stop();
  });

  $("#crono-retry", ov).addEventListener("click", reset);
  $("#crono-save", ov).addEventListener("click", () => {
    if (!medidoActual) return;
    vib([25, 40, 25]);
    saveCiclo(f.id, medidoActual);
    close();
    if (onSaved) onSaved();
    toast("Ciclo real guardado");
  });

  $("#crono-x", ov).addEventListener("click", close);
}