# Guía rápida: cómo agregar una nueva máquina (#5..#20+)

La arquitectura declarativa de **Fichas de Proceso Soplado** permite sumar nuevas máquinas de soplado PEAD, PET, inyección o extrusión sin tocar el enrutador, la calculadora ni el motor de formularios.

Sigue estos **5 pasos**:

## 1. Crear la pestaña en `BD_Fichas_Soplado` (Google Sheets)

1. Crea una pestaña nueva con un nombre corto y único (por ejemplo `INJ_ZSJ388` o `BEKUM_2`).
2. Agrega en la fila 1 los encabezados obligatorios: `id`, `sku`, `maquina`, `layout`, seguidos de una columna única por cada parámetro HMI que necesites registrar.
3. Publica la pestaña en **Archivo → Compartir → Publicar en la web → CSV** y copia su URL (`output=csv`).

## 2. Registrar el esquema declarativo en `js/machines/<layout>.js`

Crea el archivo `js/machines/<layout>.js` con `layout`, `maquina`, `categoria`, `hmiDefault`, `csvUrl`, `capabilities` y `sections`:

```js
export default {
  layout: "inj-zsj388",
  maquina: "ZSJ-388",
  categoria: "inyeccion", // "sopladora" | "pet" | "inyeccion" | "extrusora"
  hmiDefault: "Panel PLC Inyección",
  csvUrl: "https://docs.google.com/spreadsheets/d/e/.../pub?gid=...&single=true&output=csv",
  capabilities: {
    processType: "inyeccion",
    processLabel: "Inyección",
    hasMolinero: false,
    hasCiclo: true,
    hasCronometro: true,
    calcMode: "ciclo",
    packUnit: "bolsas",
    shiftHours: 7.2,
    cycleTolerance: { warnPct: 2, badPct: 4, fastWarnPct: -3, fastBadPct: -6 },
    requiredFields: ["maquina", "desc", "ciclo", "moldes", "cavidades", "pesoG", "envasesPorBolsa", "foto"],
    stations: 1
  },
  sections: [
    // Para tablas de N etapas o N estaciones, usa type: "matrix-table":
    {
      id: "etapas-iny",
      type: "matrix-table",
      jumpLabel: "Etapas",
      tag: "INYECCIÓN",
      title: "Perfil de inyección por etapa",
      formTitle: "Etapas de inyección",
      columns: [
        { key: "pres", label: "Presión (%)", unit: "%" },
        { key: "vel", label: "Velocidad (%)", unit: "%" },
        { key: "pos", label: "Posición (mm)", unit: "mm" }
      ],
      rows: [
        { prefix: "iny_e1", label: "Etapa 1" },
        { prefix: "iny_e2", label: "Etapa 2" },
        { prefix: "iny_e3", label: "Etapa 3" }
      ]
      // Cada celda genera automáticamente la clave `${row.prefix}_${col.key}`
      // (o usa `cellKey` si necesitas un nombre de columna específico en Sheets).
    }
  ]
};
```

> **Consejo:** verifica que cada `key` dentro de `sections` sea único en la máquina y coincida exactamente con el encabezado de tu pestaña en Google Sheets. Otros tipos soportados además de `matrix-table` son `bars-single`, `bars-double`, `table-lr`, `pq-valve`, `temps`, `temps-pet`, `cards` y `tooling`.

## 3. Registrarlo en `js/machines/registry.js`

Importa tu nuevo archivo y agrégalo al arreglo `MACHINES`:

```js
import injZsj388 from "./inj-zsj388.js";

export const MACHINES = [qcm751, qcm75, bekum, pet1, injZsj388];
```

Con esto se actualizan automáticamente `MACHINE_MAP`, `HMI_URLS`, los contadores de `CATEGORIAS`, el catálogo, el buscador, el tablero OEE y el generador de formularios.

## 4. Mapear la pestaña en `apps-script/Code.gs` y precache en `sw.js`

1. Agrega `"inj-zsj388": "INJ_ZSJ388"` dentro de `CONFIG.HOJAS_HMI` en `apps-script/Code.gs` y despliega una **Nueva versión** de la Web App.
2. Agrega `"./js/machines/inj-zsj388.js"` a `PRECACHE_ASSETS` en `sw.js` e incrementa `CACHE_NAME`.

## 5. Ejecutar los tests contractuales y abrir PR

```bash
node --test tests/*.test.mjs
```

El test `tests/machines-contract.test.mjs` verifica automáticamente:
- campos obligatorios y `capabilities` completos en `js/machines/*.js`;
- ausencia de claves duplicadas dentro de una máquina;
- correspondencia 1:1 entre `js/machines/` y `CONFIG.HOJAS_HMI` en `apps-script/Code.gs`;
- existencia de `PRECACHE_ASSETS` en disco (`tests/sw-manifest.test.mjs`).
