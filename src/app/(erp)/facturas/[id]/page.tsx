import { Ban, Download } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { showDate } from "@/core/dates";
import { formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import { CANCEL_REASONS, CFDI_USES, PAYMENT_FORMS, TAX_REGIMES } from "@/core/sat";
import { HistoryButton } from "@/modules/admin";
import {
  cfdiTotals,
  getSaleInvoice,
  SALE_INVOICE_KINDS,
  SaleInvoiceActions,
} from "@/modules/invoicing";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { PrintLink } from "@/ui/print-link";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

const STEPS = {
  PENDING: { steps: ["Enviada", "Timbrada"], current: 0 },
  REJECTED: { steps: ["Enviada", "Rechazada"], current: 1, cancelled: true },
  STAMPED: { steps: ["Enviada", "Timbrada"], current: 1 },
  CANCELLING: { steps: ["Timbrada", "Cancelación en proceso", "Cancelada"], current: 1 },
  CANCELLED: { steps: ["Timbrada", "Cancelada"], current: 1, cancelled: true },
};

export default async function SaleInvoicePage({ params }: PageProps<"/facturas/[id]">) {
  const ctx = await pageContext("sale.read");
  const { id } = await params;
  const invoice = await getSaleInvoice(ctx, id);
  if (!invoice) notFound();
  const { status, cfdi, kind, payment, replacement } = invoice;
  const isGlobal = kind === "GLOBAL";
  const paid = payment?.DoctoRelacionado[0];
  const canStamp = can(ctx.permissions, "sale.stamp");
  const canCancel = can(ctx.permissions, "sale.cancelInvoice");
  const isStamped = status === "STAMPED";
  const message =
    invoice.message ||
    (isStamped &&
      replacement?.stamped &&
      `Lo sustituye ${replacement.folio}: falta cancelar este.`);
  return (
    <Sheet
      trail={[{ href: "/facturas", label: "Facturas de venta" }]}
      title={invoice.folio}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="saleInvoice" id={id} />}
      status={
        <>
          <Steps {...STEPS[status]} />
          <Related
            items={[
              !!invoice.sale && {
                href: `/ventas/${invoice.saleId}`,
                label: `Venta ${invoice.sale}`,
              },
              invoice.replaces && {
                href: `/facturas/${invoice.replaces.id}`,
                label: `Sustituye a ${invoice.replaces.folio}`,
              },
              replacement && {
                href: `/facturas/${replacement.id}`,
                label: `Lo sustituye ${replacement.folio}`,
              },
            ]}
          />
        </>
      }
    >
      <SheetActions>
        {status === "REJECTED" && canStamp && (
          <Link
            href={`${invoice.stampHref}${invoice.replaces ? `?sustituye=${invoice.replaces.id}` : ""}`}
            className="btn btn-primary btn-sm"
          >
            Corregir y timbrar
          </Link>
        )}
        {invoice.hasXml && (
          <a href={`/descargar/facturas/${id}`} download className="btn btn-secondary btn-sm">
            <Download size={15} aria-hidden="true" />
            XML
          </a>
        )}
        {invoice.hasReceipt && (
          <a
            href={`/descargar/facturas/${id}?acuse=1`}
            download
            className="btn btn-secondary btn-sm"
          >
            <Download size={15} aria-hidden="true" />
            Acuse
          </a>
        )}
        {invoice.uuid && <PrintLink href={`/imprimir/facturas/${id}`} name={invoice.folio} />}
        <SaleInvoiceActions
          id={id}
          canResend={status === "PENDING" && !invoice.tooOld && canStamp}
          canDiscard={invoice.tooOld && canCancel}
          canSync={status === "CANCELLING" && canStamp}
        />
        {isStamped && !isGlobal && !replacement && canStamp && (
          <Link href={`${invoice.stampHref}?sustituye=${id}`} className="btn btn-ghost btn-sm">
            Sustituir
          </Link>
        )}
        {isStamped && canCancel && (
          <Link href={`/facturas/${id}/cancelar`} className="btn btn-ghost btn-sm">
            <Ban size={15} aria-hidden="true" />
            Cancelar ante el SAT
          </Link>
        )}
      </SheetActions>
      {message && (
        <p role="status" className="m-3 alert alert-warning">
          {message}
        </p>
      )}
      {invoice.test && (
        <p className="m-3 mb-0 alert alert-info">
          Comprobante del ambiente de pruebas: no tiene validez fiscal.
        </p>
      )}
      <Facts
        items={[
          ["Tipo", SALE_INVOICE_KINDS[kind]],
          ["Periodo", invoice.period],
          ["Cliente", cfdi.Receptor.Nombre],
          ["RFC", cfdi.Receptor.Rfc],
          ["Régimen", TAX_REGIMES[cfdi.Receptor.RegimenFiscalReceptor]],
          ["Código postal", cfdi.Receptor.DomicilioFiscalReceptor],
          ["Uso de CFDI", CFDI_USES[cfdi.Receptor.UsoCFDI]],
          [
            "Método de pago",
            cfdi.MetodoPago &&
              (cfdi.MetodoPago === "PUE" ? "Una exhibición (PUE)" : "Parcialidades (PPD)"),
          ],
          [
            "Forma de pago",
            PAYMENT_FORMS[payment?.FormaDePagoP ?? cfdi.FormaPago ?? ""] ?? "Por definir",
          ],
          ["Fecha del cobro", payment && showDate(payment.FechaPago.slice(0, 10))],
          ["Paga la factura", paid && `${paid.Serie}-${paid.Folio}`],
          ["Parcialidad", paid?.NumParcialidad],
          ["Saldo anterior", paid && formatMoney(paid.ImpSaldoAnt)],
          ["Saldo por pagar", paid && formatMoney(paid.ImpSaldoInsoluto)],
          ["Enviada", invoice.sentAt],
          ["Timbrada", invoice.stampedAt],
          ["Folio fiscal", invoice.uuid],
          ["Cancelada", invoice.cancelledAt],
          ["Motivo del SAT", invoice.cancelReason && CANCEL_REASONS[invoice.cancelReason]],
          ["Qué pasó", invoice.cancelNote],
        ]}
      />
      {isGlobal ? (
        <Rows
          rows={invoice.sales}
          columns={[
            {
              label: "Venta",
              render: (s) => (
                <Link href={`/ventas/${s.id}`} className="link">
                  {s.folio}
                </Link>
              ),
            },
            { label: "Fecha", render: (s) => s.date },
            { label: "Cliente", render: (s) => s.customer },
            { label: "Total", render: (s) => s.total, numeric: true },
          ]}
        />
      ) : (
        !payment && (
          <Rows
            rows={cfdi.Conceptos}
            columns={[
              { label: "Producto", render: (c) => c.Descripcion },
              { label: "Clave SAT", render: (c) => c.ClaveProdServ },
              {
                label: "Cantidad",
                render: (c) => `${c.Cantidad} ${c.Unidad ?? ""}`,
                numeric: true,
              },
              { label: "Precio", render: (c) => formatMoney(c.ValorUnitario), numeric: true },
              {
                label: "Descuento",
                render: (c) => c.Descuento && formatMoney(c.Descuento),
                numeric: true,
              },
              { label: "Importe", render: (c) => formatMoney(c.Importe), numeric: true },
            ]}
          />
        )
      )}
      <Amounts items={payment ? [{ name: "Cobro", amount: invoice.total }] : cfdiTotals(cfdi)} />
    </Sheet>
  );
}
