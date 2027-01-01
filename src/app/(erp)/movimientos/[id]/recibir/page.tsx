import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getDocument, locationOptions, ReceiveForm, usualLocations } from "@/modules/inventory";
import { Facts } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

export default async function ReceiveTransferPage({
  params,
}: PageProps<"/movimientos/[id]/recibir">) {
  const ctx = await pageContext("stock.confirm");
  const { id } = await params;
  const document = await getDocument(ctx, id);
  if (document?.status !== "SENT" || !ctx.branchIds.includes(document.toBranchId!)) notFound();
  const { folio, pending, values } = document;
  const warehouseId = values.toWarehouseId;
  const locations = (await locationOptions(ctx)).filter((l) => l.warehouseId === warehouseId);
  const usual = (
    await usualLocations(
      ctx,
      pending.map((p) => p.productId),
    )
  ).filter((u) => u.warehouseId === warehouseId);
  const valid = (id?: string) => (locations.some((l) => l.value === id) ? id! : "");
  return (
    <Sheet
      trail={[
        { href: "/movimientos", label: "Movimientos" },
        { href: `/movimientos/${id}`, label: folio },
      ]}
      title="Recibir"
    >
      <Facts
        items={[
          ["Viene de", document.warehouse],
          ["Entra a", document.toWarehouse],
          ["Salió", document.sentAt],
          ["Notas", values.reason],
        ]}
      />
      <ReceiveForm
        id={id}
        locations={locations}
        lines={pending.map((p) => ({
          ...p,
          locationId:
            valid(p.locationId) ||
            valid(usual.find((u) => u.productId === p.productId)?.locationId),
        }))}
      />
    </Sheet>
  );
}
