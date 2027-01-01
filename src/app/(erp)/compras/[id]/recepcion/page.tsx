import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { memberOptions, myMembershipId } from "@/modules/admin";
import { locationOptions, usualLocations, warehouseOptions } from "@/modules/inventory";
import { getPurchase, ReceiptForm } from "@/modules/purchases";
import { Sheet } from "@/ui/sheet";

export default async function ReceiptPage({ params }: PageProps<"/compras/[id]/recepcion">) {
  const ctx = await pageContext("purchase.receive");
  const { id } = await params;
  const purchase = await getPurchase(ctx, id);
  if (!purchase?.pending) notFound();
  const usual = await usualLocations(
    ctx,
    purchase.lines.map((l) => l.productId),
  );
  return (
    <Sheet
      trail={[
        { href: "/compras", label: "Compras" },
        { href: `/compras/${id}`, label: purchase.folio },
      ]}
      title="Recibir"
    >
      <ReceiptForm
        purchaseId={id}
        warehouseId={purchase.warehouseId}
        warehouses={await warehouseOptions(ctx, { branchId: purchase.branchId })}
        members={await memberOptions(ctx)}
        me={await myMembershipId(ctx)}
        lines={purchase.lines
          .filter((l) => l.left !== "0")
          .map(({ id, productId, name, symbol, unitName, tracking, left, decimals, netCost }) => ({
            id,
            name,
            symbol,
            unitName,
            tracking,
            left,
            decimals,
            netCost,
            usual: Object.fromEntries(
              usual
                .filter((u) => u.productId === productId)
                .map((u) => [u.warehouseId, u.locationId]),
            ),
          }))}
        locations={await locationOptions(ctx)}
        showCosts={purchase.showCosts}
      />
    </Sheet>
  );
}
