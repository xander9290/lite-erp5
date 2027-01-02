import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listReceivables, listSales, receivableSummary } from "@/modules/sales";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";
import { stateFilter, Summary, termsFilter } from "../balances";
import { OpenSales } from "./open-sales";

const path = "/por-cobrar";

export default async function ReceivablePage({ searchParams }: PageProps<"/por-cobrar">) {
  const ctx = await pageContext("saleInvoice.read");
  const params = await listParams(searchParams, ["vista", "condicion", "estado"]);
  const filters = [
    {
      name: "vista",
      label: "Vista",
      options: [
        { value: "", label: "Por cliente" },
        { value: "ventas", label: "Por venta" },
      ],
    },
    termsFilter,
    stateFilter("Todo el saldo"),
  ];
  const { condicion } = params.filters;
  const late = (amount: string) => <span className="text-error">{amount}</span>;
  return (
    <Sheet
      fill
      title="Por cobrar"
      action={
        can(ctx.permissions, "sale.collect") && { href: "/cobros/nuevo", label: "Nuevo cobro" }
      }
      status={<Summary label="Por cobrar" {...await receivableSummary(ctx, params.filters)} />}
    >
      {params.filters.vista === "ventas" ? (
        <OpenSales
          path={path}
          params={params}
          filters={filters}
          sales={await listSales(ctx, params, true)}
        />
      ) : (
        <DataTable
          path={path}
          params={params}
          filters={filters}
          {...await listReceivables(ctx, params)}
          columns={[
            { label: "Cliente", sort: "cliente", render: (c) => c.name },
            { label: "Por vencer", sort: "por-vencer", render: (c) => c.current, numeric: true },
            { label: "1–30 días", sort: "30", render: (c) => late(c.d30), numeric: true },
            { label: "31–60 días", sort: "60", render: (c) => late(c.d60), numeric: true },
            { label: "61–90 días", sort: "90", render: (c) => late(c.d90), numeric: true },
            { label: "Más de 90", sort: "mas", render: (c) => late(c.older), numeric: true },
            { label: "A favor", sort: "a-favor", render: (c) => c.credit, numeric: true },
            {
              label: "Saldo",
              sort: "saldo",
              render: (c) => <span className="font-semibold">{c.balance}</span>,
              numeric: true,
            },
          ]}
          rowHref={(c) =>
            `${path}/${c.id}${condicion && `?condicion=${encodeURIComponent(condicion)}`}`
          }
        />
      )}
    </Sheet>
  );
}
