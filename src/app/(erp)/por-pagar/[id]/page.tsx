import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { getSupplier, listInvoices, payableSummary } from "@/modules/invoicing";
import { Sheet } from "@/ui/sheet";
import { stateFilter, Summary } from "../../balances";
import { OpenInvoices } from "../open-invoices";

export default async function SupplierPayablePage({
  params: route,
  searchParams,
}: PageProps<"/por-pagar/[id]">) {
  const ctx = await pageContext("supplierInvoice.read");
  const { id } = await route;
  const params = await listParams(searchParams, ["estado"]);
  const [supplier, summary, invoices] = await Promise.all([
    getSupplier(ctx, id),
    payableSummary(ctx, id),
    listInvoices(ctx, { ...params, filters: { ...params.filters, proveedor: id } }, true),
  ]);
  if (!supplier) notFound();
  return (
    <Sheet
      fill
      trail={[{ href: "/por-pagar", label: "Por pagar" }]}
      title={supplier.name}
      action={
        can(ctx.permissions, "supplierInvoice.pay") && {
          href: `/pagos/nuevo?proveedor=${id}`,
          label: "Nuevo pago",
        }
      }
      status={<Summary label="Por pagar" {...summary} />}
    >
      <OpenInvoices
        path={`/por-pagar/${id}`}
        params={params}
        filters={[stateFilter("Todas")]}
        invoices={invoices}
      />
    </Sheet>
  );
}
