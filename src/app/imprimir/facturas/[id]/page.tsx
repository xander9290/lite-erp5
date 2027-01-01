import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { formatMoney } from "@/core/money";
import { CFDI_USES, PAYMENT_FORMS, TAX_REGIMES } from "@/core/sat";
import { cfdiTotals, getSaleInvoice, paymentTaxes, SALE_INVOICE_KINDS } from "@/modules/invoicing";
import { PrintDocument } from "@/ui/print-document";
import { SealSection } from "../../seal-section";

const TYPES = { I: "I · Ingreso", E: "E · Egreso", P: "P · Pago", T: "T · Traslado" };
const RELATIONS = {
  "01": "Acredita la factura",
  "03": "Devolución de la factura",
  "04": "Sustituye a",
};
const key = (code: string, name?: string) => (name ? `${code} · ${name}` : code);

export default async function PrintInvoicePage({ params }: PageProps<"/imprimir/facturas/[id]">) {
  const ctx = await pageContext("sale.read");
  const invoice = await getSaleInvoice(ctx, (await params).id);
  if (!invoice?.uuid) notFound();
  const { cfdi, stamp, payment } = invoice;
  const form = payment?.FormaDePagoP ?? cfdi.FormaPago;
  const { Emisor, Receptor } = cfdi;
  return (
    <PrintDocument
      company={{ name: Emisor.Nombre, taxId: Emisor.Rfc }}
      title={SALE_INVOICE_KINDS[invoice.kind]}
      folio={invoice.folio}
      date={cfdi.Fecha.replace("T", " ")}
      alert={
        invoice.status === "CANCELLED" ? "Cancelado" : invoice.test && "Prueba, sin validez fiscal"
      }
      facts={[
        ["Cliente", Receptor.Nombre],
        ["RFC", Receptor.Rfc],
        [
          "Régimen del cliente",
          key(Receptor.RegimenFiscalReceptor, TAX_REGIMES[Receptor.RegimenFiscalReceptor]),
        ],
        ["Código postal del cliente", Receptor.DomicilioFiscalReceptor],
        ["Uso de CFDI", key(Receptor.UsoCFDI, CFDI_USES[Receptor.UsoCFDI])],
        ["Régimen del emisor", key(Emisor.RegimenFiscal, TAX_REGIMES[Emisor.RegimenFiscal])],
        ["Lugar de expedición", cfdi.LugarExpedicion],
        [
          "Método de pago",
          cfdi.MetodoPago &&
            key(
              cfdi.MetodoPago,
              cfdi.MetodoPago === "PUE" ? "Una sola exhibición" : "Parcialidades o diferido",
            ),
        ],
        ["Forma de pago", form && key(form, PAYMENT_FORMS[form] ?? "Por definir")],
        ["Tipo y moneda", `${TYPES[cfdi.TipoDeComprobante]}, MXN`],
        ["Periodo", invoice.period],
        ["Fecha del cobro", payment?.FechaPago.replace("T", " ")],
        ["Número de operación", payment?.NumOperacion],
        ["Exportación", "01 · No aplica"],
        ...(cfdi.CfdiRelacionados ?? []).map((r): [string, string] => [
          RELATIONS[r.TipoRelacion],
          r.CfdiRelacionado[0].UUID,
        ]),
      ]}
      columns={
        payment
          ? ["Factura que paga", "Parcialidad", "Saldo anterior", "Pagado", "Saldo por pagar"]
          : ["Producto", "Clave SAT", "Cantidad", "Unidad", "Precio", "Descuento", "Importe"]
      }
      rows={
        payment
          ? invoice.documents.map((d) => [
              <>
                {d.folio}
                <br />
                {d.uuid}
              </>,
              d.installment,
              d.before,
              d.paid,
              d.left,
            ])
          : cfdi.Conceptos.map((c) => [
              c.Descripcion + (invoice.kind === "GLOBAL" ? ` ${c.NoIdentificacion}` : ""),
              c.ClaveProdServ,
              c.Cantidad,
              `${c.ClaveUnidad} ${c.Unidad ?? ""}`,
              formatMoney(c.ValorUnitario),
              c.Descuento && formatMoney(c.Descuento),
              formatMoney(c.Importe),
            ])
      }
      totals={
        payment
          ? [...paymentTaxes(payment), { name: "Cobro", amount: invoice.total }]
          : cfdiTotals(cfdi)
      }
    >
      <SealSection uuid={invoice.uuid} stamp={stamp} />
    </PrintDocument>
  );
}
