// Esquema declarativo para BEKUM (Extrusión-soplado PEAD, tiempos L/R, 9 zonas y variador WEG)

export default {
  layout: "bekum",
  maquina: "BEKUM",
  categoria: "sopladora",
  hmiDefault: "HMI Bekum",
  csvUrl:
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vQTehGw7Jj9XknMHf3I0UApujodM4QsUFFNAo6tZ8LuBgdVIcmYOhdI_2mgsC7NAoiLAU7ZK9Jf_1kY/pub?gid=2&single=true&output=csv",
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
      id: "tiempos",
      type: "bars-double",
      jumpLabel: "Tiempos",
      tag: "PANTALLA AJUSTE DE TIEMPOS",
      title: "Tiempos del ciclo",
      formTitle: "Tiempos del ciclo L / R (BEKUM)",
      items: [
        { label: "Subida Molde (Manga)", l: "encabezado_izq", r: "encabezado_der" },
        { label: "Ret. Subir Brazo", l: "tiempos_Ret_Subir_Brazo_L", r: "tiempos_Ret_Subir_Brazo_R" },
        { label: "Ret. Bajar Brazo", l: "tiempos_Ret_Bajar_Brazo_L", r: "tiempos_Ret_Bajar_Brazo_R" },
        { label: "Ret. Corte Manga", l: "tiempos_Ret_Corte_Manga_L", r: "tiempos_Ret_Corte_Manga_R" },
        { label: "Ret. Abrir Molde", l: "tiempos_Ret_Abrir_Molde_L", r: "tiempos_Ret_Abrir_Molde_R" },
        { label: "Ret. Cerrar Molde", l: "tiempos_Ret_Cerrar_Molde_L", r: "tiempos_Ret_Cerrar_Molde_R" },
        { label: "Ret. Pre-Soplo", l: "tiempos_Ret_Pre_Soplo_L", r: "tiempos_Ret_Pre_Soplo_R" },
        { label: "Tiempo Pre-Soplo", l: "tiempos_Tiempo_Pre_Soplo_L", r: "tiempos_Tiempo_Pre_Soplo_R" },
        { label: "Ret. Soplo", l: "tiempos_Ret_Soplo_L", r: "tiempos_Ret_Soplo_R" },
        { label: "Tiempo Soplo", l: "tiempos_Tiempo_Soplo_L", r: "tiempos_Tiempo_Soplo_R" },
        { label: "Ret. Bajar Pico", l: "tiempos_Ret_Bajar_Pico_L", r: "tiempos_Ret_Bajar_Pico_R" },
        { label: "Tiemp Subir Pico 1", l: "tiempos_Tiemp_Subir_Pico_1_L", r: "tiempos_Tiemp_Subir_Pico_1_R" },
        { label: "Ret. Subir Pico 2", l: "tiempos_Ret_Subir_Pico_2_L", r: "tiempos_Ret_Subir_Pico_2_R" }
      ],
      sampleKey: "tiempos_Tiempo_Soplo_L"
    },
    {
      id: "calefaccion",
      type: "temps",
      jumpLabel: "Calefacción",
      tag: "PANTALLA AJUSTE CALEFACCIÓN",
      title: "Zonas de temperatura",
      sub: "Consigna SV (°C) y lectura PV (°C) · Z9 → Z1",
      formTitle: "Zonas de temperatura (9 a 1) y turbinas",
      decimales: true,
      zones: [
        { n: 9, zoneName: "Tolva / Alimentación" },
        { n: 8, zoneName: "Barril 1" },
        { n: 7, zoneName: "Barril 2" },
        { n: 6, zoneName: "Barril 3" },
        { n: 5, zoneName: "Barril 4" },
        { n: 4, zoneName: "Brida / Adaptador" },
        { n: 3, zoneName: "Cabezal 1" },
        { n: 2, zoneName: "Cabezal 2" },
        { n: 1, zoneName: "Boquilla" }
      ].map(({ n, zoneName }) => ({
        id: `Z${n}`,
        label: `Zona ${n}`,
        zoneName,
        onKey: `calef_z${n}_on`,
        consignaKey: `calef_z${n}_consigna`,
        actualKey: `calef_z${n}_actual`
      })),
      switches: [
        { key: "calef_cuchilla", label: "Cuchilla" },
        { key: "calef_turbina_1", label: "Turbina 1" },
        { key: "calef_turbina_2", label: "Turbina 2" },
        { key: "calef_turbina_3", label: "Turbina 3" }
      ],
      extras: [
        {
          label: "Temp. para hab. tornillo",
          formLabelC: "Hab. tornillo Consigna °C",
          formLabelA: "Hab. tornillo Actual °C",
          consignaKey: "calef_temp_hab_tornillo_consigna",
          actualKey: "calef_temp_hab_tornillo_actual",
          unit: "°C"
        },
        {
          label: "Valor de temp. (renglón inferior)",
          formLabel: "Temp. inferior °C",
          key: "calef_valor_temp_inferior",
          unit: "°C"
        }
      ]
    },
    {
      id: "manga",
      type: "cards",
      jumpLabel: "Manga / WEG",
      tag: "MANGA",
      title: "Variador WEG y perilla",
      sub: "Velocidad (rpm) · Corriente (A) · Frecuencia (Hz) · Perilla (%)",
      formTitle: "Variador WEG y perilla",
      items: [
        { key: "manga_rpm", label: "Velocidad", formLabel: "Velocidad (rpm)", unit: "rpm" },
        { key: "manga_a", label: "Corriente", formLabel: "Corriente (A)", unit: "A" },
        { key: "manga_hz", label: "Frecuencia", formLabel: "Frecuencia (Hz)", unit: "Hz" },
        { key: "manga_perilla", label: "Perilla (R10K)", formLabel: "Perilla R10K (%)", unit: "%" }
      ],
      statusField: {
        key: "manga_estado",
        label: "Estado variador",
        defaultValue: "Run.Rem(remoto)",
        readonly: false
      },
      noteField: {
        key: "manga_nota",
        label: "Nota de manga / RPM",
        placeholder: "Ej: 400 RPM"
      },
      perillaKey: "manga_perilla"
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
        funda: "herramientas_funda",
        cuello: "herramientas_cuello"
      },
      agujasLR: {
        L: { casquillo: "agujas_L_casquillo", cuchilla: "agujas_L_cuchilla", cuello: "agujas_L_cuello" },
        R: { casquillo: "agujas_R_casquillo", cuchilla: "agujas_R_cuchilla", cuello: "agujas_R_cuello" }
      }
    }
  ]
};
