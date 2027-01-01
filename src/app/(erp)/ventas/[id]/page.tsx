import Link from "next/link";
import { notFound } from "next/navigation";
import type { ComponentProps } from "react";
import { seesBranch } from "@/core/branch";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { can } from "@/core/permissions";
import { memberOptions, myMembershipId, HistoryButton } from "@/modules/admin";
import { countDocuments, usesLots, warehouseOptions } from "@/modules/inventory";
import { saleInvoices } from "@/modules/invoicing";
import {
  AnnulButton,
  getSale,
  getSaleValues,
  SaleActions,
  saleCustomer,
  SaleForm,
  saleProducts,
  shippingOptions,
} from "@/modules/sales";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Related } from "@/ui/related";
import { Steps } from "@/ui/steps";

const trail = [{ href: "/ventas", label: "Ventas" }];

export default async function SalePage({ params }: PageProps<"/ventas/[id]">) {
  const ctx = await pageContext("sale.read");
  const { id } = await params;
  const sale = await getSale(ctx, id);
  if (!sale) notFound();
  const steps =
    sale.status === "CANCELLED" ? (
      <Steps cancelled steps={["Borrador", "Cancelada"]} current={1} />
    ) : (
      <Steps
        steps={["Borrador", "Confirmada", "Cobrada"]}
        current={sale.status === "DRAFT" ? 0 : sale.balanceSign > 0 ? 1 : 2}
      />
    );
  const branchId = sale.branch.id;
  const moves = can(ctx.permissions, "stock.read")
    ? await countDocuments(ctx, sale.folio, branchId)
    : 0;
  const invoices = await saleInvoices(ctx, id);
  // La puede consultar, cobrar y facturar cualquiera con el permiso; lo demás, su sucursal.
  const isMine = ctx.branchIds.includes(branchId);
  const status = (
    <>
      {steps}
      <Related
        items={[
          can(ctx.permissions, "contact.read") && {
            href: `/contactos/clientes/${sale.customerId}`,
            label: "Cliente",
          },
          sale.stage &&
            seesBranch(ctx, branchId) &&
            can(ctx.permissions, "delivery.read") && {
              href: `/pedidos/${id}`,
              label: "Pedido",
            },
          sale.openBill &&
            isMine &&
            can(ctx.permissions, "pos.order") && { href: `/cuentas/${id}`, label: "Cuenta" },
          moves > 0 && {
            href: `/movimientos?q=${sale.folio}&sucursal=${branchId}`,
            label: "Movimientos",
            count: moves,
          },
          ...invoices.links,
        ]}
      />
    </>
  );
  const tools = can(ctx.permissions, "audit.read") && <HistoryButton entity="sale" id={id} />;
  const canWrite = isMine && !sale.openBill && can(ctx.permissions, "sale.write");
  const canConfirm = isMine && !sale.openBill && can(ctx.permissions, "sale.confirm");

  if (sale.status === "DRAFT" && canWrite) {
    const values = (await getSaleValues(ctx, id))!;
    return (
      <Sheet create="/ventas/nuevo" trail={trail} title={sale.folio} status={status} tools={tools}>
        <SaleForm
          sale={{ id, folio: sale.folio, values }}
          customer={await saleCustomer(ctx, values.customerId)}
          products={await saleProducts(
            ctx,
            values.lines.map((l) => l.productId),
          )}
          warehouses={await warehouseOptions(ctx, {
            branchId,
            current: [values.warehouseId],
          })}
          members={await memberOptions(ctx, values.salespersonId, values.attendedById)}
          shipping={await shippingOptions(ctx, values.shippingMethodId)}
          me={await myMembershipId(ctx)}
          today={today()}
          lots={await usesLots(ctx)}
          canPrice={can(ctx.permissions, "sale.price")}
          canConfirm={canConfirm}
        />
      </Sheet>
    );
  }

  const isConfirmed = sale.status === "CONFIRMED";
  const canStamp = can(ctx.permissions, "sale.stamp");
  /** Enlace al comprobante de un cobro o devolución, o el botón para timbrarlo. */
  const stamped = ({ invoice, stampHref }: ReturnType<typeof invoices.payment>, needed: boolean) =>
    invoice ? (
      invoice.href ? (
        <Link href={invoice.href} className="link">
          {invoice.label}
        </Link>
      ) : (
        invoice.label
      )
    ) : (
      needed &&
      canStamp &&
      stampHref && (
        <Link href={stampHref} className="btn btn-secondary btn-xs">
          Timbrar
        </Link>
      )
    );
  const canCollect = isConfirmed && can(ctx.permissions, "sale.collect");
  const facts: ComponentProps<typeof Facts>["items"] = [
    ["Cliente", sale.customer],
    ["RFC", sale.customerTaxId],
    ["Vendedor", sale.salesperson],
    ["Atendió", sale.attendedBy],
    ["Sucursal", ctx.company.branches.length > 1 && sale.branch.name],
    ["Almacén", sale.warehouse],
    ["Fecha", sale.date],
    ["Vence", sale.dueDate && `${sale.dueDate}${sale.overdue ? " (vencida)" : ""}`],
    ["Factura", sale.invoice?.label],
    ["Uso de CFDI", sale.cfdiUse],
    ["Distribución", sale.shipping],
    ["Entregar en", sale.deliverTo],
    ["Entrega", sale.stage],
    ["Costo", sale.margin?.cost],
    ["Margen", sale.margin && `${sale.margin.amount} (${sale.margin.percent})`],
  ];
  const hasDocs = (d: ReturnType<typeof invoices.payment>) => !!(d.invoice || d.stampHref);
  const hasLots = sale.lines.some((l) => l.lotCode);
  const hasReturns = sale.lines.some((l) => l.returned);
  const totals = [
    { name: "Subtotal", amount: sale.subtotal },
    ...sale.taxes,
    { name: "Total", amount: sale.total },
    ...(isConfirmed
      ? [
          {
            name: sale.balanceSign < 0 ? "A favor del cliente" : "Por cobrar",
            amount: sale.balance,
          },
        ]
      : []),
  ];
  return (
    <Sheet
      below={
        <>
          {sale.payments.length > 0 && (
            <Sheet title="Cobros">
              <Rows
                rows={sale.payments}
                dimmed={(p) => p.cancelled}
                columns={[
                  {
                    label: "Folio",
                    render: (p) =>
                      can(ctx.permissions, "saleInvoice.read") ? (
                        <Link href={`/cobros/${p.id}`} className="link">
                          {p.folio}
                        </Link>
                      ) : (
                        p.folio
                      ),
                  },
                  { label: "Fecha", render: (p) => p.date },
                  { label: "Tipo", render: (p) => p.type },
                  { label: "Forma de pago", render: (p) => p.method },
                  { label: "Referencia", render: (p) => p.reference },
                  { label: "Importe", render: (p) => p.amount, numeric: true },
                  sale.payments.some((p) => hasDocs(invoices.payment(p.id))) && {
                    label: "Complemento",
                    render: (p) =>
                      stamped(invoices.payment(p.id), !p.cancelled && p.type === "Cobro"),
                  },
                ]}
                action={(p) =>
                  p.cancelled ? "Anulado" : canCollect && <AnnulButton id={p.id} kind="payment" />
                }
              />
            </Sheet>
          )}
          {sale.returns.length > 0 && (
            <Sheet title="Devoluciones">
              <Rows
                rows={sale.returns}
                dimmed={(r) => r.cancelled}
                columns={[
                  { label: "Folio", render: (r) => r.folio },
                  { label: "Fecha", render: (r) => r.date },
                  { label: "Motivo", render: (r) => r.reason },
                  { label: "Importe", render: (r) => r.total, numeric: true },
                  sale.returns.some((r) => hasDocs(invoices.return(r.id))) && {
                    label: "Nota de crédito",
                    render: (r) => stamped(invoices.return(r.id), !r.cancelled),
                  },
                ]}
                action={(r) =>
                  r.cancelled
                    ? "Anulada"
                    : isConfirmed && canConfirm && <AnnulButton id={r.id} kind="return" />
                }
              />
            </Sheet>
          )}
        </>
      }
      create={can(ctx.permissions, "sale.write") && "/ventas/nuevo"}
      trail={trail}
      title={sale.folio}
      status={status}
      tools={tools}
    >
      <SheetActions>
        {canCollect && sale.balanceSign !== 0 && (
          <Link href={`/ventas/${id}/cobro`} className="btn btn-primary btn-sm">
            {sale.balanceSign < 0 ? "Reembolsar" : "Cobrar"}
          </Link>
        )}
        {canStamp && invoices.canInvoice && (
          <Link href={`/ventas/${id}/factura`} className="btn btn-secondary btn-sm">
            Facturar
          </Link>
        )}
        {isConfirmed && canConfirm && sale.lines.some((l) => l.left !== "0") && (
          <Link href={`/ventas/${id}/devolucion`} className="btn btn-secondary btn-sm">
            Devolver
          </Link>
        )}
        <SaleActions
          id={id}
          folio={sale.folio}
          canConfirm={sale.status === "DRAFT" && canConfirm}
          canCancel={isConfirmed && canConfirm}
        />
      </SheetActions>
      <Facts items={facts} notes={sale.notes} />
      <Rows
        rows={sale.lines}
        columns={[
          {
            label: "Producto",
            render: (l) => [`${l.name} · ${l.sku}`, l.detail].filter(Boolean).join(" · "),
          },
          hasLots && { label: "Lote o serie", render: (l) => l.lotCode },
          { label: "Cantidad", render: (l) => l.quantity, numeric: true },
          hasReturns && { label: "Devuelto", render: (l) => l.returned, numeric: true },
          { label: "Precio de", render: (l) => l.source },
          { label: "Precio", render: (l) => l.unitPrice, numeric: true },
          { label: "Desc.", render: (l) => l.discount, numeric: true },
          { label: "Importe", render: (l) => l.subtotal, numeric: true },
        ]}
      />
      <Amounts items={totals} />
    </Sheet>
  );
}
