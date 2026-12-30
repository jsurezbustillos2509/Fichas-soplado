// Utilidades globales, formato y componentes reutilizables para HMIs

export const $ = (s, r = document) => r.querySelector(s);

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

export const num = (v) =>
  v === null || v === undefined ? "Por registrar" : String(v).replace(".", ",");

export const n1 = (v) =>
  v === null || v === undefined ? "Por registrar" : Number(v).toFixed(1).replace(".", ",");

export const secs = (v, f) =>
  v === null || v === undefined ? "Por registrar" : (v * f.unidad.factor).toFixed(1).replace(".", ",");

export const dateEs = (d) => (d ? d.split("-").reverse().join("/") : "");

export function stats(f) {
  const hasMolde = f.moldes !== null && f.cavidades !== null && f.moldes > 0 && f.cavidades > 0;
  const hasCiclo = f.ciclo !== null && f.ciclo > 0;
  const porCiclo = hasMolde ? f.moldes * f.cavidades : null;
  const ciclosHora = hasCiclo ? Math.round(3600 / f.ciclo) : null;
  const teorico = hasCiclo && porCiclo !== null ? Math.round((3600 / f.ciclo) * porCiclo) : null;
  const bolsasHora =
    teorico !== null && f.envasesPorBolsa !== null && f.envasesPorBolsa > 0
      ? teorico / f.envasesPorBolsa
      : null;
  return { porCiclo, ciclosHora, teorico, bolsasHora };
}

export const moldesTxt = (f) =>
  f.moldes !== null && f.cavidades !== null && f.moldes > 0 && f.cavidades > 0
    ? `${f.moldes} ${f.moldes === 1 ? "MOLDE" : "MOLDES"} × ${f.cavidades} ${f.cavidades === 1 ? "CAVIDAD" : "CAVIDADES"}`
    : "MOLDES × CAVIDADES: POR REGISTRAR";

let toastT;
export function toast(msg) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  t.classList.remove("toast-pop");
  void t.offsetWidth;
  t.classList.add("toast-pop");
  clearTimeout(toastT);
  toastT = setTimeout(() => {
    t.hidden = true;
  }, 2900);
}

// Reintenta con local (si usó miniatura) y luego fallback remoto antes de mostrar "Sin foto"
export function bindFotoFallback(imgEl) {
  if (!imgEl || imgEl.dataset.fbBound === "1") return;
  imgEl.dataset.fbBound = "1";
  imgEl.addEventListener("error", () => {
    const localFb = imgEl.dataset.fallbackLocal;
    if (localFb && imgEl.dataset.triedLocal !== "1") {
      imgEl.dataset.triedLocal = "1";
      imgEl.removeAttribute("srcset");
      imgEl.src = localFb;
      return;
    }
    const fb = imgEl.dataset.fallback;
    if (fb && imgEl.dataset.triedFb !== "1") {
      imgEl.dataset.triedFb = "1";
      imgEl.crossOrigin = "anonymous";
      imgEl.src = fb;
      return;
    }
    const box = imgEl.parentElement;
    if (box) {
      box.classList.add("ph-empty");
      box.innerHTML = "<span>Sin foto</span>";
    }
  });
}

const LOCAL_ENVASE_RE = /^(?:\.\/)?img\/envases\/([^/]+)\.(?:jpg|jpeg|png|webp)$/i;

// Render de imagen con soporte de miniaturas WebP, fallback local/remoto y dimensiones anti-CLS
export function fotoImgHtml(f, { eager = false, highPriority = false, cls = "", thumb = false, sizes = "" } = {}) {
  if (!f.foto) return "";
  const isExternal = /^https?:\/\//i.test(f.foto);
  const corsAttr = isExternal ? ' crossorigin="anonymous"' : "";
  const fbAttr = f.fotoFallback ? ` data-fallback="${esc(f.fotoFallback)}"` : "";
  const loadAttr = eager ? ' loading="eager"' : ' loading="lazy"';
  const prioAttr = highPriority ? ' fetchpriority="high"' : "";
  const clsAttr = cls ? ` class="${esc(cls)}"` : "";

  const thumbMatch = thumb ? String(f.foto).match(LOCAL_ENVASE_RE) : null;
  if (thumbMatch) {
    const stem = thumbMatch[1];
    const t160 = `img/envases/thumbs/${stem}-160.webp`;
    const t320 = `img/envases/thumbs/${stem}-320.webp`;
    const sizesVal = sizes || "(max-width: 640px) 160px, 240px";
    return `<img${clsAttr} src="${esc(t320)}" srcset="${esc(t160)} 160w, ${esc(t320)} 320w" sizes="${esc(sizesVal)}" width="160" height="286" alt="Envase ${esc(f.desc || f.sku)}" data-fallback-local="${esc(f.foto)}" data-fallback="${esc(f.fotoFallback || "")}"${loadAttr}${prioAttr} decoding="async">`;
  }

  return `<img${clsAttr} src="${esc(f.foto)}" width="768" height="1376" alt="Envase ${esc(f.desc || f.sku)}"${corsAttr}${fbAttr}${loadAttr}${prioAttr} decoding="async">`;
}

// Conteo animado suave para KPIs numéricos
export function animateCounters(root = document) {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.querySelectorAll("[data-count-to]").forEach((el) => {
    const target = Number(el.dataset.countTo);
    const suffix = el.dataset.suffix || "";
    if (!Number.isFinite(target)) return;
    const duration = 520;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// ---------------- PIEZAS REUTILIZABLES PARA CUALQUIER HMI ----------------

export const secH = (tag, title, sub = "") =>
  `<div class="sec-h"><span class="tag">${esc(tag)}</span><h2>${esc(title)}</h2>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</div>`;

function axisTicks(max) {
  const st = [12, 10, 8, 6, 5, 4, 3, 2, 1].find((s) => max / s >= 4) || 1;
  const t = [];
  for (let v = 0; v <= max + 1e-9; v += st) t.push(v);
  return t;
}

const axisHtml = (max) =>
  `<div class="axis"><span></span><div class="ticks">${axisTicks(max)
    .map((t) => `<span style="left:${(t / max) * 100}%">${t} s</span>`)
    .join("")}</div><span></span></div>`;

const gridLines = (max) =>
  axisTicks(max)
    .slice(1)
    .map((t) => `<i class="gl" style="left:${(t / max) * 100}%"></i>`)
    .join("");

function renderNota(n) {
  if (!n) return "";
  if (typeof n === "object") {
    const flagHtml = n.flag ? `<span class="flag">${esc(n.flag)}</span>` : "";
    return `<p class="note">${flagHtml}${esc(n.text || "")}</p>`;
  }
  return `<p class="note">${esc(n)}</p>`;
}

// 1) Barras simples interactivas (ej. TIME 1 en QCM-75 / QCM-75-1)
export function bloqueBarrasSimples(f, items, nota = "") {
  const max = f.ciclo && f.ciclo > 0 ? f.ciclo : 30;
  const bars = items
    .map(([n, v], idx) => {
      if (v === null || v === undefined) {
        return `<div class="brow pend">
          <div class="lb">${esc(n)}</div>
          <div class="track pend-track"><span>Por registrar</span></div>
          <div class="vl pend-txt">Por reg.</div>
        </div>`;
      }
      const sVal = v * f.unidad.factor;
      const pct = Math.min(100, (sVal / max) * 100);
      const pctLabel = max > 0 && v > 0 ? `${Math.round((sVal / max) * 100)}%` : "0%";
      return `<div class="brow${v === 0 ? " zero" : ""}" style="--d:${Math.min(idx * 25, 250)}ms" title="${esc(n)}: ${secs(v, f)} s (${pctLabel} del ciclo)">
        <div class="lb">${esc(n)}</div>
        <div class="track" role="img" aria-label="${esc(n)}: ${secs(v, f)} segundos">
          ${gridLines(max)}${v > 0 ? `<div class="fill" style="--w:${pct.toFixed(2)}%;width:max(4px,${pct.toFixed(2)}%)"></div>` : ""}
        </div>
        <div class="vl">${secs(v, f)} s<small>val ${num(v)} · ${pctLabel}</small></div>
      </div>`;
    })
    .join("");
  return `${axisHtml(max)}<div class="bars">${bars}</div>${renderNota(nota)}`;
}

// 2) Barras dobles L/R interactivas (ej. BEKUM)
export function bloqueBarrasDobles(f, items, notas = []) {
  const max = f.ciclo && f.ciclo > 0 ? f.ciclo : 30;
  const bars = items
    .map(([n, l, r], idx) => {
      if ((l === null || l === undefined) && (r === null || r === undefined)) {
        return `<div class="brow pend">
          <div class="lb">${esc(n)}</div>
          <div class="track two pend-track"><span>Por registrar</span></div>
          <div class="vl2 pend-txt"><span>Por reg.</span></div>
        </div>`;
      }
      const lv = l ?? 0;
      const rv = r ?? 0;
      const ls = lv * f.unidad.factor;
      const rs = rv * f.unidad.factor;
      const wl = Math.min(100, (ls / max) * 100);
      const wr = Math.min(100, (rs / max) * 100);
      const rawDiff = Math.abs(ls - rs);
      const df = rawDiff > 1e-9;
      const ls1 = +ls.toFixed(1);
      const rs1 = +rs.toFixed(1);
      const diff1 = +rawDiff.toFixed(1);
      const consistent1Dec = diff1 > 0 && Math.abs(Math.abs(ls1 - rs1) - diff1) < 1e-9;
      const prec = df && !consistent1Dec ? 2 : 1;
      const fmtSec = (v) => v.toFixed(prec).replace(".", ",");
      const diffTxt = rawDiff.toFixed(prec).replace(".", ",");
      return `<div class="brow${lv === 0 && rv === 0 ? " zero" : ""}" style="--d:${Math.min(idx * 22, 260)}ms">
        <div class="lb">${esc(n)}${df ? ` <span class="delta-chip" title="Asimetría L/R">Δ ${diffTxt}s</span>` : ""}</div>
        <div class="track two" role="img" aria-label="${esc(n)}: izq ${fmtSec(ls)} s, der ${fmtSec(rs)} s">
          ${gridLines(max)}
          ${lv > 0 ? `<div class="fill l" style="--w:${wl.toFixed(2)}%;width:max(4px,${wl.toFixed(2)}%)"></div>` : ""}
          ${rv > 0 ? `<div class="fill r" style="--w:${wr.toFixed(2)}%;width:max(4px,${wr.toFixed(2)}%)"></div>` : ""}
        </div>
        <div class="vl2">
          <span class="l${lv === 0 ? " z" : ""}"><i>L</i>${fmtSec(ls)} s</span>
          <span class="r${rv === 0 ? " z" : ""}${df ? " df" : ""}"><i>R</i>${fmtSec(rs)} s</span>
        </div>
      </div>`;
    })
    .join("");
  const leyenda = `<div class="bar-legend"><span><i class="l"></i>IZQ (L)</span><span><i class="r"></i>DER (R)</span><span class="delta-hint">Δ = diferencia entre brazos</span></div>`;
  return `${axisHtml(max)}<div class="bars">${bars}</div>${leyenda}${notas.map(renderNota).join("")}`;
}

// 3) Tablas L/R a dos columnas (ej. TIME 2 y PQ1)
const ptab = (rows) =>
  `<div class="ptab"><div class="phead"><span>Parámetro</span><span>L</span><span>R</span></div>${rows
    .map(([n, l, r]) => {
      const cell = (v, extra = "") =>
        v === null || v === undefined
          ? `<div class="v pend ${extra}">Por reg.</div>`
          : `<div class="v${v === 0 ? " zero" : ""} ${extra}">${num(v)}</div>`;
      const isDiff = r !== undefined && l !== null && r !== null && l !== r;
      return `<div class="prow${isDiff ? " has-diff" : ""}"><div class="nm">${esc(n)}</div>${
        r === undefined ? cell(l, "one") : `${cell(l)}${cell(r, isDiff ? "df-cell" : "")}`
      }</div>`;
    })
    .join("")}</div>`;

export const bloqueTablasLR = (izq, der) =>
  `<div class="cols">${ptab(izq)}${ptab(der)}</div>`;

// 4) Cuadrícula PQ2 (P y Q por pasos 1-2-3)
export const bloquePQ2 = (bloques) =>
  `<div class="pq2">${bloques
    .map((b) => {
      const pqCell = (v) =>
        v === null || v === undefined
          ? `<span class="v pend">—</span>`
          : `<span class="v${v === 0 ? " zero" : ""}">${num(v)}</span>`;
      return `
      <div class="pqb"><h3>${esc(b.t)}</h3><div class="pqg">
        <span></span><span class="h">1</span><span class="h">2</span><span class="h">3</span>
        <span class="r">P</span>${b.P.map(pqCell).join("")}
        <span class="r">Q</span>${b.Q.map(pqCell).join("")}
      </div></div>`;
    })
    .join("")}</div>`;

// 5) Gráfico interactivo SVG del Perfil Térmico (Consigna SV vs Actual PV)
export function bloquePerfilTermico(zonas, { chartId = "thermal-chart", decimales = false, svLabel = "Consigna", pvLabel = "Actual" } = {}) {
  const isPlotVal = (z, key) =>
    z.on !== false && z[key] !== null && z[key] !== undefined && Number(z[key]) > 0;

  const validPoints = zonas.filter((z) => isPlotVal(z, "consigna") || isPlotVal(z, "actual"));
  if (validPoints.length < 2) return "";

  const vals = [];
  zonas.forEach((z) => {
    if (isPlotVal(z, "consigna")) vals.push(z.consigna);
    if (isPlotVal(z, "actual")) vals.push(z.actual);
  });
  if (!vals.length) return "";

  const minRaw = Math.min(...vals);
  const maxRaw = Math.max(...vals);
  const pad = Math.max(12, Math.round((maxRaw - minRaw) * 0.25));
  const yMin = Math.max(0, Math.floor((minRaw - pad) / 10) * 10);
  const yMax = Math.ceil((maxRaw + pad) / 10) * 10 || yMin + 100;

  const W = 720;
  const H = 200;
  const P = { t: 20, r: 24, b: 32, l: 46 };
  const iw = W - P.l - P.r;
  const ih = H - P.t - P.b;
  const n = zonas.length;

  const xAt = (i) => P.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const yAt = (v) => P.t + ih - ((v - yMin) / Math.max(1, yMax - yMin)) * ih;
  const fmt = (v) => (v === null || v === undefined ? "—" : decimales ? n1(v) : num(v));

  const buildPath = (key) => {
    let d = "";
    let started = false;
    zonas.forEach((z, i) => {
      if (!isPlotVal(z, key)) {
        started = false;
        return;
      }
      d += `${started ? "L" : "M"}${xAt(i).toFixed(1)},${yAt(z[key]).toFixed(1)} `;
      started = true;
    });
    return d.trim();
  };

  const svPath = buildPath("consigna");
  const pvPath = buildPath("actual");

  // Área bajo la curva de consigna (cortando segmentos en zonas OFF o <= 0)
  const baseY = (P.t + ih).toFixed(1);
  const areaSegments = [];
  let curSeg = [];
  zonas.forEach((z, i) => {
    if (isPlotVal(z, "consigna")) {
      curSeg.push({ x: xAt(i), y: yAt(z.consigna) });
    } else {
      if (curSeg.length >= 2) areaSegments.push(curSeg);
      curSeg = [];
    }
  });
  if (curSeg.length >= 2) areaSegments.push(curSeg);

  const areaPath = areaSegments
    .map(
      (seg) =>
        `M${seg[0].x.toFixed(1)},${baseY} ` +
        seg.map((pt) => `L${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ") +
        ` L${seg[seg.length - 1].x.toFixed(1)},${baseY} Z`
    )
    .join(" ");

  const ticks = [yMin, Math.round((yMin + yMax) / 2), yMax];
  const gridSvg = ticks
    .map((t) => {
      const y = yAt(t).toFixed(1);
      return `<line x1="${P.l}" y1="${y}" x2="${W - P.r}" y2="${y}" class="th-grid"/>
              <text x="${P.l - 8}" y="${(+y + 4).toFixed(1)}" text-anchor="end" class="th-axis-lbl">${t}°</text>`;
    })
    .join("");

  const dotsSvg = zonas
    .map((z, i) => {
      const x = xAt(i).toFixed(1);
      const svY = isPlotVal(z, "consigna") ? yAt(z.consigna).toFixed(1) : null;
      const pvY = isPlotVal(z, "actual") ? yAt(z.actual).toFixed(1) : null;
      const lbl = z.id || `Z${z.z}`;
      const diff = z.consigna !== null && z.actual !== null ? +(z.actual - z.consigna).toFixed(decimales ? 1 : 0) : null;
      const hitW = (iw / Math.max(1, n)).toFixed(1);
      return `
        <g class="th-col" tabindex="0"
           data-zone="${esc(lbl)}"
           data-sv="${esc(fmt(z.consigna))}"
           data-pv="${esc(fmt(z.actual))}"
           data-on="${z.on ? "ON" : "OFF"}"
           data-diff="${diff !== null ? esc((diff > 0 ? "+" : "") + String(diff).replace(".", ",")) : "—"}">
          <rect x="${(+x - +hitW / 2).toFixed(1)}" y="${P.t}" width="${hitW}" height="${ih}" class="th-hit"/>
          <line x1="${x}" y1="${P.t}" x2="${x}" y2="${P.t + ih}" class="th-guide"/>
          ${svY !== null ? `<circle cx="${x}" cy="${svY}" r="5" class="th-dot-sv ${z.on ? "is-on" : "is-off"}"/>` : ""}
          ${pvY !== null ? `<circle cx="${x}" cy="${pvY}" r="3.6" class="th-dot-pv"/>` : ""}
          <text x="${x}" y="${H - 10}" text-anchor="middle" class="th-x-lbl">${esc(lbl)}</text>
        </g>`;
    })
    .join("");

  const firstInfo = zonas.find((z) => isPlotVal(z, "consigna")) || zonas.find((z) => z.consigna !== null) || zonas[0];
  const initDiff =
    firstInfo.consigna !== null && firstInfo.actual !== null
      ? +(firstInfo.actual - firstInfo.consigna).toFixed(decimales ? 1 : 0)
      : null;

  return `
    <div class="thermal-panel" id="${esc(chartId)}">
      <div class="thermal-head">
        <div class="thermal-legend">
          <span><i class="lg-sv"></i>${esc(svLabel)}</span>
          <span><i class="lg-pv"></i>${esc(pvLabel)}</span>
        </div>
        <div class="thermal-readout" data-readout>
          <span class="tr-zone">${esc(firstInfo.id || `Z${firstInfo.z}`)}</span>
          <span class="tr-pair">SV <b>${esc(fmt(firstInfo.consigna))} °C</b></span>
          <span class="tr-pair">PV <b>${esc(fmt(firstInfo.actual))} °C</b></span>
          <span class="tr-delta" title="Diferencia PV menos SV">Δ PV−SV ${initDiff !== null ? esc((initDiff > 0 ? "+" : "") + String(initDiff).replace(".", ",")) : "—"} °C</span>
        </div>
      </div>
      <div class="thermal-svg-wrap">
        <svg class="thermal-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Perfil térmico por zonas">
          <defs>
            <linearGradient id="${esc(chartId)}-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#EA580C" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="#EA580C" stop-opacity="0.02"/>
            </linearGradient>
          </defs>
          ${gridSvg}
          ${areaPath ? `<path d="${areaPath}" fill="url(#${esc(chartId)}-grad)" class="th-area"/>` : ""}
          ${svPath ? `<path d="${svPath}" fill="none" class="th-line-sv"/>` : ""}
          ${pvPath ? `<path d="${pvPath}" fill="none" class="th-line-pv"/>` : ""}
          ${dotsSvg}
        </svg>
      </div>
    </div>`;
}

export function bindPerfilTermico(root = document) {
  root.querySelectorAll(".thermal-panel").forEach((panel) => {
    const readout = panel.querySelector("[data-readout]");
    if (!readout) return;
    const cols = [...panel.querySelectorAll(".th-col")];
    const update = (col) => {
      cols.forEach((c) => c.classList.toggle("active", c === col));
      const { zone, sv, pv, diff, on } = col.dataset;
      readout.innerHTML = `
        <span class="tr-zone${on === "OFF" ? " is-off" : ""}">${esc(zone)}${on === "OFF" ? " · OFF" : ""}</span>
        <span class="tr-pair">SV <b>${esc(sv)} °C</b></span>
        <span class="tr-pair">PV <b>${esc(pv)} °C</b></span>
        <span class="tr-delta" title="Diferencia PV menos SV">Δ PV−SV ${esc(diff)} °C</span>`;
    };
    cols.forEach((col) => {
      col.addEventListener("mouseenter", () => update(col));
      col.addEventListener("click", () => update(col));
      col.addEventListener("focus", () => update(col));
    });
  });
}

// 6) Zonas de temperatura + interruptores opcionales
export function bloqueZonasTemp(zonas, { clase = "", decimales = false, switches = [], extras = [], tempTolC = 3 } = {}) {
  const fmt = (v) => (v === null || v === undefined ? "—" : decimales ? n1(v) : num(v));
  const tol = Number.isFinite(Number(tempTolC)) && Number(tempTolC) >= 0 ? Number(tempTolC) : 3;
  const zHtml = `<div class="zones ${clase}">${zonas
    .map((z) => {
      const hasBoth = z.consigna !== null && z.consigna !== undefined && z.actual !== null && z.actual !== undefined;
      let deltaHtml = "";
      if (hasBoth) {
        const rawDelta = Number(z.actual) - Number(z.consigna);
        if (Number.isFinite(rawDelta)) {
          const absD = Math.abs(rawDelta);
          const dCls = absD <= tol ? "ok" : absD <= tol + 2 ? "warn" : "bad";
          const dFixed = decimales ? rawDelta.toFixed(1) : Math.round(rawDelta).toString();
          const dStr = `${rawDelta > 0 ? "+" : ""}${dFixed.replace(".", ",")}`;
          deltaHtml = `<span class="zt-delta ${dCls}" title="Δ PV − SV (tolerancia ±${num(tol)} °C)">Δ ${dStr} °C</span>`;
        }
      }
      const subHtml = z.zoneName ? `<div class="zt-sub">${esc(z.zoneName)}</div>` : "";
      return `
    <div class="zt ${z.on ? "on" : "off"}">
      <div class="zt-top">
        <div class="zn">${esc(z.id || `Zona ${z.z}`)}</div>
        <span class="pill ${z.on ? "ok" : "bad"}">${z.on ? "ON" : "OFF"}</span>
      </div>
      ${subHtml}
      <div class="zc">${fmt(z.consigna)}</div>
      <div class="zl">CONSIGNA °C</div>
      <div class="za">actual <b>${fmt(z.actual)}</b></div>
      ${deltaHtml}
    </div>`;
    })
    .join("")}</div>`;

  const swHtml = switches.length
    ? `<div class="sws">${switches
        .map(
          ([l, on]) =>
            `<div class="sw"><span class="l">${esc(l)}</span><span class="pill ${on ? "ok" : "bad"}">${on ? "ON" : "OFF"}</span></div>`
        )
        .join("")}</div>`
    : "";

  const exHtml = extras.length
    ? `<div class="vfd" style="margin-top:12px">${extras
        .map((e) =>
          e.c !== undefined && e.c !== null
            ? `<div class="vf"><div class="l">${esc(e.n)}</div><div class="n">${n1(e.c)}<small> ${esc(e.u)} consigna</small></div><div class="za2">actual ${e.a !== null && e.a !== undefined ? n1(e.a) : "—"} ${esc(e.u)}</div></div>`
            : tileHtml(e.n, e.c !== undefined ? e.c : e.v, e.u, e.pend || "Por registrar")
        )
        .join("")}</div>`
    : "";

  return zHtml + swHtml + exHtml;
}

// 7) Tarjetas numéricas (Variadores, Manga, PET)
const tileHtml = (l, v, u = "", pend = "Por registrar") =>
  v === null || v === undefined
    ? `<div class="vf pend"><div class="l">${esc(l)}</div><div class="n">${esc(pend)}</div></div>`
    : `<div class="vf"><div class="l">${esc(l)}</div><div class="n${v === 0 ? " zero" : ""}">${num(v)}<small> ${esc(u)}</small></div></div>`;

export const bloqueTarjetas = (items) =>
  `<div class="vfd">${items.map((t) => tileHtml(t.l, t.v, t.u, t.pend)).join("")}</div>`;

// 7b) Diagrama secuencial horizontal para tiempos PET-1 (STRETCH → BLOW → EXCR. AIR)
function readSeqNum(row, key) {
  if (!row || !key) return null;
  const raw = row[key];
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const parsed = Number(String(raw).trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

export function bloqueSecuenciaPet(row = {}, items = []) {
  const fromItems = new Map();
  if (Array.isArray(items)) {
    items.forEach((it) => {
      if (it && it.key) {
        const val = it.value !== undefined ? Number(String(it.value).replace(",", ".")) : readSeqNum(row, it.key);
        fromItems.set(it.key, Number.isFinite(val) ? val : null);
      }
    });
  }
  const getVal = (key) => (fromItems.has(key) ? fromItems.get(key) : readSeqNum(row, key));

  const phases = [
    { key: "time_c_mould", label: "C. MOULD", color: "mould" },
    { key: "time_seal_time", label: "SEAL TIME", color: "seal" },
    { key: "time_stretch", label: "STRETCH", color: "stretch" },
    { key: "time_l_blowing", label: "L. BLOWING", color: "blow-l" },
    { key: "time_r_blowing", label: "R. BLOWING", color: "blow-r" },
    { key: "time_l_excr_air", label: "L. EXCR. AIR", color: "excr-l" },
    { key: "time_r_excr_air", label: "R. EXCR. AIR", color: "excr-r" }
  ].map((p) => ({ ...p, val: getVal(p.key) }));

  const valid = phases.filter((p) => p.val !== null && p.val >= 0);
  if (!valid.length) return "";

  const maxVal = Math.max(...valid.map((p) => p.val), 0.1);
  const lb = getVal("time_l_blowing");
  const rb = getVal("time_r_blowing");
  const le = getVal("time_l_excr_air");
  const re = getVal("time_r_excr_air");

  const asymTags = [];
  if (lb !== null && rb !== null && Math.abs(lb - rb) > 1e-6) {
    asymTags.push(`Blow Δ ${Math.abs(lb - rb).toFixed(2).replace(".", ",")} s`);
  }
  if (le !== null && re !== null && Math.abs(le - re) > 1e-6) {
    asymTags.push(`Excr. Δ ${Math.abs(le - re).toFixed(2).replace(".", ",")} s`);
  }

  const rowsHtml = phases
    .map((p) => {
      const has = p.val !== null && p.val >= 0;
      const pct = has && p.val > 0 ? Math.min(100, (p.val / maxVal) * 100) : 0;
      const valTxt = has ? `${p.val.toFixed(2).replace(".", ",")} s` : "—";
      return `
      <div class="pet-seq-row">
        <span class="pet-seq-lbl">${esc(p.label)}</span>
        <div class="pet-seq-track">
          ${has && p.val > 0 ? `<div class="pet-seq-bar is-${esc(p.color)}" style="width:max(4px,${pct.toFixed(1)}%)"></div>` : ""}
        </div>
        <span class="pet-seq-val">${valTxt}</span>
      </div>`;
    })
    .join("");

  return `
    <div class="pet-seq-wrap">
      <div class="pet-seq-head">
        <span class="pet-seq-title">Secuencia de soplado · STRETCH → BLOW → EXCR. AIR</span>
        ${asymTags.length ? `<span class="aguja-asym">Δ L/R · ${esc(asymTags.join(" · "))}</span>` : ""}
      </div>
      ${rowsHtml}
    </div>`;
}

// 8) Herramientas de Cabezal y Agujas en mm (clases semánticas limpias)
const fmtMm = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const clean = String(v).trim().replace(/\s*mm$/i, "");
  const parsed = Number(clean.replace(",", "."));
  return Number.isFinite(parsed) ? num(parsed) : esc(clean);
};

const parseMmNum = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const clean = String(v).trim().replace(/\s*mm$/i, "");
  const parsed = Number(clean.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
};

const specCardMm = (label, rawVal, pend = "Por registrar") => {
  const val = fmtMm(rawVal);
  const ok = val !== null;
  return `
    <div class="spec-mm${ok ? " ok" : " pend"}">
      <span class="spec-mm-lbl">${esc(label)}</span>
      ${
        ok
          ? `<div class="spec-mm-val">${val}<small>mm</small></div>`
          : `<div class="spec-mm-pend">${esc(pend)}</div>`
      }
    </div>`;
};

const cellMm = (rawVal, pend = "Por registrar") => {
  const val = fmtMm(rawVal);
  return val !== null
    ? `<div class="blank filled">${val} <small>mm</small></div>`
    : `<div class="blank">${esc(pend)}</div>`;
};

export function bloqueHerramientas({ cabezal = {}, agujas = null, simple = null, pend = "Por registrar" } = {}) {
  const conoNum = parseMmNum(cabezal.cono);
  const fundaNum = parseMmNum(cabezal.funda);
  let gapHtml = "";
  if (conoNum !== null && fundaNum !== null) {
    const diff = fundaNum - conoNum;
    const radial = diff / 2;
    const f2 = (v) => v.toFixed(2).replace(".", ",");
    gapHtml = `<div class="tooling-gap${diff < 0 ? " bad" : ""}">Holgura diametral: <b>Δ ${f2(diff)} mm</b> · Luz radial: <b>${f2(radial)} mm</b></div>`;
  }

  const hasCuello = cabezal.cuello !== undefined && cabezal.cuello !== null;
  const cabezalHtml = `
    <div class="tooling-block">
      <div class="tooling-head">
        <span class="tooling-title">Herramientas del Cabezal</span>
        <span class="tooling-badge">EXTRUSIÓN · MM</span>
      </div>
      <div class="${hasCuello ? "tooling-grid-3" : "tooling-grid-2"}">
        ${specCardMm("Cono", cabezal.cono, pend)}
        ${specCardMm("Funda", cabezal.funda, pend)}
        ${hasCuello ? specCardMm("Cuello", cabezal.cuello, pend) : ""}
      </div>
      ${gapHtml}
    </div>`;

  let agujaHtml = "";
  if (simple) {
    agujaHtml = `
      <div class="tooling-block">
        <div class="tooling-head">
          <span class="tooling-title">Herramientas de la Aguja</span>
          <span class="tooling-badge">SOPLADO · MM</span>
        </div>
        <div class="tooling-grid-3">
          ${specCardMm("Casquillo", simple.casquillo, pend)}
          ${specCardMm("Cuchilla", simple.cuchilla, pend)}
          ${specCardMm("Altura cuello", simple.cuello, pend)}
        </div>
      </div>`;
  } else if (agujas) {
    const valsEqual = (a, b) => {
      const an = parseMmNum(a);
      const bn = parseMmNum(b);
      if (an !== null && bn !== null) return Math.abs(an - bn) < 1e-6;
      const as = String(a ?? "").trim().toLowerCase();
      const bs = String(b ?? "").trim().toLowerCase();
      if (!as || !bs) return true;
      return as === bs;
    };
    const asymParts = [];
    if (!valsEqual(agujas.L?.casquillo, agujas.R?.casquillo)) asymParts.push("Casquillo");
    if (!valsEqual(agujas.L?.cuchilla, agujas.R?.cuchilla)) asymParts.push("Cuchilla");
    if (!valsEqual(agujas.L?.cuello, agujas.R?.cuello)) asymParts.push("Cuello");
    const asymHtml = asymParts.length
      ? `<span class="aguja-asym">Δ L/R · ${esc(asymParts.join(", "))}</span>`
      : "";

    agujaHtml = `
      <div class="tooling-block">
        <div class="tooling-head">
          <span class="tooling-title">Herramientas de las Agujas</span>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            ${asymHtml}
            <span class="tooling-badge">MOLDES L / R · MM</span>
          </div>
        </div>
        <div class="tools">
          <span></span><span class="hh">Casquillo</span><span class="hh">Cuchilla</span><span class="hh">Altura cuello</span>
          <span class="mo">Molde L</span>${cellMm(agujas.L?.casquillo, pend)}${cellMm(agujas.L?.cuchilla, pend)}${cellMm(agujas.L?.cuello, pend)}
          <span class="mo">Molde R</span>${cellMm(agujas.R?.casquillo, pend)}${cellMm(agujas.R?.cuchilla, pend)}${cellMm(agujas.R?.cuello, pend)}
        </div>
      </div>`;
  }

  return `<div class="tooling-shell">${cabezalHtml}${agujaHtml}</div>`;
}

// 9) Matriz genérica para tablas de N estaciones / etapas (ej. inyección, extrusión)
export function bloqueMatriz(columns = [], rows = [], opts = {}) {
  const {
    caption = "",
    rowHeader = "Etapa / Estación",
    pend = "Por reg.",
    decimals = null
  } = opts || {};

  const cols = (Array.isArray(columns) ? columns : []).map((col, idx) =>
    typeof col === "string"
      ? { key: String(idx), label: col, unit: "", type: "num" }
      : {
          key: col.key ?? String(idx),
          label: col.label ?? col.key ?? `Col ${idx + 1}`,
          unit: col.unit || "",
          type: col.type || "num"
        }
  );

  const fmtCell = (val, col) => {
    if (val === null || val === undefined || String(val).trim() === "") {
      return `<span class="v pend">${esc(pend)}</span>`;
    }
    if (col.type === "bool" || typeof val === "boolean") {
      const on = val === true || String(val).trim().toUpperCase() === "TRUE";
      return `<span class="pill ${on ? "ok" : "bad"}">${on ? "ON" : "OFF"}</span>`;
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      const txt = decimals !== null ? val.toFixed(decimals).replace(".", ",") : num(val);
      return `<span class="v${val === 0 ? " zero" : ""}">${txt}${col.unit ? `<small> ${esc(col.unit)}</small>` : ""}</span>`;
    }
    return `<span class="v">${esc(val)}${col.unit ? `<small> ${esc(col.unit)}</small>` : ""}</span>`;
  };

  const headHtml = `
    <thead>
      <tr>
        <th scope="col">${esc(rowHeader)}</th>
        ${cols.map((c) => `<th scope="col">${esc(c.label)}${c.unit ? ` <small>${esc(c.unit)}</small>` : ""}</th>`).join("")}
      </tr>
    </thead>`;

  const bodyHtml = (Array.isArray(rows) ? rows : [])
    .map((row) => {
      const isArr = Array.isArray(row);
      const label = isArr ? row[0] : (row.label || row.title || row.short || "");
      const sub = !isArr && row.sub ? `<small class="matrix-sub">${esc(row.sub)}</small>` : "";
      const cells = cols.map((col, idx) => {
        let val;
        if (isArr) val = row[idx + 1];
        else if (Array.isArray(row.values)) val = row.values[idx];
        else if (row.values && typeof row.values === "object") val = row.values[col.key];
        else val = row[col.key];
        return `<td class="matrix-cell">${fmtCell(val, col)}</td>`;
      }).join("");
      return `<tr><th scope="row">${esc(label)}${sub}</th>${cells}</tr>`;
    })
    .join("");

  return `
    <div class="matrix-wrap">
      <table class="matrix-table">
        ${caption ? `<caption>${esc(caption)}</caption>` : ""}
        ${headHtml}
        <tbody>${bodyHtml}</tbody>
      </table>
    </div>`;
}