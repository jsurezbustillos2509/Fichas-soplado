// Configuración general de Fichas de Proceso Soplado
import {
  CATEGORIAS,
  HMI_URLS,
  MACHINES,
  MACHINE_MAP,
  getMachine,
  getCategoriaByLayout,
  getMachineFormSections
} from "./machines/registry.js";

// URL principal del catálogo (hoja Recetas)
export const URL_RECETAS =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vQTehGw7Jj9XknMHf3I0UApujodM4QsUFFNAo6tZ8LuBgdVIcmYOhdI_2mgsC7NAoiLAU7ZK9Jf_1kY/pub?gid=0&single=true&output=csv";

// Dirección pública en GitHub Pages para generar los códigos QR
export const SHARE_BASE = window.location.protocol.startsWith("http")
  ? window.location.origin + window.location.pathname
  : "https://jsurezbustillos2509.github.io/Fichas-soplado/";

// Backend Google Apps Script (crear, clonar y editar SKUs)
export const URL_GUARDAR_SKU =
  "https://script.google.com/macros/s/AKfycbzf-fgFutYvus4UrodZfgtGgTgr_7ozSbPXoh_LvKdtLXdU6WqI285PCPW0SWwITyne/exec";

export const PIN_ADMIN = "1402"; // Debe coincidir con PIN_ADMIN en apps-script/Code.gs

// Rutas de imágenes organizadas en carpeta (Opción 1: compatible con enlaces viejos de raíz)
export const GITHUB_RAW_ROOT =
  "https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/main/";
export const IMG_ENVASES_DIR = "img/envases/";
export const GITHUB_RAW_BASE = GITHUB_RAW_ROOT + IMG_ENVASES_DIR;

export {
  CATEGORIAS,
  HMI_URLS,
  MACHINES,
  MACHINE_MAP,
  getMachine,
  getCategoriaByLayout,
  getMachineFormSections
};