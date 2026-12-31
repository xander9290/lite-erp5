import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { formatPhone } from "@/core/phone";
import { Expiry, listDrivers } from "@/modules/fleet";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function DriversPage({ searchParams }: PageProps<"/choferes">) {
  const ctx = await pageContext("fleet.read");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet
      fill
      title="Choferes"
      action={
        can(ctx.permissions, "fleet.write") && { href: "/choferes/nuevo", label: "Nuevo chofer" }
      }
    >
      <DataTable
        path="/choferes"
        params={params}
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activos" },
              { value: "archivados", label: "Archivados" },
            ],
          },
        ]}
        {...await listDrivers(ctx, params)}
        columns={[
          { label: "Nombre", sort: "nombre", render: (d) => d.name },
          { label: "Teléfono", render: (d) => formatPhone(d.phone ?? "") },
          { label: "Tipo de licencia", render: (d) => d.licenseType },
          {
            label: "Licencia",
            sort: "licencia",
            render: (d) => <Expiry date={d.licenseExpiresAt} />,
          },
        ]}
        rowHref={(row) => `/choferes/${row.id}`}
      />
    </Sheet>
  );
}
