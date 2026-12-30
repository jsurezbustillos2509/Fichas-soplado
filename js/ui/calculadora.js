import { $, esc, num, n1, stats, secH, toast } from "./bloques.js";
import { getMachineCapabilities } from "../config.js";
import { getTurnoConfig, onTurnoConfigChange } from "./turno-config.js";

const SACO_KG = 25;

const vib = (pat = 25) => {
  try { if (navigator.vibrate) navigator.vibrate(pat); } catch (e) {}
};

function flash(...els) {
  els.forEach((el) => {
    if (!el) return;
    el.classList.remove("qty-flash");
    void el.offsetWidth;
    el.classList.add("qty-flash");
  });
}

function fechaBolivia() {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/La_Paz",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
  } catch (e) {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
}

function prepKey(id) {
  return `fp-mol-prep-${id}-${fechaBolivia()}`;
}

function loadPrepCount(id) {
  try {
    const raw = localStorage.getItem(prepKey(id));
    if (!raw) return 0;
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch (e) {
    return 0;
  }
}

function savePrepCount(id, count) {
  try {
    localStorage.setItem(prepKey(id), String(Math.max(0, Math.floor(count))));
  } catch (e) {}
}

function fmtSacos(kg) {
  if (!(kg > 0)) return "0 kg";
  const sacos = Math.floor(kg / SACO_KG);
  const resto = +(kg - sacos * SACO_KG).toFixed(1);
  if (sacos === 0) return `${n1(resto)} kg`;
  const sacoLbl = sacos === 1 ? "saco" : "sacos";
  return resto >= 0.05
    ? `${sacos} ${sacoLbl} + ${n1(resto)} kg`
    : `${sacos} ${sacoLbl} de 25 kg`;
}

function renderPesoCard(f, s) {
  const hasPeso = f.pesoG !== null && f.pesoG > 0;
  const tol = f.tolerancias && typeof f.tolerancias === "object" ? f.tolerancias : null;
  const minG = tol && tol.pesoMinG > 0 ? tol.pesoMinG : null;
  const maxG = tol && tol.pesoMaxG > 0 ? tol.pesoMaxG : null;
  const brutoG = tol && tol.pesoBrutoG > 0 ? tol.pesoBrutoG : null;

  let sub = "pendiente peso";
  if (hasPeso) {
    const parts = [];
    if (minG !== null && maxG !== null) {
      parts.push(`banda ${num(minG)}–${num(maxG)} g`);
    }
    if (brutoG !== null) {
      parts.push(`neto ${num(f.pesoG)} g / bruto ${num(brutoG)} g`);
    } else if (minG === null && maxG === null) {
      parts.push("peso neto");
    }
    if (s.porCiclo !== null) {
      parts.push(`${num(+(f.pesoG * s.porCiclo).toFixed(1))} g/ciclo`);
    }
    sub = parts.join(" · ");
  }

  return `
      <div class="stat">
        <span class="n${hasPeso ? "" : " pend-stat"}">${hasPeso ? num(f.pesoG) + " g" : "Por registrar"}</span>
        <span class="l">Peso del envase</span>
        <span class="h">${esc(sub)}</span>
      </div>`;
}

// ================= VISTA OPERADOR =================

export function renderOperador(f) {
  const s = stats(f);
  const horasTurno = getTurnoConfig().horas;
  const caps = getMachineCapabilities(f.layout);
  const isEmpirico = caps.calcMode === "empirico" || !caps.hasCiclo;
  const packUnit = caps.packUnit || "bolsas";
  const packUnitCap = packUnit.charAt(0).toUpperCase() + packUnit.slice(1);
  const tieneEnvBolsa = f.envasesPorBolsa !== null && f.envasesPorBolsa > 0;
  const tieneBolsas = f.bolsas !== null && f.bolsas > 0;
  const esBolsasHora = String(f.bolsasPeriodo || "").toUpperCase().includes("HORA");
  const bolsasTurnoStd = tieneBolsas
    ? (esBolsasHora ? Math.floor(f.bolsas * horasTurno) : f.bolsas)
    : null;

  const bolsasHoraTxt = tieneEnvBolsa && s.bolsasHora !== null
    ? n1(s.bolsasHora)
    : (tieneBolsas ? num(f.bolsas) : "Por registrar");
  const bolsasSub = tieneEnvBolsa && s.teorico !== null
    ? `${s.teorico} env/h ÷ ${f.envasesPorBolsa} env/bolsa`
    : (f.bolsasPeriodo ? esc(f.bolsasPeriodo) : "pendiente de registro");

  const moldesSub = s.porCiclo !== null
    ? `${f.moldes} ${f.moldes === 1 ? "molde" : "moldes"} × ${f.cavidades} cav.`
    : "pendiente moldes/cav.";

  const pesoCard = renderPesoCard(f, s);

  const tarjetasEstandar = isEmpirico
    ? `
      <div class="stat">
        <span class="n${s.porCiclo !== null ? "" : " pend-stat"}">${s.porCiclo !== null ? s.porCiclo : "Por registrar"}</span>
        <span class="l">Envases por ciclo</span>
        <span class="h">${moldesSub}</span>
      </div>
      <div class="stat">
        <span class="n${f.observaciones ? "" : " pend-stat"}" style="font-size:clamp(1rem,1.9vw,1.35rem);line-height:1.15">${f.observaciones ? esc(f.observaciones) : "Sin obs."}</span>
        <span class="l">Ritmo de carga</span>
        <span class="h">ciclo empírico del proceso</span>
      </div>
      <div class="stat">
        <span class="n${tieneEnvBolsa ? "" : " pend-stat"}">${tieneEnvBolsa ? num(f.envasesPorBolsa) : "Por registrar"}</span>
        <span class="l">Envases por bolsa</span>
        <span class="h">empaque estándar</span>
      </div>
      <div class="stat">
        <span class="n${tieneBolsas ? "" : " pend-stat"}">${tieneBolsas ? num(bolsasTurnoStd) : "Por registrar"}</span>
        <span class="l">${esc(packUnitCap)} por turno</span>
        <span class="h" id="op-bolsas-turno-sub">${esBolsasHora && tieneBolsas ? `${num(f.bolsas)}/h × ${n1(horasTurno)} h` : `turno de ${n1(horasTurno)} h`}</span>
      </div>
      ${pesoCard}`
    : `
      <div class="stat">
        <span class="n${s.porCiclo !== null ? "" : " pend-stat"}">${s.porCiclo !== null ? s.porCiclo : "Por registrar"}</span>
        <span class="l">Envases por ciclo</span>
        <span class="h">${moldesSub}</span>
      </div>
      <div class="stat">
        <span class="n${s.ciclosHora !== null ? "" : " pend-stat"}">${s.ciclosHora !== null ? s.ciclosHora : "Por registrar"}</span>
        <span class="l">Ciclos por hora</span>
        <span class="h">${f.ciclo !== null ? `3600 s ÷ ${num(f.ciclo)} s` : "pendiente ciclo"}</span>
      </div>
      <div class="stat">
        <span class="n${s.teorico !== null ? "" : " pend-stat"}">${s.teorico !== null ? s.teorico : "Por registrar"}</span>
        <span class="l">Envases/h teórico</span>
        <span class="h">sin paros ni rechazos</span>
      </div>
      <div class="stat">
        <span class="n${tieneEnvBolsa ? "" : " pend-stat"}">${tieneEnvBolsa ? num(f.envasesPorBolsa) : "Por registrar"}</span>
        <span class="l">Envases por bolsa</span>
        <span class="h">empaque estándar</span>
      </div>
      <div class="stat">
        <span class="n${bolsasHoraTxt === "Por registrar" ? " pend-stat" : ""}">${bolsasHoraTxt}</span>
        <span class="l">${tieneEnvBolsa || esBolsasHora ? `${esc(packUnitCap)} por hora` : `${esc(packUnitCap)} estándar`}</span>
        <span class="h">${bolsasSub}</span>
      </div>
      ${pesoCard}`;

  return `
    ${secH("OPERACIÓN", "Estándar operativo del puesto", "Meta y ritmo de producción")}
    <div class="stats">${tarjetasEstandar}</div>

    ${secH("META DE TURNO", "Calculadora rápida de producción", "Toca las horas de tu turno")}
    <div class="calc-box" id="op-calc">
      <div class="calc-controls">
        <button class="pill-btn" type="button" data-hrs="1">1 h</button>
        <button class="pill-btn" type="button" data-hrs="4">4 h</button>
        <button class="pill-btn active" type="button" data-hrs-turno="1" data-hrs="${horasTurno}">${n1(horasTurno)} h (Turno)</button>
        <label class="calc-inline-lbl">
          Horas:
          <input class="calc-input" id="op-hrs" type="number" min="0.1" max="24" step="0.1" value="${horasTurno}">
        </label>
      </div>
      <div class="mix-grid">
        <div class="mix-card hi">
          <div class="code">OBJETIVO EN ${esc(packUnit.toUpperCase())}</div>
          <div class="name">${esc(packUnitCap)} a entregar</div>
          <div class="qty" id="op-res-bolsas">—</div>
        </div>
        <div class="mix-card">
          <div class="code">PRODUCCIÓN TOTAL</div>
          <div class="name">Envases estándar</div>
          <div class="qty" id="op-res-env">—</div>
        </div>
        ${isEmpirico ? "" : `
        <div class="mix-card">
          <div class="code">CONSUMO ESTIMADO</div>
          <div class="name">Material requerido</div>
          <div class="qty" id="op-res-kg">—</div>
        </div>`}
      </div>
      ${!tieneEnvBolsa ? `<p class="note"><span class="flag">DATO PENDIENTE</span>Agrega la columna <b>envases_por_bolsa</b> en tu hoja Recetas para calcular automáticamente las ${esc(packUnit)} por turno.</p>` : ""}
    </div>`;
}

export function bindOperador(f) {
  const box = $("#op-calc");
  if (!box) return;
  const s = stats(f);
  const caps = getMachineCapabilities(f.layout);
  const isEmpirico = caps.calcMode === "empirico" || !caps.hasCiclo;
  const packUnit = caps.packUnit || "bolsas";
  const esBolsasHora = String(f.bolsasPeriodo || "").toUpperCase().includes("HORA");
  const input = $("#op-hrs", box);
  const btnTurno = box.querySelector("[data-hrs-turno]");
  const btns = [...box.querySelectorAll("[data-hrs]")];
  const elBolsasTurnoSub = $("#op-bolsas-turno-sub");

  const elBolsas = $("#op-res-bolsas", box);
  const elEnv = $("#op-res-env", box);
  const elKg = $("#op-res-kg", box);

  const getBolsasTurno = (horasTurno) => (
    f.bolsas !== null && f.bolsas > 0
      ? (esBolsasHora ? f.bolsas * horasTurno : f.bolsas)
      : 0
  );

  const update = (hrs, animar = true) => {
    const horasTurno = getTurnoConfig().horas;
    const bolsasTurno = getBolsasTurno(horasTurno);
    const h = Math.max(0, Number(hrs) || 0);

    if (isEmpirico) {
      const totalBolsas = bolsasTurno > 0 ? (bolsasTurno * h) / horasTurno : 0;
      const totalEnv = f.envasesPorBolsa !== null && f.envasesPorBolsa > 0
        ? Math.round(totalBolsas * f.envasesPorBolsa)
        : 0;
      const bolsasFmt = Math.abs(totalBolsas - Math.round(totalBolsas)) < 0.01
        ? Math.round(totalBolsas).toLocaleString("es-ES")
        : n1(totalBolsas);

      elBolsas.innerHTML = bolsasTurno > 0 ? `${bolsasFmt} <small>${esc(packUnit)}</small>` : `<small>Por registrar</small>`;
      elEnv.innerHTML = bolsasTurno > 0 && f.envasesPorBolsa > 0
        ? `${totalEnv.toLocaleString("es-ES")} <small>env.</small>`
        : `<small>Por registrar</small>`;
    } else {
      const totalEnv = s.teorico !== null ? Math.round(s.teorico * h) : 0;
      const totalBolsas = f.envasesPorBolsa > 0 && s.teorico !== null
        ? totalEnv / f.envasesPorBolsa
        : (bolsasTurno > 0 ? (bolsasTurno * h) / horasTurno : 0);
      const totalKg = f.pesoG > 0 ? (totalEnv * f.pesoG) / 1000 : 0;

      elBolsas.innerHTML = (f.envasesPorBolsa > 0 && s.teorico !== null) || bolsasTurno > 0
        ? `${Math.floor(totalBolsas).toLocaleString("es-ES")} <small>${esc(packUnit)}</small>`
        : `<small>Por registrar</small>`;
      elEnv.innerHTML = s.teorico > 0
        ? `${totalEnv.toLocaleString("es-ES")} <small>env.</small>`
        : `<small>Por registrar</small>`;
      if (elKg) {
        elKg.innerHTML = f.pesoG > 0 && s.teorico > 0
          ? `${n1(totalKg)} <small>kg</small>`
          : `<small>Por registrar</small>`;
      }
    }

    btns.forEach((b) => b.classList.toggle("active", Math.abs(Number(b.dataset.hrs) - h) < 0.01));
    if (animar) flash(elBolsas, elEnv, elKg);
  };

  btns.forEach((b) => b.addEventListener("click", () => {
    input.value = b.dataset.hrs;
    update(b.dataset.hrs, true);
  }));
  input.addEventListener("input", () => update(input.value, true));

  const off = onTurnoConfigChange((cfg) => {
    if (!box.isConnected) {
      off();
      return;
    }
    if (btnTurno) {
      btnTurno.dataset.hrs = cfg.horas;
      btnTurno.textContent = `${n1(cfg.horas)} h (Turno)`;
    }
    if (elBolsasTurnoSub && f.bolsas > 0) {
      elBolsasTurnoSub.textContent = esBolsasHora
        ? `${num(f.bolsas)}/h × ${n1(cfg.horas)} h`
        : `turno de ${n1(cfg.horas)} h`;
    }
    input.value = cfg.horas;
    update(cfg.horas, true);
  });

  update(getTurnoConfig().horas, false);
}

// ================= VISTA MOLINERO =================

export function renderMolinero(f) {
  const p = f.preparada;
  const baseKg = p?.mp1?.kg;

  if (baseKg === null || baseKg === undefined || baseKg <= 0) {
    return `
      ${secH("PREPARADA / MOLINO", "Fórmula de materia prima", "Por registrar")}
      <div class="empty">
        <span class="flag">POR REGISTRAR</span>
        <p>Esta ficha aún no tiene cargada su fórmula de preparada. Completa los datos de materia prima y masterbatch para habilitar la calculadora del molinero.</p>
      </div>`;
  }

  const tieneMp2 = Boolean(p.mp2.nombre || p.mp2.kg > 0);
  const tieneMaster = Boolean(p.master.nombre || p.master.gr > 0);
  const tieneMasterCalc = p.master.gr > 0;
  const tieneMolido = p.molido.minKg !== null || p.molido.maxKg !== null;
  const fechaHoy = fechaBolivia();

  return `
    ${secH("PREPARADA / MOLINO", "Calculadora interactiva de mezcla", `Base estándar: ${num(baseKg)} kg de ${p.mp1.nombre || "MP1"}`)}
    <div class="calc-box" id="mol-calc">
      <div class="calc-controls">
        <button class="pill-btn" type="button" data-mult="0.5">½×</button>
        <button class="pill-btn active" type="button" data-mult="1">1× Base</button>
        <button class="pill-btn" type="button" data-mult="1.5">1,5×</button>
        <button class="pill-btn" type="button" data-mult="2">2×</button>
        <div class="calc-inputs-right">
          <label class="calc-inline-lbl">
            ${esc(p.mp1.nombre || "MP1")} (kg):
            <input class="calc-input" id="mol-mp1" type="number" min="0" step="0.5" value="${baseKg}">
          </label>
          ${tieneMasterCalc ? `
          <label class="calc-inline-lbl">
            Master (g):
            <input class="calc-input" id="mol-master" type="number" min="0" step="10" inputmode="numeric" value="${Math.round(p.master.gr)}">
          </label>` : ""}
        </div>
      </div>

      ${tieneMasterCalc ? `
      <div class="mol-master-mode" role="group" aria-label="Modo de ajuste de Masterbatch">
        <span class="mol-mode-lbl">Al editar Master:</span>
        <button class="pill-btn active" type="button" data-master-mode="scale">Escalar mezcla</button>
        <button class="pill-btn" type="button" data-master-mode="solo">Ajustar solo % master</button>
        <span class="mol-master-pct" id="mol-master-pct"></span>
      </div>` : ""}

      <input class="calc-slider" id="mol-slider" type="range" min="0" max="${baseKg * 2}" step="0.5" value="${baseKg}" aria-label="Ajustar kilos de materia prima principal">

      <!-- Barra visual proporcional de composición de mezcla -->
      <div class="ratio-bar-wrap" id="mol-ratio-wrap">
        <div class="ratio-bar" id="mol-ratio-bar" aria-label="Proporción de ingredientes"></div>
        <div class="ratio-legend" id="mol-ratio-legend"></div>
      </div>

      <div class="mix-grid">
        <div class="mix-card hi" id="mol-card-mp1">
          <div class="code">CÓD. ${esc(p.mp1.codigo || "POR ANOTAR")}</div>
          <div class="name">${esc(p.mp1.nombre || "Materia Prima 1")}</div>
          <div class="qty" id="mol-q-mp1">${n1(baseKg)} <small>kg</small></div>
        </div>

        ${tieneMp2 ? `
        <div class="mix-card">
          <div class="code">CÓD. ${esc(p.mp2.codigo || "POR ANOTAR")}</div>
          <div class="name">${esc(p.mp2.nombre || "Materia Prima 2")}</div>
          <div class="qty" id="mol-q-mp2">${n1(p.mp2.kg || 0)} <small>kg</small></div>
        </div>` : ""}

        ${tieneMaster ? `
        <div class="mix-card" id="mol-card-master">
          <div class="code">CÓD. ${esc(p.master.codigo || "POR ANOTAR")}</div>
          <div class="name">${esc(p.master.nombre || "Masterbatch")}</div>
          <div class="qty" id="mol-q-master">${Math.round(p.master.gr || 0)} <small>g</small></div>
        </div>` : ""}

        ${tieneMolido ? `
        <div class="mix-card">
          <div class="code">RECUPERADO / MOLIDO</div>
          <div class="name">Rango sugerido</div>
          <div class="qty" id="mol-q-molido">—</div>
        </div>` : ""}
      </div>

      <div class="mol-sacks" id="mol-sacks"></div>
      <div class="mol-warn" id="mol-warn" hidden role="alert"></div>

      <p class="note" id="mol-total"></p>

      <div class="mol-prep-box" id="mol-prep-box" data-no-export="true">
        <div class="mol-prep-head">
          <span class="k-code">PREPARADAS DEL TURNO (${fechaHoy})</span>
          <span class="mol-prep-meta" id="mol-prep-meta"></span>
        </div>
        <div class="mol-prep-row">
          <button class="btn" id="mol-prep-minus" type="button" aria-label="Restar 1 preparada">−1</button>
          <span class="mol-prep-count" id="mol-prep-count">0</span>
          <button class="btn solid" id="mol-prep-plus" type="button">+1 preparada</button>
          <button class="pill-btn" id="mol-prep-reset" type="button">Reiniciar</button>
        </div>
        <div class="av-prog-track" aria-hidden="true">
          <div class="av-prog-fill" id="mol-prep-fill" style="width:0%"></div>
        </div>
      </div>
    </div>`;
}

export function bindMolinero(f) {
  const box = $("#mol-calc");
  if (!box) return;
  const p = f.preparada;
  const baseKg = p.mp1.kg;
  const baseMaster = p.master.gr || 0;
  const input = $("#mol-mp1", box);
  const inputMaster = $("#mol-master", box);
  const slider = $("#mol-slider", box);
  const cardMp1 = $("#mol-card-mp1", box);
  const cardMaster = $("#mol-card-master", box);
  const ratioBar = $("#mol-ratio-bar", box);
  const ratioLegend = $("#mol-ratio-legend", box);
  const elSacks = $("#mol-sacks", box);
  const elWarn = $("#mol-warn", box);
  const elMasterPct = $("#mol-master-pct", box);
  const btns = [...box.querySelectorAll("[data-mult]")];
  const modeBtns = [...box.querySelectorAll("[data-master-mode]")];

  const elPrepMeta = $("#mol-prep-meta", box);
  const elPrepCount = $("#mol-prep-count", box);
  const elPrepFill = $("#mol-prep-fill", box);

  const s = stats(f);
  const kgHora = f.pesoG > 0 && s.teorico > 0 ? (s.teorico * f.pesoG) / 1000 : 0;
  const baseSinMolido = baseKg + (p.mp2.kg || 0) + baseMaster / 1000;
  const pesoBaseMin = baseSinMolido + (p.molido.minKg ?? p.molido.maxKg ?? 0);
  const pesoBaseMax = baseSinMolido + (p.molido.maxKg ?? p.molido.minKg ?? 0);

  let masterMode = "scale"; // "scale" | "solo"
  let currentKg = baseKg;
  let masterSoloGr = baseMaster;
  let prepCount = loadPrepCount(f.id);

  const calcPrepEst = () => {
    const horasTurno = getTurnoConfig().horas;
    const kgTurno = kgHora > 0 ? kgHora * horasTurno : 0;
    if (!(kgTurno > 0 && pesoBaseMin > 0)) {
      return { horasTurno, kgTurno: 0, prepMin: 0, prepMax: 0, prepAvg: 0, txt: "" };
    }
    const prepMin = kgTurno / pesoBaseMax;
    const prepMax = kgTurno / pesoBaseMin;
    const prepAvg = (prepMin + prepMax) / 2;
    const rangoPrep = Math.abs(prepMax - prepMin) >= 0.05 ? `${n1(prepMin)} a ${n1(prepMax)}` : n1(prepMin);
    return {
      horasTurno,
      kgTurno,
      prepMin,
      prepMax,
      prepAvg,
      txt: ` · Turno ${n1(horasTurno)} h (${n1(kgTurno)} kg): aprox. <b>${rangoPrep} preparadas</b>.`
    };
  };

  const paintPrep = () => {
    const est = calcPrepEst();
    if (elPrepCount) elPrepCount.textContent = String(prepCount);
    if (est.prepAvg > 0) {
      const target = Math.max(1, Math.ceil(est.prepAvg));
      const pct = Math.min(100, Math.round((prepCount / target) * 100));
      if (elPrepMeta) elPrepMeta.textContent = `${prepCount} / ~${n1(est.prepAvg)} est. (${pct}%)`;
      if (elPrepFill) {
        elPrepFill.style.width = `${pct}%`;
        elPrepFill.className = `av-prog-fill${prepCount >= target ? " ok" : ""}`;
      }
    } else {
      if (elPrepMeta) elPrepMeta.textContent = `${prepCount} hechas hoy`;
      if (elPrepFill) elPrepFill.style.width = "0%";
    }
  };

  const update = (kgActual, origen = "mp1") => {
    currentKg = Math.max(0, Number(kgActual) || 0);
    const kg = currentKg;
    const ratio = kg / baseKg;
    const grMaster = masterMode === "solo" && inputMaster
      ? masterSoloGr
      : baseMaster * ratio;

    if (origen !== "mp1") input.value = +kg.toFixed(1);
    if (inputMaster && origen !== "master") {
      inputMaster.value = Math.round(grMaster);
      if (masterMode === "scale") masterSoloGr = grMaster;
    }
    if (kg > Number(slider.max)) slider.max = Math.ceil(kg * 1.25);
    if (origen !== "slider") slider.value = kg;

    const desdeMaster = origen === "master" && Boolean(cardMaster);
    if (cardMp1) cardMp1.classList.toggle("hi", !desdeMaster);
    if (cardMaster) cardMaster.classList.toggle("hi", desdeMaster);

    $("#mol-q-mp1", box).innerHTML = `${n1(kg)} <small>kg</small>`;

    const elMp2 = $("#mol-q-mp2", box);
    const kgMp2 = (p.mp2.kg || 0) * ratio;
    if (elMp2) elMp2.innerHTML = `${n1(kgMp2)} <small>kg</small>`;

    const virgenKg = kg + kgMp2;
    const masterPct = virgenKg > 0 ? (grMaster / (virgenKg * 10)) : 0;
    if (elMasterPct) {
      elMasterPct.innerHTML = `Master sobre virgen: <b>${masterPct.toFixed(2).replace(".", ",")}%</b>`;
    }

    const elMaster = $("#mol-q-master", box);
    if (elMaster) {
      const extraKg = grMaster >= 1000 ? ` <small>(${(grMaster / 1000).toFixed(2).replace(".", ",")} kg)</small>` : "";
      const pctSub = virgenKg > 0 ? ` <small>· ${masterPct.toFixed(2).replace(".", ",")}% s/v</small>` : "";
      elMaster.innerHTML = `${Math.round(grMaster)} <small>g</small>${extraKg}${pctSub}`;
    }

    const elMolido = $("#mol-q-molido", box);
    const minM = p.molido.minKg !== null ? p.molido.minKg * ratio : null;
    const maxM = p.molido.maxKg !== null ? p.molido.maxKg * ratio : null;
    if (elMolido) {
      if (minM !== null && maxM !== null) elMolido.innerHTML = `${n1(minM)}–${n1(maxM)} <small>kg</small>`;
      else elMolido.innerHTML = `${n1(minM ?? maxM ?? 0)} <small>kg</small>`;
    }

    // Barra visual proporcional (usa promedio de molido si es rango)
    const molAvg = minM !== null && maxM !== null ? (minM + maxM) / 2 : (minM ?? maxM ?? 0);
    const masterKg = grMaster / 1000;
    const sumMix = kg + kgMp2 + masterKg + molAvg;
    if (sumMix > 0) {
      const segs = [
        { cls: "seg-mp1", label: p.mp1.nombre || "MP1", val: kg },
        { cls: "seg-mp2", label: p.mp2.nombre || "MP2", val: kgMp2 },
        { cls: "seg-mol", label: "Molido", val: molAvg },
        { cls: "seg-mas", label: "Master", val: masterKg }
      ].filter((x) => x.val > 0);
      ratioBar.innerHTML = segs
        .map((x) => `<span class="ratio-seg ${x.cls}" style="width:${((x.val / sumMix) * 100).toFixed(2)}%" title="${esc(x.label)}: ${((x.val / sumMix) * 100).toFixed(1)}%"></span>`)
        .join("");
      ratioLegend.innerHTML = segs
        .map((x) => `<span><i class="${x.cls}"></i>${esc(x.label)} <b>${((x.val / sumMix) * 100).toFixed(1).replace(".", ",")}%</b></span>`)
        .join("");
    } else {
      ratioBar.innerHTML = "";
      ratioLegend.innerHTML = "";
    }

    // Peso total de la preparada
    const baseTotal = kg + kgMp2 + masterKg;
    const totMin = baseTotal + (minM ?? maxM ?? 0);
    const totMax = baseTotal + (maxM ?? minM ?? 0);
    const totTxt = minM !== null && maxM !== null && Math.abs(totMax - totMin) >= 0.05
      ? `${n1(totMin)} a ${n1(totMax)}`
      : n1(totMin);

    // Sacos de 25 kg + autonomía de tolva
    if (elSacks) {
      const items = [
        `<span><b>${esc(p.mp1.nombre || "MP1")}:</b> ${fmtSacos(kg)}</span>`
      ];
      if (kgMp2 > 0) {
        items.push(`<span><b>${esc(p.mp2.nombre || "MP2")}:</b> ${fmtSacos(kgMp2)}</span>`);
      }
      if (kgHora > 0 && sumMix > 0) {
        const autoH = sumMix / kgHora;
        items.push(`<span><b>Autonomía tolva:</b> ~${n1(autoH)} h (${n1(kgHora)} kg/h)</span>`);
      }
      elSacks.innerHTML = items.join(" · ");
    }

    // Alerta % molido (> 25 % ámbar, > 35 % rojo)
    if (elWarn) {
      const molMinVal = minM ?? maxM ?? 0;
      const molMaxVal = maxM ?? minM ?? 0;
      const denomMin = baseTotal + molMinVal;
      const denomMax = baseTotal + molMaxVal;
      const pctMolMin = denomMin > 0 ? (molMinVal / denomMin) * 100 : 0;
      const pctMolMax = denomMax > 0 ? (molMaxVal / denomMax) * 100 : 0;
      const pctTxt = Math.abs(pctMolMax - pctMolMin) >= 0.2
        ? `${n1(pctMolMin)}–${n1(pctMolMax)}%`
        : `${n1(pctMolMax)}%`;

      if (pctMolMax > 35) {
        elWarn.hidden = false;
        elWarn.className = "mol-warn bad";
        elWarn.textContent = `⚠ Molido ${pctTxt} — Exceso de molido: riesgo de fragilidad / líneas de flujo.`;
      } else if (pctMolMax > 25) {
        elWarn.hidden = false;
        elWarn.className = "mol-warn warn";
        elWarn.textContent = `⚠ Molido ${pctTxt} — Porcentaje alto (> 25 %): vigilar resistencia e impacto del envase.`;
      } else {
        elWarn.hidden = true;
        elWarn.className = "mol-warn";
        elWarn.textContent = "";
      }
    }

    const est = calcPrepEst();
    $("#mol-total", box).innerHTML = `Proporción activa: <b>${Math.round(ratio * 100)}%</b> de una preparada base · Peso total aprox. de la mezcla: <b>${totTxt} kg</b>${est.txt || "."}`;

    btns.forEach((b) => b.classList.toggle("active", Math.abs(Number(b.dataset.mult) - ratio) < 0.01));
    if (origen !== "init" && origen !== "slider") {
      flash($("#mol-q-mp1", box), elMp2, elMaster, elMolido);
    }
  };

  btns.forEach((b) => b.addEventListener("click", () => {
    const val = +(baseKg * Number(b.dataset.mult)).toFixed(2);
    if (masterMode === "scale") masterSoloGr = baseMaster * Number(b.dataset.mult);
    update(val, "btn");
  }));
  slider.addEventListener("input", () => update(slider.value, "slider"));
  slider.addEventListener("change", () => flash($("#mol-q-mp1", box), $("#mol-q-mp2", box), $("#mol-q-master", box), $("#mol-q-molido", box)));
  input.addEventListener("input", () => update(input.value, "mp1"));

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      masterMode = btn.dataset.masterMode === "solo" ? "solo" : "scale";
      modeBtns.forEach((b) => b.classList.toggle("active", b === btn));
      if (masterMode === "solo" && inputMaster) {
        masterSoloGr = Math.max(0, Number(inputMaster.value) || 0);
      } else if (masterMode === "scale") {
        update(currentKg, "mode");
      }
    });
  });

  if (inputMaster && baseMaster > 0) {
    inputMaster.addEventListener("input", () => {
      const gr = Math.max(0, Number(inputMaster.value) || 0);
      masterSoloGr = gr;
      if (masterMode === "solo") {
        update(currentKg, "master");
      } else {
        update((gr / baseMaster) * baseKg, "master");
      }
    });
  }

  // Contador +1 preparada del turno
  const btnPrepPlus = $("#mol-prep-plus", box);
  const btnPrepMinus = $("#mol-prep-minus", box);
  const btnPrepReset = $("#mol-prep-reset", box);
  if (btnPrepPlus) {
    btnPrepPlus.addEventListener("click", () => {
      vib(30);
      prepCount += 1;
      savePrepCount(f.id, prepCount);
      paintPrep();
      flash(elPrepCount);
    });
  }
  if (btnPrepMinus) {
    btnPrepMinus.addEventListener("click", () => {
      if (prepCount <= 0) return;
      vib(20);
      prepCount -= 1;
      savePrepCount(f.id, prepCount);
      paintPrep();
      flash(elPrepCount);
    });
  }
  if (btnPrepReset) {
    btnPrepReset.addEventListener("click", () => {
      if (!window.confirm("¿Reiniciar el contador de preparadas de hoy?")) return;
      vib([20, 30, 20]);
      prepCount = 0;
      savePrepCount(f.id, prepCount);
      paintPrep();
      toast("Contador de preparadas reiniciado");
    });
  }

  const off = onTurnoConfigChange(() => {
    if (!box.isConnected) {
      off();
      return;
    }
    update(currentKg, "turno");
    paintPrep();
  });

  update(baseKg, "init");
  paintPrep();
}