import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { customerDebt, listSales, receivableSummary } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";
import { stateFilter, Summary, termsFilter } from "../../balances";
import { OpenSales } from "../open-sales";

export default async function CustomerReceivablePage({
  params: route,
  searchParams,
}: PageProps<"/por-cobrar/[id]">) {
  const ctx = await pageContext("saleInvoice.read");
  const { id } = await route;
  const params = await listParams(searchParams, ["condicion", "estado"]);
  const [customer, summary, sales] = await Promise.all([
    customerDebt(ctx, id),
    receivableSummary(ctx, params.filters, id),
    listSales(ctx, { ...params, filters: { ...params.filters, cliente: id } }, true),
  ]);
  if (!customer) notFound();
  return (
    <Sheet
      fill
      trail={[{ href: "/por-cobrar", label: "Por cobrar" }]}
      title={customer.name}
      action={
        can(ctx.permissions, "sale.collect") &&
        !!customer.sales.length && { href: `/cobros/nuevo?cliente=${id}`, label: "Nuevo cobro" }
      }
      status={<Summary label="Por cobrar" {...summary} />}
    >
      <OpenSales
        path={`/por-cobrar/${id}`}
        params={params}
        filters={[termsFilter, stateFilter("Todas")]}
        sales={sales}
      />
    </Sheet>
  );
}
