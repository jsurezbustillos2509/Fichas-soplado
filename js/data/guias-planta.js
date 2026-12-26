// Guías de seguridad industrial (EPP, LOTO) y matriz de diagnóstico rápido en planta
// Separadas por proceso: "pead" (extrusión-soplado) y "pet" (soplado semiautomático PET)

const GUIAS_PEAD = {
  proceso: "pead",
  titulo: "Seguridad (EPP / LOTO) y Diagnóstico · PEAD",
  epp: [
    { icon: "🧤", label: "Guantes térmicos" },
    { icon: "🥽", label: "Lentes de seguridad" },
    { icon: "🎧", label: "Tapones auditivos" },
    { icon: "🛡️", label: "Guantes anticorte" },
    { icon: "🥾", label: "Calzado de seguridad" },
    { icon: "😷", label: "Mascarilla polvo/pigmento" }
  ],
  loto: {
    titulo: "LOTO CRÍTICO · Cabezal 170–200 °C",
    nivel: "danger",
    advertencia:
      "Cabezal, boquilla y zonas de barril operan entre 170–200 °C. Antes de tocar cono, funda o limpiar boquilla: purgar extrusora, parar motor principal y aplicar bloqueo/etiquetado (LOTO) en seccionador eléctrico y aire comprimido.",
    pasos: [
      "Reducir RPM del variador a 0 y purgar resina remanente del cabezal.",
      "Apagar motor de extrusora y cerrar alimentación de aire.",
      "Colocar candado y tarjeta LOTO antes de desmontar cono, funda o cuchillas.",
      "Usar guantes térmicos y verificar temperatura superficial antes de manipular."
    ]
  },
  troubleshooting: [
    {
      defecto: "Rebaba excesiva",
      causa: "Exceso de material en manga, cierre lento o desgaste en filos de corte del molde.",
      parametroHmi: "TIME 1 · Mould Close / Cabezal (cono–funda) / Parison",
      accion: "Reducir luz del cabezal o espesor de manga, revisar velocidad de cierre y estado de los filos de rebaba."
    },
    {
      defecto: "Adelgazamiento / fondo débil",
      causa: "Manga demasiado delgada en el tramo inferior o estirado excesivo antes del soplado.",
      parametroHmi: "Espesor de manga / Blowing / Variador RPM",
      accion: "Aumentar apertura en la zona de fondo, ajustar sincronía de cierre y verificar peso real vs. estándar."
    },
    {
      defecto: "Parison sag (manga caída)",
      causa: "Temperatura de fundido muy alta o tiempo de extrusión prolongado que ablanda la manga.",
      parametroHmi: "Temperaturas Z1–Cabezal / Variador / Ciclo",
      accion: "Bajar consigna de barril/cabezal en pasos de 3–5 °C y acortar tiempo muerto previo al cierre."
    },
    {
      defecto: "Puntos fríos / piel de naranja",
      causa: "Fusión deficiente, humedad en resina/molido o exceso de material reciclado.",
      parametroHmi: "Temperaturas Z1–Z4 / % Molido en receta",
      accion: "Subir perfil térmico de forma gradual, verificar que todas las zonas estén ON y controlar el % de molido."
    },
    {
      defecto: "Cuello mal cortado / fugas",
      causa: "Cuchilla desafilada, casquillo desalineado o altura de cuello incorrecta en L/R.",
      parametroHmi: "Herramientas de aguja (casquillo, cuchilla, altura cuello)",
      accion: "Verificar medidas de aguja L/R en mm, revisar filo de cuchilla y ajustar presión/tiempo de desbaste (deflash)."
    },
    {
      defecto: "Manchas / contaminación de color",
      causa: "Purga incompleta del cambio de formato, pigmento mal disperso o finos en molido.",
      parametroHmi: "Purga de cabezal / Masterbatch / Tolva",
      accion: "Purgar con resina natural hasta salida limpia, limpiar tolva/cargador y revisar dosificación de masterbatch."
    }
  ]
};

const GUIAS_PET = {
  proceso: "pet",
  titulo: "Seguridad (EPP / LOTO) y Diagnóstico · PET",
  epp: [
    { icon: "🧤", label: "Guantes térmicos" },
    { icon: "🥽", label: "Lentes de seguridad" },
    { icon: "🎧", label: "Tapones auditivos" },
    { icon: "🛡️", label: "Guantes anticorte" },
    { icon: "🥾", label: "Calzado de seguridad" }
  ],
  loto: {
    titulo: "LOTO CRÍTICO · Aire de alta presión 25–40 bar",
    nivel: "danger",
    advertencia:
      "La línea de soplado PET trabaja con aire comprimido de alta presión (25–40 bar). Antes de intervenir moldes, válvulas, cilindros o sellos: cerrar válvula principal, despresurizar completamente la línea y aplicar bloqueo/etiquetado (LOTO).",
    pasos: [
      "Cerrar suministro principal de aire de alta y baja presión.",
      "Purgar la línea hasta verificar 0 bar en manómetro de trabajo.",
      "Desenergizar resistencias del horno y esperar enfriamiento seguro.",
      "Colocar candado y tarjeta LOTO antes de meter manos en cavidades o válvulas."
    ]
  },
  troubleshooting: [
    {
      defecto: "Haze / blanqueo perlado",
      causa: "Preforma demasiado fría (sobreestirado en frío) o soplado muy temprano.",
      parametroHmi: "Horno zonas A–H / IND / Blow Delay",
      accion: "Aumentar temperatura de las zonas del horno que correspondan al tramo blanqueado y revisar retardo de soplado."
    },
    {
      defecto: "Fondo descentrado",
      causa: "Varilla de estirado (stretch rod) desalineada, precalentamiento desigual o retardo de soplado fuera de punto.",
      parametroHmi: "STRETCH / L–R BLOWING / Transducer",
      accion: "Verificar centrado de varilla, rotación de preforma en horno y balance térmico entre zonas A–H."
    },
    {
      defecto: "Pared delgada en hombro/base",
      causa: "Perfil de calentamiento desbalanceado entre zona superior e inferior de la preforma.",
      parametroHmi: "Horno zonas A–H / Presión y tiempo de soplado",
      accion: "Redistribuir consignas SV (subir zona con exceso de espesor o bajar zona delgada) en pasos de 2–5 °C."
    },
    {
      defecto: "Deformación térmica",
      causa: "Preforma sobrecalentada o tiempo de enfriamiento/escape insuficiente antes de abrir molde.",
      parametroHmi: "EXCR. AIR / C. MOULD / Temperaturas horno",
      accion: "Aumentar tiempo de escape/enfriamiento, reducir temperatura del horno y revisar circulación de agua del molde."
    },
    {
      defecto: "Rebaba en línea de partición",
      causa: "Fuerza de cierre insuficiente, sellos desgastados o cierre retardado al iniciar soplado.",
      parametroHmi: "C. MOULD / SEAL TIME / BLOWING",
      accion: "Revisar cierre y ajuste de platinas, verificar estado de sellos y asegurar que SEAL TIME anteceda al soplado."
    },
    {
      defecto: "Cuello ovalado / fuga",
      causa: "Exceso de calor cerca de la rosca de la preforma o desalineación de la boquilla de sellado.",
      parametroHmi: "Zona superior horno / SEAL TIME / Cabezal soplado",
      accion: "Proteger zona de cuello del calor excesivo, verificar enfriamiento de boca y centrar boquilla de sellado."
    }
  ]
};

export function getGuiasPlanta(proceso = "pead") {
  const key = String(proceso || "pead").trim().toLowerCase();
  return key === "pet" ? GUIAS_PET : GUIAS_PEAD;
}
