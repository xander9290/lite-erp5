import { Decimal, formatMoney } from "@/core/money";
import type { SatTax } from "@/generated/prisma/enums";
import type { Payments } from "./payment-cfdi";
import type { Waybill } from "./waybill-cfdi";

/** CFDI 4.0, con la forma que recibe el servicio JSON de SW sapien. */
type TaxNode = {
  Base: string;
  Impuesto: string;
  TipoFactor: "Tasa" | "Exento";
  TasaOCuota?: string;
  Importe?: string;
};

/** 01 nota de crédito, 03 devolución, 04 sustitución. */
type Relation = { type: "01" | "03" | "04"; uuid: string };

export type Cfdi = {
  Version: "4.0";
  Serie: string;
  Folio: string;
  Fecha: string;
  Sello: "";
  NoCertificado: "";
  Certificado: "";
  /** Vacías en un complemento de pago y en un traslado. */
  FormaPago?: string;
  MetodoPago?: "PUE" | "PPD";
  SubTotal: string;
  Descuento?: string;
  Moneda: "MXN" | "XXX";
  Total: string;
  /** Ingreso, egreso, pago o traslado. */
  TipoDeComprobante: "I" | "E" | "P" | "T";
  Exportacion: "01";
  LugarExpedicion: string;
  InformacionGlobal?: { Periodicidad: string; Meses: string; Año: string };
  CfdiRelacionados?: { TipoRelacion: Relation["type"]; CfdiRelacionado: { UUID: string }[] }[];
  Emisor: { Rfc: string; Nombre: string; RegimenFiscal: string };
  Receptor: {
    Rfc: string;
    Nombre: string;
    DomicilioFiscalReceptor: string;
    RegimenFiscalReceptor: string;
    UsoCFDI: string;
  };
  Conceptos: {
    ClaveProdServ: string;
    NoIdentificacion?: string;
    Cantidad: string;
    ClaveUnidad: string;
    Unidad?: string;
    Descripcion: string;
    ValorUnitario: string;
    Importe: string;
    Descuento?: string;
    ObjetoImp: "01" | "02";
    Impuestos?: { Traslados?: TaxNode[]; Retenciones?: TaxNode[] };
  }[];
  Impuestos?: {
    Retenciones?: { Impuesto: string; Importe: string }[];
    TotalImpuestosRetenidos?: string;
    Traslados?: TaxNode[];
    TotalImpuestosTrasladados?: string;
  };
  Complemento?: {
    Any: [{ "Pago20:Pagos"?: Payments; "cartaporte31:CartaPorte"?: Waybill }];
  };
};

type Text = string | null;
export type Company = { taxId: Text; legalName: Text; taxRegime: Text; fiscalZip: Text };
export type Customer = { taxId: Text; name: string; taxRegime: Text; fiscalZip: Text };
export type LineTax = {
  name: string;
  satTax: SatTax | null;
  withholding: boolean;
  /** Porcentaje. */
  rate: Decimal;
  /** Negativo en retenciones, como se guarda en la venta. */
  amount: Decimal;
  /** Si no es el importe de toda la línea. */
  base?: Decimal;
};

export type CfdiInput = {
  type?: "I" | "E";
  folio: string;
  /** Hora local, como "2026-12-31T09:30:00". */
  issuedAt: string;
  /** Aún se debe algo: va en parcialidades (PPD). */
  owed: boolean;
  paymentForm: string;
  cfdiUse: string;
  related?: Relation[];
  /** Factura global: `day` es de su mes. */
  period?: { periodicity: string; day: string };
  total: Decimal;
  company: Company;
  /** `null` es el público en general. */
  customer: Customer | null;
  lines: {
    name: string;
    sku: string;
    satCode: Text;
    unit: string;
    unitSatCode: Text;
    symbol: string;
    quantity: Decimal;
    unitPrice: Decimal;
    subtotal: Decimal;
    /** Si no es cantidad por precio, por los decimales del precio. */
    amount?: Decimal;
    taxes: LineTax[];
  }[];
};

const GENERIC_TAX_IDS = ["XAXX010101000", "XEXX010101000"];
const SAT_CODES = { ISR: "001", IVA: "002", IVA_EXEMPT: "002", IEPS: "003" };
const zero = new Decimal(0);
const money = (n: Decimal) => n.toFixed(2);
/** El SAT no admite "|" ni espacios repetidos. */
export const clean = (text: Text, max: number) =>
  (text ?? "")
    .replace(/[|\s]+/g, " ")
    .trim()
    .slice(0, max);

type Charge = { code: string; exempt: boolean; rate: string; base: Decimal; amount: Decimal };
const taxNode = (c: Charge): TaxNode => ({
  Base: money(c.base),
  Impuesto: c.code,
  TipoFactor: c.exempt ? "Exento" : "Tasa",
  ...(!c.exempt && { TasaOCuota: c.rate, Importe: money(c.amount) }),
});

/** Suma los impuestos iguales de todas las líneas. */
function group(charges: Charge[], key: (c: Charge) => string) {
  const groups = new Map<string, Charge>();
  for (const c of charges) {
    const g = groups.get(key(c));
    groups.set(key(c), {
      ...c,
      base: c.base.plus(g?.base ?? 0),
      amount: c.amount.plus(g?.amount ?? 0),
    });
  }
  return [...groups.values()];
}
const sum = (charges: Charge[]) => charges.reduce((total, c) => total.plus(c.amount), zero);

const PUBLIC = "XAXX010101000";

/** Anota en `missing` lo que falta y lo deja vacío. */
const reader = (missing: string[]) => (value: Text, what: string) => {
  const text = clean(value, 300);
  if (!text) missing.push(what);
  return text;
};

/** Quién emite y quién recibe. */
export function parties(
  company: Company,
  customer: Customer | null,
  cfdiUse: string,
  missing: string[],
): Pick<Cfdi, "Emisor" | "Receptor" | "LugarExpedicion"> {
  const need = reader(missing);
  const Emisor = {
    Rfc: need(company.taxId, "Empresa: RFC"),
    Nombre: need(company.legalName, "Empresa: razón social").toUpperCase(),
    RegimenFiscal: need(company.taxRegime, "Empresa: régimen fiscal"),
  };
  const LugarExpedicion = need(company.fiscalZip, "Empresa: código postal fiscal");
  const Receptor = customer
    ? {
        Rfc: need(customer.taxId, "Cliente: RFC"),
        Nombre: need(customer.name, "Cliente: razón social").toUpperCase(),
        DomicilioFiscalReceptor: need(
          customer.fiscalZip,
          "Cliente: dirección fiscal con su código postal",
        ),
        RegimenFiscalReceptor: need(customer.taxRegime, "Cliente: régimen fiscal"),
        UsoCFDI: cfdiUse,
      }
    : {
        Rfc: PUBLIC,
        Nombre: "PUBLICO EN GENERAL",
        DomicilioFiscalReceptor: LugarExpedicion,
        RegimenFiscalReceptor: "616",
        UsoCFDI: "S01",
      };
  if (customer && GENERIC_TAX_IDS.includes(Receptor.Rfc))
    missing.push("Cliente: un RFC propio; las ventas al público van en la factura global");
  return { Emisor, Receptor, LugarExpedicion };
}

export const relate = (related: Relation[]) =>
  related.map(({ type, uuid }) => ({ TipoRelacion: type, CfdiRelacionado: [{ UUID: uuid }] }));

/** Lo que llevan igual todos los comprobantes. */
export function header(folio: string, issuedAt: string) {
  // Los folios anteriores llevan guiones: "EMP-FAC-00001".
  const [, Serie, Folio] = /^(.*)[-/]([^-/]*)$/.exec(folio)!;
  return {
    Version: "4.0",
    Serie,
    Folio,
    Fecha: issuedAt,
    Sello: "",
    NoCertificado: "",
    Certificado: "",
  } as const;
}

/**
 * Parte un total con impuestos en su importe y cada impuesto, para una devolución.
 * Si el redondeo no cuadra, el centavo va en el impuesto: el SAT lo admite.
 */
export function splitTotal(total: Decimal, taxes: LineTax[]) {
  const signed = taxes.map((t) => (t.withholding ? t.rate.negated() : t.rate).div(100));
  const factor = signed.reduce((sum, rate) => sum.plus(rate), new Decimal(1));
  const subtotal = total.div(factor).toDecimalPlaces(2);
  const amounts = signed.map((rate) => subtotal.times(rate).toDecimalPlaces(2));
  const left = amounts.reduce((sum, a) => sum.minus(a), total.minus(subtotal));
  const largest = signed.reduce((best, r, i) => (r.abs().gt(signed[best].abs()) ? i : best), 0);
  return {
    subtotal,
    taxes: taxes.map((t, i) => ({
      ...t,
      amount: i === largest ? amounts[i].plus(left) : amounts[i],
    })),
  };
}

/** Junta los impuestos iguales mientras cuadren con su tasa; los centavos que no, van aparte. */
export function mergeTaxes(taxes: (LineTax & { base: Decimal })[]) {
  const merged: typeof taxes = [];
  for (const t of taxes) {
    const join = (g: (typeof taxes)[number]) => ({
      ...g,
      base: g.base.plus(t.base),
      amount: g.amount.plus(t.amount),
    });
    const i = merged.findIndex((g) => {
      if (g.satTax !== t.satTax || g.withholding !== t.withholding || !g.rate.equals(t.rate))
        return false;
      const { base, amount } = join(g);
      return base.times(t.rate).div(100).toDecimalPlaces(2).equals(amount.abs());
    });
    if (i < 0) merged.push(t);
    else merged[i] = join(merged[i]);
  }
  return merged;
}

/** ¿Algún producto lleva IEPS e IVA? El IVA debería calcularse también sobre el IEPS. */
export const mixesIeps = (taxes: LineTax[]) => {
  const has = (satTax: SatTax) =>
    taxes.some((t) => t.satTax === satTax && !t.withholding && !t.amount.isZero());
  return has("IEPS") && has("IVA");
};
export const mixedMessage = (name: string) =>
  `Producto ${name}: el IVA debe calcularse también sobre el IEPS y las ventas aún no lo hacen`;

/** El comprobante listo para enviar, o todo lo que falta, para corregirlo de una vez. */
export function buildCfdi(input: CfdiInput): { cfdi: Cfdi; missing: string[] } {
  const { type = "I", period, related = [] } = input;
  const missing: string[] = [];
  const need = reader(missing);
  const { Emisor, Receptor, LugarExpedicion } = parties(
    input.company,
    input.customer,
    input.cfdiUse,
    missing,
  );

  const transfers: Charge[] = [];
  const withholdings: Charge[] = [];
  let gross = zero;
  let discount = zero;
  const Conceptos = input.lines.map((line) => {
    const name = clean(line.name, 1000);
    const ClaveProdServ = need(line.satCode, `Producto ${name}: clave SAT`);
    const ClaveUnidad = need(line.unitSatCode, `Unidad ${line.unit}: clave SAT`);
    const amount = line.amount ?? line.quantity.times(line.unitPrice).toDecimalPlaces(2);
    const saving = amount.minus(line.subtotal);
    if (line.subtotal.lessThanOrEqualTo(0))
      missing.push(`Producto ${name}: un importe mayor que cero`);
    const charges = line.taxes.flatMap((t) => {
      if (!t.satTax) {
        missing.push(`Impuesto ${t.name}: qué impuesto es para el SAT`);
        return [];
      }
      const charge = {
        withholding: t.withholding,
        code: SAT_CODES[t.satTax],
        exempt: t.satTax === "IVA_EXEMPT",
        rate: t.rate.div(100).toFixed(6),
        base: t.base ?? line.subtotal,
        amount: t.amount.abs(),
      };
      // Si el impuesto cambió después de la venta, el comprobante no cuadraría con lo cobrado.
      const expected = charge.base.times(t.rate).div(100).toDecimalPlaces(2);
      if (
        expected.minus(charge.amount).abs().greaterThan("0.01") ||
        (!t.amount.isZero() && t.amount.isNegative() !== t.withholding)
      )
        missing.push(`Producto ${name}: ${t.name} ya no coincide con lo que se cobró`);
      return [charge];
    });
    const Traslados = charges.filter((c) => !c.withholding);
    const Retenciones = charges.filter((c) => c.withholding);
    // En una global cada línea es una venta entera; ahí se revisa por producto.
    if (!period && mixesIeps(line.taxes)) missing.push(mixedMessage(name));
    transfers.push(...Traslados);
    withholdings.push(...Retenciones);
    gross = gross.plus(amount);
    discount = discount.plus(saving);
    return {
      ClaveProdServ,
      NoIdentificacion: clean(line.sku, 100),
      Cantidad: line.quantity.toFixed(),
      ClaveUnidad,
      ...(line.symbol && { Unidad: clean(line.symbol, 20) }),
      Descripcion: name,
      ValorUnitario: line.unitPrice.toFixed(),
      Importe: money(amount),
      ...(!saving.isZero() && { Descuento: money(saving) }),
      ObjetoImp: charges.length ? ("02" as const) : ("01" as const),
      ...(charges.length && {
        Impuestos: {
          ...(Traslados.length && { Traslados: Traslados.map(taxNode) }),
          ...(Retenciones.length && { Retenciones: Retenciones.map(taxNode) }),
        },
      }),
    };
  });
  const total = gross.minus(discount).plus(sum(transfers)).minus(sum(withholdings));
  if (!missing.length && !total.equals(input.total))
    missing.push("El total de la venta no coincide con la suma de sus productos");

  const cfdi: Cfdi = {
    ...header(input.folio, input.issuedAt),
    FormaPago: input.owed ? "99" : input.paymentForm,
    MetodoPago: input.owed ? "PPD" : "PUE",
    SubTotal: money(gross),
    ...(!discount.isZero() && { Descuento: money(discount) }),
    Moneda: "MXN",
    Total: money(input.total),
    TipoDeComprobante: type,
    Exportacion: "01",
    LugarExpedicion,
    ...(period && {
      InformacionGlobal: {
        Periodicidad: period.periodicity,
        Meses: period.day.slice(5, 7),
        Año: period.day.slice(0, 4),
      },
    }),
    ...(related.length && { CfdiRelacionados: relate(related) }),
    Emisor,
    Receptor,
    Conceptos,
    ...((transfers.length > 0 || withholdings.length > 0) && {
      Impuestos: {
        ...(withholdings.length && {
          Retenciones: group(withholdings, (c) => c.code).map((c) => ({
            Impuesto: c.code,
            Importe: money(c.amount),
          })),
          TotalImpuestosRetenidos: money(sum(withholdings)),
        }),
        ...(transfers.length && {
          Traslados: group(transfers, (c) => `${c.code}/${c.exempt}/${c.rate}`).map(taxNode),
        }),
        // Si todo es exento, el SAT no admite el total.
        ...(transfers.some((c) => !c.exempt) && {
          TotalImpuestosTrasladados: money(sum(transfers)),
        }),
      },
    }),
  };
  return { cfdi, missing: [...new Set(missing)] };
}

export const TAX_NAMES: Record<string, string> = { "001": "ISR", "002": "IVA", "003": "IEPS" };

export const taxLabel = (code: string, rate?: string) =>
  `${TAX_NAMES[code]} ${rate ? `${new Decimal(rate).times(100).toFixed()} %` : "exento"}`;

/** Totales del comprobante, para mostrarlos o imprimirlos. */
export const cfdiTotals = ({ SubTotal, Descuento, Impuestos, Total }: Cfdi) => [
  { name: "Subtotal", amount: formatMoney(SubTotal) },
  ...(Descuento ? [{ name: "Descuento", amount: `−${formatMoney(Descuento)}` }] : []),
  ...(Impuestos?.Traslados ?? []).map((t) => ({
    name: taxLabel(t.Impuesto, t.TasaOCuota),
    amount: formatMoney(t.Importe ?? "0"),
  })),
  ...(Impuestos?.Retenciones ?? []).map((t) => ({
    name: `Retención de ${TAX_NAMES[t.Impuesto]}`,
    amount: `−${formatMoney(t.Importe)}`,
  })),
  { name: "Total", amount: formatMoney(Total) },
];
