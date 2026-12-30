import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { CatalogForm, CATALOGS, getCatalog, isCatalog } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function CatalogRowPage({ params }: PageProps<"/catalogos/[tipo]/[id]">) {
  const ctx = await pageContext("catalog.read");
  const { tipo, id } = await params;
  const row = isCatalog(tipo) ? await getCatalog(ctx, tipo, id) : null;
  if (!row) notFound();
  return (
    <Sheet trail={[{ href: `/catalogos/${tipo}`, label: CATALOGS[row.kind].title }]} title={row.values.name}>
      <CatalogForm
        kind={row.kind}
        id={id}
        row={row}
        readOnly={!can(ctx.permissions, "catalog.write")}
      />
    </Sheet>
  );
}
