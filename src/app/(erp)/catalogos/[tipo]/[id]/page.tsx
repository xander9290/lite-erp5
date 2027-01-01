import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { hasRestaurant } from "@/core/restaurant";
import { can } from "@/core/permissions";
import {
  areaOptions,
  CatalogForm,
  CATALOGS,
  getCatalog,
  isCatalog,
  parentCategories,
} from "@/modules/products";
import { HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function CatalogRowPage({ params }: PageProps<"/catalogos/[tipo]/[id]">) {
  const ctx = await pageContext("catalog.read");
  const { tipo, id } = await params;
  const row = isCatalog(tipo) ? await getCatalog(ctx, tipo, id) : null;
  if (!row) notFound();
  return (
    <Sheet
      create={can(ctx.permissions, "catalog.write") && `/catalogos/${tipo}/nuevo`}
      trail={[{ href: `/catalogos/${tipo}`, label: CATALOGS[row.kind].title }]}
      tools={
        can(ctx.permissions, "audit.read") && (
          <HistoryButton entity={CATALOGS[row.kind].entity} id={id} />
        )
      }
      title={row.values.name}
    >
      <CatalogForm
        kind={row.kind}
        id={id}
        row={row}
        parents={row.kind === "categorias" ? await parentCategories(ctx, id) : undefined}
        areas={row.kind === "categorias" ? await areaOptions(ctx) : undefined}
        restaurant={await hasRestaurant(ctx.companyId)}
        canPrice={can(ctx.permissions, "product.price")}
        readOnly={!can(ctx.permissions, "catalog.write")}
      />
    </Sheet>
  );
}
