import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { CATALOGS, isCatalog, listCatalog } from "@/modules/products";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function CatalogPage(props: PageProps<"/catalogos/[tipo]">) {
  const ctx = await pageContext("catalog.read");
  const { tipo } = await props.params;
  if (!isCatalog(tipo)) notFound();
  const { title, create } = CATALOGS[tipo];
  const path = `/catalogos/${tipo}`;
  const params = await listParams(props.searchParams, ["estado"]);
  return (
    <Sheet
      fill
      title={title}
      action={can(ctx.permissions, "catalog.write") && { href: `${path}/nuevo`, label: create }}
    >
      <DataTable
        path={path}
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
        {...await listCatalog(ctx, tipo, params)}
        columns={[
          { label: "Nombre", render: (r) => r.name },
          { label: "Detalle", render: (r) => r.detail },
        ]}
        rowHref={(r) => `${path}/${r.id}`}
      />
    </Sheet>
  );
}
