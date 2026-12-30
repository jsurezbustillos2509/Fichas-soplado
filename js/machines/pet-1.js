// Esquema declarativo para PET-1 (Sopladora PET semiautomática · 1 molde × 2 cavidades)

export default {
  layout: "pet-1",
  maquina: "PET-1",
  categoria: "pet",
  hmiDefault: "Panel PET (Time Setting + Preforms Heater)",
  csvUrl:
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vQTehGw7Jj9XknMHf3I0UApujodM4QsUFFNAo6tZ8LuBgdVIcmYOhdI_2mgsC7NAoiLAU7ZK9Jf_1kY/pub?gid=1677897756&single=true&output=csv",
  hasMolinero: false,
  hasCiclo: false,
  hasCronometro: true,
  capabilities: {
    processType: "pet",
    processLabel: "Soplado PET",
    hasMolinero: false,
    hasCiclo: false,
    hasCronometro: true,
    calcMode: "empirico",
    packUnit: "bolsas",
    shiftHours: 7.2,
    cycleTolerance: { warnPct: 2, badPct: 4, fastWarnPct: -3, fastBadPct: -6 },
    requiredFields: ["maquina", "desc", "moldes", "cavidades", "pesoG", "envasesPorBolsa", "foto"],
    stations: 1
  },
  sections: [
    {
      id: "time-setting",
      type: "cards",
      sequence: true,
      jumpLabel: "Tiempos PET",
      tag: "TIME SETTING",
      title: "Tiempos de soplado PET",
      sub: "Valores en segundos (s) · Secuencia STRETCH → BLOW → EXCR. AIR",
      formTitle: "Tiempos de soplado (PET-1)",
      items: [
        { key: "time_c_mould", label: "C. MOULD", formLabel: "C. MOULD (s)", unit: "s" },
        { key: "time_se_delay", label: "SE. DELAY", formLabel: "SE. DELAY (s)", unit: "s" },
        { key: "time_seal_time", label: "SEAL TIME", formLabel: "SEAL TIME (s)", unit: "s" },
        { key: "time_st_delay", label: "ST. DELAY", formLabel: "ST. DELAY (s)", unit: "s" },
        { key: "time_stretch", label: "STRETCH", formLabel: "STRETCH (s)", unit: "s" },
        { key: "time_l_b_delay", label: "L.B. DELAY", formLabel: "L.B. DELAY (s)", unit: "s" },
        { key: "time_l_blowing", label: "L. BLOWING", formLabel: "L. BLOWING (s)", unit: "s" },
        { key: "time_r_b_delay", label: "R.B. DELAY", formLabel: "R.B. DELAY (s)", unit: "s" },
        { key: "time_r_blowing", label: "R. BLOWING", formLabel: "R. BLOWING (s)", unit: "s" },
        { key: "time_l_e_delay", label: "L.E. DELAY", formLabel: "L.E. DELAY (s)", unit: "s" },
        { key: "time_l_excr_air", label: "L. EXCR. AIR", formLabel: "L. EXCR. AIR (s)", unit: "s" },
        { key: "time_r_e_delay", label: "R.E. DELAY", formLabel: "R.E. DELAY (s)", unit: "s" },
        { key: "time_r_excr_air", label: "R. EXCR. AIR", formLabel: "R. EXCR. AIR (s)", unit: "s" },
        { key: "time_spare_1", label: "SPARE 1", formLabel: "SPARE 1 (s)", unit: "s" },
        { key: "time_spare_2", label: "SPARE 2", formLabel: "SPARE 2 (s)", unit: "s" }
      ]
    },
    {
      id: "preforms-heater",
      type: "temps-pet",
      jumpLabel: "Calefacción",
      tag: "PREFORMS HEATER",
      title: "Calefacción de preformas",
      sub: "Consigna SV (°C) y lectura PV (°C)",
      formTitle: "Calefacción de preformas (A–H, Indicator y Transducer)",
      zones: [
        ...["a", "b", "c", "d", "e", "f", "g", "h"].map((z) => ({
          id: z.toUpperCase(),
          label: `TEMP CONTROL ${z.toUpperCase()}`,
          onKey: `heater_${z}_on`,
          consignaKey: `heater_${z}_sv`,
          actualKey: `heater_${z}_pv`
        })),
        {
          id: "IND",
          label: "TEMP INDICATOR",
          onKey: "heater_ind_on",
          consignaKey: "heater_ind_sv",
          actualKey: "heater_ind_pv"
        }
      ],
      transducer: {
        key: "heater_transducer",
        label: "TRANSDUCER",
        unit: "Potencia / señal"
      }
    }
  ]
};
