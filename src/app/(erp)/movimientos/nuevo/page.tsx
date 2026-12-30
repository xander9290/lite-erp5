import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { DOCUMENT_TYPES, DocumentForm, usesLots, warehouseOptions } from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function NewStockDocumentPage({
  searchParams,
}: PageProps<"/movimientos/nuevo">) {
  const ctx = await pageContext("stock.write");
  const { tipo } = await searchParams;
  const info = Object.entries(DOCUMENT_TYPES).find(([slug]) => slug === tipo)?.[1];
  if (!info) notFound();
  return (
    <Sheet
      trail={[{ href: "/movimientos", label: "Movimientos" }]}
      title={`Nuevo movimiento: ${info.label.toLowerCase()}`}
    >
      <DocumentForm
        key={info.type}
        type={info.type}
        warehouses={await warehouseOptions(ctx)}
        lots={await usesLots(ctx)}
        canCost={can(ctx.permissions, "stock.cost")}
      />
    </Sheet>
  );
}
