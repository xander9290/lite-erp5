import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listInvoices, payableSummary } from "@/modules/invoicing";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function PayablePage({ searchParams }: PageProps<"/por-pagar">) {
  const ctx = await pageContext("supplierInvoice.read");
  const params = await listParams(searchParams, ["estado"]);
  const [invoices, { owed, overdue, credit }] = await Promise.all([
    listInvoices(ctx, params, true),
    payableSummary(ctx),
  ]);
  const summary = [
    { label: "Por pagar", value: owed },
    { label: "Vencido", value: overdue, className: "text-error" },
    { label: "A favor", value: credit },
  ].filter((s) => s.value);
  return (
    <Sheet
      fill
      title="Por pagar"
      action={
        can(ctx.permissions, "supplierInvoice.pay") && { href: "/pagos/nuevo", label: "Nuevo pago" }
      }
      status={
        <dl className="flex flex-wrap gap-x-10 gap-y-2">
          {summary.map((s) => (
            <div key={s.label}>
              <dt className="text-xs opacity-70">{s.label}</dt>
              <dd className={`text-lg font-semibold tabular-nums ${s.className ?? ""}`}>
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
      }
    >
      <DataTable
        path="/por-pagar"
        params={params}
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Todas" },
              { value: "vencida", label: "Vencidas" },
              { value: "a-favor", label: "Con saldo a favor" },
            ],
          },
        ]}
        {...invoices}
        columns={[
          { label: "Folio del proveedor", sort: "referencia", render: (i) => i.reference },
          { label: "Folio", sort: "folio", render: (i) => i.folio },
          { label: "Proveedor", sort: "proveedor", render: (i) => i.supplier },
          {
            label: "Vence",
            sort: "vence",
            render: (i) => (
              <span
                className={i.overdue ? "font-semibold text-error" : ""}
                title={i.overdue ? "Vencida" : undefined}
              >
                {i.dueDate}
              </span>
            ),
          },
          { label: "Total", sort: "total", render: (i) => i.total, numeric: true },
          { label: "Saldo", sort: "saldo", render: (i) => i.balance, numeric: true },
        ]}
        rowHref={(i) => `/facturas-proveedor/${i.id}`}
      />
    </Sheet>
  );
}
