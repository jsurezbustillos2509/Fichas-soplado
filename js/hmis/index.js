import { getMachine } from "../machines/registry.js";
import { numOrNull, strOrNull, toBool } from "../datos.js";
import {
  $,
  esc,
  num,
  n1,
  secH,
  bloqueBarrasSimples,
  bloqueBarrasDobles,
  bloqueTablasLR,
  bloquePQ2,
  bloqueZonasTemp,
  bloquePerfilTermico,
  bloqueTarjetas,
  bloqueHerramientas,
  bindPerfilTermico
} from "../ui/bloques.js";

function readVal(row, key, fallbackKey) {
  if (!row) return null;
  if (row[key] !== undefined && row[key] !== "") return row[key];
  if (fallbackKey && row[fallbackKey] !== undefined && row[fallbackKey] !== "") return row[fallbackKey];
  return null;
}

function renderSection(sec, f, row) {
  const headerWrap = (content) => `<div class="hmi-section" id="hmi-sec-${esc(sec.id)}">${content}</div>`;

  if (sec.type === "bars-single") {
    const items = sec.items.map((it) => [it.label, numOrNull(readVal(row, it.key))]);
    const sub = f.ciclo !== null ? `A escala del ciclo de ${num(f.ciclo)} s` : "Ciclo por registrar";
    const nota = `<span class="flag">UNIDAD POR CONFIRMAR</span>Se asume 1 unidad = ${num(f.unidad.factor)} s. Cada barra muestra la duración del temporizador; toca o pasa el cursor para ver el porcentaje del ciclo.`;
    return headerWrap(`${secH(sec.tag, sec.title, sub)}${bloqueBarrasSimples(f, items, nota)}`);
  }

  if (sec.type === "bars-double") {
    const items = sec.items.map((it) => [it.label, numOrNull(readVal(row, it.l)), numOrNull(readVal(row, it.r))]);
    const sampleNum = sec.sampleKey ? numOrNull(readVal(row, sec.sampleKey)) : null;
    const sampleVal = sampleNum !== null ? n1(sampleNum) : "—";
    const sub = f.ciclo !== null ? `A escala del ciclo de ${num(f.ciclo)} s` : "Ciclo por registrar";
    const notas = [
      `<span class="flag">UNIDAD POR CONFIRMAR</span>La pantalla dice "Tiempo en Seg." pero los valores (ej. ${sampleVal}) no caben en un ciclo de ${num(f.ciclo)} s. Se asume 1 unidad = ${num(f.unidad.factor)} s.`,
      `Las insignias Δ destacan automáticamente diferencias entre el lado izquierdo (L) y derecho (R).`
    ];
    return headerWrap(`${secH(sec.tag, sec.title, sub)}${bloqueBarrasDobles(f, items, notas)}`);
  }

  if (sec.type === "table-lr") {
    const mapRow = (r) => {
      const lv = numOrNull(readVal(row, r.l, r.lFallback));
      if (!r.r) return [r.label, lv];
      return [r.label, lv, numOrNull(readVal(row, r.r, r.rFallback))];
    };
    return headerWrap(`${secH(sec.tag, sec.title, sec.sub || "")}${bloqueTablasLR(sec.left.map(mapRow), sec.right.map(mapRow))}`);
  }

  if (sec.type === "pq-valve") {
    const mapRow = (r) => [r.label, numOrNull(readVal(row, r.l)), numOrNull(readVal(row, r.r))];
    const pq2 = sec.pq2.map((blk) => ({
      t: blk.title,
      P: [1, 2, 3].map((i) => numOrNull(readVal(row, `${blk.prefix}_P${i}`))),
      Q: [1, 2, 3].map((i) => numOrNull(readVal(row, `${blk.prefix}_Q${i}`)))
    }));
    return headerWrap(`${secH(sec.tag, sec.title, sec.sub || "")}${bloqueTablasLR(sec.pq1Left.map(mapRow), sec.pq1Right.map(mapRow))}${bloquePQ2(pq2)}`);
  }

  if (sec.type === "temps") {
    const zonas = sec.zones.map((z) => ({
      id: z.id,
      label: z.label,
      z: z.id.replace(/^Z/i, ""),
      on: z.onKey ? toBool(readVal(row, z.onKey)) : true,
      consigna: numOrNull(readVal(row, z.consignaKey)),
      actual: numOrNull(readVal(row, z.actualKey))
    }));
    const switches = (sec.switches || []).map((sw) => [sw.label, toBool(readVal(row, sw.key))]);
    const extras = (sec.extras || []).map((ex) => {
      if (ex.consignaKey) {
        return {
          n: ex.label,
          c: numOrNull(readVal(row, ex.consignaKey)),
          a: numOrNull(readVal(row, ex.actualKey)),
          u: ex.unit || "°C"
        };
      }
      return { n: ex.label, v: numOrNull(readVal(row, ex.key)), u: ex.unit || "°C", pend: "Por registrar" };
    });
    const refParts = (sec.headerRefs || [])
      .map((ref) => `${ref.label} ${num(numOrNull(readVal(row, ref.key)))}`)
      .join(" · ");
    const sub = refParts || sec.sub || "";
    const chartHtml = bloquePerfilTermico(zonas, { chartId: `chart-${sec.id}`, decimales: sec.decimales });
    const gridHtml = bloqueZonasTemp(zonas, { clase: sec.clase || "", decimales: sec.decimales, switches, extras });
    return headerWrap(`${secH(sec.tag, sec.title, sub)}${chartHtml}${gridHtml}`);
  }

  if (sec.type === "temps-pet") {
    const zonas = sec.zones.map((z) => ({
      id: z.id,
      label: z.label,
      on: true,
      consigna: numOrNull(readVal(row, z.consignaKey)),
      actual: numOrNull(readVal(row, z.actualKey))
    }));
    const chartHtml = bloquePerfilTermico(zonas, {
      chartId: `chart-${sec.id}`,
      decimales: false,
      svLabel: "Consigna SV",
      pvLabel: "Lectura PV"
    });
    const cards = zonas.map((z) => {
      const pvTxt = z.actual !== null ? `${num(z.actual)} °C` : "—";
      return { l: `${z.label} · PV: ${pvTxt}`, v: z.consigna, u: "°C (SV)" };
    });
    if (sec.transducer) {
      cards.push({
        l: sec.transducer.label,
        v: numOrNull(readVal(row, sec.transducer.key)),
        u: sec.transducer.unit || "valor"
      });
    }
    return headerWrap(
      `${secH(sec.tag, sec.title, sec.sub || "")}${chartHtml}${bloqueTarjetas(cards)}<p class="note">En cada zona se muestra la consigna programada (<b>SV</b>) como valor principal y la lectura de referencia (<b>PV</b>) registrada en tablero.</p>`
    );
  }

  if (sec.type === "cards") {
    const items = sec.items
      .filter((it) => !it.hideIfEmpty || numOrNull(readVal(row, it.key)) !== null)
      .map((it) => ({ l: it.label, v: numOrNull(readVal(row, it.key)), u: it.unit || "" }));

    let extraNote = "";
    if (sec.statusField) {
      const estado = strOrNull(readVal(row, sec.statusField.key)) || sec.statusField.fixedValue;
      const perilla = sec.perillaKey ? numOrNull(readVal(row, sec.perillaKey)) : null;
      extraNote = `<p class="note">Estado del variador: <b>${esc(estado)}</b>.${perilla !== null ? ` La perilla se lee a ojo (≈ ${perilla} %).` : ""}</p>`;
    }
    return headerWrap(`${secH(sec.tag, sec.title, sec.sub || "")}${bloqueTarjetas(items)}${extraNote}`);
  }

  if (sec.type === "tooling") {
    const cabezal = sec.cabezal
      ? { cono: numOrNull(readVal(row, sec.cabezal.cono)), funda: numOrNull(readVal(row, sec.cabezal.funda)) }
      : {};
    const agujas = sec.agujasLR
      ? {
          L: {
            casquillo: strOrNull(readVal(row, sec.agujasLR.L.casquillo)),
            cuchilla: strOrNull(readVal(row, sec.agujasLR.L.cuchilla)),
            cuello: strOrNull(readVal(row, sec.agujasLR.L.cuello))
          },
          R: {
            casquillo: strOrNull(readVal(row, sec.agujasLR.R.casquillo)),
            cuchilla: strOrNull(readVal(row, sec.agujasLR.R.cuchilla)),
            cuello: strOrNull(readVal(row, sec.agujasLR.R.cuello))
          }
        }
      : null;
    return headerWrap(`${secH(sec.tag, sec.title, sec.sub || "")}${bloqueHerramientas({ cabezal, agujas, pend: "Por registrar" })}`);
  }

  return "";
}

export function renderHmiBody(ficha, hmiRow) {
  const machine = getMachine(ficha.layout);

  if (!machine) {
    return `
      ${secH("PARÁMETROS HMI", "Error de configuración de máquina", "Revisar columna layout")}
      <div class="empty alert-box">
        <span class="pill bad">LAYOUT NO RECONOCIDO</span>
        <p>El valor <b>"${esc(ficha.layout || "vacío")}"</b> en la columna <b>layout</b> de tu hoja Recetas no coincide con ninguna máquina registrada en <code>js/machines/registry.js</code>.</p>
      </div>`;
  }

  if (!hmiRow || !hmiRow.id) {
    const detalle = hmiRow === null
      ? `No existe una URL CSV configurada para <b>${esc(ficha.layout)}</b>.`
      : `El ID <b>${esc(ficha.id)}</b> no aparece en la pestaña <b>${esc(machine.maquina)}</b> de BD_Fichas_Soplado.`;
    return `
      ${secH("PARÁMETROS HMI", "Datos mecánicos no encontrados", "Pendiente de carga en BD")}
      <div class="empty alert-box">
        <span class="pill bad">SIN DATOS HMI</span>
        <p>${detalle}</p>
        <p class="note">Puedes editar esta ficha y guardar sus parámetros HMI directamente.</p>
      </div>`;
  }

  const jumpBar = machine.sections.length > 1
    ? `<nav class="hmi-jump" data-no-export="true" aria-label="Saltar a sección HMI">
        <span class="hmi-jump-lbl">Ir a:</span>
        ${machine.sections.map((s) => `<button class="jump-chip" type="button" data-jump="hmi-sec-${esc(s.id)}">${esc(s.jumpLabel || s.tag)}</button>`).join("")}
      </nav>`
    : "";

  return jumpBar + machine.sections.map((sec) => renderSection(sec, ficha, hmiRow)).join("");
}

export function bindHmiInteractions(root = document) {
  root.querySelectorAll(".jump-chip[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.jump);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        target.classList.remove("sec-pulse");
        void target.offsetWidth;
        target.classList.add("sec-pulse");
      }
    });
  });

  bindPerfilTermico(root);

  // Micro-interacción: barras clicables para destacar valor
  root.querySelectorAll(".brow:not(.pend)").forEach((row) => {
    row.addEventListener("click", () => {
      const wasActive = row.classList.contains("is-focus");
      root.querySelectorAll(".brow.is-focus").forEach((r) => r.classList.remove("is-focus"));
      if (!wasActive) row.classList.add("is-focus");
    });
  });
}