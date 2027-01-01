import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { setSoldOut } from "@/modules/products";
import { Counter, getBill, hasBillPrinter, PrintBillButton, saleCustomer } from "@/modules/sales";
import { PrintLink } from "@/ui/print-link";
import { Sheet } from "@/ui/sheet";
import { restaurantMenu } from "../../caja/menu";

export default async function BillPage({ params }: PageProps<"/cuentas/[id]">) {
  const ctx = await pageContext("pos.order");
  const { id } = await params;
  const found = await getBill(ctx, id);
  if (!found) notFound();
  const { bill, values, products, label, folio } = found;
  if (!found.isOpen)
    redirect(found.isCharged && can(ctx.permissions, "pos.use") ? `/caja/${id}` : "/cuentas");
  const menu = await restaurantMenu(ctx, found.branch.id);
  return (
    <Sheet
      fill
      trail={[{ href: "/cuentas", label: "Cuentas" }]}
      title={label}
      tools={
        <>
          <span className="text-sm opacity-70">
            {found.waiter} · {folio}
          </span>
          {(await hasBillPrinter(ctx, found.branch.id)) ? (
            <PrintBillButton id={id} />
          ) : (
            <PrintLink href={`/imprimir/cuentas/${id}`} name={`Cuenta ${folio}`} />
          )}
          <Link href={`/cuentas/${id}/mover`} className="btn btn-ghost btn-sm">
            Cambiar de mesa
          </Link>
          <Link href={`/cuentas/${id}/dividir`} className="btn btn-ghost btn-sm">
            Dividir
          </Link>
          {can(ctx.permissions, "pos.supervise") && values.lines.some((l) => l.sent) && (
            <Link href={`/cuentas/${id}/cancelar`} className="btn btn-ghost btn-sm">
              Cancelar lo enviado
            </Link>
          )}
          {can(ctx.permissions, "audit.read") && <HistoryButton entity="sale" id={id} />}
        </>
      }
    >
      <Counter
        // Lo que guarde otro equipo se ve al volver a abrirla.
        key={bill.version}
        parked
        id={id}
        bill={{ values: bill, canCharge: can(ctx.permissions, "pos.use") }}
        values={values}
        customer={await saleCustomer(ctx, values.customerId)}
        products={[...products, ...menu.products]}
        menu={menu.buttons}
        onSoldOut={setSoldOut}
        canPrice={can(ctx.permissions, "sale.price")}
      />
    </Sheet>
  );
}
