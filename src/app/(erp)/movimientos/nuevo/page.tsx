import { notFound, redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import {
  DOCUMENT_TYPES,
  DocumentForm,
  locationOptions,
  usesLots,
  warehouseOptions,
} from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function NewStockDocumentPage({
  searchParams,
}: PageProps<"/movimientos/nuevo">) {
  const ctx = await pageContext("stock.write");
  const { tipo } = await searchParams;
  const info = Object.entries(DOCUMENT_TYPES).find(([slug]) => slug === tipo)?.[1];
  if (!info) notFound();
  if (info.type === "PREPARE") redirect("/movimientos/preparar");
  return (
    <Sheet
      status={<Steps steps={["Borrador", "Confirmado"]} current={0} />}
      trail={[{ href: "/movimientos", label: "Movimientos" }]}
      title={`Nuevo movimiento: ${info.label.toLowerCase()}`}
    >
      <DocumentForm
        key={info.type}
        type={info.type}
        warehouses={await warehouseOptions(ctx, ctx)}
        destinations={await warehouseOptions(ctx)}
        lots={await usesLots(ctx)}
        locations={await locationOptions(ctx)}
        branches={ctx.company.branches.length > 1}
        canCost={can(ctx.permissions, "stock.cost")}
      />
    </Sheet>
  );
}
