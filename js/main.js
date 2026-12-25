import { CATEGORIAS } from "./config.js";
import { loadRecetas, loadHmiRow, refreshAllData, onSyncUpdate, hasRecetasCache, hasHmiCache } from "./datos.js";
import { $, toast } from "./ui/bloques.js";
import { renderCategorias } from "./ui/categorias.js";
import { renderCatalog } from "./ui/catalogo.js";
import { renderFicha } from "./ui/ficha.js";
import { closeOverlay } from "./ui/exportar.js";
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
  if (ico) ico.textContent = meta.icon;
  if (lbl) lbl.textContent = meta.label;
}

$("#theme")?.addEventListener("click", () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  try { localStorage.setItem("fp-theme", theme); } catch (e) {}
  applyTheme();
});
applyTheme();

// ---------------- Buscador global y sincronización en vivo ----------------
$("#btn-global-search")?.addEventListener("click", () => openGlobalSearch(() => FICHAS));
bindGlobalSearchHotkeys(() => FICHAS);

const syncBtn = $("#btn-sync");
const syncDot = $("#sync-dot");

function updateSyncUi({ source, syncing }) {
  if (syncBtn) syncBtn.classList.toggle("is-syncing", Boolean(syncing));
  if (syncDot) {
    syncDot.className = "sync-dot " + (syncing ? "syncing" : source === "live" ? "live" : "cache");
  }
}

function hasActiveModalOrInput() {
  if (document.querySelector("#ov.open, #cmd-ov.open, #sku-ov.open, #pin-ov.open, #crono-ov.open, #lb-ov.open, .ov.open")) {
    return true;
  }
  const active = document.activeElement;
  return Boolean(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
}

onSyncUpdate((meta) => {
  updateSyncUi(meta);
  if (meta.fichas) FICHAS = meta.fichas;
  if (meta.updatedRecetas) {
    if (hasActiveModalOrInput()) {
      toast("Hay datos nuevos en Sheets (se verán al cerrar la ventana actual)");
      return;
    }
    currentId = null;
    route();
    toast("Catálogo actualizado desde Sheets");
  }
});

syncBtn?.addEventListener("click", async () => {
  try {
    syncBtn.disabled = true;
    FICHAS = await refreshAllData();
    currentId = null;
    route();
    toast("Datos sincronizados con BD_Fichas_Soplado");
  } catch (err) {
    toast("Sin conexión; manteniendo datos locales");
  } finally {
    syncBtn.disabled = false;
  }
});

// ---------------- Enrutador reactivo ----------------
async function route() {
  const h = (location.hash || "").slice(1);
  const catMatch = h.startsWith("cat-")
    ? CATEGORIAS.find((c) => c.id === h.slice(4))
    : null;
  const f = !catMatch ? FICHAS.find((x) => x.id === h) : null;
  const key = f ? f.id : catMatch ? `cat:${catMatch.id}` : "home";

  if (key === currentId) return;

  currentId = key;
  closeOverlay();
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

window.addEventListener("hashchange", route);

async function init() {
  const cachedRecetas = hasRecetasCache();
  if (!cachedRecetas) {
    $("#app").innerHTML = skeletonCatalog();
  }
  try {
    FICHAS = cachedRecetas
      ? await loadRecetas()
      : await conMinimo(loadRecetas(), 280);
    route();
  } catch (err) {
    $("#app").innerHTML = errorBox("No se pudieron cargar las recetas desde Google Sheets. Verifica tu conexión o publicación CSV.", "sk-retry");
    $("#sk-retry").addEventListener("click", init);
  }
}

init();