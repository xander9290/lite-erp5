import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getBill, SplitBillForm } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function SplitBillPage({ params }: PageProps<"/cuentas/[id]/dividir">) {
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
      title="Dividir por productos"
    >
      <SplitBillForm
        id={id}
        items={found.receipt.map((l, i) => {
          const { productId, quantity } = found.values.lines[i];
          return {
            id: l.id,
            label: [l.name, ...l.detail].join(", "),
            quantity,
            decimals: !!found.products.find((p) => p.id === productId)?.decimals,
          };
        })}
      />
    </Sheet>
  );
}
