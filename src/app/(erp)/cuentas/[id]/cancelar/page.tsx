import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { CancelItemsForm, getBill } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function CancelItemsPage({ params }: PageProps<"/cuentas/[id]/cancelar">) {
  const ctx = await pageContext("pos.supervise");
  const { id } = await params;
  const found = await getBill(ctx, id);
  const items = found?.values.lines.flatMap((l) =>
    l.sent
      ? {
          id: l.sent.id,
          label: [l.productLabel.split(" · ")[0], ...l.sent.modifiers.map((m) => m.name)].join(
            ", ",
          ),
          quantity: l.quantity,
          decimals: !!found.products.find((p) => p.id === l.productId)?.decimals,
        }
      : [],
  );
  if (!found?.isOpen || !items?.length) notFound();
  return (
    <Sheet
      trail={[
        { href: "/cuentas", label: "Cuentas" },
        { href: `/cuentas/${id}`, label: found.label },
      ]}
      title="Cancelar lo enviado"
    >
      <CancelItemsForm id={id} items={items} />
    </Sheet>
  );
}
