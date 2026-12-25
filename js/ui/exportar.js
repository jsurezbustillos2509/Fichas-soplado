import { $, esc, toast } from "./bloques.js";

export function closeOverlay() {
  const b = $("#ovbox");
  if (!b) return;
  const im = b.querySelector("img");
  if (im && im.dataset.u) {
    try { URL.revokeObjectURL(im.dataset.u); } catch (e) {}
  }
  b.innerHTML = "";
}

function showOverlay(blob, name) {
  const u = URL.createObjectURL(blob);
  $("#ovbox").innerHTML = `
    <div class="ov" id="ov" role="dialog" aria-modal="true" aria-label="Imagen de la ficha">
      <div class="ovin">
        <div class="crono-head">
          <div>
            <span class="sk-tag">EXPORTACIÓN PNG</span>
            <h3>Lista para compartir</h3>
          </div>
          <button class="btn ghost crono-close" id="ovx-top" type="button" aria-label="Cerrar">✕</button>
        </div>
        <p class="note" style="margin:0 0 10px">Mantén presionada la imagen para guardarla o compartirla por WhatsApp.</p>
        <div class="ov-img-wrap">
          <img src="${u}" data-u="${u}" alt="Ficha lista para compartir">
        </div>
        <div class="ovb">
          <a class="btn solid" href="${u}" download="${esc(name)}">Descargar PNG</a>
          <button class="btn" id="ovx" type="button">Cerrar</button>
        </div>
      </div>
    </div>`;
  $("#ovx").addEventListener("click", closeOverlay);
  $("#ovx-top").addEventListener("click", closeOverlay);
  $("#ov").addEventListener("click", (e) => { if (e.target.id === "ov") closeOverlay(); });
}

document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeOverlay(); });

export async function saveImage(f, roleKey = "todo") {
  const btn = $("#img");
  const node = $("#sheet");
  if (!btn || !node || !window.htmlToImage) {
    toast("No se pudo iniciar el exportador de imagen");
    return;
  }

  const oldTxt = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generando...";

  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const imgs = [...node.querySelectorAll("img")];
    await Promise.all(
      imgs.map((im) =>
        im.complete ? Promise.resolve() : new Promise((res) => { im.onload = res; im.onerror = res; })
      )
    );

    const bg = getComputedStyle(document.documentElement).getPropertyValue("--panel").trim() || "#FFFFFF";
    const blob = await window.htmlToImage.toBlob(node, {
      backgroundColor: bg,
      pixelRatio: 2,
      cacheBust: false,
      filter: (el) => !(el.dataset && el.dataset.noExport === "true")
    });

    if (!blob) throw new Error("sin imagen");
    const name = `ficha-${f.sku.replace(/\./g, "-")}-${f.maquina}-${roleKey}.png`;
    showOverlay(blob, name);
  } catch (e) {
    toast("No se pudo generar la imagen. Inténtalo otra vez");
  } finally {
    btn.disabled = false;
    btn.textContent = oldTxt;
  }
}