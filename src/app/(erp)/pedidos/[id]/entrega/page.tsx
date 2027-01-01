import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { readyStage } from "@/core/shipping";
import { DeliveryForm, getOrder } from "@/modules/distribution";
import { Sheet } from "@/ui/sheet";

export default async function DeliveryPage({ params }: PageProps<"/pedidos/[id]/entrega">) {
  const ctx = await pageContext("delivery.write");
  const { id } = await params;
  const order = await getOrder(ctx, id);
  if (!order || order.stage !== readyStage(order.pickSteps)) notFound();
  return (
    <Sheet
      trail={[
        { href: "/pedidos", label: "Pedidos" },
        { href: `/pedidos/${id}`, label: order.folio },
      ]}
      title={order.stage === "TO_PICK" ? "Surtir y entregar" : "Entregar"}
    >
      <DeliveryForm id={id} customer={order.customer} />
    </Sheet>
  );
}
