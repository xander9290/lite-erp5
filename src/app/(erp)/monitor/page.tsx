import Link from "next/link";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { hasKey, recentShifts } from "@/modules/pos";
import { SalesMonitor } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function MonitorPage() {
  const ctx = await pageContext("pos.monitor");
  return (
    <Sheet title="Monitor de ventas">
      {(await hasKey(ctx)) ? (
        <SalesMonitor today={today()} shifts={await recentShifts(ctx)} />
      ) : (
        <p className="p-4">
          Para verlo necesitas tu{" "}
          <Link href="/cuenta/clave" className="link">
            clave de supervisor
          </Link>
          .
        </p>
      )}
    </Sheet>
  );
}
