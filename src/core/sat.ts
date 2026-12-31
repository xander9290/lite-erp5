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
