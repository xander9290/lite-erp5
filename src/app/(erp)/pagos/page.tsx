import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listPayments } from "@/modules/invoicing";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function PaymentsPage({ searchParams }: PageProps<"/pagos">) {
  const ctx = await pageContext("supplierInvoice.read");
  const params = await listParams(searchParams, ["estado", "proveedor"]);
  return (
    <Sheet
      fill
      title="Pagos"
      action={
        can(ctx.permissions, "supplierInvoice.pay") && { href: "/pagos/nuevo", label: "Nuevo pago" }
      }
    >
      <DataTable
        path="/pagos"
        params={params}
        dates
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Vigentes" },
              { value: "anulados", label: "Anulados" },
            ],
          },
        ]}
        {...await listPayments(ctx, params)}
        columns={[
          { label: "Folio", sort: "folio", render: (p) => p.folio },
          { label: "Fecha", sort: "fecha", render: (p) => p.date },
          { label: "Proveedor", sort: "proveedor", render: (p) => p.supplier },
          { label: "Tipo", render: (p) => p.kind },
          { label: "Forma de pago", render: (p) => p.method },
          { label: "Referencia", render: (p) => p.reference },
          { label: "Importe", sort: "importe", render: (p) => p.amount, numeric: true },
        ]}
        rowHref={(p) => `/pagos/${p.id}`}
      />
    </Sheet>
  );
}
