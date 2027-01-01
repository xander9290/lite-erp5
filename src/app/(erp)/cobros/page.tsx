import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { missingComplements } from "@/modules/invoicing";
import { listCollections } from "@/modules/sales";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function CollectionsPage({ searchParams }: PageProps<"/cobros">) {
  const ctx = await pageContext("saleInvoice.read");
  const params = await listParams(searchParams, ["estado"]);
  const missing = await missingComplements(ctx);
  return (
    <Sheet
      fill
      title="Cobros"
      action={
        can(ctx.permissions, "sale.collect") && { href: "/cobros/nuevo", label: "Nuevo cobro" }
      }
    >
      <DataTable
        path="/cobros"
        params={params}
        dates
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Vigentes" },
              { value: "sin-complemento", label: "Falta su complemento" },
              { value: "anulados", label: "Anulados" },
            ],
          },
        ]}
        {...await listCollections(ctx, params, missing)}
        columns={[
          { label: "Folio", sort: "folio", render: (p) => p.folio },
          { label: "Fecha", sort: "fecha", render: (p) => p.date },
          { label: "Cliente", sort: "cliente", render: (p) => p.customer },
          { label: "Venta", render: (p) => p.sales },
          {
            label: "Complemento",
            render: (p) => (
              <>
                {p.complements}
                {p.deadline && (
                  <span className={p.deadline.late ? "font-semibold text-error" : ""}>
                    {p.complements && " · "}
                    Falta, límite {p.deadline.label}
                  </span>
                )}
              </>
            ),
          },
          { label: "Importe", sort: "importe", render: (p) => p.amount, numeric: true },
          { label: "Forma de pago", render: (p) => p.method },
          { label: "Referencia", render: (p) => p.reference },
        ]}
        rowHref={(p) => `/cobros/${p.id}`}
      />
    </Sheet>
  );
}
