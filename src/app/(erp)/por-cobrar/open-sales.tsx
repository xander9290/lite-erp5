import type { ListParams } from "@/core/list";
import type { listSales } from "@/modules/sales";
import { DataTable } from "@/ui/data-table";
import type { Filter } from "@/ui/list-filters";

/** Las ventas con saldo, de todos o de un cliente. */
export function OpenSales({
  path,
  params,
  filters,
  sales,
}: {
  path: string;
  params: ListParams;
  filters: Filter[];
  sales: Awaited<ReturnType<typeof listSales>>;
}) {
  return (
    <DataTable
      path={path}
      params={params}
      dates
      filters={filters}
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
  );
}
