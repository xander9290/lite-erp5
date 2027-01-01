import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { locationOptions, warehouseOptions } from "@/modules/inventory";
import { getSale, ReturnForm } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function SaleReturnPage({ params }: PageProps<"/ventas/[id]/devolucion">) {
  const ctx = await pageContext("sale.confirm");
  const { id } = await params;
  const sale = await getSale(ctx, id);
  if (sale?.status !== "CONFIRMED") notFound();
  return (
    <Sheet
      trail={[
        { href: "/ventas", label: "Ventas" },
        { href: `/ventas/${id}`, label: sale.folio },
      ]}
      title="Devolver"
    >
      <ReturnForm
        saleId={id}
        warehouseId={sale.warehouseId}
        reserved={sale.reserved}
        warehouses={await warehouseOptions(ctx, { branchId: sale.branch.id })}
        locations={await locationOptions(ctx)}
        lines={sale.lines
          .filter((l) => l.left !== "0")
          .map((l) => ({
            id: l.id,
            label: l.lotCode ? `${l.name} · ${l.lotCode}` : l.name,
            left: l.left,
            decimals: l.decimals,
          }))}
      />
    </Sheet>
  );
}
