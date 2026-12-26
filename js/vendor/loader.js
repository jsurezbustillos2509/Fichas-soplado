let htmlToImagePromise = null;

/**
 * Carga bajo demanda js/vendor/html-to-image.js una sola vez
 * y devuelve window.htmlToImage.
 */
export function ensureHtmlToImage() {
  if (typeof window !== "undefined" && window.htmlToImage) {
    return Promise.resolve(window.htmlToImage);
  }
  if (htmlToImagePromise) {
    return htmlToImagePromise;
  }

  htmlToImagePromise = new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      htmlToImagePromise = null;
      reject(new Error("html-to-image solo está disponible en el navegador."));
      return;
    }

    const existing = document.querySelector('script[data-vendor="html-to-image"]');
    if (existing) {
      if (window.htmlToImage) {
        resolve(window.htmlToImage);
        return;
      }
      existing.addEventListener("load", () => {
        if (window.htmlToImage) {
          resolve(window.htmlToImage);
        } else {
          htmlToImagePromise = null;
          reject(new Error("html-to-image se cargó pero no expuso window.htmlToImage."));
        }
      }, { once: true });
      existing.addEventListener("error", () => {
        htmlToImagePromise = null;
        reject(new Error("No se pudo cargar js/vendor/html-to-image.js."));
      }, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "js/vendor/html-to-image.js";
    script.async = true;
    script.dataset.vendor = "html-to-image";
    script.onload = () => {
      if (window.htmlToImage) {
        resolve(window.htmlToImage);
      } else {
        htmlToImagePromise = null;
        reject(new Error("html-to-image se cargó pero no expuso window.htmlToImage."));
      }
    };
    script.onerror = () => {
      script.remove();
      htmlToImagePromise = null;
      reject(new Error("No se pudo cargar js/vendor/html-to-image.js."));
    };
    document.head.appendChild(script);
  });

  return htmlToImagePromise;
}
