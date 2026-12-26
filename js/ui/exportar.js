import { $, esc, toast } from "./bloques.js";
import { ensureHtmlToImage } from "../vendor/loader.js";
import { openModal, closeModal } from "./modal.js";

function sanitizeFilename(raw) {
  return String(raw || "ficha")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\/\\:*?"<>|\s]+/g, "-")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "ficha";
}

function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl || "").split(",");
  if (parts.length < 2) throw new Error("dataUrl inválido");
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/png";
  const bin = atob(parts[1]);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function waitFontsReady(timeoutMs = 2000) {
  if (!document.fonts || !document.fonts.ready) return Promise.resolve();
  return Promise.race([
    document.fonts.ready.catch(() => {}),
    new Promise((res) => setTimeout(res, timeoutMs))
  ]);
}

function waitImagesDecoded(root) {
  const imgs = [...root.querySelectorAll("img")];
  return Promise.all(
    imgs.map((im) => {
      const waitLoad = im.complete
        ? Promise.resolve()
        : new Promise((res) => {
            im.addEventListener("load", res, { once: true });
            im.addEventListener("error", res, { once: true });
          });
      return waitLoad.then(() =>
        typeof im.decode === "function" ? im.decode().catch(() => {}) : undefined
      );
    })
  );
}

export function closeOverlay() {
  closeModal("export-png", { force: true });
}

function showOverlay(blob, name, f) {
  const u = URL.createObjectURL(blob);
  const kb = Math.max(1, Math.round(blob.size / 1024));
  let shareFile = null;
  let canShareFile = false;

  try {
    if (typeof File === "function") {
      shareFile = new File([blob], name, { type: "image/png" });
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [shareFile] })
      ) {
        canShareFile = true;
      }
    }
  } catch (e) {
    canShareFile = false;
  }

  const shareBtnHtml = canShareFile
    ? `<button class="btn solid" id="ov-share" type="button">Compartir por WhatsApp</button>`
    : "";
  const downloadBtnCls = canShareFile ? "btn" : "btn solid";

  const layer = openModal({
    id: "export-png",
    container: "#ovbox",
    backdropSelector: "#ov",
    initialFocus: "#ovx-top",
    onClose: () => {
      try { URL.revokeObjectURL(u); } catch (e) {}
    },
    html: `
      <div class="ov open" id="ov" role="dialog" aria-modal="true" aria-label="Imagen de la ficha">
        <div class="ovin">
          <div class="crono-head">
            <div>
              <span class="sk-tag">EXPORTACIÓN PNG · 960 PX</span>
              <h3>Lista para compartir</h3>
            </div>
            <button class="btn ghost crono-close" id="ovx-top" type="button" aria-label="Cerrar">✕</button>
          </div>
          <p class="note" style="margin:0 0 10px">${
            canShareFile
              ? "Comparte la ficha directamente por WhatsApp o descárgala en PNG."
              : "Mantén presionada la imagen o descárgala para compartirla por WhatsApp."
          }</p>
          <div class="ov-img-wrap">
            <img src="${u}" data-u="${u}" alt="Ficha lista para compartir">
          </div>
          <div class="ovb">
            ${shareBtnHtml}
            <a class="${downloadBtnCls}" href="${u}" download="${esc(name)}">Descargar PNG (${kb} KB)</a>
            <button class="btn" id="ov-print" type="button">Imprimir A4</button>
            <button class="btn" id="ovx" type="button">Cerrar</button>
          </div>
        </div>
      </div>`
  });
  if (!layer) {
    try { URL.revokeObjectURL(u); } catch (e) {}
    return;
  }

  $("#ovx", layer)?.addEventListener("click", () => closeModal("export-png"));
  $("#ovx-top", layer)?.addEventListener("click", () => closeModal("export-png"));

  const printBtn = $("#ov-print", layer);
  if (printBtn) {
    printBtn.addEventListener("click", () => {
      closeModal("export-png");
      setTimeout(() => window.print(), 60);
    });
  }

  const shareBtn = $("#ov-share", layer);
  if (shareBtn && shareFile) {
    shareBtn.addEventListener("click", async () => {
      try {
        await navigator.share({
          files: [shareFile],
          title: `Ficha ${f?.sku || ""} · ${f?.maquina || ""}`.trim(),
          text: f?.descripcion ? `Ficha técnica ${f.sku} — ${f.descripcion}` : `Ficha técnica ${f?.sku || ""}`
        });
      } catch (err) {
        if (err && err.name !== "AbortError") {
          toast("No se pudo abrir el menú de compartir");
        }
      }
    });
  }
}

export async function saveImage(f, roleKey = "todo") {
  const btn = $("#img");
  const node = $("#sheet");
  if (!btn || !node) {
    toast("No se pudo iniciar el exportador de imagen");
    return;
  }

  const oldTxt = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generando...";

  let stage = null;
  try {
    const htmlToImage = await ensureHtmlToImage();
    if (!htmlToImage || typeof htmlToImage.toPng !== "function") {
      throw new Error("exportador no disponible");
    }

    stage = document.createElement("div");
    stage.className = "export-stage";
    stage.setAttribute("data-theme", "light");
    stage.setAttribute("data-exporting", "true");
    stage.setAttribute("aria-hidden", "true");

    const clone = node.cloneNode(true);
    clone.removeAttribute("id");
    clone.setAttribute("data-theme", "light");
    clone.setAttribute("data-exporting", "true");

    clone.querySelectorAll('.calc-controls, #mol-slider, [data-no-export="true"]').forEach((el) => {
      el.style.display = "none";
    });

    stage.appendChild(clone);
    document.body.appendChild(stage);

    await waitFontsReady(2000);
    await waitImagesDecoded(clone);

    const dataUrl = await htmlToImage.toPng(clone, {
      backgroundColor: "#FFFFFF",
      width: 960,
      pixelRatio: Math.min(window.devicePixelRatio || 1.5, 1.5),
      cacheBust: false,
      filter: (el) => {
        if (!el || el.nodeType !== 1) return true;
        if (el.dataset && el.dataset.noExport === "true") return false;
        if (el.id === "mol-slider") return false;
        if (el.classList && el.classList.contains("calc-controls")) return false;
        return true;
      }
    });

    const blob = dataUrlToBlob(dataUrl);
    if (!blob || !blob.size) throw new Error("sin imagen");

    const rawBase = `ficha-${String(f?.sku || "sin-sku").replace(/\./g, "-")}-${f?.maquina || "maq"}-${roleKey}`;
    const name = `${sanitizeFilename(rawBase)}.png`;
    showOverlay(blob, name, f);
  } catch (e) {
    toast("No se pudo generar la imagen. Inténtalo otra vez");
  } finally {
    if (stage && stage.parentNode) {
      stage.parentNode.removeChild(stage);
    }
    btn.disabled = false;
    btn.textContent = oldTxt;
  }
}