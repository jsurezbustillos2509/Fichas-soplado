// Service Worker - Fichas de Proceso Soplado (compatible con / y /Fichas-soplado/)

const CACHE_NAME = "fichas-soplado-v6";
const IMG_CACHE = "fichas-soplado-img-v2";
const DATA_CACHE = "fichas-soplado-data-v2";
const ACTIVE_CACHES = new Set([CACHE_NAME, IMG_CACHE, DATA_CACHE]);

const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/tokens.css",
  "./css/base.css",
  "./css/components.css",
  "./css/views.css",
  "./css/print.css",
  "./img/icons/logo-84.png",
  "./img/icons/icon-192.png",
  "./img/icons/icon-512.png",
  "./js/vendor/papaparse.min.js",
  "./js/vendor/qrcode.min.js",
  "./js/vendor/html-to-image.js",
  "./js/vendor/loader.js",
  "./js/config.js",
  "./js/storage-idb.js",
  "./js/datos.js",
  "./js/data/guias-planta.js",
  "./js/main.js",
  "./js/hmis/index.js",
  "./js/machines/registry.js",
  "./js/machines/qcm-75-1.js",
  "./js/machines/qcm-75.js",
  "./js/machines/bekum.js",
  "./js/machines/pet-1.js",
  "./js/ui/modal.js",
  "./js/ui/bloques.js",
  "./js/ui/categorias.js",
  "./js/ui/catalogo.js",
  "./js/ui/ficha.js",
  "./js/ui/buscador.js",
  "./js/ui/turno-config.js",
  "./js/ui/avance.js",
  "./js/ui/calculadora.js",
  "./js/ui/cronometro.js",
  "./js/ui/smed.js",
  "./js/ui/en-produccion.js",
  "./js/ui/turno-supervisor.js",
  "./js/ui/supervisor.js",
  "./js/ui/exportar.js",
  "./js/ui/nuevo-sku.js",
  "./js/ui/nuevo-sku/schema-receta.js",
  "./js/ui/nuevo-sku/validator.js",
  "./js/ui/nuevo-sku/sku-api.js",
  "./js/ui/nuevo-sku/sku-form.js",
  "./js/ui/skeleton.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_ASSETS.map((url) =>
          fetch(url, { cache: "no-cache" }).then((res) => {
            if (res && res.ok) {
              return cache.put(url, res);
            }
            return undefined;
          })
        )
      )
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !ACTIVE_CACHES.has(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function isEnvaseImage(url) {
  if (url.pathname.includes("/img/envases/")) return true;
  if (
    url.hostname === "raw.githubusercontent.com" &&
    url.pathname.includes("/img/envases/")
  ) {
    return true;
  }
  return false;
}

function isSheetsCsv(url) {
  return (
    url.hostname === "docs.google.com" &&
    url.pathname.startsWith("/spreadsheets")
  );
}

async function cacheFirst(request, cacheName, offlineFallbackUrl = null) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const res = await fetch(request);
    if (res && (res.ok || res.type === "opaque")) {
      cache.put(request, res.clone());
    }
    return res;
  } catch (err) {
    if (offlineFallbackUrl) {
      const fallback =
        (await cache.match(offlineFallbackUrl)) ||
        (await caches.match(offlineFallbackUrl));
      if (fallback) return fallback;
    }
    throw err;
  }
}

async function networkFirstData(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) {
      cache.put(request, res.clone());
    }
    return res;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Nunca cachear Apps Script
  if (url.hostname === "script.google.com" || url.hostname === "script.googleusercontent.com") {
    return;
  }

  // CSVs de Google Sheets: network-first con copia en DATA_CACHE
  if (isSheetsCsv(url)) {
    event.respondWith(networkFirstData(request));
    return;
  }

  // Fotos y miniaturas de envases: cache-first en IMG_CACHE
  if (isEnvaseImage(url)) {
    event.respondWith(cacheFirst(request, IMG_CACHE));
    return;
  }

  // Solo cachear app shell del mismo origen
  if (url.origin !== self.location.origin) {
    return;
  }

  // Navegación / app shell: cache-first con fallback a red e index.html offline
  if (request.mode === "navigate") {
    event.respondWith(cacheFirst(request, CACHE_NAME, "./index.html"));
    return;
  }

  event.respondWith(cacheFirst(request, CACHE_NAME));
});
