import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { memberOptions, myMembershipId } from "@/modules/admin";
import { warehouseOptions } from "@/modules/inventory";
import { PurchaseForm, suggestedLines } from "@/modules/purchases";
import { Sheet } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function NewPurchasePage({ searchParams }: PageProps<"/compras/nuevo">) {
  const ctx = await pageContext("purchase.write");
  const warehouses = await warehouseOptions(ctx, ctx);
  const { faltantes } = await searchParams;
  const warehouse = warehouses.find((w) => w.value === faltantes);
  const suggestion = warehouse && (await suggestedLines(ctx, warehouse.value));
  return (
    <Sheet
      status={<Steps steps={["Borrador", "Confirmada", "Recibida"]} current={0} />}
      trail={[{ href: "/compras", label: "Compras" }]}
      title="Nueva compra"
    >
      {suggestion && (
        <p role="status" className="border-b border-base-300 px-4 py-2 text-sm">
          {suggestion.lines.length
            ? `Lo que falta en ${warehouse.label} para llegar a los mínimos, menos lo ya pedido. Quita lo que no surta este proveedor.`
            : `En ${warehouse.label} no falta nada para llegar a los mínimos, contando lo ya pedido.`}
        </p>
      )}
      <PurchaseForm
        key={warehouse?.value}
        suggested={warehouse && suggestion && { ...suggestion, warehouseId: warehouse.value }}
        products={suggestion?.products}
        warehouses={warehouses}
        members={await memberOptions(ctx)}
        me={await myMembershipId(ctx)}
        today={today()}
        canConfirm={false}
      />
    </Sheet>
  );
}
