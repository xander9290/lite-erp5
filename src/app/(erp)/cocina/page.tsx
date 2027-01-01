import Link from "next/link";
import { pageContext } from "@/core/context";
import { prepAreas } from "@/modules/products";
import { KitchenBoard, kitchenOrders } from "@/modules/sales";
import { AutoRefresh } from "@/ui/auto-refresh";
import { Sheet } from "@/ui/sheet";

export default async function KitchenPage({ searchParams }: PageProps<"/cocina">) {
  const ctx = await pageContext("kitchen.use");
  const { area } = await searchParams;
  const areas = await prepAreas(ctx.companyId);
  const current = areas.find((a) => a.id === area) ?? areas.at(0);
  return (
    <Sheet
      fill
      title={current?.name ?? "Cocina"}
      tools={
        <nav aria-label="Áreas" className="ml-auto flex flex-wrap gap-2">
          {areas.map((a) => (
            <Link
              key={a.id}
              href={`/cocina?area=${a.id}`}
              aria-current={a === current ? "page" : undefined}
              className={`btn btn-sm ${a === current ? "btn-primary" : "btn-ghost"}`}
            >
              {a.name}
            </Link>
          ))}
        </nav>
      }
    >
      <AutoRefresh seconds={5} />
      <KitchenBoard
        {...(current ? await kitchenOrders(ctx, current.id) : { pending: [], done: [] })}
      />
    </Sheet>
  );
}
