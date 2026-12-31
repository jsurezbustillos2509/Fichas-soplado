// Configuración general de Fichas de Proceso Soplado
import {
  CATEGORIAS,
  HMI_URLS,
  MACHINES,
  MACHINE_MAP,
  PROCESS_MACHINES,
  getMachine,
  getMachinesByCategoria,
  getCategoriaByLayout,
  getCategoriaCapabilities,
  getMachineFormSections,
  getMachineCapabilities
} from "./machines/registry.js";

// URL principal del catálogo (hoja Recetas)
export const URL_RECETAS =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vQTehGw7Jj9XknMHf3I0UApujodM4QsUFFNAo6tZ8LuBgdVIcmYOhdI_2mgsC7NAoiLAU7ZK9Jf_1kY/pub?gid=0&single=true&output=csv";

// Dirección pública en GitHub Pages para generar los códigos QR
export const SHARE_BASE =
  typeof window !== "undefined" &&
  window.location &&
  window.location.protocol &&
  window.location.protocol.startsWith("http")
    ? window.location.origin + window.location.pathname
    : "https://jsurezbustillos2509.github.io/Fichas-soplado/";

// Backend Google Apps Script (auth RBAC, crear, clonar, editar, archivar y turnos OEE)
export const URL_GUARDAR_SKU =
  "https://script.google.com/macros/s/AKfycbzf-fgFutYvus4UrodZfgtGgTgr_7ozSbPXoh_LvKdtLXdU6WqI285PCPW0SWwITyne/exec";

// Rutas de imágenes organizadas en carpeta (compatible con enlaces viejos de raíz)
export const GITHUB_RAW_ROOT =
  "https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/main/";
export const IMG_ENVASES_DIR = "img/envases/";
export const GITHUB_RAW_BASE = GITHUB_RAW_ROOT + IMG_ENVASES_DIR;

export {
  CATEGORIAS,
  HMI_URLS,
  MACHINES,
  MACHINE_MAP,
  PROCESS_MACHINES,
  getMachine,
  getMachinesByCategoria,
  getCategoriaByLayout,
  getCategoriaCapabilities,
  getMachineFormSections,
  getMachineCapabilities
};