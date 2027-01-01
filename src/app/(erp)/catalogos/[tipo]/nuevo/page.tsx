import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { hasRestaurant } from "@/core/restaurant";
import {
  areaOptions,
  CatalogForm,
  CATALOGS,
  isCatalog,
  parentCategories,
} from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function NewCatalogPage({ params }: PageProps<"/catalogos/[tipo]/nuevo">) {
  const ctx = await pageContext("catalog.write");
  const { tipo } = await params;
  if (!isCatalog(tipo)) notFound();
  return (
    <Sheet
      trail={[{ href: `/catalogos/${tipo}`, label: CATALOGS[tipo].title }]}
      title={CATALOGS[tipo].create}
    >
      <CatalogForm
        kind={tipo}
        areas={tipo === "categorias" ? await areaOptions(ctx) : undefined}
        restaurant={await hasRestaurant(ctx.companyId)}
        canPrice={can(ctx.permissions, "product.price")}
        parents={tipo === "categorias" ? await parentCategories(ctx) : undefined}
      />
    </Sheet>
  );
}
