import { Download } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import {
  SALE_INVOICE_STATUSES,
  SaleInvoiceActions,
  saleInvoices,
  ticketInvoice,
} from "@/modules/invoicing";
import { countWaiting, weigh } from "@/modules/devices";
import { myShift } from "@/modules/pos";
import { setSoldOut } from "@/modules/products";
import { AfterSale, Counter, getPending, getTicket, saleCustomer } from "@/modules/sales";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";
import { restaurantMenu } from "../menu";

const trail = [{ href: "/caja", label: "Vender" }];

export default async function TicketPage({ params }: PageProps<"/caja/[id]">) {
  const ctx = await pageContext("pos.use");
  const { id } = await params;
  const pending = await getPending(ctx, id);
  if (pending) {
    const shift = await myShift(ctx);
    if (!shift) redirect("/turnos/nuevo");
    const { folio, values, products } = pending;
    const menu =
      shift.register.mode === "RESTAURANT"
        ? await restaurantMenu(ctx, shift.warehouse.branchId)
        : undefined;
    return (
      <Sheet fill trail={trail} title={folio}>
        <Counter
          parked
          id={id}
          values={{ ...values, warehouseId: shift.warehouseId }}
          customer={await saleCustomer(ctx, values.customerId)}
          products={[...products, ...(menu?.products ?? [])]}
          menu={menu?.buttons}
          onSoldOut={setSoldOut}
          weigh={shift.register.scaleId ? weigh : undefined}
          canPrice={can(ctx.permissions, "sale.price")}
        />
      </Sheet>
    );
  }
  const sale = await getTicket(ctx, id);
  if (!sale) notFound();
  const invoice = await ticketInvoice(ctx, id);
  const billing = await saleInvoices(ctx, id);
  const waiting = await countWaiting(ctx);
  const canStampNotes = can(ctx.permissions, "sale.stamp");
  /** Devoluciones de una venta ya facturada a las que les falta su nota de crédito. */
  const lacksNote = (returnId: string) => {
    const note = billing.return(returnId);
    return note.invoice ? undefined : note.stampHref;
  };
  const pendingNotes = sale.returns.some((r) => lacksNote(r.id));
  return (
    <Sheet
      below={
        <>
          {sale.returns.length > 0 && (
            <Sheet title="Devoluciones">
              <Rows
                rows={sale.returns}
                columns={[
                  { label: "Folio", render: (r) => r.folio },
                  { label: "Hora", render: (r) => r.at },
                  { label: "Motivo", render: (r) => r.reason },
                  { label: "Importe", render: (r) => r.total, numeric: true },
                  invoice?.stamped && {
                    label: "Nota de crédito",
                    render: (r) => {
                      const href = lacksNote(r.id);
                      return href && canStampNotes ? (
                        <Link href={href} className="btn btn-secondary btn-xs">
                          Timbrar
                        </Link>
                      ) : (
                        (billing.return(r.id).invoice?.label ?? (href && "Por timbrar"))
                      );
                    },
                  },
                ]}
              />
            </Sheet>
          )}
          {sale.refunds.length > 0 && (
            <Sheet title="Reembolsos">
              <Rows
                rows={sale.refunds}
                columns={[
                  { label: "Folio", render: (r) => r.folio },
                  { label: "Hora", render: (r) => r.at },
                  { label: "Forma de pago", render: (r) => r.method },
                  { label: "Importe", render: (r) => r.amount, numeric: true },
                ]}
              />
            </Sheet>
          )}
        </>
      }
      trail={sale.bill ? [{ href: "/cuentas", label: "Cuentas" }] : trail}
      title={sale.folio}
      tools={
        <Related
          items={[
            waiting > 0 && { href: "/impresiones", label: "Sin imprimir", count: waiting },
            can(ctx.permissions, "sale.read") && { href: `/ventas/${id}`, label: "Venta" },
          ]}
        />
      }
    >
      <SheetActions>
        <AfterSale
          id={id}
          folio={sale.folio}
          invoice={invoice?.stamped && !invoice.isGlobal && invoice}
          isBill={!!sale.bill}
          printed={!!(await myShift(ctx))?.register.printerId}
        />
        {invoice?.hasXml && !invoice.isGlobal && (
          <a
            href={`/descargar/facturas/${invoice.id}`}
            download
            className="btn btn-secondary btn-sm"
          >
            <Download size={15} aria-hidden="true" />
            XML
          </a>
        )}
        {invoice?.canResend && (
          <SaleInvoiceActions id={invoice.id} canResend canDiscard={false} canSync={false} />
        )}
        {billing.canInvoice && (!sale.isGeneric || sale.paid) && (
          <Link
            href={`/caja/${id}/${sale.isGeneric ? "cliente" : "factura"}`}
            className="btn btn-secondary btn-sm"
          >
            Facturar
          </Link>
        )}
        {!sale.cancelled &&
          can(ctx.permissions, "pos.supervise") &&
          sale.lines.some((l) => l.left !== "0") && (
            <Link href={`/caja/${id}/devolucion`} className="btn btn-secondary btn-sm">
              Devolver
            </Link>
          )}
      </SheetActions>
      {invoice?.message && !invoice.stamped && (
        <p role="status" className="m-3 mb-0 alert alert-warning">
          {invoice.folio}: {invoice.message}
        </p>
      )}
      {pendingNotes && !canStampNotes && (
        <p role="status" className="m-3 mb-0 alert alert-warning">
          La venta ya se facturó: pide a Facturación la nota de crédito de lo devuelto.
        </p>
      )}
      {sale.cancelled && (
        <p role="status" className="m-3 mb-0 alert alert-warning">
          Esta venta está cancelada.
        </p>
      )}
      {!sale.returns.length && (
        <p className="flex items-baseline justify-center gap-4 border-b border-base-300 p-6 text-4xl font-semibold tabular-nums">
          <span className="text-lg">Cambio</span>
          {sale.change}
        </p>
      )}
      <Facts
        items={[
          ["Orden", sale.order.replace("Orden ", "")],
          ["Cliente", sale.customer],
          ["Caja", sale.register],
          ["Cuenta", sale.bill],
          ["Mesero", sale.waiter],
          ["Cajero", sale.cashier],
          ["Hora", sale.at],
          [
            "Factura",
            invoice &&
              `${invoice.isGlobal ? "En la global " : ""}${invoice.folio} · ${SALE_INVOICE_STATUSES[invoice.status]}`,
          ],
        ]}
      />
      <Rows
        rows={sale.lines}
        columns={[
          { label: "Producto", render: (l) => [l.name, ...l.detail].join(" · ") },
          { label: "Cantidad", render: (l) => l.quantity, numeric: true },
          { label: "Precio", render: (l) => l.price, numeric: true },
          { label: "Importe", render: (l) => l.total, numeric: true },
        ]}
      />
      <Amounts
        items={[
          ...sale.payments,
          ...(sale.tip ? [{ name: "Incluye propina", amount: sale.tip }] : []),
          { name: "Total", amount: sale.total },
        ]}
      />
    </Sheet>
  );
}
