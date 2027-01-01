import Link from "next/link";
import { pageContext } from "@/core/context";
import { KITCHEN_AREAS } from "@/core/menu";
import { KitchenBoard, kitchenOrders } from "@/modules/sales";
import { AutoRefresh } from "@/ui/auto-refresh";
import { Sheet } from "@/ui/sheet";

export default async function KitchenPage({ searchParams }: PageProps<"/cocina">) {
  const ctx = await pageContext("kitchen.use");
  const area = (await searchParams).area === "barra" ? "BAR" : "KITCHEN";
  const orders = await kitchenOrders(ctx, area);
  return (
    <Sheet
      fill
      title={KITCHEN_AREAS[area]}
      tools={
        <nav aria-label="Áreas" className="ml-auto flex gap-2">
          {(["KITCHEN", "BAR"] as const).map((a) => (
            <Link
              key={a}
              href={a === "BAR" ? "/cocina?area=barra" : "/cocina"}
              aria-current={a === area ? "page" : undefined}
              className={`btn btn-sm ${a === area ? "btn-primary" : "btn-ghost"}`}
            >
              {KITCHEN_AREAS[a]}
            </Link>
          ))}
        </nav>
      }
    >
      <AutoRefresh seconds={5} />
      <KitchenBoard {...orders} />
    </Sheet>
  );
}
