import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { can } from "@/core/permissions";
import { memberOptions, myMembershipId } from "@/modules/admin";
import { usesLots, warehouseOptions } from "@/modules/inventory";
import {
  AnnulButton,
  getSale,
  getSaleValues,
  SALE_STATUSES,
  SaleActions,
  saleCustomer,
  SaleForm,
  saleProducts,
} from "@/modules/sales";
import { Sheet, SheetActions } from "@/ui/sheet";

const trail = [{ href: "/ventas", label: "Ventas" }];

export default async function SalePage({ params }: PageProps<"/ventas/[id]">) {
  const ctx = await pageContext("sale.read");
  const { id } = await params;
  const sale = await getSale(ctx, id);
  if (!sale) notFound();
  const title = `${sale.folio} · ${SALE_STATUSES[sale.status]}`;
  const canWrite = can(ctx.permissions, "sale.write");
  const canConfirm = can(ctx.permissions, "sale.confirm");

  if (sale.status === "DRAFT" && canWrite) {
    const values = (await getSaleValues(ctx, id))!;
    return (
      <Sheet trail={trail} title={title}>
        <SaleForm
          sale={{ id, values }}
          customer={await saleCustomer(ctx, values.customerId)}
          products={await saleProducts(
            ctx,
            values.lines.map((l) => l.productId),
          )}
          warehouses={await warehouseOptions(ctx, [values.warehouseId])}
          members={await memberOptions(ctx, values.salespersonId, values.attendedById)}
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
  const canCollect = isConfirmed && can(ctx.permissions, "sale.collect");
  const facts = [
    ["Cliente", sale.customer],
    ["RFC", sale.customerTaxId],
    ["Vendedor", sale.salesperson],
    ["Atendió", sale.attendedBy],
    ["Almacén", sale.warehouse],
    ["Fecha", sale.date],
    ["Vence", sale.dueDate && `${sale.dueDate}${sale.overdue ? " (vencida)" : ""}`],
    ["Notas", sale.notes],
    ["Costo", sale.margin?.cost],
    ["Margen", sale.margin && `${sale.margin.amount} (${sale.margin.percent})`],
  ].filter(([, value]) => value);
  const hasLots = sale.lines.some((l) => l.lotCode);
  const hasReturns = sale.lines.some((l) => l.returned);
  const totals = [
    { name: "Subtotal", amount: sale.subtotal },
    ...sale.taxes,
    { name: "Total", amount: sale.total },
    ...(isConfirmed
      ? [{ name: sale.balanceSign < 0 ? "A favor del cliente" : "Por cobrar", amount: sale.balance }]
      : []),
  ];
  return (
    <>
      <Sheet trail={trail} title={title}>
        <SheetActions>
          {canCollect && sale.balanceSign !== 0 && (
            <Link href={`/ventas/${id}/cobro`} className="btn btn-primary btn-sm">
              {sale.balanceSign < 0 ? "Reembolsar" : "Cobrar"}
            </Link>
          )}
          {isConfirmed && canConfirm && sale.lines.some((l) => l.left !== "0") && (
            <Link href={`/ventas/${id}/devolucion`} className="btn btn-secondary btn-sm">
              Devolver
            </Link>
          )}
          <SaleActions
            id={id}
            canConfirm={sale.status === "DRAFT" && canConfirm}
            canCancel={isConfirmed && canConfirm}
          />
        </SheetActions>
        <dl className="grid gap-x-8 gap-y-3 border-b border-base-300 px-4 py-3 sm:grid-cols-3 lg:grid-cols-5">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs opacity-70">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="overflow-x-auto">
          <table className="table table-sm">
            <thead>
              <tr>
                <th className="px-4 py-3">Producto</th>
                {hasLots && <th className="px-4 py-3">Lote o serie</th>}
                <th className="px-4 py-3 text-right">Cantidad</th>
                {hasReturns && <th className="px-4 py-3 text-right">Devuelto</th>}
                <th className="px-4 py-3">Precio de</th>
                <th className="px-4 py-3 text-right">Precio</th>
                <th className="px-4 py-3 text-right">Desc.</th>
                <th className="px-4 py-3 text-right">Importe</th>
              </tr>
            </thead>
            <tbody>
              {sale.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-4">
                    {l.name} · {l.sku}
                  </td>
                  {hasLots && <td className="px-4">{l.lotCode}</td>}
                  <td className="px-4 text-right tabular-nums">{l.quantity}</td>
                  {hasReturns && <td className="px-4 text-right tabular-nums">{l.returned}</td>}
                  <td className="px-4">{l.source}</td>
                  <td className="px-4 text-right tabular-nums">{l.unitPrice}</td>
                  <td className="px-4 text-right tabular-nums">{l.discount}</td>
                  <td className="px-4 text-right tabular-nums">{l.subtotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto grid grid-cols-2 gap-x-8 gap-y-1 px-4 py-3 text-sm tabular-nums">
          {totals.map((t) => (
            <div key={t.name} className="contents last:font-semibold">
              <dt>{t.name}</dt>
              <dd className="text-right">{t.amount}</dd>
            </div>
          ))}
        </dl>
      </Sheet>
      {sale.payments.length > 0 && (
        <Sheet title="Cobros">
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <tbody>
                {sale.payments.map((p) => (
                  <tr key={p.id} className={p.cancelled ? "opacity-60" : ""}>
                    <td className="px-4">{p.folio}</td>
                    <td className="px-4">{p.date}</td>
                    <td className="px-4">
                      {p.type} · {p.method}
                      {p.reference && ` · ${p.reference}`}
                    </td>
                    <td className="px-4 text-right tabular-nums">{p.amount}</td>
                    <td className="px-4 text-right">
                      {p.cancelled ? "Anulado" : canCollect && <AnnulButton id={p.id} kind="payment" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Sheet>
      )}
      {sale.returns.length > 0 && (
        <Sheet title="Devoluciones">
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <tbody>
                {sale.returns.map((r) => (
                  <tr key={r.id} className={r.cancelled ? "opacity-60" : ""}>
                    <td className="px-4">{r.folio}</td>
                    <td className="px-4">{r.date}</td>
                    <td className="px-4">{r.reason}</td>
                    <td className="px-4 text-right tabular-nums">{r.total}</td>
                    <td className="px-4 text-right">
                      {r.cancelled
                        ? "Anulada"
                        : isConfirmed && canConfirm && <AnnulButton id={r.id} kind="return" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Sheet>
      )}
    </>
  );
}
