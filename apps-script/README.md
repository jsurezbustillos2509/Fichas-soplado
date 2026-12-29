# Respaldo de Google Apps Script (`BD_Fichas_Soplado`)

Este directorio guarda la versión sincronizada del script que conecta la app web con tu hoja de cálculo **`BD_Fichas_Soplado`** para autenticar roles, crear, clonar, editar y archivar fichas, registrar turnos OEE y respaldar la base en Drive.

## Novedades de `Code.gs` v3.0

1. **Cero PINs en código fuente (`PropertiesService` + SHA-256 con *salt*):**
   - `setupAuthPins(adminPin, supervisorPin, molineroPin)` genera un `AUTH_SALT` aleatorio (`Utilities.getUuid()`) y guarda `PIN_HASH_ADMIN`, `PIN_HASH_SUPERVISOR` y `PIN_HASH_MOLINERO` en las Propiedades del Script.
   - Si se ejecuta sin argumentos usa placeholders seguros (`CAMBIA_ADMIN`, `CAMBIA_SUP`, `CAMBIA_MOL`) y lanza error hasta que se reemplacen por PINs reales.
2. **Sesiones efímeras y control de fuerza bruta (`CacheService`):**
   - `action: "auth"` valida el PIN en tiempo constante (`constantTimeEqual_`) y emite un token efímero (`sess_<token>`) válido por **30 minutos (`1800` s)**.
   - Tras **5 fallos consecutivos**, bloquea nuevos intentos de autenticación por **15 minutos (`900` s)** devolviendo `RATE_LIMITED`.
3. **Permisos por rol (RBAC) y *allowlist* estricta:**
   - Solo se aceptan las acciones `auth`, `create`, `update`, `archive` y `log_turno` (cualquier otra devuelve `INVALID_ACTION`).
   - `admin` y `supervisor`: `create`, `update`, `archive`, `log_turno`.
   - `molinero`: únicamente `log_turno` (`FORBIDDEN` en el resto).
4. **Validaciones estrictas y sanitización:**
   - `sku`: obligatorio, máximo 40 caracteres, regex `/^[A-Za-z0-9._\-\/]+$/` (`INVALID_SKU`).
   - Longitud máxima de textos: `500` caracteres (`1500` para `leyenda` y `observaciones`).
   - `normalizeFoto_()`: rechaza `http://`, `..` (*path traversal*) y dominios arbitrarios; solo permite cadena vacía, nombre de archivo `.jpg`/`.jpeg`/`.png`/`.webp` o URL `https://raw.githubusercontent.com/jsurezbustillos2509/Fichas-soplado/...` con extensión de imagen válida (`INVALID_FOTO_URL`).
   - Mantiene formato texto plano `@` (`writeRowWithFormats_`) y protección contra inyección de fórmulas (`sanitizeFormulaText_`).
5. **Clave compuesta multi-máquina y *rollback*:**
   - `create` deriva el ID en el servidor como `sku-<clean>--<layout>`, guarda `legacy_id` (`sku-<clean>`), `prioridad` (`principal` | `respaldo`), `activo = true` y `version = "1.0"`.
   - Si falla escribir en la pestaña HMI de la máquina, ejecuta **rollback** borrando la fila recién insertada en `Recetas`.
   - Agrega automáticamente al final de `Recetas` las columnas faltantes `legacy_id`, `prioridad` y `activo` sin mover las existentes.
6. **Gobernanza ISO 9001 (`update`, `archive`, `HISTORIAL_CAMBIOS` y `TURNOS`):**
   - `update` localiza tanto IDs heredados (`sku-500128-207`) como compuestos (`sku-500128-207--bekum`), realiza *merge* no destructivo, incrementa `version` (`1.0` → `1.1`, `1.9` → `1.10`) y registra el *diff* en `HISTORIAL_CAMBIOS`.
   - `archive` aplica *soft-delete* (`activo = false`) sin borrar filas, incrementa `version` y audita el evento en `HISTORIAL_CAMBIOS`.
   - `log_turno` registra métricas OEE por turno en la pestaña `TURNOS`.
7. **Respaldo semanal automático en Google Drive:**
   - `createWeeklyBackup()` copia el archivo activo como `BD_Fichas_Soplado_AUTO_YYYY-MM-DD` en la carpeta `BACKUP_FOLDER_ID` (default `1SIb_B2WtmmmIeBZjz2Te42QUCyASYkRC`) y conserva las **últimas 8 copias** (enviando las más antiguas a la papelera).
   - `installWeeklyBackupTrigger()` crea de forma idempotente el disparador de los **domingos a las 02:00**.

## Actualización paso a paso a v3.0

1. Abre **`BD_Fichas_Soplado`** en Google Sheets.
2. Ve al menú **Extensiones → Apps Script**.
3. Reemplaza el contenido de `Code.gs` por [`Code.gs`](./Code.gs) y guarda (`Ctrl + S`).
4. **Configura los PINs reales (una sola vez):**
   - Crea una función temporal en el editor (no la subas al repo):
     ```javascript
     function inicializarUnaVez_() {
       setupAuthPins("TU_PIN_ADMIN", "TU_PIN_SUPERVISOR", "TU_PIN_MOLINERO");
     }
     ```
   - Selecciónala en el menú desplegable y pulsa **Ejecutar** (acepta los permisos que solicite Google).
   - Borra la función temporal `inicializarUnaVez_()` y guarda (`Ctrl + S`).
   - Verifica en **Configuración del proyecto → Propiedades de la secuencia de comandos** que existan `AUTH_SALT`, `PIN_HASH_ADMIN`, `PIN_HASH_SUPERVISOR` y `PIN_HASH_MOLINERO`.
5. **Activa el respaldo semanal (una sola vez):**
   - (Opcional) Si quieres otra carpeta de Drive, agrega la propiedad `BACKUP_FOLDER_ID` en **Propiedades de la secuencia de comandos**.
   - Selecciona `installWeeklyBackupTrigger` en el editor y pulsa **Ejecutar**.
   - Confirma en el ícono de **Activadores** que exista `createWeeklyBackup` programado los domingos entre 02:00 y 03:00.
6. **Publica la nueva versión del Web App:**
   - Haz clic en **Implementar → Gestionar implementaciones**.
   - Edita tu implementación activa (ícono de lápiz), cambia **Versión** a **Nueva versión** y confirma con **Implementar** (conserva la misma URL `URL_GUARDAR_SKU` en `js/config.js`).
7. **Verifica el despliegue:**
   - Abre la URL del Web App en el navegador; debe responder `{"ok":true,"servicio":"Fichas Soplado API","version":"3.0"}`.

## Pestañas creadas automáticamente

- **`HISTORIAL_CAMBIOS`** (*append-only*): `timestamp`, `actor_rol`, `action`, `id`, `sku`, `layout`, `version_prev`, `version_new`, `changed_count`, `changes_json`.
- **`TURNOS`**: `timestamp`, `fecha`, `turno_horas`, `maquina`, `layout`, `sku`, `disponibilidad_pct`, `rendimiento_pct`, `calidad_pct`, `oee_pct`, `paro_min`, `merma_unid`, `bolsas_ok`, `actor_rol`, `detalle_json`.

## Cómo sumar una nueva máquina en el futuro

1. Crea una nueva pestaña en `BD_Fichas_Soplado` con sus encabezados (`id`, `sku`, ...).
2. Agrega el mapeo `"mi-maquina": "NOMBRE_PESTANA"` dentro de `CONFIG.HOJAS_HMI` en `Code.gs`.
3. Publica la nueva pestaña como CSV, crea su archivo declarativo (con `capabilities`) en `js/machines/` y regístrala en `js/machines/registry.js`.
