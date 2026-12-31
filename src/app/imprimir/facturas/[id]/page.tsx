import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { formatMoney } from "@/core/money";
import { CFDI_USES, PAYMENT_FORMS, TAX_REGIMES } from "@/core/sat";
import { cfdiTotals, getSaleInvoice, paymentTaxes, SALE_INVOICE_KINDS } from "@/modules/invoicing";
import { PrintDocument } from "@/ui/print-document";

const TYPES = { I: "I · Ingreso", E: "E · Egreso", P: "P · Pago" };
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
  const paid = payment?.DoctoRelacionado[0];
  const form = payment?.FormaDePagoP ?? cfdi.FormaPago;
  const { Emisor, Receptor } = cfdi;
  const seals = [
    ["Sello digital del CFDI", stamp.selloCFDI],
    ["Sello del SAT", stamp.selloSAT],
    ["Cadena original del timbre", stamp.cadenaOriginalSAT],
  ].filter(([, value]) => value);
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
        ["Parcialidad", paid?.NumParcialidad],
        ["Exportación", "01 · No aplica"],
        ...(cfdi.CfdiRelacionados ?? []).map((r): [string, string] => [
          RELATIONS[r.TipoRelacion],
          r.CfdiRelacionado[0].UUID,
        ]),
      ]}
      columns={
        paid
          ? ["Factura que paga", "Saldo anterior", "Pagado", "Saldo por pagar"]
          : ["Producto", "Clave SAT", "Cantidad", "Unidad", "Precio", "Descuento", "Importe"]
      }
      rows={
        paid
          ? [
              [
                <>
                  {`${paid.Serie}-${paid.Folio}`}
                  <br />
                  {paid.IdDocumento}
                </>,
                formatMoney(paid.ImpSaldoAnt),
                formatMoney(paid.ImpPagado),
                formatMoney(paid.ImpSaldoInsoluto),
              ],
            ]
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
      <section className="mt-6 flex break-inside-avoid gap-4 border-t border-base-300 pt-4 text-[0.6rem]">
        {stamp.qrCode && (
          // eslint-disable-next-line @next/next/no-img-element -- es un dato, no un archivo
          <img
            src={`data:image/png;base64,${stamp.qrCode}`}
            alt="Código QR para verificar la factura en el SAT"
            className="size-32 shrink-0"
          />
        )}
        <dl className="min-w-0 space-y-1 break-all">
          <div>
            <dt className="font-semibold">Folio fiscal</dt>
            <dd className="text-xs">{invoice.uuid}</dd>
          </div>
          <div>
            <dt className="font-semibold">
              Certificados del emisor y del SAT, y fecha del timbrado
            </dt>
            <dd>
              {[stamp.noCertificadoCFDI, stamp.noCertificadoSAT, stamp.fechaTimbrado]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </div>
          {seals.map(([label, value]) => (
            <div key={label}>
              <dt className="font-semibold">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <p className="mt-4 text-center text-xs">
        Este documento es una representación impresa de un CFDI.
      </p>
    </PrintDocument>
  );
}
