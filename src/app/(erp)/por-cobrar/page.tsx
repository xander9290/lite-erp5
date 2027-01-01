import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listSales, receivableSummary } from "@/modules/sales";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function ReceivablePage({ searchParams }: PageProps<"/por-cobrar">) {
  const ctx = await pageContext("saleInvoice.read");
  const params = await listParams(searchParams, ["estado"]);
  const [sales, { owed, overdue, credit }] = await Promise.all([
    listSales(ctx, params, true),
    receivableSummary(ctx),
  ]);
  const summary = [
    { label: "Por cobrar", value: owed },
    { label: "Vencido", value: overdue, className: "text-error" },
    { label: "A favor", value: credit },
  ].filter((s) => s.value);
  return (
    <Sheet
      fill
      title="Por cobrar"
      action={
        can(ctx.permissions, "sale.collect") && { href: "/cobros/nuevo", label: "Nuevo cobro" }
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
        path="/por-cobrar"
        params={params}
        dates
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
        {...sales}
        columns={[
          { label: "Folio", sort: "folio", render: (s) => s.folio },
          { label: "Fecha", sort: "fecha", render: (s) => s.date },
          { label: "Cliente", sort: "cliente", render: (s) => s.customer },
          { label: "Vendedor", sort: "vendedor", render: (s) => s.salesperson },
          {
            label: "Vence",
            sort: "vence",
            render: (s) => (
              <span
                className={s.overdue ? "font-semibold text-error" : ""}
                title={s.overdue ? "Vencida" : undefined}
              >
                {s.dueDate}
              </span>
            ),
          },
          { label: "Total", sort: "total", render: (s) => s.total, numeric: true },
          { label: "Saldo", sort: "saldo", render: (s) => s.balance, numeric: true },
        ]}
        rowHref={(s) => `/ventas/${s.id}`}
      />
    </Sheet>
  );
}
