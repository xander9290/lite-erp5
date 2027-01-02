import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getBill, MoveBillForm, tableOptions } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function MoveBillPage({ params }: PageProps<"/cuentas/[id]/mover">) {
  const ctx = await pageContext("pos.order");
  const { id } = await params;
  const found = await getBill(ctx, id);
  if (!found?.isOpen) notFound();
  return (
    <Sheet
      trail={[
        { href: "/cuentas", label: "Cuentas" },
        { href: `/cuentas/${id}`, label: found.label },
      ]}
      title="Cambiar mesa o servicio"
    >
      <MoveBillForm
        id={id}
        bill={found.bill}
        tables={await tableOptions(ctx, found.branch.id, id)}
      />
    </Sheet>
  );
}
