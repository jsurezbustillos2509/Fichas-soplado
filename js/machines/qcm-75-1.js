// Esquema declarativo para QCM-75-1 (Extrusión-soplado PEAD)
// Fuente única para la vista HMI de Mecánico y el formulario Crear/Editar/Clonar SKU.

export default {
  layout: "qcm-75-1",
  maquina: "QCM-75-1",
  categoria: "sopladora",
  hmiDefault: "Siemens Smart Line",
  csvUrl:
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vQTehGw7Jj9XknMHf3I0UApujodM4QsUFFNAo6tZ8LuBgdVIcmYOhdI_2mgsC7NAoiLAU7ZK9Jf_1kY/pub?gid=1&single=true&output=csv",
  hasMolinero: true,
  hasCiclo: true,
  hasCronometro: true,
  capabilities: {
    processType: "pead",
    processLabel: "Soplado PEAD",
    hasMolinero: true,
    hasCiclo: true,
    hasCronometro: true,
    calcMode: "ciclo",
    packUnit: "bolsas",
    shiftHours: 7.2,
    cycleTolerance: { warnPct: 2, badPct: 4, fastWarnPct: -3, fastBadPct: -6 },
    requiredFields: ["maquina", "desc", "ciclo", "moldes", "cavidades", "pesoG", "envasesPorBolsa", "foto", "mp1"],
    stations: 2
  },
  sections: [
    {
      id: "time1",
      type: "bars-single",
      jumpLabel: "Tiempos",
      tag: "PANTALLA TIME 1",
      title: "Tiempos del ciclo",
      formTitle: "Tiempos del ciclo (QCM-75-1)",
      items: [
        { key: "time1_BLOW", label: "BLOW" },
        { key: "time1_EXHAUST", label: "EXHAUST" },
        { key: "time1_CUT", label: "CUT" },
        { key: "time1_HEAD_LIFT", label: "HEAD LIFT" },
        { key: "time1_HOLD_ON", label: "HOLD ON" },
        { key: "time1_F_EXHAUST", label: "F-EXHAUST" },
        { key: "time1_PIN_PRE_UP", label: "PIN PRE-UP" },
        { key: "time1_FLASH", label: "FLASH" },
        { key: "time1_ROTATION_TIME", label: "ROTATION TIME" },
        { key: "time1_Die_blow", label: "Die blow" }
      ]
    },
    {
      id: "time2",
      type: "table-lr",
      jumpLabel: "Retardos",
      tag: "PANTALLA TIME 2",
      title: "Retardos",
      sub: "Valores HMI (0,1 s) · L = izquierda · R = derecha",
      formTitle: "Retardos L / R",
      left: [
        { label: "Station up delay", l: "time2_Station_up_delay_L", r: "time2_Station_up_delay_R" },
        { label: "Mold close delay", l: "time2_Mold_close_delay_L", r: "time2_Mold_close_delay_R" },
        { label: "Cutter delay", l: "time2_Cutter_delay_L", r: "time2_Cutter_delay_R" },
        { label: "Station down delay", l: "time2_Station_down_delay_L", r: "time2_Station_down_delay_R" },
        { label: "Head lift delay", l: "time2_Head_lift_delay_L", r: "time2_Head_lift_delay_R" },
        { label: "Deflash delay (Único L+R)", l: "time2_Deflash_delay" }
      ],
      right: [
        { label: "Pin down delay", l: "time2_Pin_down_delay_L", r: "time2_Pin_down_delay_R" },
        { label: "Blow delay", l: "time2_Blow_delay_L", r: "time2_Blow_delay_R" },
        { label: "Mold open delay", l: "time2_Mold_open_delay_L", r: "time2_Mold_open_delay_R" },
        { label: "Pin up delay", l: "time2_Pin_up_delay_L", r: "time2_Pin_up_delay_R" },
        { label: "Sub-mold delay", l: "time2_Sub_mold_delay_L", r: "time2_Sub_mold_delay_R" },
        { label: "Station down hold delay", l: "time2_Station_down_hold_delay_L", r: "time2_Station_down_hold_delay_R" }
      ]
    },
    {
      id: "pq",
      type: "pq-valve",
      jumpLabel: "PQ Valve",
      tag: "PANTALLAS PQ VALVE 1 Y 2",
      title: "Presión y caudal",
      sub: "P = presión (%) · Q = caudal (%)",
      formTitle: "Presión y caudal (PQ Valve 1 y 2)",
      pq1Left: [
        { label: "M. close fast", l: "pq1_M_close_fast_L", r: "pq1_M_close_fast_R" },
        { label: "M. close slow", l: "pq1_M_close_slow_L", r: "pq1_M_close_slow_R" },
        { label: "M. close clamp", l: "pq1_M_close_clamp_L", r: "pq1_M_close_clamp_R" },
        { label: "M. open", l: "pq1_M_open_L", r: "pq1_M_open_R" }
      ],
      pq1Right: [
        { label: "Pin down fast", l: "pq1_Pin_down_fast_L", r: "pq1_Pin_down_fast_R" },
        { label: "Pin down slow", l: "pq1_Pin_down_slow_L", r: "pq1_Pin_down_slow_R" },
        { label: "Pin up", l: "pq1_Pin_up_L", r: "pq1_Pin_up_R" },
        { label: "CAP CLOSE", l: "pq1_CAP_CLOSE_L", r: "pq1_CAP_CLOSE_R" },
        { label: "CAP OPEN", l: "pq1_CAP_OPEN_L", r: "pq1_CAP_OPEN_R" }
      ],
      pq2: [
        { title: "L · Station up", short: "L St. up", prefix: "pq2_L_Station_up" },
        { title: "R · Station up", short: "R St. up", prefix: "pq2_R_Station_up" },
        { title: "L · Station down", short: "L St. down", prefix: "pq2_L_Station_down" },
        { title: "R · Station down", short: "R St. down", prefix: "pq2_R_Station_down" }
      ]
    },
    {
      id: "temps",
      type: "temps",
      optional: true,
      jumpLabel: "Temperaturas",
      tag: "PANTALLA TEMP SETTING",
      title: "Zonas de temperatura",
      sub: "Consigna SV (°C) y lectura PV (°C)",
      formTitle: "Zonas de temperatura (1 a 6)",
      clase: "z6",
      decimales: false,
      zones: [
        { id: "Z1", label: "Zona 1", zoneName: "Tolva / Alimentación", onKey: "temp_z1_on", consignaKey: "temp_z1_consigna", actualKey: "temp_z1_actual" },
        { id: "Z2", label: "Zona 2", zoneName: "Barril 1", onKey: "temp_z2_on", consignaKey: "temp_z2_consigna", actualKey: "temp_z2_actual" },
        { id: "Z3", label: "Zona 3", zoneName: "Barril 2", onKey: "temp_z3_on", consignaKey: "temp_z3_consigna", actualKey: "temp_z3_actual" },
        { id: "Z4", label: "Zona 4", zoneName: "Barril 3", onKey: "temp_z4_on", consignaKey: "temp_z4_consigna", actualKey: "temp_z4_actual" },
        { id: "Z5", label: "Zona 5", zoneName: "Cabezal", onKey: "temp_z5_on", consignaKey: "temp_z5_consigna", actualKey: "temp_z5_actual" },
        { id: "Z6", label: "Zona 6", zoneName: "Boquilla", onKey: "temp_z6_on", consignaKey: "temp_z6_consigna", actualKey: "temp_z6_actual" }
      ]
    },
    {
      id: "variador",
      type: "cards",
      jumpLabel: "Variador",
      tag: "VARIADOR",
      title: "Lectura del variador",
      formTitle: "Lectura del variador",
      items: [
        { key: "variador_hz", label: "Frecuencia", formLabel: "Variador (Hz)", unit: "Hz" },
        { key: "variador_a", label: "Corriente", formLabel: "Variador (A)", unit: "A" },
        { key: "variador_v", label: "Voltaje mostrado", formLabel: "Variador (V)", unit: "V" }
      ]
    },
    {
      id: "herramientas",
      type: "tooling",
      jumpLabel: "Herramientas",
      tag: "HERRAMIENTAS",
      title: "Cabezal y herramientas de aguja",
      sub: "Cambio de formato (mm)",
      formTitle: "Cabezal y herramientas L / R (mm)",
      cabezal: {
        cono: "herramientas_cono",
        funda: "herramientas_funda"
      },
      agujasLR: {
        L: { casquillo: "agujas_L_casquillo", cuchilla: "agujas_L_cuchilla", cuello: "agujas_L_cuello" },
        R: { casquillo: "agujas_R_casquillo", cuchilla: "agujas_R_cuchilla", cuello: "agujas_R_cuello" }
      }
    }
  ]
};
