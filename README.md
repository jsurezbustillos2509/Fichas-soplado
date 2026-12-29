# Fichas de Proceso · Soplado Industrial

Aplicación web progresiva (**PWA**) offline-first para consulta, control de parámetros HMI, cálculo de mezclas, seguimiento de turno y gestión de **OEE, Paros y Mermas** en planta de soplado PEAD/PET, con respaldo en Google Sheets (`BD_Fichas_Soplado`) y gobernanza ISO 9001.

## Capacidades principales

- **Catálogo escalable (500+ SKUs):** búsqueda sin acentos sobre índice precalculado (`_search`), *debounce* de `120 ms`, ordenamiento natural (`Intl.Collator("es", { numeric: true })`), paginación incremental (`48` ítems por lote), delegación única de eventos, `content-visibility: auto`, filtro de **Archivados** (soft-delete) y etiquetas de **Respaldo** / multi-máquina.
- **Fichas HMI declarativas y QR retrocompatibles:** vistas por máquina (`QCM-75-1`, `QCM-75`, `BEKUM`, `PET-1`) basadas en `capabilities` y secciones declarativas (incluido `matrix-table` para futuras máquinas). Los enlaces y QR heredados (`legacyId`) resuelven automáticamente hacia IDs compuestos (`sku-<clean>--<layout>`).
- **Tablero Supervisor · OEE, Paros y Mermas (`#supervisor`):** cálculo en tiempo real de OEE Global, Disponibilidad, Rendimiento y Calidad, registro rápido de paros con gráfico Pareto horizontal, mermas en unidades o kg, historial local (últimos 20 turnos cerrados) y sincronización opcional hacia la pestaña `TURNOS`.
- **Seguridad y trazabilidad ISO 9001 (Apps Script v3.0):** cero PINs hardcodeados en cliente, hashes SHA-256 con salt en `ScriptProperties`, roles (`admin`, `supervisor`, `molinero`), tokens efímeros (`30 min`), bloqueo por intentos fallidos (`5` fallos → `15 min`), soft-delete (`activo = false`), historial *append-only* (`HISTORIAL_CAMBIOS`) y respaldo semanal automático en Google Drive.
- **Offline-first e impresión A4:** librerías vendor locales (`js/vendor/`), caché de datos en IndexedDB, miniaturas WebP (`img/envases/thumbs/`), Service Worker (`sw.js`) con rutas relativas y CSS modular con `@layer` (`tokens`, `base`, `components`, `views`, `print`).

## Arquitectura modular

```text
.
├── index.html                  # App shell, CSP, banners offline/sync y acceso a #supervisor
├── manifest.json               # Metadatos PWA, iconos PNG y shortcuts PEAD/PET
├── sw.js                       # Service Worker (app shell, imágenes y CSVs)
├── css/
│   ├── tokens.css              # @layer tokens (claro/oscuro/auto)
│   ├── base.css                # @layer base (reset, tipografía, topbar)
│   ├── components.css          # @layer components (botones, modales, SMED, matrices)
│   ├── views.css               # @layer views (home, catálogo, ficha, tablero OEE)
│   └── print.css               # @layer print (exportación imagen e impresión A4 ISO 9001)
├── js/
│   ├── config.js               # URLs de Sheets/Apps Script y re-exports del registro
│   ├── storage-idb.js          # Wrapper ligero de IndexedDB con fallback
│   ├── datos.js                # Descarga CSV, caché, IDs compuestos, _search y soft-delete
│   ├── main.js                 # Enrutador hash (#, #cat-*, #sku-*, #supervisor) y SW
│   ├── machines/               # Esquemas declarativos + registry.js (capabilities)
│   ├── hmis/                   # Renderizador dinámico de paneles HMI y matrix-table
│   ├── ui/
│   │   ├── categorias.js       # Home con KPIs (sin archivados) y acceso a OEE
│   │   ├── catalogo.js         # Catálogo paginado, delegación única y toggle archivados
│   │   ├── buscador.js         # Paleta global Ctrl+K / '/' con debounce e índice _search
│   │   ├── ficha.js            # Vista de ficha de proceso, QR y badges ISO
│   │   ├── supervisor.js       # Tablero OEE, Paros, Pareto y Mermas
│   │   ├── nuevo-sku.js        # Fachada de alta/edición/clonado
│   │   └── nuevo-sku/          # schema-receta.js, validator.js, sku-api.js, sku-form.js
│   └── vendor/                 # PapaParse, QRCode, html-to-image (carga bajo demanda)
├── apps-script/
│   ├── Code.gs                 # Backend Google Apps Script v3.0
│   └── README.md               # Guía de despliegue y configuración de seguridad
├── docs/
│   └── nueva-maquina.md        # Guía en 5 pasos para sumar nuevas máquinas
├── scripts/
│   └── build-thumbs.py         # Generación de iconos PNG y miniaturas WebP
└── tests/                      # Suite nativa con node --test
```

## Despliegue en GitHub Pages

1. Publica la rama `main` desde **Settings → Pages → Deploy from a branch (`main` / `/ (root)`)**.
2. Todas las rutas de `index.html`, `manifest.json` y `sw.js` son relativas (`./`), por lo que la app funciona tanto en subruta (`/Fichas-soplado/`) como en raíz (`/`).
3. Tras añadir nuevas fotos en `img/envases/`, ejecuta `python3 scripts/build-thumbs.py` para regenerar las miniaturas WebP (`160 px` y `320 px`) y actualiza `CACHE_NAME` en `sw.js` cuando cambien assets precacheados.

## Configuración de Apps Script v3.0

1. Sigue la guía detallada en [`apps-script/README.md`](./apps-script/README.md) para copiar [`apps-script/Code.gs`](./apps-script/Code.gs) en **Extensiones → Apps Script** de `BD_Fichas_Soplado`.
2. Ejecuta `setupAuthPins("ADMIN_PIN", "SUPERVISOR_PIN", "MOLINERO_PIN")` **una sola vez** desde el editor de Apps Script para guardar el salt y los hashes SHA-256 en `ScriptProperties` (nunca guardes PINs reales en el repositorio).
3. Ejecuta `installWeeklyBackupTrigger()` para activar el respaldo semanal automático en Google Drive.
4. Implementa una **Nueva versión** de la Web App manteniendo la URL configurada en `URL_GUARDAR_SKU` de `js/config.js`.

Las pestañas `HISTORIAL_CAMBIOS` y `TURNOS` se crean automáticamente al registrar la primera edición/archivo o el primer cierre sincronizado desde `#supervisor`.

## Verificación y tests locales

Requiere **Node.js 22+**:

```bash
# Comprobar sintaxis de todos los módulos JS/MJS y tests
find sw.js js tests -type f \( -name '*.js' -o -name '*.mjs' \) -not -path 'js/vendor/*' -exec node --check {} +

# Ejecutar la suite contractual y funcional nativa
node --test tests/*.test.mjs
```

El flujo de CI en [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) ejecuta ambos pasos automáticamente en cada `push` y `pull_request` sobre `main`.

## Escalar a nuevas máquinas

Consulta [`docs/nueva-maquina.md`](./docs/nueva-maquina.md) para agregar la máquina #5 en adelante en 5 pasos.
