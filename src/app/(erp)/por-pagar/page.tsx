import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listInvoices, listPayables, payableSummary } from "@/modules/invoicing";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";
import { stateFilter, Summary } from "../balances";
import { OpenInvoices } from "./open-invoices";

const path = "/por-pagar";

export default async function PayablePage({ searchParams }: PageProps<"/por-pagar">) {
  const ctx = await pageContext("supplierInvoice.read");
  const params = await listParams(searchParams, ["vista", "estado"]);
  const filters = [
    {
      name: "vista",
      label: "Vista",
      options: [
        { value: "", label: "Por proveedor" },
        { value: "facturas", label: "Por factura" },
      ],
    },
    stateFilter("Todo el saldo"),
  ];
  const late = (amount: string) => <span className="text-error">{amount}</span>;
  return (
    <Sheet
      fill
      title="Por pagar"
      action={
        can(ctx.permissions, "supplierInvoice.pay") && { href: "/pagos/nuevo", label: "Nuevo pago" }
      }
      status={<Summary label="Por pagar" {...await payableSummary(ctx)} />}
    >
      {params.filters.vista === "facturas" ? (
        <OpenInvoices
          path={path}
          params={params}
          filters={filters}
          invoices={await listInvoices(ctx, params, true)}
        />
      ) : (
        <DataTable
          path={path}
          params={params}
          filters={filters}
          {...await listPayables(ctx, params)}
          columns={[
            { label: "Proveedor", sort: "proveedor", render: (p) => p.name },
            { label: "Por vencer", sort: "por-vencer", render: (p) => p.current, numeric: true },
            { label: "1–30 días", sort: "30", render: (p) => late(p.d30), numeric: true },
            { label: "31–60 días", sort: "60", render: (p) => late(p.d60), numeric: true },
            { label: "61–90 días", sort: "90", render: (p) => late(p.d90), numeric: true },
            { label: "Más de 90", sort: "mas", render: (p) => late(p.older), numeric: true },
            { label: "A favor", sort: "a-favor", render: (p) => p.credit, numeric: true },
            {
              label: "Saldo",
              sort: "saldo",
              render: (p) => <span className="font-semibold">{p.balance}</span>,
              numeric: true,
            },
          ]}
          rowHref={(p) => `${path}/${p.id}`}
        />
      )}
    </Sheet>
  );
}
