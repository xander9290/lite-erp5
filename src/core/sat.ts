/** Claves de los catálogos del SAT que se eligen de una lista. */
const options = (keys: Record<string, string>) =>
  Object.entries(keys)
    // JavaScript ordena primero las claves que parecen números.
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([value, label]) => ({ value, label: `${value} · ${label}` }));

export const TAX_REGIMES: Record<string, string> = {
  "601": "General de Ley Personas Morales",
  "603": "Personas Morales con Fines no Lucrativos",
  "605": "Sueldos y Salarios",
  "606": "Arrendamiento",
  "607": "Enajenación o Adquisición de Bienes",
  "608": "Demás ingresos",
  "610": "Residentes en el Extranjero",
  "611": "Ingresos por Dividendos",
  "612": "Actividades Empresariales y Profesionales",
  "614": "Ingresos por intereses",
  "615": "Ingresos por obtención de premios",
  "616": "Sin obligaciones fiscales",
  "620": "Sociedades Cooperativas de Producción",
  "621": "Incorporación Fiscal",
  "622": "Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras",
  "623": "Opcional para Grupos de Sociedades",
  "624": "Coordinados",
  "625": "Plataformas Tecnológicas",
  "626": "Régimen Simplificado de Confianza",
};

export const CFDI_USES: Record<string, string> = {
  G01: "Adquisición de mercancías",
  G02: "Devoluciones, descuentos o bonificaciones",
  G03: "Gastos en general",
  I01: "Construcciones",
  I02: "Mobiliario y equipo de oficina",
  I03: "Equipo de transporte",
  I04: "Equipo de cómputo",
  I05: "Dados, troqueles, moldes y herramental",
  I06: "Comunicaciones telefónicas",
  I07: "Comunicaciones satelitales",
  I08: "Otra maquinaria y equipo",
  D01: "Honorarios médicos, dentales y hospitalarios",
  D02: "Gastos médicos por incapacidad",
  D03: "Gastos funerales",
  D04: "Donativos",
  D05: "Intereses de créditos hipotecarios",
  D06: "Aportaciones voluntarias al SAR",
  D07: "Primas de seguros de gastos médicos",
  D08: "Transportación escolar",
  D09: "Depósitos para el ahorro y pensiones",
  D10: "Servicios educativos (colegiaturas)",
  S01: "Sin efectos fiscales",
};

export const PAYMENT_FORMS: Record<string, string> = {
  "01": "Efectivo",
  "02": "Cheque nominativo",
  "03": "Transferencia electrónica",
  "04": "Tarjeta de crédito",
  "05": "Monedero electrónico",
  "06": "Dinero electrónico",
  "08": "Vales de despensa",
  "15": "Condonación",
  "17": "Compensación",
  "28": "Tarjeta de débito",
  "29": "Tarjeta de servicios",
  "31": "Intermediario de pagos",
};

export const CANCEL_REASONS: Record<string, string> = {
  "01": "Con errores y ya hay otra que la sustituye",
  "02": "Con errores, sin otra que la sustituya",
  "03": "No se llevó a cabo la operación",
  "04": "Una venta de la factura global se facturará a su cliente",
};

/** Configuraciones de vehículo de la Carta Porte que no llevan remolque. */
export const VEHICLE_CONFIGS = {
  VL: "Ligero de carga: 2 llantas adelante y 2 atrás",
  C2: "Camión de 2 ejes: 6 llantas",
  C3: "Camión de 3 ejes: 8 o 10 llantas",
};

/** Estados de México, con su clave en la Carta Porte. Se guarda el nombre. */
export const STATES = {
  AGU: "Aguascalientes",
  BCN: "Baja California",
  BCS: "Baja California Sur",
  CAM: "Campeche",
  CHP: "Chiapas",
  CHH: "Chihuahua",
  CMX: "Ciudad de México",
  COA: "Coahuila",
  COL: "Colima",
  DUR: "Durango",
  MEX: "Estado de México",
  GUA: "Guanajuato",
  GRO: "Guerrero",
  HID: "Hidalgo",
  JAL: "Jalisco",
  MIC: "Michoacán",
  MOR: "Morelos",
  NAY: "Nayarit",
  NLE: "Nuevo León",
  OAX: "Oaxaca",
  PUE: "Puebla",
  QUE: "Querétaro",
  ROO: "Quintana Roo",
  SLP: "San Luis Potosí",
  SIN: "Sinaloa",
  SON: "Sonora",
  TAB: "Tabasco",
  TAM: "Tamaulipas",
  TLA: "Tlaxcala",
  VER: "Veracruz",
  YUC: "Yucatán",
  ZAC: "Zacatecas",
};

/** Permisos SICT de la Carta Porte para autotransporte. */
export const TRANSPORT_PERMITS = {
  TPAF01: "Autotransporte federal de carga general",
  TPAF02: "Transporte privado de carga",
  TPAF03: "Carga especializada de materiales y residuos peligrosos",
  TPAF04: "Automóviles sin rodar en vehículo tipo góndola",
  TPAF05: "Carga de gran peso o volumen, hasta 90 toneladas",
  TPAF06: "Carga de gran peso o volumen, más de 90 toneladas",
  TPAF07: "Transporte privado de materiales y residuos peligrosos",
  TPAF08: "Internacional de carga de largo recorrido",
  TPAF09: "Internacional de materiales y residuos peligrosos de largo recorrido",
  TPAF10: "Carga general en la franja fronteriza con Estados Unidos",
  TPAF11: "Carga especializada en la franja fronteriza con Estados Unidos",
  TPAF12: "Servicio auxiliar de arrastre",
  TPAF13: "Arrastre y salvamento, y depósito de vehículos",
  TPAF14: "Paquetería y mensajería",
  TPAF15: "Tránsito de grúas industriales de hasta 90 toneladas",
  TPAF16: "Empresas arrendadoras, servicio público federal",
  TPAF17: "Empresas trasladistas de vehículos nuevos",
  TPAF18: "Fabricantes o distribuidoras de vehículos nuevos",
  TPAF19: "Tractocamión doblemente articulado",
  TPAF20: "Fondos y valores",
  TPXX00: "No requiere permiso, o es local o estatal",
};

/** Periodos de la factura global. */
export const PERIODICITIES = { "01": "Diaria", "02": "Semanal", "04": "Mensual" } as const;
export type Periodicity = keyof typeof PERIODICITIES;

export const SAT_TAXES = {
  ISR: "ISR",
  IVA: "IVA",
  IEPS: "IEPS",
  IVA_EXEMPT: "IVA exento",
} as const;

export const regimeOptions = options(TAX_REGIMES);
export const cfdiUseOptions = options(CFDI_USES);
export const paymentFormOptions = options(PAYMENT_FORMS);
export const vehicleConfigOptions = options(VEHICLE_CONFIGS);
export const transportPermitOptions = options(TRANSPORT_PERMITS);
export const stateOptions = Object.values(STATES).map((name) => ({ value: name, label: name }));
