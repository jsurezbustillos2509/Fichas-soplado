# Respaldo de Google Apps Script (`BD_Fichas_Soplado`)

Este directorio guarda la versión sincronizada del script que conecta la app web con tu hoja de cálculo **`BD_Fichas_Soplado`** para crear, clonar y actualizar fichas.

## Mejoras incluidas en `Code.gs` v2.0

1. **Carpeta de fotos actualizada (`img/envases/`):** `CONFIG.GITHUB_RAW_BASE` apunta ahora a `https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/main/img/envases/` y `normalizeFoto_()` convierte automáticamente nombres sueltos (`500128.320.jpg`) o enlaces viejos de la raíz hacia la carpeta nueva.
2. **Búsqueda de pestañas sin sensibilidad a mayúsculas:** `getSheetByNameInsensitive_()` encuentra `Recetas` o `RECETAS` sin fallar.
3. **Limpieza automática de valores vacíos y booleanos en español:** ignora marcadores como `.` o `-` y reconoce `TRUE`, `VERDADERO`, `SI` y `1`.

## Cómo actualizar tu Web App en Google Sheets

1. Abre **`BD_Fichas_Soplado`** en Google Sheets.
2. Ve al menú **Extensiones → Apps Script**.
3. Reemplaza el contenido de `Code.gs` por el archivo [`Code.gs`](./Code.gs) de esta carpeta y guarda (`Ctrl + S`).
4. Haz clic en **Implementar → Gestionar implementaciones**.
5. Edita tu implementación activa (ícono de lápiz), cambia **Versión** a **Nueva versión** y confirma con **Implementar** (esto mantiene la misma URL `URL_GUARDAR_SKU` en `js/config.js`).

## Cómo sumar una nueva máquina en el futuro

1. Crea una nueva pestaña en `BD_Fichas_Soplado` con sus encabezados (`id`, `sku`, ...).
2. Agrega el mapeo `"mi-maquina": "NOMBRE_PESTANA"` dentro de `CONFIG.HOJAS_HMI` en `Code.gs`.
3. Publica la nueva pestaña como CSV, crea su archivo declarativo en `js/machines/` y regístrala en `js/machines/registry.js`.
