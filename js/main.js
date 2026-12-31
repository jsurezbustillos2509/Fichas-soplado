import { CATEGORIAS } from "./config.js";
import { loadRecetas, loadHmiRow, refreshAllData, onSyncUpdate, hasRecetasCache, hasHmiCache, prefetchAllHmi, resolveFichaByHash } from "./datos.js";
import { $, toast } from "./ui/bloques.js";
import { renderCategorias } from "./ui/categorias.js";
import { renderCatalog } from "./ui/catalogo.js";
import { renderFicha } from "./ui/ficha.js";
import { renderSupervisor } from "./ui/supervisor.js";
import { renderEnProduccion } from "./ui/en-produccion.js";
import { getAllActiveSkus, syncEnProduccionLive } from "./ui/smed.js";
import {
  getActiveSupervisor,
  isSupervisorSelected,
  formatSupervisorLabel,
  openTurnoSelectorModal
} from "./ui/turno-supervisor.js";
import { closeAllModals, hasOpenModal } from "./ui/modal.js";
import { skeletonCatalog, skeletonFicha, errorBox } from "./ui/skeleton.js";
import { openGlobalSearch, bindGlobalSearchHotkeys } from "./ui/buscador.js";

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function conMinimo(promesa, ms) {
  const [res] = await Promise.all([promesa, esperar(ms)]);
  return res;
}

let FICHAS = [];
let currentId = null;

// ---------------- Manejo de tema (Claro por defecto / Oscuro / Auto) ----------------
const THEMES = ["light", "dark", "auto"];
const THEME_META = {
  light: { label: "Claro", icon: "☀" },
  dark: { label: "Oscuro", icon: "☾" },
  auto: { label: "Auto", icon: "◐" }
};
let theme = "light";
try {
  theme = localStorage.getItem("fp-theme") || "light";
} catch (e) {}
if (!THEMES.includes(theme)) theme = "light";

function applyTheme() {
  if (theme === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  const meta = THEME_META[theme];
  const ico = $("#theme-ico");
  const lbl = $("#theme-lbl");
  const btn = $("#theme");
  if (ico) ico.textContent = meta.icon;
  if (lbl) lbl.textContent = meta.label;
  if (btn) {
    const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    btn.setAttribute("aria-label", `Tema actual: ${meta.label}. Cambiar a ${THEME_META[next].label}`);
  }
}

$("#theme")?.addEventListener("click", () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  try { localStorage.setItem("fp-theme", theme); } catch (e) {}
  applyTheme();
});
applyTheme();

// ---------------- Banners de estado (offline / actualización / SW) ----------------
const offlineBanner = $("#offline-banner");
const syncBanner = $("#sync-banner");

function updateOfflineBanner() {
  if (!offlineBanner) return;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  offlineBanner.hidden = !offline;
  if (offline) {
    offlineBanner.textContent = "Sin conexión — trabajando con fichas guardadas en caché";
  } else {
    offlineBanner.textContent = "";
  }
}

window.addEventListener("online", updateOfflineBanner);
window.addEventListener("offline", updateOfflineBanner);
updateOfflineBanner();

function hideSyncBanner() {
  if (!syncBanner) return;
  syncBanner.hidden = true;
  syncBanner.innerHTML = "";
}

function showSyncBanner(message, btnLabel, onAction) {
  if (!syncBanner) {
    toast(message);
    return;
  }
  syncBanner.hidden = false;
  syncBanner.innerHTML = `
    <span class="status-banner-txt">${message}</span>
    <button class="btn-mini" id="sync-banner-act" type="button">${btnLabel}</button>
    <button class="status-banner-close" id="sync-banner-close" type="button" aria-label="Descartar aviso">✕</button>`;
  $("#sync-banner-act", syncBanner)?.addEventListener("click", () => {
    hideSyncBanner();
    onAction();
  });
  $("#sync-banner-close", syncBanner)?.addEventListener("click", hideSyncBanner);
}

// ---------------- Registro de Service Worker ----------------
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./sw.js").then((reg) => {
    const notifyUpdate = (worker) => {
      if (!worker) return;
      showSyncBanner(
        "Nueva versión disponible de la aplicación",
        "Actualizar ahora",
        () => {
          worker.postMessage({ type: "SKIP_WAITING" });
        }
      );
    };

    if (reg.waiting && navigator.serviceWorker.controller) {
      notifyUpdate(reg.waiting);
    }

    reg.addEventListener("updatefound", () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          notifyUpdate(installing);
        }
      });
    });

    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }).catch(() => {});
}

// ---------------- Buscador global y sincronización en vivo ----------------
$("#btn-global-search")?.addEventListener("click", () => openGlobalSearch(() => FICHAS));
bindGlobalSearchHotkeys(() => FICHAS);

const syncBtn = $("#btn-sync");
const syncDot = $("#sync-dot");

function updateSyncUi({ source, syncing }) {
  if (syncBtn) {
    syncBtn.classList.toggle("is-syncing", Boolean(syncing));
    const estado = syncing
      ? "Sincronizando con Google Sheets"
      : source === "live"
        ? "Datos en línea. Toca para actualizar desde Google Sheets"
        : "Datos desde caché local. Toca para actualizar desde Google Sheets";
    syncBtn.setAttribute("aria-label", estado);
  }
  if (syncDot) {
    syncDot.className = "sync-dot " + (syncing ? "syncing" : source === "live" ? "live" : "cache");
  }
}

function hasActiveInput() {
  const active = document.activeElement;
  return Boolean(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
}

function isOnFichaRoute() {
  const h = (location.hash || "").slice(1);
  return h.startsWith("sku-");
}

onSyncUpdate((meta) => {
  updateSyncUi(meta);
  if (meta.fichas) FICHAS = meta.fichas;
  if (meta.updatedRecetas) {
    if (hasOpenModal() || hasActiveInput() || isOnFichaRoute() || currentId === "supervisor") {
      showSyncBanner(
        "Hay datos nuevos en Google Sheets",
        "Actualizar ahora",
        () => {
          currentId = null;
          route();
          toast("Catálogo actualizado desde Sheets");
        }
      );
      return;
    }
    hideSyncBanner();
    currentId = null;
    route();
    toast("Catálogo actualizado desde Sheets");
  }
});

const enProdBtn = $("#btn-en-produccion");
const enProdCountEl = $("#en-prod-count");
let lastLiveProdSyncTs = 0;

function updateEnProdBadge() {
  const count = getAllActiveSkus(FICHAS).length;
  if (enProdCountEl) {
    enProdCountEl.textContent = String(count);
    enProdCountEl.hidden = count === 0;
  }
  if (enProdBtn) {
    enProdBtn.classList.toggle("has-active", count > 0);
    enProdBtn.setAttribute(
      "aria-label",
      count > 0 ? `Ver SKUs en producción (${count} activos)` : "Ver SKUs en producción"
    );
  }
}

window.addEventListener("fp:production-changed", () => {
  updateEnProdBadge();
  if (currentId === "en-produccion") {
    renderEnProduccion(FICHAS);
  } else if (currentId === "supervisor") {
    renderSupervisor(FICHAS);
  }
});

const turnoSupBtn = $("#btn-turno-sup");
const turnoSupLbl = $("#turno-sup-lbl");

function updateTurnoSupUi() {
  const sup = getActiveSupervisor();
  const isSup = isSupervisorSelected();
  if (turnoSupLbl) {
    turnoSupLbl.textContent = formatSupervisorLabel(sup);
  }
  if (turnoSupBtn) {
    turnoSupBtn.classList.toggle("is-set", isSup);
    turnoSupBtn.classList.toggle("is-operador", sup === "operador");
    turnoSupBtn.setAttribute(
      "aria-label",
      sup ? `Turno actual: ${formatSupervisorLabel(sup)}. Toca para cambiar.` : "Elegir supervisor de turno"
    );
  }
}

turnoSupBtn?.addEventListener("click", () => {
  openTurnoSelectorModal({ dismissible: true });
});

window.addEventListener("fp:supervisor-changed", () => {
  updateTurnoSupUi();
  if (currentId === "supervisor") {
    renderSupervisor(FICHAS);
  }
});

updateTurnoSupUi();

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  const now = Date.now();
  if (now - lastLiveProdSyncTs < 30000) return;
  lastLiveProdSyncTs = now;
  syncEnProduccionLive(FICHAS)
    .then(() => updateEnProdBadge())
    .catch(() => {});
});

syncBtn?.addEventListener("click", async () => {
  try {
    syncBtn.disabled = true;
    hideSyncBanner();
    FICHAS = await refreshAllData();
    syncEnProduccionLive(FICHAS)
      .then(() => updateEnProdBadge())
      .catch(() => {});
    updateEnProdBadge();
    currentId = null;
    route();
    toast("Datos sincronizados con BD_Fichas_Soplado");
  } catch (err) {
    toast("Sin conexión; manteniendo datos locales");
  } finally {
    syncBtn.disabled = false;
  }
});

// ---------------- Prefetch suave de hojas HMI ----------------
function schedulePrefetchHmi() {
  const run = () => {
    try {
      if (typeof prefetchAllHmi === "function") {
        Promise.resolve(prefetchAllHmi()).catch(() => {});
      }
    } catch (e) {}
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(run, { timeout: 2500 });
  } else {
    setTimeout(run, 1500);
  }
}

// ---------------- Enrutador reactivo ----------------
async function route() {
  const h = (location.hash || "").slice(1);
  if (h === "en-produccion") {
    const key = "en-produccion";
    if (key === currentId) return;
    currentId = key;
    closeAllModals({ force: true, restoreFocus: false });
    window.scrollTo(0, 0);
    renderEnProduccion(FICHAS);
    return;
  }
  if (h === "supervisor") {
    const key = "supervisor";
    if (key === currentId) return;
    currentId = key;
    closeAllModals({ force: true, restoreFocus: false });
    window.scrollTo(0, 0);
    renderSupervisor(FICHAS);
    return;
  }

  const catMatch = h.startsWith("cat-")
    ? CATEGORIAS.find((c) => c.id === h.slice(4))
    : null;
  const f = !catMatch && h ? resolveFichaByHash(FICHAS, h) : null;
  if (f && h !== f.id && typeof history !== "undefined" && typeof history.replaceState === "function") {
    history.replaceState(null, "", `#${f.id}`);
  }
  const key = f ? f.id : catMatch ? `cat:${catMatch.id}` : "home";

  if (key === currentId) return;

  currentId = key;
  closeAllModals({ force: true, restoreFocus: false });
  window.scrollTo(0, 0);

  if (catMatch) {
    renderCatalog(FICHAS, catMatch.id);
    return;
  }

  if (!f) {
    renderCategorias(FICHAS);
    return;
  }

  const cachedHmi = hasHmiCache(f.layout, f.id);
  if (!cachedHmi) {
    $("#app").innerHTML = skeletonFicha(f.maquina);
  }
  try {
    const hmiRow = cachedHmi
      ? await loadHmiRow(f.layout, f.id)
      : await conMinimo(loadHmiRow(f.layout, f.id), 220);
    if (currentId !== key) return;
    renderFicha(f, hmiRow, FICHAS);
  } catch (err) {
    if (currentId !== key) return;
    $("#app").innerHTML = errorBox(`No se pudo cargar la hoja de la máquina ${f.maquina}. Verifica conexión o publicación CSV.`, "sk-retry");
    $("#sk-retry").addEventListener("click", () => { currentId = null; route(); });
  }
}

window.addEventListener("hashchange", () => {
  closeAllModals({ force: true, restoreFocus: false });
  route();
});

async function init() {
  registerServiceWorker();
  const cachedRecetas = hasRecetasCache();
  if (!cachedRecetas) {
    $("#app").innerHTML = skeletonCatalog();
  }
  try {
    FICHAS = cachedRecetas
      ? await loadRecetas()
      : await conMinimo(loadRecetas(), 280);
    updateEnProdBadge();
    lastLiveProdSyncTs = Date.now();
    syncEnProduccionLive(FICHAS)
      .then(() => updateEnProdBadge())
      .catch(() => {});
    route();
    schedulePrefetchHmi();
    if (getActiveSupervisor() === null) {
      setTimeout(() => {
        if (getActiveSupervisor() === null && !hasOpenModal()) {
          openTurnoSelectorModal({ dismissible: true });
        }
      }, 180);
    }
  } catch (err) {
    $("#app").innerHTML = errorBox("No se pudieron cargar las recetas desde Google Sheets. Verifica tu conexión o publicación CSV.", "sk-retry");
    $("#sk-retry").addEventListener("click", init);
  }
}

init();