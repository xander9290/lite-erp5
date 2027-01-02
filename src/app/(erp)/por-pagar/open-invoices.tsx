import type { ListParams } from "@/core/list";
import type { listInvoices } from "@/modules/invoicing";
import { DataTable } from "@/ui/data-table";
import type { Filter } from "@/ui/list-filters";

/** Las facturas con saldo, de todos o de un proveedor. */
export function OpenInvoices({
  path,
  params,
  filters,
  invoices,
}: {
  path: string;
  params: ListParams;
  filters: Filter[];
  invoices: Awaited<ReturnType<typeof listInvoices>>;
}) {
  return (
    <DataTable
      path={path}
      params={params}
      filters={filters}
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
  );
}
