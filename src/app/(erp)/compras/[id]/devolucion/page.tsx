import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { locationOptions, warehouseOptions } from "@/modules/inventory";
import { getPurchase, PurchaseReturnForm } from "@/modules/purchases";
import { Sheet } from "@/ui/sheet";

export default async function PurchaseReturnPage({
  params,
}: PageProps<"/compras/[id]/devolucion">) {
  const ctx = await pageContext("purchase.receive");
  const { id } = await params;
  const purchase = await getPurchase(ctx, id);
  if (purchase?.status !== "CONFIRMED" || !purchase.returnable.length) notFound();
  return (
    <Sheet
      trail={[
        { href: "/compras", label: "Compras" },
        { href: `/compras/${id}`, label: purchase.folio },
      ]}
      title="Devolver al proveedor"
    >
      <PurchaseReturnForm
        purchaseId={id}
        warehouseId={purchase.warehouseId}
        warehouses={await warehouseOptions(ctx, { branchId: purchase.branchId })}
        lines={purchase.returnable}
        locations={await locationOptions(ctx)}
      />
    </Sheet>
  );
}
