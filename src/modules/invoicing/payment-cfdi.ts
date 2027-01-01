import { Decimal, formatMoney } from "@/core/money";
import {
  header,
  parties,
  relate,
  TAX_NAMES,
  taxLabel,
  type Cfdi,
  type Company,
  type Customer,
} from "./cfdi";

/** Complemento para recepción de pagos 2.0, en pesos; un cobro puede cubrir varias facturas. */
type Tax<S extends string> = Record<`Base${S}` | `Impuesto${S}` | `TipoFactor${S}`, string> &
  Partial<Record<`TasaOCuota${S}` | `Importe${S}`, string>>;
export type Payments = {
  Version: "2.0";
  Totales: Record<string, string>;
  Pago: [
    {
      FechaPago: string;
      FormaDePagoP: string;
      MonedaP: "MXN";
      TipoCambioP: "1";
      Monto: string;
      NumOperacion?: string;
      DoctoRelacionado: {
        IdDocumento: string;
        Serie: string;
        Folio: string;
        MonedaDR: "MXN";
        EquivalenciaDR: "1";
        NumParcialidad: string;
        ImpSaldoAnt: string;
        ImpPagado: string;
        ImpSaldoInsoluto: string;
        ObjetoImpDR: "01" | "02";
        ImpuestosDR?: { RetencionesDR?: Tax<"DR">[]; TrasladosDR?: Tax<"DR">[] };
      }[];
      ImpuestosP?: {
        RetencionesP?: { ImpuestoP: string; ImporteP: string }[];
        TrasladosP?: Tax<"P">[];
      };
    },
  ];
};

/** El cobro de un complemento. */
export const paymentOf = (cfdi: Cfdi) => cfdi.Complemento?.Any[0]["Pago20:Pagos"]?.Pago[0];

type Input = {
  folio: string;
  issuedAt: string;
  /** Hora en que se cobró, como "2026-12-31T12:00:00". */
  paidAt: string;
  paymentForm: string;
  reference: string;
  company: Company;
  customer: Customer;
  documents: {
    /** La factura tal como se timbró: sus impuestos se reparten según lo cobrado. */
    invoice: { uuid: string; cfdi: Cfdi };
    amount: Decimal;
    installment: number;
    previousBalance: Decimal;
  }[];
  replacedUuid?: string;
};

const VAT_TOTALS: Record<string, string> = {
  "0.160000": "IVA16",
  "0.080000": "IVA8",
  "0.000000": "IVA0",
};
const sum = (values: Decimal[]) => values.reduce((a, b) => a.plus(b), new Decimal(0));

type Side = "Traslados" | "Retenciones";
type Part = { code: string; factor: string; rate: string; base: Decimal; amount: Decimal };

/** Junta los del mismo impuesto y tasa. */
function group(parts: Part[]) {
  const groups = new Map<string, Part>();
  for (const p of parts) {
    const key = [p.code, p.factor, p.rate].join("/");
    const g = groups.get(key);
    groups.set(key, g ? { ...g, base: g.base.plus(p.base), amount: g.amount.plus(p.amount) } : p);
  }
  return [...groups.values()];
}

/** Lo que toca de cada impuesto de la factura. Seis decimales: el SAT comprueba base por tasa. */
function share({ invoice: { cfdi }, amount }: Input["documents"][number], side: Side) {
  const full = cfdi.Conceptos.flatMap((c) => c.Impuestos?.[side] ?? []).map((t) => ({
    code: t.Impuesto,
    factor: t.TipoFactor,
    rate: t.TasaOCuota ?? "",
    base: new Decimal(t.Base),
    amount: new Decimal(0),
  }));
  return group(full).map((t) => {
    const base = t.base.times(amount).div(cfdi.Total).toDecimalPlaces(6);
    return { ...t, base, amount: base.times(t.rate || 0).toDecimalPlaces(6) };
  });
}

export function buildPaymentCfdi(input: Input): { cfdi: Cfdi; missing: string[]; total: Decimal } {
  const missing: string[] = [];
  const who = parties(input.company, input.customer, "CP01", missing);
  const total = sum(input.documents.map((d) => d.amount));
  const documents = input.documents.map((d) => ({
    ...d,
    transfers: share(d, "Traslados"),
    withholdings: share(d, "Retenciones"),
  }));
  const transfers = group(documents.flatMap((d) => d.transfers));
  const withholdings = group(documents.flatMap((d) => d.withholdings));
  const row = <S extends "DR" | "P">(t: Part, s: S) =>
    ({
      [`Base${s}`]: t.base.toFixed(6),
      [`Impuesto${s}`]: t.code,
      [`TipoFactor${s}`]: t.factor,
      ...(t.rate && { [`TasaOCuota${s}`]: t.rate, [`Importe${s}`]: t.amount.toFixed(6) }),
    }) as Tax<S>;

  const withheld = [...new Set(withholdings.map((t) => t.code))].map((code) => ({
    code,
    amount: sum(withholdings.filter((t) => t.code === code).map((t) => t.amount)),
  }));
  const Totales: Record<string, string> = {};
  for (const t of withheld) Totales[`TotalRetenciones${TAX_NAMES[t.code]}`] = t.amount.toFixed(2);
  for (const t of transfers) {
    // De los traslados, el SAT solo totaliza el IVA.
    const name = t.code === "002" && (t.rate ? VAT_TOTALS[t.rate] : "IVAExento");
    if (!name) continue;
    Totales[`TotalTrasladosBase${name}`] = t.base.toFixed(2);
    if (t.rate) Totales[`TotalTrasladosImpuesto${name}`] = t.amount.toFixed(2);
  }
  Totales.MontoTotalPagos = total.toFixed(2);

  const taxed = transfers.length > 0 || withholdings.length > 0;
  const reference = input.reference.replace(/[|\s]+/g, " ").trim();
  const cfdi: Cfdi = {
    ...header(input.folio, input.issuedAt),
    SubTotal: "0",
    Moneda: "XXX",
    Total: "0",
    TipoDeComprobante: "P",
    Exportacion: "01",
    ...(input.replacedUuid && {
      CfdiRelacionados: relate([{ type: "04", uuid: input.replacedUuid }]),
    }),
    ...who,
    Conceptos: [
      {
        ClaveProdServ: "84111506",
        Cantidad: "1",
        ClaveUnidad: "ACT",
        Descripcion: "Pago",
        ValorUnitario: "0",
        Importe: "0",
        ObjetoImp: "01",
      },
    ],
    Complemento: {
      Any: [
        {
          "Pago20:Pagos": {
            Version: "2.0",
            Totales,
            Pago: [
              {
                FechaPago: input.paidAt,
                FormaDePagoP: input.paymentForm,
                MonedaP: "MXN",
                TipoCambioP: "1",
                Monto: total.toFixed(2),
                ...(reference && { NumOperacion: reference.slice(0, 100) }),
                DoctoRelacionado: documents.map((d) => {
                  const taxed = d.transfers.length > 0 || d.withholdings.length > 0;
                  return {
                    IdDocumento: d.invoice.uuid,
                    Serie: d.invoice.cfdi.Serie,
                    Folio: d.invoice.cfdi.Folio,
                    MonedaDR: "MXN",
                    EquivalenciaDR: "1",
                    NumParcialidad: String(d.installment),
                    ImpSaldoAnt: d.previousBalance.toFixed(2),
                    ImpPagado: d.amount.toFixed(2),
                    ImpSaldoInsoluto: d.previousBalance.minus(d.amount).toFixed(2),
                    ObjetoImpDR: taxed ? "02" : "01",
                    ...(taxed && {
                      ImpuestosDR: {
                        ...(d.withholdings.length && {
                          RetencionesDR: d.withholdings.map((t) => row(t, "DR")),
                        }),
                        ...(d.transfers.length && {
                          TrasladosDR: d.transfers.map((t) => row(t, "DR")),
                        }),
                      },
                    }),
                  };
                }),
                ...(taxed && {
                  ImpuestosP: {
                    ...(withheld.length && {
                      RetencionesP: withheld.map((t) => ({
                        ImpuestoP: t.code,
                        ImporteP: t.amount.toFixed(6),
                      })),
                    }),
                    ...(transfers.length && { TrasladosP: transfers.map((t) => row(t, "P")) }),
                  },
                }),
              },
            ],
          },
        },
      ],
    },
  };
  return { cfdi, missing, total };
}

/** Impuestos incluidos en un cobro, para imprimirlos. */
export const paymentTaxes = ({ ImpuestosP }: NonNullable<ReturnType<typeof paymentOf>>) => [
  ...(ImpuestosP?.TrasladosP ?? []).map((t) => ({
    name: `Incluye ${taxLabel(t.ImpuestoP, t.TasaOCuotaP)}`,
    amount: formatMoney(new Decimal(t.ImporteP ?? 0).toFixed(2)),
  })),
  ...(ImpuestosP?.RetencionesP ?? []).map((t) => ({
    name: `Retención de ${TAX_NAMES[t.ImpuestoP]}`,
    amount: formatMoney(new Decimal(t.ImporteP).toFixed(2)),
  })),
];
