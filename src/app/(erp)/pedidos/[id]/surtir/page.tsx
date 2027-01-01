import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { readyStage } from "@/core/shipping";
import { getOrder, PickForm } from "@/modules/distribution";
import { locationOptions } from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function PickPage({ params }: PageProps<"/pedidos/[id]/surtir">) {
  const ctx = await pageContext("delivery.write");
  const { id } = await params;
  const order = await getOrder(ctx, id);
  if (order?.stage !== "TO_PICK" || !order.usesLocations) notFound();
  return (
    <Sheet
      trail={[
        { href: "/pedidos", label: "Pedidos" },
        { href: `/pedidos/${id}`, label: order.folio },
      ]}
      title="Surtir de otra ubicación"
    >
      <PickForm
        id={id}
        deliver={readyStage(order.pickSteps) === "TO_PICK"}
        customer={order.customer}
        locations={(await locationOptions(ctx)).filter((l) => l.warehouseId === order.warehouseId)}
        lines={order.lines.map(({ id, name, lotCode, decimals, locationId, amount }) => ({
          id,
          name,
          lotCode,
          decimals,
          locationId,
          amount,
        }))}
      />
    </Sheet>
  );
}
